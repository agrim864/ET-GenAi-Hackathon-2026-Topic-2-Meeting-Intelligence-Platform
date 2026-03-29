import { type Response, Router } from "express";
import { z } from "zod";

import { requireAdmin } from "../middleware/adminAuth.js";
import {
  cancelAdminPendingAction,
  confirmAdminPendingAction,
  createAdminChatThread,
  getAdminChatThread,
  listAdminChatThreads,
  postAdminChatMessage
} from "../services/chatbot.js";
import { dismissAdminNotification, listAdminNotifications } from "../services/notifications.js";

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

router.use(requireAdmin);

router.get("/admin/chat/threads", async (_request, response) => {
  response.json(await listAdminChatThreads());
});

router.post("/admin/chat/threads", async (request, response) => {
  const parsed = createThreadSchema.safeParse(request.body ?? {});

  if (!parsed.success) {
    response.status(400).json({
      error: parsed.error.flatten()
    });
    return;
  }

  response.status(201).json(await createAdminChatThread(parsed.data.title));
});

router.get("/admin/chat/threads/:threadId", async (request, response) => {
  try {
    response.json(await getAdminChatThread(request.params.threadId));
  } catch (error) {
    if (!handleChatRouteError(error, response)) {
      throw error;
    }
  }
});

router.post("/admin/chat/threads/:threadId/messages", async (request, response) => {
  const parsed = postMessageSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: parsed.error.flatten()
    });
    return;
  }

  try {
    response.json(await postAdminChatMessage(request.params.threadId, parsed.data.content));
  } catch (error) {
    if (!handleChatRouteError(error, response)) {
      throw error;
    }
  }
});

router.post("/admin/chat/pending-actions/:actionId/confirm", async (request, response) => {
  const result = await confirmAdminPendingAction(request.params.actionId);

  if (!result) {
    response.status(404).json({
      error: "Pending action not found."
    });
    return;
  }

  response.json(result);
});

router.post("/admin/chat/pending-actions/:actionId/cancel", async (request, response) => {
  const result = await cancelAdminPendingAction(request.params.actionId);

  if (!result) {
    response.status(404).json({
      error: "Pending action not found."
    });
    return;
  }

  response.json(result);
});

router.get("/admin/notifications", async (_request, response) => {
  response.json(await listAdminNotifications());
});

router.post("/admin/notifications/:notificationId/dismiss", async (request, response) => {
  const notification = await dismissAdminNotification(request.params.notificationId);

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

export { router as adminChatRouter };
