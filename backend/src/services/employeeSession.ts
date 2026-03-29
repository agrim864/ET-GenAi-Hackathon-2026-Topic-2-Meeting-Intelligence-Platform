import { createHmac, timingSafeEqual } from "node:crypto";

import { config } from "../config.js";

const employeeSessionTtlMs = 1000 * 60 * 60 * 24 * 30;

type EmployeeSessionPayload = {
  employeeId: string;
  email: string;
  exp: number;
};

function base64UrlEncode(value: string) {
  return Buffer.from(value, "utf8").toString("base64url");
}

function base64UrlDecode(value: string) {
  return Buffer.from(value, "base64url").toString("utf8");
}

function sign(value: string) {
  return createHmac("sha256", config.employeeSessionSecret).update(value).digest("base64url");
}

export function createEmployeeSessionToken(employeeId: string, email: string) {
  const payload: EmployeeSessionPayload = {
    employeeId,
    email: email.trim().toLowerCase(),
    exp: Date.now() + employeeSessionTtlMs
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = sign(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

export function verifyEmployeeSessionToken(token: string) {
  const [encodedPayload, providedSignature] = token.split(".");

  if (!encodedPayload || !providedSignature) {
    return null;
  }

  const expectedSignature = sign(encodedPayload);
  const providedBuffer = Buffer.from(providedSignature);
  const expectedBuffer = Buffer.from(expectedSignature);

  if (
    providedBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    return null;
  }

  try {
    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as EmployeeSessionPayload;

    if (
      !payload ||
      typeof payload !== "object" ||
      typeof payload.employeeId !== "string" ||
      typeof payload.email !== "string" ||
      typeof payload.exp !== "number"
    ) {
      return null;
    }

    if (payload.exp < Date.now()) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}
