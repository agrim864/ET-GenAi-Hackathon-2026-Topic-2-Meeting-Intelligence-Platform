import type { NextFunction, Request, Response } from "express";

import { pool, type EmployeeRecord } from "../db/index.js";
import { verifyEmployeeSessionToken } from "../services/employeeSession.js";

async function loadEmployee(employeeId: string, email: string) {
  const result = await pool.query<EmployeeRecord>(
    `
      SELECT *
      FROM employees
      WHERE id = $1
        AND LOWER(email) = LOWER($2)
        AND is_seed_admin = FALSE
      LIMIT 1
    `,
    [employeeId, email]
  );

  return result.rows[0] ?? null;
}

export async function requireEmployee(request: Request, response: Response, next: NextFunction) {
  const bearerToken = request.headers.authorization?.startsWith("Bearer ")
    ? request.headers.authorization.slice("Bearer ".length)
    : null;
  const headerToken = request.headers["x-employee-token"];
  const providedToken = typeof headerToken === "string" ? headerToken : bearerToken;

  if (!providedToken) {
    response.status(401).json({
      error: "Unauthorized. Employee session required."
    });
    return;
  }

  const session = verifyEmployeeSessionToken(providedToken);

  if (!session) {
    response.status(401).json({
      error: "Unauthorized. Employee session is invalid or expired."
    });
    return;
  }

  const employee = await loadEmployee(session.employeeId, session.email);

  if (!employee) {
    response.status(401).json({
      error: "Unauthorized. Employee account not found."
    });
    return;
  }

  response.locals.employee = employee;
  next();
}
