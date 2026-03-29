import type { NextFunction, Request, Response } from "express";

import { pool, type EmployeeRecord } from "../db/index.js";
import { verifyAdminSessionToken } from "../services/adminSession.js";

async function loadAdmin(adminId: string, email: string) {
  const result = await pool.query<EmployeeRecord>(
    `
      SELECT *
      FROM employees
      WHERE id = $1
        AND LOWER(email) = LOWER($2)
        AND is_seed_admin = TRUE
      LIMIT 1
    `,
    [adminId, email]
  );

  return result.rows[0] ?? null;
}

export async function requireAdmin(request: Request, response: Response, next: NextFunction) {
  const bearerToken = request.headers.authorization?.startsWith("Bearer ")
    ? request.headers.authorization.slice("Bearer ".length)
    : null;
  const headerToken = request.headers["x-admin-session-token"];
  const providedToken = typeof headerToken === "string" ? headerToken : bearerToken;

  if (!providedToken) {
    response.status(401).json({
      error: "Unauthorized. Admin session required."
    });
    return;
  }

  const session = verifyAdminSessionToken(providedToken);

  if (!session) {
    response.status(401).json({
      error: "Unauthorized. Admin session is invalid or expired."
    });
    return;
  }

  const admin = await loadAdmin(session.adminId, session.email);

  if (!admin) {
    response.status(401).json({
      error: "Unauthorized. Admin account not found."
    });
    return;
  }

  response.locals.admin = admin;
  next();
}
