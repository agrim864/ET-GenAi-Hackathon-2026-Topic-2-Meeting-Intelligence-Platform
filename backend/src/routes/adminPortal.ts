import { Router } from "express";
import { z } from "zod";

import { mapEmployee, pool, type EmployeeRecord } from "../db/index.js";
import { requireAdmin } from "../middleware/adminAuth.js";
import { createAdminSessionToken } from "../services/adminSession.js";

const router = Router();

const adminLoginSchema = z.object({
  email: z.string().trim().email("A valid admin email is required.")
});

async function loadAdminByEmail(email: string) {
  const result = await pool.query<EmployeeRecord>(
    `
      SELECT *
      FROM employees
      WHERE LOWER(email) = LOWER($1)
        AND is_seed_admin = TRUE
      LIMIT 1
    `,
    [email.trim()]
  );

  return result.rows[0] ?? null;
}

router.post("/admin/session", async (request, response) => {
  const parsed = adminLoginSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: parsed.error.flatten()
    });
    return;
  }

  const admin = await loadAdminByEmail(parsed.data.email);

  if (!admin) {
    response.status(404).json({
      error: "No admin account was found for that email."
    });
    return;
  }

  response.json({
    authenticated: true,
    admin: mapEmployee(admin),
    token: createAdminSessionToken(admin.id, admin.email)
  });
});

router.get("/admin/session", requireAdmin, async (_request, response) => {
  response.json({
    authenticated: true,
    admin: mapEmployee(response.locals.admin as EmployeeRecord)
  });
});

export { router as adminPortalRouter };
