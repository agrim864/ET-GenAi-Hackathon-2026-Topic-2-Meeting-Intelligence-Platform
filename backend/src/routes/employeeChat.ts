import { type Response, Router } from "express";
import { z } from "zod";

import { type EmployeeRecord } from "../db/index.js";
import { requireEmployee } from "../middleware/employeeAuth.js";
import {
  cancelEmployeePendingAction,
  confirmEmployeePendingAction,
  createEmployeeChatThread,
  getEmployeeChatThread,
  listEmployeeChatThreads,
  postEmployeeChatMessage
} from "../services/chatbot.js";
import {
  dismissEmployeeNotification,
  listEmployeeNotifications
} from "../services/notifications.js";

const router = Router();

const createThreadSchema = z.object({
  title: z.string().trim().max(160).optional()
});

const postMessageSchema = z.object({
  content: z.string().trim().min(1, "Message content is required.")
});

function handleChatRouteError(error: unknown, response: Response) {
  const message = error instanceof Error ? error.message : "Request failed.";

  if (message === "Chat thread not found." || message === "Pending action is not available for this session.") {
    response.status(404).json({ error: message });
    return true;
  }

  if (message === "Message content is required.") {
    response.status(400).json({ error: message });
    return true;
  }

  return false;
}

router.use(requireEmployee);

router.get("/employee/chat/threads", async (_request, response) => {
  const employee = response.locals.employee as EmployeeRecord;
  response.json(await listEmployeeChatThreads(employee.id));
});

router.post("/employee/chat/threads", async (request, response) => {
  const parsed = createThreadSchema.safeParse(request.body ?? {});

  if (!parsed.success) {
    response.status(400).json({
      error: parsed.error.flatten()
    });
    return;
  }

  const employee = response.locals.employee as EmployeeRecord;
  response.status(201).json(await createEmployeeChatThread(employee.id, parsed.data.title));
});

router.get("/employee/chat/threads/:threadId", async (request, response) => {
  const employee = response.locals.employee as EmployeeRecord;
  try {
    response.json(await getEmployeeChatThread(employee.id, request.params.threadId));
  } catch (error) {
    if (!handleChatRouteError(error, response)) {
      throw error;
    }
  }
});

router.post("/employee/chat/threads/:threadId/messages", async (request, response) => {
  const parsed = postMessageSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: parsed.error.flatten()
    });
    return;
  }

  const employee = response.locals.employee as EmployeeRecord;
  try {
    response.json(await postEmployeeChatMessage(employee.id, request.params.threadId, parsed.data.content));
  } catch (error) {
    if (!handleChatRouteError(error, response)) {
      throw error;
    }
  }
});

router.post("/employee/chat/pending-actions/:actionId/confirm", async (request, response) => {
  const employee = response.locals.employee as EmployeeRecord;
  const result = await confirmEmployeePendingAction(employee.id, request.params.actionId);

  if (!result) {
    response.status(404).json({
      error: "Pending action not found."
    });
    return;
  }

  response.json(result);
});

router.post("/employee/chat/pending-actions/:actionId/cancel", async (request, response) => {
  const employee = response.locals.employee as EmployeeRecord;
  const result = await cancelEmployeePendingAction(employee.id, request.params.actionId);

  if (!result) {
    response.status(404).json({
      error: "Pending action not found."
    });
    return;
  }

  response.json(result);
});

router.get("/employee/notifications", async (_request, response) => {
  const employee = response.locals.employee as EmployeeRecord;
  response.json(await listEmployeeNotifications(employee.id));
});

router.post("/employee/notifications/:notificationId/dismiss", async (request, response) => {
  const employee = response.locals.employee as EmployeeRecord;
  const notification = await dismissEmployeeNotification(employee.id, request.params.notificationId);

  if (!notification) {
    response.status(404).json({
      error: "Notification not found."
    });
    return;
  }

  response.json({
    notification
  });
});

export { router as employeeChatRouter };
