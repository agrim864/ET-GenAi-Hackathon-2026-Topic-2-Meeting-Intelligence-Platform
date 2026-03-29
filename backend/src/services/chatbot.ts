import { randomUUID } from "node:crypto";

import { config } from "../config.js";
import {
  mapActionItemProject,
  mapChatMessage,
  mapChatPendingAction,
  mapChatThread,
  mapEmployee,
  mapMeeting,
  mapMeetingActionItem,
  pool,
  type ActionItemProjectRecord,
  type ChatMessageRecord,
  type ChatPendingActionRecord,
  type ChatThreadRecord,
  type EmployeeRecord,
  type MeetingActionItemRecord,
  type MeetingRecord,
  type MeetingSummaryRecord,
  type MeetingSpeakerIdentityRecord,
  type MeetingUtteranceRecord
} from "../db/index.js";
import {
  setManyActionItemsCompletionStatus,
  updateActionItemReview
} from "./meetingInsights.js";
import type { CompletionNotificationContext } from "./notifications.js";

type ChatScope = "admin" | "employee";

type CompletionVerificationState = {
  kind: "completion_verification";
  actionItemId: string;
  targetStatus: "completed" | "incomplete";
  questionCount: number;
};

type ChatThreadState = {
  completionVerification?: CompletionVerificationState | null;
};

type AccessibleContext = {
  employees: EmployeeRecord[];
  actionItems: MeetingActionItemRecord[];
  projects: ActionItemProjectRecord[];
  meetings: MeetingRecord[];
  summaries: MeetingSummaryRecord[];
  speakerIdentities: MeetingSpeakerIdentityRecord[];
  utterances: MeetingUtteranceRecord[];
};

type ContextReferences = {
  employeeIds: string[];
  actionItemIds: string[];
  projectIds: string[];
  meetingIds: string[];
  proofRefs: Array<{
    meetingId: string;
    utteranceIndex: number;
  }>;
};

type PreviewActionDraft = {
  actionType:
    | "mark_action_item_complete"
    | "mark_action_item_incomplete"
    | "edit_action_item"
    | "mark_project_complete"
    | "mark_project_incomplete";
  actionItemIds: string[];
  projectId: string | null;
  summary: string;
  confirmationPrompt: string;
  updates: {
    title: string | null;
    description: string | null;
    doerEmployeeId: string | null;
    doerName: string | null;
    reportToEmployeeIds: string[];
    reportToNames: string[];
    deadlineText: string | null;
    howTo: string[];
    howNotTo: string[];
  } | null;
};

type ChatPlanPayload = {
  mode: "answer" | "preview_action" | "ask_completion_questions";
  assistantMessage: string;
  references: ContextReferences;
  completionQuestionSet: {
    actionItemId: string;
    targetStatus: "completed" | "incomplete";
    questions: string[];
  } | null;
  previewAction: PreviewActionDraft | null;
};

type CompletionEvaluationPayload = {
  mode: "ask_more" | "ready_for_preview" | "not_ready";
  assistantMessage: string;
  references: ContextReferences;
  nextQuestions: string[];
  previewAction: PreviewActionDraft | null;
};

type ChatMessageMeta = {
  references: {
    employees: ReturnType<typeof mapEmployee>[];
    actionItems: ReturnType<typeof mapMeetingActionItem>[];
    projects: ReturnType<typeof mapActionItemProject>[];
    meetings: ReturnType<typeof mapMeeting>[];
    proofs: Array<{
      meetingId: string;
      meetingTitle: string;
      utteranceIndex: number;
      excerpt: string;
      speakerName: string | null;
    }>;
  };
  pendingActionId?: string | null;
  mode?: string;
};

type ChatThreadListRow = ChatThreadRecord & {
  last_message_content: string | null;
  last_message_role: ChatMessageRecord["role"] | null;
  pending_count: number | string | null;
};

const contextReferencesSchema = {
  type: "OBJECT",
  properties: {
    employeeIds: { type: "ARRAY", items: { type: "STRING" } },
    actionItemIds: { type: "ARRAY", items: { type: "STRING" } },
    projectIds: { type: "ARRAY", items: { type: "STRING" } },
    meetingIds: { type: "ARRAY", items: { type: "STRING" } },
    proofRefs: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          meetingId: { type: "STRING" },
          utteranceIndex: { type: "INTEGER" }
        },
        required: ["meetingId", "utteranceIndex"]
      }
    }
  },
  required: ["employeeIds", "actionItemIds", "projectIds", "meetingIds", "proofRefs"]
} as const;

const previewActionSchema = {
  type: "OBJECT",
  nullable: true,
  properties: {
    actionType: {
      type: "STRING",
      enum: [
        "mark_action_item_complete",
        "mark_action_item_incomplete",
        "edit_action_item",
        "mark_project_complete",
        "mark_project_incomplete"
      ]
    },
    actionItemIds: { type: "ARRAY", items: { type: "STRING" } },
    projectId: { type: "STRING", nullable: true },
    summary: { type: "STRING" },
    confirmationPrompt: { type: "STRING" },
    updates: {
      type: "OBJECT",
      nullable: true,
      properties: {
        title: { type: "STRING", nullable: true },
        description: { type: "STRING", nullable: true },
        doerEmployeeId: { type: "STRING", nullable: true },
        doerName: { type: "STRING", nullable: true },
        reportToEmployeeIds: { type: "ARRAY", items: { type: "STRING" } },
        reportToNames: { type: "ARRAY", items: { type: "STRING" } },
        deadlineText: { type: "STRING", nullable: true },
        howTo: { type: "ARRAY", items: { type: "STRING" } },
        howNotTo: { type: "ARRAY", items: { type: "STRING" } }
      },
      required: [
        "title",
        "description",
        "doerEmployeeId",
        "doerName",
        "reportToEmployeeIds",
        "reportToNames",
        "deadlineText",
        "howTo",
        "howNotTo"
      ]
    }
  },
  required: ["actionType", "actionItemIds", "projectId", "summary", "confirmationPrompt", "updates"]
} as const;

const chatPlanSchema = {
  type: "OBJECT",
  properties: {
    mode: { type: "STRING", enum: ["answer", "preview_action", "ask_completion_questions"] },
    assistantMessage: { type: "STRING" },
    references: contextReferencesSchema,
    completionQuestionSet: {
      type: "OBJECT",
      nullable: true,
      properties: {
        actionItemId: { type: "STRING" },
        targetStatus: { type: "STRING", enum: ["completed", "incomplete"] },
        questions: { type: "ARRAY", items: { type: "STRING" } }
      },
      required: ["actionItemId", "targetStatus", "questions"]
    },
    previewAction: previewActionSchema
  },
  required: ["mode", "assistantMessage", "references", "completionQuestionSet", "previewAction"]
} as const;

const completionEvaluationSchema = {
  type: "OBJECT",
  properties: {
    mode: { type: "STRING", enum: ["ask_more", "ready_for_preview", "not_ready"] },
    assistantMessage: { type: "STRING" },
    references: contextReferencesSchema,
    nextQuestions: { type: "ARRAY", items: { type: "STRING" } },
    previewAction: previewActionSchema
  },
  required: ["mode", "assistantMessage", "references", "nextQuestions", "previewAction"]
} as const;

export async function listAdminChatThreads() {
  const threads = await loadThreads("admin", null);
  return { threads };
}

export async function createAdminChatThread(title?: string) {
  const thread = await insertThread("admin", null, title);
  return buildThreadPayload(thread);
}

export async function getAdminChatThread(threadId: string) {
  const thread = await assertThreadAccess(threadId, "admin", null);
  return buildThreadPayload(thread);
}

export async function postAdminChatMessage(threadId: string, content: string) {
  const thread = await assertThreadAccess(threadId, "admin", null);
  return processThreadMessage(thread, "admin", null, content);
}

export async function confirmAdminPendingAction(actionId: string) {
  return confirmPendingAction("admin", null, actionId);
}

export async function cancelAdminPendingAction(actionId: string) {
  return cancelPendingAction("admin", null, actionId);
}

export async function listEmployeeChatThreads(employeeId: string) {
  const threads = await loadThreads("employee", employeeId);
  return { threads };
}

export async function createEmployeeChatThread(employeeId: string, title?: string) {
  const thread = await insertThread("employee", employeeId, title);
  return buildThreadPayload(thread);
}

export async function getEmployeeChatThread(employeeId: string, threadId: string) {
  const thread = await assertThreadAccess(threadId, "employee", employeeId);
  return buildThreadPayload(thread);
}

export async function postEmployeeChatMessage(employeeId: string, threadId: string, content: string) {
  const thread = await assertThreadAccess(threadId, "employee", employeeId);
  return processThreadMessage(thread, "employee", employeeId, content);
}

export async function confirmEmployeePendingAction(employeeId: string, actionId: string) {
  return confirmPendingAction("employee", employeeId, actionId);
}

export async function cancelEmployeePendingAction(employeeId: string, actionId: string) {
  return cancelPendingAction("employee", employeeId, actionId);
}

async function processThreadMessage(
  thread: ChatThreadRecord,
  scope: ChatScope,
  ownerEmployeeId: string | null,
  content: string
) {
  const trimmedContent = content.trim();

  if (!trimmedContent) {
    throw new Error("Message content is required.");
  }

  await insertMessage(thread.id, "user", trimmedContent, {});
  const recentMessages = await loadThreadMessages(thread.id, 8);
  const threadState = normalizeThreadState(thread.state_json);
  const context = await loadAccessibleContext(scope, ownerEmployeeId);

  let assistantMessage = "";
  let assistantMeta: ChatMessageMeta = emptyChatMessageMeta();
  let nextState: ChatThreadState = {};
  let pendingActionRecord: ChatPendingActionRecord | null = null;

  if (scope === "employee" && threadState.completionVerification) {
    const evaluation = await evaluateCompletionFollowUp(
      threadState.completionVerification,
      trimmedContent,
      context,
      recentMessages
    );

    assistantMessage = evaluation.assistantMessage;
    assistantMeta = buildChatMessageMeta(evaluation.references, context);
    nextState = evaluation.mode === "ask_more" ? threadState : {};

    if (evaluation.mode === "ready_for_preview" && evaluation.previewAction) {
      pendingActionRecord = await insertPendingAction(
        thread.id,
        scope,
        ownerEmployeeId,
        evaluation.previewAction,
        context
      );
      assistantMeta.pendingActionId = pendingActionRecord.id;
    }
  } else {
    const plan = await planChatResponse(scope, trimmedContent, context, recentMessages);

    assistantMessage = plan.assistantMessage;
    assistantMeta = buildChatMessageMeta(plan.references, context);

    if (
      scope === "employee" &&
      plan.mode === "ask_completion_questions" &&
      plan.completionQuestionSet
    ) {
      nextState = {
        completionVerification: {
          kind: "completion_verification",
          actionItemId: plan.completionQuestionSet.actionItemId,
          targetStatus: plan.completionQuestionSet.targetStatus,
          questionCount: plan.completionQuestionSet.questions.length
        }
      };
    } else if (plan.mode === "preview_action" && plan.previewAction) {
      pendingActionRecord = await insertPendingAction(thread.id, scope, ownerEmployeeId, plan.previewAction, context);
      assistantMeta.pendingActionId = pendingActionRecord.id;
    }
  }

  assistantMeta.mode = nextState.completionVerification ? "verification" : pendingActionRecord ? "preview" : "answer";
  await insertMessage(thread.id, "assistant", assistantMessage, assistantMeta);

  const updatedTitle = shouldAutotitleThread(thread.title)
    ? buildThreadTitle(trimmedContent)
    : thread.title;

  await updateThreadState(thread.id, nextState, updatedTitle);
  const updatedThread = await assertThreadAccess(thread.id, scope, ownerEmployeeId);

  return {
    ...(await buildThreadPayload(updatedThread)),
    pendingAction: pendingActionRecord ? mapChatPendingAction(pendingActionRecord) : null
  };
}

async function confirmPendingAction(scope: ChatScope, ownerEmployeeId: string | null, actionId: string) {
  const pendingAction = await loadPendingAction(actionId);

  if (!pendingAction || pendingAction.status !== "pending") {
    return null;
  }

  const thread = await assertThreadAccess(pendingAction.thread_id, scope, ownerEmployeeId);
  if (pendingAction.scope !== scope || pendingAction.owner_employee_id !== ownerEmployeeId) {
    throw new Error("Pending action is not available for this session.");
  }

  const payload = normalizeJsonObject(pendingAction.payload_json);
  const preview = normalizeJsonObject(pendingAction.preview_json);
  const threadMessages = await loadThreadMessages(thread.id);
  const completionContext: CompletionNotificationContext = {
    source: scope === "employee" ? "chatbot_review" : "manual_update",
    actorEmployeeId: ownerEmployeeId,
    chatThreadId: thread.id,
    reviewMessages:
      scope === "employee"
        ? threadMessages.slice(-8).map((message) => ({
            id: message.id,
            role: message.role,
            content: truncate(message.content, 320),
            createdAt: new Date(message.created_at).toISOString()
          }))
        : []
  };

  if (pendingAction.action_type === "edit_action_item") {
    const reportTo = Array.isArray(payload.reportTo)
      ? payload.reportTo
          .filter(
            (
              item
            ): item is {
              employeeId: string | null;
              name: string;
              kind: "explicit" | "manager_fallback" | "speaker_fallback" | "manual";
            } =>
              Boolean(
                item &&
                  typeof item === "object" &&
                  "name" in item &&
                  typeof (item as Record<string, unknown>).name === "string"
              )
          )
          .map((item) => ({
            employeeId: item.employeeId ?? null,
            name: item.name,
            kind: item.kind ?? "manual"
          }))
      : [];

    await updateActionItemReview(String(payload.actionItemId), {
      title: String(payload.title ?? ""),
      description: String(payload.description ?? ""),
      doerEmployeeId: typeof payload.doerEmployeeId === "string" && payload.doerEmployeeId ? payload.doerEmployeeId : null,
      doerName: typeof payload.doerName === "string" && payload.doerName ? payload.doerName : null,
      reportTo,
      deadlineText: typeof payload.deadlineText === "string" && payload.deadlineText ? payload.deadlineText : null,
      deadlineAt: typeof payload.deadlineAt === "string" && payload.deadlineAt ? new Date(payload.deadlineAt) : null,
      howTo: normalizeStringArray(payload.howTo),
      howNotTo: normalizeStringArray(payload.howNotTo),
      reviewNote: "Applied from chatbot preview."
    });
  } else if (
    pendingAction.action_type === "mark_action_item_complete" ||
    pendingAction.action_type === "mark_action_item_incomplete"
  ) {
    await setManyActionItemsCompletionStatus(
      normalizeStringArray(payload.actionItemIds),
      pendingAction.action_type === "mark_action_item_complete" ? "completed" : "incomplete",
      completionContext
    );
  } else if (
    pendingAction.action_type === "mark_project_complete" ||
    pendingAction.action_type === "mark_project_incomplete"
  ) {
    await setManyActionItemsCompletionStatus(
      normalizeStringArray(payload.actionItemIds),
      pendingAction.action_type === "mark_project_complete" ? "completed" : "incomplete",
      completionContext
    );
  }

  await pool.query(
    `
      UPDATE chat_pending_actions
      SET
        status = 'applied',
        updated_at = NOW()
      WHERE id = $1
    `,
    [actionId]
  );

  await insertMessage(thread.id, "tool_result", `Applied: ${pendingAction.summary}`, {
    references: preview.references ?? emptyChatMessageMeta().references,
    mode: "applied"
  });
  await insertMessage(
    thread.id,
    "assistant",
    `Done. ${pendingAction.summary}`,
    {
      references: preview.references ?? emptyChatMessageMeta().references,
      mode: "applied"
    }
  );
  await updateThreadState(thread.id, {}, undefined);

  return {
    ...(await buildThreadPayload(await assertThreadAccess(thread.id, scope, ownerEmployeeId))),
    appliedActionId: actionId
  };
}

async function cancelPendingAction(scope: ChatScope, ownerEmployeeId: string | null, actionId: string) {
  const pendingAction = await loadPendingAction(actionId);

  if (!pendingAction || pendingAction.status !== "pending") {
    return null;
  }

  const thread = await assertThreadAccess(pendingAction.thread_id, scope, ownerEmployeeId);
  if (pendingAction.scope !== scope || pendingAction.owner_employee_id !== ownerEmployeeId) {
    throw new Error("Pending action is not available for this session.");
  }

  await pool.query(
    `
      UPDATE chat_pending_actions
      SET
        status = 'cancelled',
        updated_at = NOW()
      WHERE id = $1
    `,
    [actionId]
  );

  await insertMessage(thread.id, "assistant", `Cancelled. I did not apply: ${pendingAction.summary}`, {
    references: emptyChatMessageMeta().references,
    mode: "cancelled"
  });
  await updateThreadState(thread.id, {}, undefined);

  return {
    ...(await buildThreadPayload(await assertThreadAccess(thread.id, scope, ownerEmployeeId))),
    cancelledActionId: actionId
  };
}

async function buildThreadPayload(thread: ChatThreadRecord) {
  const [messages, pendingActions] = await Promise.all([
    loadThreadMessages(thread.id),
    loadPendingActionsForThread(thread.id)
  ]);

  return {
    thread: mapChatThread(thread),
    messages: messages.map(mapChatMessage),
    pendingActions: pendingActions.map(mapChatPendingAction)
  };
}

async function insertThread(scope: ChatScope, ownerEmployeeId: string | null, title?: string) {
  const result = await pool.query<ChatThreadRecord>(
    `
      INSERT INTO chat_threads (
        id,
        scope,
        owner_employee_id,
        title,
        state_json,
        last_message_at,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, $4, '{}'::jsonb, NOW(), NOW(), NOW())
      RETURNING *
    `,
    [randomUUID(), scope, ownerEmployeeId, title?.trim() || "New conversation"]
  );

  return result.rows[0];
}

async function insertMessage(threadId: string, role: ChatMessageRecord["role"], content: string, meta: Record<string, unknown>) {
  await pool.query(
    `
      INSERT INTO chat_messages (
        id,
        thread_id,
        role,
        content,
        meta_json,
        created_at
      )
      VALUES ($1, $2, $3, $4, $5::jsonb, NOW())
    `,
    [randomUUID(), threadId, role, content, JSON.stringify(meta)]
  );

  await pool.query(
    `
      UPDATE chat_threads
      SET
        last_message_at = NOW(),
        updated_at = NOW()
      WHERE id = $1
    `,
    [threadId]
  );
}

async function insertPendingAction(
  threadId: string,
  scope: ChatScope,
  ownerEmployeeId: string | null,
  previewAction: PreviewActionDraft,
  context: AccessibleContext
) {
  await pool.query(
    `
      UPDATE chat_pending_actions
      SET
        status = 'cancelled',
        updated_at = NOW()
      WHERE thread_id = $1
        AND status = 'pending'
    `,
    [threadId]
  );

  const previewMeta = buildPendingActionPreview(previewAction, context);
  const payload = buildPendingActionPayload(previewAction, context);

  const result = await pool.query<ChatPendingActionRecord>(
    `
      INSERT INTO chat_pending_actions (
        id,
        thread_id,
        scope,
        owner_employee_id,
        action_type,
        status,
        summary,
        payload_json,
        preview_json,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7::jsonb, $8::jsonb, NOW(), NOW())
      RETURNING *
    `,
    [
      randomUUID(),
      threadId,
      scope,
      ownerEmployeeId,
      previewAction.actionType,
      previewAction.summary,
      JSON.stringify(payload),
      JSON.stringify(previewMeta)
    ]
  );

  return result.rows[0];
}

function buildPendingActionPayload(previewAction: PreviewActionDraft, context: AccessibleContext) {
  if (previewAction.actionType === "edit_action_item") {
    const actionItem = context.actionItems.find((item) => item.id === previewAction.actionItemIds[0]);
    const mappedActionItem = actionItem ? mapMeetingActionItem(actionItem) : null;

    if (!mappedActionItem || !previewAction.updates) {
      return {};
    }

    const reportTo = buildReportToFromDraft(previewAction.updates, context.employees, mappedActionItem.reportTo);

    return {
      actionItemId: mappedActionItem.id,
      title: previewAction.updates.title ?? mappedActionItem.title,
      description: previewAction.updates.description ?? mappedActionItem.description,
      doerEmployeeId: previewAction.updates.doerEmployeeId ?? mappedActionItem.doerEmployeeId,
      doerName:
        previewAction.updates.doerEmployeeId
          ? null
          : previewAction.updates.doerName ?? mappedActionItem.doerName,
      reportTo,
      deadlineText: previewAction.updates.deadlineText ?? mappedActionItem.deadlineText,
      deadlineAt: mappedActionItem.deadlineAt,
      howTo: previewAction.updates.howTo.length > 0 ? previewAction.updates.howTo : mappedActionItem.howTo,
      howNotTo:
        previewAction.updates.howNotTo.length > 0 ? previewAction.updates.howNotTo : mappedActionItem.howNotTo
    };
  }

  if (previewAction.projectId) {
    return {
      projectId: previewAction.projectId,
      actionItemIds: previewAction.actionItemIds
    };
  }

  return {
    actionItemIds: previewAction.actionItemIds
  };
}

function buildPendingActionPreview(previewAction: PreviewActionDraft, context: AccessibleContext) {
  const references = buildChatMessageMeta(
    {
      employeeIds: previewAction.updates?.doerEmployeeId ? [previewAction.updates.doerEmployeeId] : [],
      actionItemIds: previewAction.actionItemIds,
      projectIds: previewAction.projectId ? [previewAction.projectId] : [],
      meetingIds: [],
      proofRefs: []
    },
    context
  );

  return {
    actionType: previewAction.actionType,
    summary: previewAction.summary,
    confirmationPrompt: previewAction.confirmationPrompt,
    references: references.references
  };
}

function buildReportToFromDraft(
  updates: NonNullable<PreviewActionDraft["updates"]>,
  employees: EmployeeRecord[],
  fallback: ReturnType<typeof mapMeetingActionItem>["reportTo"]
) {
  const directPeople = updates.reportToEmployeeIds
    .map((employeeId) => employees.find((employee) => employee.id === employeeId))
    .filter((employee): employee is EmployeeRecord => Boolean(employee))
    .map((employee) => ({
      employeeId: employee.id,
      name: employee.name,
      kind: "manual" as const
    }));

  const manualNames = updates.reportToNames
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => ({
      employeeId: null,
      name,
      kind: "manual" as const
    }));

  const combined = [...directPeople, ...manualNames];
  return combined.length > 0 ? dedupeReportTo(combined) : fallback;
}

async function updateThreadState(threadId: string, state: ChatThreadState, title?: string) {
  await pool.query(
    `
      UPDATE chat_threads
      SET
        state_json = $2::jsonb,
        title = COALESCE($3, title),
        updated_at = NOW()
      WHERE id = $1
    `,
    [threadId, JSON.stringify(state), title ?? null]
  );
}

async function loadThreads(scope: ChatScope, ownerEmployeeId: string | null) {
  const result = await pool.query<ChatThreadListRow>(
    `
      SELECT
        thread.*,
        latest_message.content AS last_message_content,
        latest_message.role AS last_message_role,
        COALESCE(pending_counts.pending_count, 0) AS pending_count
      FROM chat_threads AS thread
      LEFT JOIN LATERAL (
        SELECT content, role
        FROM chat_messages
        WHERE thread_id = thread.id
        ORDER BY created_at DESC
        LIMIT 1
      ) AS latest_message ON TRUE
      LEFT JOIN (
        SELECT thread_id, COUNT(*)::int AS pending_count
        FROM chat_pending_actions
        WHERE status = 'pending'
        GROUP BY thread_id
      ) AS pending_counts ON pending_counts.thread_id = thread.id
      WHERE thread.scope = $1
        AND thread.owner_employee_id IS NOT DISTINCT FROM $2
      ORDER BY thread.last_message_at DESC, thread.created_at DESC
    `,
    [scope, ownerEmployeeId]
  );

  return result.rows.map((row) => ({
    ...mapChatThread(row),
    lastMessagePreview: row.last_message_content ? truncate(row.last_message_content, 120) : "",
    lastMessageRole: row.last_message_role,
    pendingActionCount: Number(row.pending_count ?? 0)
  }));
}

async function assertThreadAccess(threadId: string, scope: ChatScope, ownerEmployeeId: string | null) {
  const result = await pool.query<ChatThreadRecord>(
    `
      SELECT *
      FROM chat_threads
      WHERE id = $1
        AND scope = $2
        AND owner_employee_id IS NOT DISTINCT FROM $3
      LIMIT 1
    `,
    [threadId, scope, ownerEmployeeId]
  );

  const thread = result.rows[0] ?? null;
  if (!thread) {
    throw new Error("Chat thread not found.");
  }

  return thread;
}

async function loadThreadMessages(threadId: string, limit?: number) {
  const result = await pool.query<ChatMessageRecord>(
    `
      SELECT *
      FROM chat_messages
      WHERE thread_id = $1
      ORDER BY created_at ASC
      ${limit ? `LIMIT ${Math.max(1, limit)}` : ""}
    `,
    [threadId]
  );

  return result.rows;
}

async function loadPendingActionsForThread(threadId: string) {
  const result = await pool.query<ChatPendingActionRecord>(
    `
      SELECT *
      FROM chat_pending_actions
      WHERE thread_id = $1
      ORDER BY created_at DESC
    `,
    [threadId]
  );

  return result.rows;
}

async function loadPendingAction(actionId: string) {
  const result = await pool.query<ChatPendingActionRecord>(
    `
      SELECT *
      FROM chat_pending_actions
      WHERE id = $1
      LIMIT 1
    `,
    [actionId]
  );

  return result.rows[0] ?? null;
}

async function loadAccessibleContext(scope: ChatScope, ownerEmployeeId: string | null): Promise<AccessibleContext> {
  const [employees, actionItems, projects, meetings, summaries, speakerIdentities, utterances] = await Promise.all([
    loadEmployees(),
    loadAllActionItems(),
    loadAllProjects(),
    loadMeetings(),
    loadMeetingSummaries(),
    loadSpeakerIdentities(),
    loadUtterances()
  ]);

  if (scope === "admin") {
    return {
      employees,
      actionItems,
      projects,
      meetings,
      summaries,
      speakerIdentities,
      utterances
    };
  }

  const allowedEmployeeIds = new Set<string>();
  if (ownerEmployeeId) {
    allowedEmployeeIds.add(ownerEmployeeId);
    const subordinates = buildSubordinateEmployees(employees, ownerEmployeeId);
    subordinates.forEach((employee) => allowedEmployeeIds.add(employee.id));
  }

  const filteredActionItems = actionItems.filter((item) => {
    const sourceIdentity = normalizeJsonObject(item.source_identity_json);
    const sourceEmployeeId =
      typeof sourceIdentity.employeeId === "string" ? sourceIdentity.employeeId : null;

    return Boolean(
      (item.doer_employee_id && allowedEmployeeIds.has(item.doer_employee_id)) ||
        (sourceEmployeeId && ownerEmployeeId && sourceEmployeeId === ownerEmployeeId)
    );
  });
  const allowedActionItemIds = new Set(filteredActionItems.map((item) => item.id));
  const filteredProjects = projects.filter((project) =>
    normalizeTimeline(project.timeline_json).some((entry) => allowedActionItemIds.has(entry.actionItemId))
  );
  const allowedMeetingIds = new Set([
    ...filteredActionItems.map((item) => item.meeting_id),
    ...filteredProjects.flatMap((project) => normalizeTimeline(project.timeline_json).map((entry) => entry.meetingId))
  ]);

  return {
    employees: employees.filter((employee) => allowedEmployeeIds.has(employee.id)),
    actionItems: filteredActionItems,
    projects: filteredProjects,
    meetings: meetings.filter((meeting) => allowedMeetingIds.has(meeting.id)),
    summaries: summaries.filter((summary) => allowedMeetingIds.has(summary.meeting_id)),
    speakerIdentities: speakerIdentities.filter((identity) => allowedMeetingIds.has(identity.meeting_id)),
    utterances: utterances.filter((utterance) => allowedMeetingIds.has(utterance.meeting_id))
  };
}

async function planChatResponse(
  scope: ChatScope,
  userMessage: string,
  context: AccessibleContext,
  recentMessages: ChatMessageRecord[]
) {
  const prompt = buildChatPlanPrompt(scope, userMessage, context, recentMessages);
  return callLlmJson<ChatPlanPayload>(prompt, chatPlanSchema);
}

async function evaluateCompletionFollowUp(
  verificationState: CompletionVerificationState,
  userMessage: string,
  context: AccessibleContext,
  recentMessages: ChatMessageRecord[]
) {
  const actionItem = context.actionItems.find((item) => item.id === verificationState.actionItemId);

  if (!actionItem) {
    return {
      mode: "not_ready",
      assistantMessage: "I can’t find that action item anymore. Please ask again and point me to the item you want to update.",
      references: {
        employeeIds: [],
        actionItemIds: [],
        projectIds: [],
        meetingIds: [],
        proofRefs: []
      },
      nextQuestions: [],
      previewAction: null
    } satisfies CompletionEvaluationPayload;
  }

  const prompt = buildCompletionEvaluationPrompt(verificationState, userMessage, actionItem, context, recentMessages);
  return callLlmJson<CompletionEvaluationPayload>(prompt, completionEvaluationSchema);
}

function buildChatPlanPrompt(
  scope: ChatScope,
  userMessage: string,
  context: AccessibleContext,
  recentMessages: ChatMessageRecord[]
) {
  const referencedEmployees = rankEmployees(userMessage, context.employees).slice(0, 8);
  const referencedActionItems = rankActionItems(userMessage, context.actionItems, context.employees).slice(0, 8);
  const referencedProjects = rankProjects(userMessage, context.projects, context.actionItems).slice(0, 5);
  const relatedMeetingIds = uniqueStrings([
    ...referencedActionItems.map((item) => item.meeting_id),
    ...referencedProjects.flatMap((project) => normalizeTimeline(project.timeline_json).map((entry) => entry.meetingId))
  ]);
  const referencedMeetings = context.meetings.filter((meeting) => relatedMeetingIds.includes(meeting.id)).slice(0, 5);
  const referencedSummaries = context.summaries.filter((summary) => relatedMeetingIds.includes(summary.meeting_id));
  const proofRefs = referencedActionItems
    .flatMap((item) =>
      normalizeProof(item.proof_json)
        .slice(0, 2)
        .map((proof) => ({ meetingId: item.meeting_id, utteranceIndex: proof.utteranceIndex }))
    )
    .slice(0, 10);

  return [
    `You are the ${scope === "admin" ? "admin" : "employee"} chatbot for an internal meeting intelligence workspace.`,
    "Use only the supplied context. If the answer is not supported by the data, say so plainly.",
    scope === "admin"
      ? "You may answer questions about any meeting, employee, project, or action item."
      : "You may answer only about the employee's own work and the work of their direct and indirect subordinates.",
    "Rules:",
    "- Do not fabricate data or claim an action item/project exists if it is not in context.",
    "- If the user asks for a mutation, do not apply it directly. Create a preview action instead.",
    "- For employee completion claims about an action item being done, ask verification questions first instead of previewing immediately.",
    "- Create a preview action only if one target is clear enough. Otherwise ask the user to identify the specific item or project.",
    "- Project completion is derived from linked action items. If the user wants a project marked done or undone, preview the linked action-item updates.",
    "- For edit_action_item previews, keep fields unchanged unless the user clearly asked to change them.",
    "",
    `Recent thread messages: ${JSON.stringify(recentMessages.map((message) => ({ role: message.role, content: message.content })))}`,
    `User message: ${JSON.stringify(userMessage)}`,
    `Relevant employees: ${JSON.stringify(referencedEmployees.map((employee) => ({
      id: employee.id,
      name: employee.name,
      position: employee.position,
      department: employee.department,
      managerId: employee.manager_id
    })))}`,
    `Relevant action items: ${JSON.stringify(referencedActionItems.map((item) => ({
      id: item.id,
      title: item.title,
      description: item.description,
      meetingId: item.meeting_id,
      doerEmployeeId: item.doer_employee_id,
      doerName: item.doer_name,
      deadlineText: item.deadline_text,
      deadlineAt: item.deadline_at ? new Date(item.deadline_at).toISOString() : null,
      completionStatus: item.completion_status,
      howTo: normalizeStringArray(item.how_to_json),
      howNotTo: normalizeStringArray(item.how_not_to_json),
      reportTo: normalizeReportTo(item.report_to_people_json)
    })))}`,
    `Relevant projects: ${JSON.stringify(referencedProjects.map((project) => ({
      id: project.id,
      title: project.title,
      summary: project.summary,
      doerEmployeeId: project.doer_employee_id,
      doerName: project.doer_name,
      timeline: normalizeTimeline(project.timeline_json).slice(0, 8)
    })))}`,
    `Relevant meetings: ${JSON.stringify(referencedMeetings.map((meeting) => ({
      id: meeting.id,
      title: meeting.title,
      meetingAt: new Date(meeting.meeting_at).toISOString()
    })))}`,
    `Relevant meeting summaries: ${JSON.stringify(referencedSummaries.map((summary) => ({
      meetingId: summary.meeting_id,
      summaryText: summary.summary_text
    })))}`,
    `Relevant proof refs: ${JSON.stringify(proofRefs)}`
  ].join("\n");
}

function buildCompletionEvaluationPrompt(
  verificationState: CompletionVerificationState,
  userMessage: string,
  actionItem: MeetingActionItemRecord,
  context: AccessibleContext,
  recentMessages: ChatMessageRecord[]
) {
  const mappedActionItem = mapMeetingActionItem(actionItem);
  const meeting = context.meetings.find((item) => item.id === actionItem.meeting_id) ?? null;
  const proofs = normalizeProof(actionItem.proof_json).slice(0, 5);

  return [
    "You are evaluating whether an employee has completed an action item correctly.",
    "Rules:",
    "- Base your evaluation on the action item's howTo, howNotTo, proof, and the employee's reply.",
    "- If the employee has not shown enough evidence yet, ask concise follow-up questions.",
    "- Only return ready_for_preview when the reply indicates the item was completed in a way that appears consistent with the action item.",
    "- If the item does not look complete or violates howNotTo guidance, explain what is missing and do not create a preview.",
    "- The preview action must target this exact action item id.",
    "",
    `Recent thread messages: ${JSON.stringify(recentMessages.map((message) => ({ role: message.role, content: message.content })))}`,
    `Current employee reply: ${JSON.stringify(userMessage)}`,
    `Verification state: ${JSON.stringify(verificationState)}`,
    `Action item: ${JSON.stringify({
      id: mappedActionItem.id,
      title: mappedActionItem.title,
      description: mappedActionItem.description,
      doerName: mappedActionItem.doerName,
      deadlineText: mappedActionItem.deadlineText,
      howTo: mappedActionItem.howTo,
      howNotTo: mappedActionItem.howNotTo,
      completionStatus: mappedActionItem.completionStatus
    })}`,
    `Meeting: ${JSON.stringify(meeting ? { id: meeting.id, title: meeting.title } : null)}`,
    `Proof refs: ${JSON.stringify(proofs)}`
  ].join("\n");
}

function buildChatMessageMeta(references: ContextReferences, context: AccessibleContext): ChatMessageMeta {
  const employeeMap = new Map(context.employees.map((employee) => [employee.id, employee] as const));
  const actionItemMap = new Map(context.actionItems.map((item) => [item.id, item] as const));
  const projectMap = new Map(context.projects.map((project) => [project.id, project] as const));
  const meetingMap = new Map(context.meetings.map((meeting) => [meeting.id, meeting] as const));
  const utteranceMap = new Map(
    context.utterances.map((utterance) => [`${utterance.meeting_id}:${utterance.utterance_index}`, utterance] as const)
  );
  const speakerIdentityMap = new Map(
    context.speakerIdentities.map((identity) => [`${identity.meeting_id}:${identity.speaker}`, identity] as const)
  );

  return {
    references: {
      employees: uniqueStrings(references.employeeIds)
        .map((id) => employeeMap.get(id))
        .filter((employee): employee is EmployeeRecord => Boolean(employee))
        .map(mapEmployee),
      actionItems: uniqueStrings(references.actionItemIds)
        .map((id) => actionItemMap.get(id))
        .filter((item): item is MeetingActionItemRecord => Boolean(item))
        .map(mapMeetingActionItem),
      projects: uniqueStrings(references.projectIds)
        .map((id) => projectMap.get(id))
        .filter((project): project is ActionItemProjectRecord => Boolean(project))
        .map(mapActionItemProject),
      meetings: uniqueStrings(references.meetingIds)
        .map((id) => meetingMap.get(id))
        .filter((meeting): meeting is MeetingRecord => Boolean(meeting))
        .map(mapMeeting),
      proofs: references.proofRefs
        .map((proofRef) => {
          const meeting = meetingMap.get(proofRef.meetingId);
          const utterance = utteranceMap.get(`${proofRef.meetingId}:${proofRef.utteranceIndex}`);

          if (!meeting || !utterance || utterance.speaker === null) {
            return null;
          }

          const speakerIdentity = speakerIdentityMap.get(`${proofRef.meetingId}:${utterance.speaker}`);

          return {
            meetingId: meeting.id,
            meetingTitle: meeting.title,
            utteranceIndex: proofRef.utteranceIndex,
            excerpt: truncate(utterance.transcript, 240),
            speakerName: speakerIdentity?.assigned_name ?? null
          };
        })
        .filter((item): item is ChatMessageMeta["references"]["proofs"][number] => Boolean(item))
    }
  };
}

function emptyChatMessageMeta(): ChatMessageMeta {
  return {
    references: {
      employees: [],
      actionItems: [],
      projects: [],
      meetings: [],
      proofs: []
    },
    pendingActionId: null,
    mode: "answer"
  };
}

function rankEmployees(prompt: string, employees: EmployeeRecord[]) {
  const promptText = normalizeText(prompt);
  return [...employees]
    .map((employee) => ({
      employee,
      score:
        topicOverlap(promptText, `${employee.name} ${employee.position} ${employee.department} ${employee.profile_summary ?? ""}`) +
        (promptText.includes(normalizeText(employee.name)) ? 4 : 0)
    }))
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score || left.employee.name.localeCompare(right.employee.name))
    .map((candidate) => candidate.employee);
}

function rankActionItems(prompt: string, actionItems: MeetingActionItemRecord[], employees: EmployeeRecord[]) {
  const employeeById = new Map(employees.map((employee) => [employee.id, employee] as const));
  const promptText = normalizeText(prompt);
  return [...actionItems]
    .map((item) => {
      const doerName = item.doer_employee_id
        ? employeeById.get(item.doer_employee_id)?.name ?? item.doer_name ?? ""
        : item.doer_name ?? "";
      return {
        item,
        score:
          topicOverlap(promptText, `${item.title} ${item.description} ${doerName} ${item.deadline_text ?? ""}`) +
          (promptText.includes(normalizeText(item.title)) ? 3 : 0)
      };
    })
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score || left.item.title.localeCompare(right.item.title))
    .map((candidate) => candidate.item);
}

function rankProjects(prompt: string, projects: ActionItemProjectRecord[], actionItems: MeetingActionItemRecord[]) {
  const actionItemsById = new Map(actionItems.map((item) => [item.id, item] as const));
  const promptText = normalizeText(prompt);
  return [...projects]
    .map((project) => {
      const timelineText = normalizeTimeline(project.timeline_json)
        .map((entry) => actionItemsById.get(entry.actionItemId)?.title ?? entry.title)
        .join(" ");
      return {
        project,
        score:
          topicOverlap(promptText, `${project.title} ${project.summary} ${timelineText}`) +
          (promptText.includes(normalizeText(project.title)) ? 3 : 0)
      };
    })
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score || left.project.title.localeCompare(right.project.title))
    .map((candidate) => candidate.project);
}

function buildThreadTitle(value: string) {
  return truncate(value.trim(), 72) || "New conversation";
}

function shouldAutotitleThread(title: string) {
  const normalized = title.trim().toLowerCase();
  return normalized === "new conversation" || normalized === "new chat";
}

function normalizeThreadState(value: unknown): ChatThreadState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const state = value as Record<string, unknown>;
  const verification = state.completionVerification;
  if (
    verification &&
    typeof verification === "object" &&
    !Array.isArray(verification) &&
    typeof (verification as Record<string, unknown>).actionItemId === "string"
  ) {
    return {
      completionVerification: {
        kind: "completion_verification",
        actionItemId: String((verification as Record<string, unknown>).actionItemId),
        targetStatus:
          (verification as Record<string, unknown>).targetStatus === "incomplete" ? "incomplete" : "completed",
        questionCount: Number((verification as Record<string, unknown>).questionCount ?? 0)
      }
    };
  }

  return {};
}

async function loadEmployees() {
  const result = await pool.query<EmployeeRecord>(
    `
      SELECT *
      FROM employees
      ORDER BY is_seed_admin DESC, name ASC
    `
  );

  return result.rows;
}

async function loadAllActionItems() {
  const result = await pool.query<MeetingActionItemRecord>(
    `
      SELECT *
      FROM meeting_action_items
      ORDER BY updated_at DESC, created_at DESC
    `
  );

  return result.rows;
}

async function loadAllProjects() {
  const result = await pool.query<ActionItemProjectRecord>(
    `
      SELECT *
      FROM action_item_projects
      ORDER BY latest_at DESC NULLS LAST, created_at DESC
    `
  );

  return result.rows;
}

async function loadMeetings() {
  const result = await pool.query<MeetingRecord>(
    `
      SELECT *
      FROM meetings
      ORDER BY meeting_at DESC
    `
  );

  return result.rows;
}

async function loadMeetingSummaries() {
  const result = await pool.query<MeetingSummaryRecord>(
    `
      SELECT *
      FROM meeting_summaries
      ORDER BY updated_at DESC
    `
  );

  return result.rows;
}

async function loadSpeakerIdentities() {
  const result = await pool.query<MeetingSpeakerIdentityRecord>(
    `
      SELECT *
      FROM meeting_speaker_identities
      ORDER BY meeting_id ASC, speaker ASC
    `
  );

  return result.rows;
}

async function loadUtterances() {
  const result = await pool.query<MeetingUtteranceRecord>(
    `
      SELECT *
      FROM meeting_utterances
      ORDER BY meeting_id ASC, utterance_index ASC
    `
  );

  return result.rows;
}

function buildSubordinateEmployees(employees: EmployeeRecord[], managerId: string) {
  const byManager = new Map<string, EmployeeRecord[]>();

  for (const employee of employees) {
    if (!employee.manager_id || employee.is_seed_admin) {
      continue;
    }

    const bucket = byManager.get(employee.manager_id) ?? [];
    bucket.push(employee);
    byManager.set(employee.manager_id, bucket);
  }

  const queue = [...(byManager.get(managerId) ?? [])];
  const seen = new Set<string>();
  const subordinates: EmployeeRecord[] = [];

  while (queue.length > 0) {
    const employee = queue.shift()!;
    if (seen.has(employee.id)) {
      continue;
    }
    seen.add(employee.id);
    subordinates.push(employee);
    queue.push(...(byManager.get(employee.id) ?? []));
  }

  return subordinates;
}

function normalizeTimeline(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter(
    (item): item is {
      actionItemId: string;
      meetingId: string;
      meetingTitle: string;
      meetingAt: string;
      title: string;
      deadlineText: string | null;
      deadlineAt: string | null;
      proof: unknown;
    } =>
      Boolean(
        item &&
          typeof item === "object" &&
          "actionItemId" in item &&
          "meetingId" in item &&
          "title" in item
      )
  );
}

function normalizeProof(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter(
    (item): item is {
      utteranceIndex: number;
      excerpt: string;
      speaker: number;
      speakerName: string | null;
      assignmentType: string;
    } =>
      Boolean(
        item &&
          typeof item === "object" &&
          "utteranceIndex" in item &&
          typeof (item as Record<string, unknown>).utteranceIndex === "number"
      )
  );
}

function normalizeReportTo(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter(
    (
      item
    ): item is {
      employeeId: string | null;
      name: string;
      kind: "explicit" | "manager_fallback" | "speaker_fallback" | "manual";
    } =>
      Boolean(
        item &&
          typeof item === "object" &&
          "name" in item &&
          typeof (item as Record<string, unknown>).name === "string"
      )
  );
}

function dedupeReportTo(values: Array<{ employeeId: string | null; name: string; kind: string }>) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = `${value.employeeId ?? "none"}:${normalizeText(value.name)}:${value.kind}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function normalizeStringArray(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean)
    : [];
}

function normalizeJsonObject(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

function normalizeText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function topicOverlap(left: string, right: string) {
  const leftTokens = new Set(tokenize(left));
  return tokenize(right).filter((token) => leftTokens.has(token)).length;
}

function tokenize(value: string) {
  return uniqueStrings(
    normalizeText(value)
      .split(" ")
      .map((token) => token.trim())
      .filter((token) => token.length > 2)
  );
}

function truncate(value: string, maxLength: number) {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength - 1)}…`;
}

async function callLlmJson<T>(prompt: string, responseSchema: object) {
  if (config.openrouterApiKey) {
    return callOpenRouterJson<T>(prompt, responseSchema);
  }

  if (config.geminiApiKey) {
    return callGeminiJson<T>(prompt, responseSchema);
  }

  if (config.cerebrasApiKey) {
    return callCerebrasJson<T>(prompt, responseSchema);
  }

  throw new Error("No LLM API key is configured. Set CEREBRAS_API_KEY, GEMINI_API_KEY, or OPENROUTER_API_KEY.");
}

async function callCerebrasJson<T>(prompt: string, responseSchema: object) {
  const response = await fetchWithTimeout("https://api.cerebras.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.cerebrasApiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: config.cerebrasModel,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.1,
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "chatbot",
          strict: true,
          schema: normalizeStructuredOutputSchema(responseSchema)
        }
      }
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Cerebras request failed: ${response.status} ${errorText}`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{
      message?: {
        content?: string | Array<{ type?: string; text?: string }>;
      };
    }>;
  };
  const text = extractResponseText(payload.choices?.[0]?.message?.content);

  if (!text) {
    throw new Error("Cerebras returned an empty response.");
  }

  return parseStructuredJson<T>(text);
}

async function callOpenRouterJson<T>(prompt: string, responseSchema: object) {
  const modelsToTry = [...new Set([config.openrouterModel, ...config.openrouterModelFallbacks])];
  let lastError = "OpenRouter returned an empty response.";

  for (const model of modelsToTry) {
    const response = await fetchWithTimeout("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.openrouterApiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": config.frontendOrigin,
        "X-OpenRouter-Title": "ET AI Meeting"
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.1,
        plugins: [{ id: "response-healing" }],
        provider: {
          require_parameters: true
        },
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "chatbot",
            strict: true,
            schema: normalizeStructuredOutputSchema(responseSchema)
          }
        }
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      lastError = `OpenRouter request failed for model ${model}: ${response.status} ${errorText}`;

      if (response.status === 429 || response.status >= 500 || /temporarily rate-limited|upstream|provider returned error/i.test(errorText)) {
        continue;
      }

      throw new Error(lastError);
    }

    const payload = (await response.json()) as {
      choices?: Array<{
        message?: {
          content?: string | Array<{ type?: string; text?: string }>;
        };
      }>;
    };
    const text = extractResponseText(payload.choices?.[0]?.message?.content);

    if (!text) {
      lastError = "OpenRouter returned an empty response.";
      continue;
    }

    try {
      return parseStructuredJson<T>(text);
    } catch (error) {
      lastError = `OpenRouter returned malformed JSON for model ${model}: ${
        error instanceof Error ? error.message : "Unknown parse failure."
      }`;
      continue;
    }
  }

  throw new Error(lastError);
}

async function callGeminiJson<T>(prompt: string, responseSchema: object) {
  const response = await fetchWithTimeout(
    `https://generativelanguage.googleapis.com/v1beta/models/${config.geminiModel}:generateContent?key=${config.geminiApiKey}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
          responseSchema
        }
      })
    }
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gemini request failed: ${response.status} ${errorText}`);
  }

  const payload = (await response.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
  };
  const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();

  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }

  return parseStructuredJson<T>(text);
}

async function fetchWithTimeout(input: string, init: RequestInit) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.llmRequestTimeoutMs);

  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`LLM request timed out after ${config.llmRequestTimeoutMs}ms.`);
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function extractResponseText(content: string | Array<{ type?: string; text?: string }> | undefined) {
  return typeof content === "string"
    ? content.trim()
    : Array.isArray(content)
      ? content.map((part) => part.text ?? "").join("").trim()
      : "";
}

function normalizeStructuredOutputSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) {
    return schema.map((item) => normalizeStructuredOutputSchema(item));
  }

  if (!schema || typeof schema !== "object") {
    return schema;
  }

  const value = { ...(schema as Record<string, unknown>) };
  const normalizedType = normalizeOpenRouterType(value.type);
  const nullable = value.nullable === true;

  if (normalizedType) {
    value.type = nullable ? [normalizedType, "null"] : normalizedType;
  }

  delete value.nullable;

  if (value.properties && typeof value.properties === "object" && !Array.isArray(value.properties)) {
    value.properties = Object.fromEntries(
      Object.entries(value.properties as Record<string, unknown>).map(([key, child]) => [
        key,
        normalizeStructuredOutputSchema(child)
      ])
    );
    value.additionalProperties = false;
  }

  if (value.items) {
    value.items = normalizeStructuredOutputSchema(value.items);
  }

  if (value.anyOf) {
    value.anyOf = normalizeStructuredOutputSchema(value.anyOf);
  }

  if (value.oneOf) {
    value.oneOf = normalizeStructuredOutputSchema(value.oneOf);
  }

  return value;
}

function parseStructuredJson<T>(rawText: string) {
  const candidates = buildJsonCandidates(rawText);
  let lastError: Error | null = null;

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as T;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("Unknown JSON parse failure.");
    }
  }

  throw new Error(`${lastError?.message ?? "Invalid JSON."} Response preview: ${rawText.slice(0, 240)}`);
}

function buildJsonCandidates(rawText: string) {
  const trimmed = rawText.trim();
  const candidates = new Set<string>();

  if (trimmed) {
    candidates.add(trimmed);
  }

  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    candidates.add(fencedMatch[1].trim());
  }

  const objectStart = trimmed.indexOf("{");
  const objectEnd = trimmed.lastIndexOf("}");
  if (objectStart >= 0 && objectEnd > objectStart) {
    candidates.add(trimmed.slice(objectStart, objectEnd + 1));
  }

  return [...candidates];
}

function normalizeOpenRouterType(typeValue: unknown) {
  if (typeof typeValue !== "string") {
    return typeValue;
  }

  const mappedTypes: Record<string, string> = {
    OBJECT: "object",
    ARRAY: "array",
    STRING: "string",
    NUMBER: "number",
    INTEGER: "integer",
    BOOLEAN: "boolean"
  };

  return mappedTypes[typeValue] ?? typeValue.toLowerCase();
}
