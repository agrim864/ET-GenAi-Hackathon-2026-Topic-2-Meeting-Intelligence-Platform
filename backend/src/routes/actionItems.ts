import { Router } from "express";
import { z } from "zod";

import { mapMeetingActionItem } from "../db/index.js";
import { requireAdmin } from "../middleware/adminAuth.js";
import {
  acceptActionItemReview,
  getGlobalActionGraphPayload,
  getGlobalActionItemsPayload,
  updateActionItemReview
} from "../services/meetingInsights.js";

const router = Router();

const reportToPersonSchema = z.object({
  employeeId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1),
  kind: z.enum(["explicit", "manager_fallback", "speaker_fallback", "manual"])
});

const actionItemPatchSchema = z.object({
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  doerEmployeeId: z.string().uuid().nullable(),
  doerName: z.string().trim().nullable(),
  reportTo: z.array(reportToPersonSchema),
  deadlineText: z.string().trim().nullable(),
  deadlineAt: z
    .string()
    .datetime()
    .nullable()
    .transform((value) => (value ? new Date(value) : null)),
  howTo: z.array(z.string().trim()),
  howNotTo: z.array(z.string().trim()),
  reviewNote: z.string().trim().nullable().optional()
});

router.use(requireAdmin);

router.get("/action-items", async (_request, response) => {
  const payload = await getGlobalActionItemsPayload();
  response.json(payload);
});

router.get("/action-items/graph", async (_request, response) => {
  const payload = await getGlobalActionGraphPayload();
  response.json(payload);
});

router.post("/action-items/:actionItemId/accept", async (request, response) => {
  const actionItem = await acceptActionItemReview(request.params.actionItemId);

  if (!actionItem) {
    response.status(404).json({
      error: "Action item not found."
    });
    return;
  }

  response.json({
    actionItem: mapMeetingActionItem(actionItem),
    message: "Action item review accepted."
  });
});

router.patch("/action-items/:actionItemId", async (request, response) => {
  const parsed = actionItemPatchSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: parsed.error.flatten()
    });
    return;
  }

  const actionItem = await updateActionItemReview(request.params.actionItemId, {
    ...parsed.data,
    reportTo: parsed.data.reportTo.map((person) => ({
      ...person,
      employeeId: person.employeeId ?? null
    })),
    reviewNote: parsed.data.reviewNote ?? null
  });

  if (!actionItem) {
    response.status(404).json({
      error: "Action item not found."
    });
    return;
  }

  response.json({
    actionItem: mapMeetingActionItem(actionItem),
    message: "Action item updated."
  });
});

export { router as actionItemsRouter };
