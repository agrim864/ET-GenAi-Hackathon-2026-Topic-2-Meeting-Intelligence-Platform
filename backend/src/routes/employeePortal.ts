import { Router } from "express";
import { z } from "zod";

import { mapEmployee, pool, type EmployeeRecord } from "../db/index.js";
import { requireEmployee } from "../middleware/employeeAuth.js";
import { getEmployeeWorkspacePayload, updateEmployeeActionItemCompletion } from "../services/meetingInsights.js";
import { createEmployeeSessionToken } from "../services/employeeSession.js";

const router = Router();

const employeeLoginSchema = z.object({
  email: z.string().trim().email("A valid employee email is required.")
});

const completionPatchSchema = z.object({
  completionStatus: z.enum(["incomplete", "completed"])
});

async function loadEmployeeByEmail(email: string) {
  const result = await pool.query<EmployeeRecord>(
    `
      SELECT *
      FROM employees
      WHERE LOWER(email) = LOWER($1)
        AND is_seed_admin = FALSE
      LIMIT 1
    `,
    [email.trim()]
  );

  return result.rows[0] ?? null;
}

router.post("/employee/session", async (request, response) => {
  const parsed = employeeLoginSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: parsed.error.flatten()
    });
    return;
  }

  const employee = await loadEmployeeByEmail(parsed.data.email);

  if (!employee) {
    response.status(404).json({
      error: "No employee account was found for that email."
    });
    return;
  }

  response.json({
    authenticated: true,
    employee: mapEmployee(employee),
    token: createEmployeeSessionToken(employee.id, employee.email)
  });
});

router.get("/employee/session", requireEmployee, async (_request, response) => {
  response.json({
    authenticated: true,
    employee: mapEmployee(response.locals.employee as EmployeeRecord)
  });
});

router.get("/employee/workspace", requireEmployee, async (_request, response) => {
  const employee = response.locals.employee as EmployeeRecord;
  const payload = await getEmployeeWorkspacePayload(employee.id);

  if (!payload) {
    response.status(404).json({
      error: "Employee workspace not found."
    });
    return;
  }

  response.json(payload);
});

router.patch("/employee/action-items/:actionItemId/completion", requireEmployee, async (request, response) => {
  const parsed = completionPatchSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: parsed.error.flatten()
    });
    return;
  }

  const employee = response.locals.employee as EmployeeRecord;
  const updated = await updateEmployeeActionItemCompletion(
    request.params.actionItemId,
    employee.id,
    parsed.data.completionStatus
  );

  if (updated === null) {
    response.status(404).json({
      error: "Action item not found."
    });
    return;
  }

  if (!updated) {
    response.status(403).json({
      error: "You do not have access to update that action item."
    });
    return;
  }

  const payload = await getEmployeeWorkspacePayload(employee.id);

  response.json({
    success: true,
    workspace: payload
  });
});

export { router as employeePortalRouter };
