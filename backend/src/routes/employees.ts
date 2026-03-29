import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";

import {
  getSeedAdmin,
  mapDepartment,
  mapEmployee,
  pool,
  type DepartmentRecord,
  type EmployeeRecord
} from "../db/index.js";
import { requireAdmin } from "../middleware/adminAuth.js";

const router = Router();

const employeeCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().trim().email("Valid email is required"),
  departmentId: z.string().uuid("Department is required"),
  position: z.string().trim().min(1, "Position is required"),
  location: z.string().trim().min(1, "Location is required"),
  timezone: z.string().trim().default(""),
  expertiseTags: z.array(z.string().trim().min(1)).default([]),
  projectKeywords: z.array(z.string().trim().min(1)).default([]),
  profileSummary: z.string().trim().default(""),
  managerId: z.string().uuid().nullable().optional()
});

const employeeUpdateSchema = employeeCreateSchema.partial();
const departmentCreateSchema = z.object({
  name: z.string().trim().min(1, "Department name is required")
});

function wouldCreateCycle(employees: EmployeeRecord[], employeeId: string, managerId: string | null) {
  if (!managerId) {
    return false;
  }

  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
  let cursor: string | null = managerId;

  while (cursor) {
    if (cursor === employeeId) {
      return true;
    }

    cursor = employeeById.get(cursor)?.manager_id ?? null;
  }

  return false;
}

async function getAllEmployees() {
  const result = await pool.query<EmployeeRecord>(
    `
      SELECT *
      FROM employees
      ORDER BY is_seed_admin DESC, name ASC
    `
  );

  return result.rows;
}

async function getAllDepartments() {
  const result = await pool.query<DepartmentRecord>(
    `
      SELECT *
      FROM departments
      ORDER BY name ASC
    `
  );

  return result.rows;
}

router.use(requireAdmin);

router.get("/session", async (_request, response) => {
  const admin = await getSeedAdmin();

  response.json({
    authenticated: true,
    admin: admin ? mapEmployee(admin) : null
  });
});

router.get("/employees", async (_request, response) => {
  const employees = await getAllEmployees();

  response.json({
    employees: employees.map(mapEmployee)
  });
});

router.get("/departments", async (_request, response) => {
  const departments = await getAllDepartments();

  response.json({
    departments: departments.map(mapDepartment)
  });
});

router.post("/departments", async (request, response) => {
  const parsed = departmentCreateSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: parsed.error.flatten()
    });
    return;
  }

  try {
    const result = await pool.query<DepartmentRecord>(
      `
        INSERT INTO departments (
          id,
          name,
          created_at,
          updated_at
        )
        VALUES ($1, $2, NOW(), NOW())
        RETURNING *
      `,
      [randomUUID(), parsed.data.name]
    );

    response.status(201).json({
      department: mapDepartment(result.rows[0])
    });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    const message = code === "23505" ? "That department already exists." : "Failed to create department.";

    response.status(400).json({ error: message });
  }
});

router.post("/employees", async (request, response) => {
  const parsed = employeeCreateSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: parsed.error.flatten()
    });
    return;
  }

  const admin = await getSeedAdmin();

  if (!admin) {
    response.status(500).json({
      error: "Admin employee is not available."
    });
    return;
  }

  const managerId = parsed.data.managerId ?? admin.id;
  const employees = await getAllEmployees();
  const manager = employees.find((employee) => employee.id === managerId);
  const departments = await getAllDepartments();
  const department = departments.find((item) => item.id === parsed.data.departmentId);

  if (!manager) {
    response.status(400).json({
      error: "Manager not found."
    });
    return;
  }

  if (!department) {
    response.status(400).json({
      error: "Department not found."
    });
    return;
  }

  try {
    const result = await pool.query<EmployeeRecord>(
      `
        INSERT INTO employees (
          id,
          name,
          email,
          department,
          department_id,
          position,
          team,
          location,
          timezone,
          expertise_tags,
          project_keywords,
          profile_summary,
          manager_id,
          is_seed_admin,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12, $13, FALSE, NOW(), NOW())
        RETURNING *
      `,
      [
        randomUUID(),
        parsed.data.name,
        parsed.data.email,
        department.name,
        department.id,
        parsed.data.position,
        department.name,
        parsed.data.location,
        parsed.data.timezone,
        JSON.stringify(parsed.data.expertiseTags),
        JSON.stringify(parsed.data.projectKeywords),
        parsed.data.profileSummary,
        managerId
      ]
    );

    response.status(201).json({
      employee: mapEmployee(result.rows[0])
    });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    const message =
      code === "23505"
        ? "An employee with this email already exists."
        : "Failed to create employee.";

    response.status(400).json({ error: message });
  }
});

router.patch("/employees/:employeeId", async (request, response) => {
  const { employeeId } = request.params;
  const parsed = employeeUpdateSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: parsed.error.flatten()
    });
    return;
  }

  const employees = await getAllEmployees();
  const employee = employees.find((item) => item.id === employeeId);

  if (!employee) {
    response.status(404).json({
      error: "Employee not found."
    });
    return;
  }

  const nextManagerId =
    parsed.data.managerId === undefined ? employee.manager_id : parsed.data.managerId;
  const departments = await getAllDepartments();
  const nextDepartmentId =
    parsed.data.departmentId === undefined ? employee.department_id : parsed.data.departmentId;

  if (employee.is_seed_admin && nextManagerId !== null) {
    response.status(400).json({
      error: "The admin must stay at the top of the hierarchy."
    });
    return;
  }

  if (nextManagerId) {
    const manager = employees.find((item) => item.id === nextManagerId);

    if (!manager) {
      response.status(400).json({
        error: "Selected manager does not exist."
      });
      return;
    }
  }

  if (!nextDepartmentId) {
    response.status(400).json({
      error: "Department is required."
    });
    return;
  }

  const department = departments.find((item) => item.id === nextDepartmentId);

  if (!department) {
    response.status(400).json({
      error: "Selected department does not exist."
    });
    return;
  }

  if (wouldCreateCycle(employees, employeeId, nextManagerId ?? null)) {
    response.status(400).json({
      error: "This hierarchy change would create a reporting cycle."
    });
    return;
  }

  try {
    const result = await pool.query<EmployeeRecord>(
      `
        UPDATE employees
        SET
          name = COALESCE($2, name),
          email = COALESCE($3, email),
          department = $4,
          department_id = $5,
          position = COALESCE($6, position),
          team = $7,
          location = COALESCE($8, location),
          timezone = COALESCE($9, timezone),
          expertise_tags = COALESCE($10::jsonb, expertise_tags),
          project_keywords = COALESCE($11::jsonb, project_keywords),
          profile_summary = COALESCE($12, profile_summary),
          manager_id = $13,
          updated_at = NOW()
        WHERE id = $1
        RETURNING *
      `,
      [
        employeeId,
        parsed.data.name ?? null,
        parsed.data.email ?? null,
        department.name,
        department.id,
        parsed.data.position ?? null,
        department.name,
        parsed.data.location ?? null,
        parsed.data.timezone ?? null,
        parsed.data.expertiseTags ? JSON.stringify(parsed.data.expertiseTags) : null,
        parsed.data.projectKeywords ? JSON.stringify(parsed.data.projectKeywords) : null,
        parsed.data.profileSummary ?? null,
        nextManagerId ?? null
      ]
    );

    response.json({
      employee: mapEmployee(result.rows[0])
    });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    const message =
      code === "23505"
        ? "Another employee already uses this email address."
        : "Failed to update employee.";

    response.status(400).json({ error: message });
  }
});

router.delete("/employees/:employeeId", async (request, response) => {
  const { employeeId } = request.params;
  const employees = await getAllEmployees();
  const employee = employees.find((item) => item.id === employeeId);

  if (!employee) {
    response.status(404).json({
      error: "Employee not found."
    });
    return;
  }

  if (employee.is_seed_admin) {
    response.status(400).json({
      error: "The seeded admin cannot be removed."
    });
    return;
  }

  const directReports = employees.filter((item) => item.manager_id === employeeId);
  const fallbackManagerId = employee.manager_id;

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    if (directReports.length > 0) {
      await client.query(
        `
          UPDATE employees
          SET
            manager_id = $2,
            updated_at = NOW()
          WHERE manager_id = $1
        `,
        [employeeId, fallbackManagerId]
      );
    }

    await client.query(
      `
        DELETE FROM employees
        WHERE id = $1
      `,
      [employeeId]
    );

    await client.query("COMMIT");

    response.json({
      deletedEmployeeId: employeeId
    });
  } catch (error) {
    await client.query("ROLLBACK");
    response.status(500).json({
      error: "Failed to remove employee."
    });
  } finally {
    client.release();
  }
});

export { router as employeeRouter };
