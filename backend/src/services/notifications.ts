import { randomUUID } from "node:crypto";

import {
  getSeedAdmin,
  mapNotification,
  pool,
  type ActionItemProjectRecord,
  type EmployeeRecord,
  type MeetingActionItemRecord,
  type NotificationRecord
} from "../db/index.js";

type ReminderWindow = "1_day" | "1_hour";

export type CompletionNotificationContext = {
  source: "chatbot_review" | "manual_update" | "employee_direct";
  actorEmployeeId: string | null;
  chatThreadId?: string | null;
  reviewMessages?: Array<{
    id: string;
    role: "user" | "assistant" | "tool_result" | "system";
    content: string;
    createdAt?: string | null;
  }>;
};

type ActionItemWithContext = MeetingActionItemRecord & {
  meeting_title: string;
  meeting_at: Date;
};

let notificationTimer: ReturnType<typeof setInterval> | null = null;
let notificationRunInFlight = false;

export function startNotificationScheduler() {
  if (notificationTimer) {
    return;
  }

  const run = () => {
    if (notificationRunInFlight) {
      return;
    }

    notificationRunInFlight = true;
    void enqueueDeadlineNotifications()
      .catch((error) => {
        console.error("Notification scheduler failed", error);
      })
      .finally(() => {
        notificationRunInFlight = false;
      });
  };

  run();
  notificationTimer = setInterval(run, 60 * 1000);
}

export async function listAdminNotifications() {
  const admin = await getSeedAdmin();

  if (!admin) {
    return {
      notifications: [],
      unreadCount: 0
    };
  }

  return listNotifications("admin", admin.id);
}

export async function dismissAdminNotification(notificationId: string) {
  const admin = await getSeedAdmin();

  if (!admin) {
    return null;
  }

  return dismissNotification("admin", admin.id, notificationId);
}

export async function listEmployeeNotifications(employeeId: string) {
  return listNotifications("employee", employeeId);
}

export async function dismissEmployeeNotification(employeeId: string, notificationId: string) {
  return dismissNotification("employee", employeeId, notificationId);
}

export async function emitCompletionNotifications(
  actionItems: MeetingActionItemRecord[],
  context: CompletionNotificationContext
) {
  if (actionItems.length === 0) {
    return;
  }

  const [employees, admin, actionItemsWithContext, projectsByActionItem] = await Promise.all([
    loadEmployees(),
    getSeedAdmin(),
    loadActionItemsWithContext(actionItems.map((item) => item.id)),
    loadProjectsByActionItemIds(actionItems.map((item) => item.id))
  ]);

  if (!admin) {
    return;
  }

  for (const actionItem of actionItemsWithContext) {
    if (actionItem.completion_status !== "completed" || !actionItem.completed_at) {
      continue;
    }

    const recipients = resolveRecipientsForCompletion(actionItem, employees, admin.id);
    const projectIds = projectsByActionItem.get(actionItem.id)?.map((project) => project.id) ?? [];
    const doer = actionItem.doer_employee_id
      ? employees.find((employee) => employee.id === actionItem.doer_employee_id) ?? null
      : null;

    for (const recipient of recipients) {
      const dedupeKey = `complete:${actionItem.id}:${new Date(actionItem.completed_at).toISOString()}:${recipient.scope}:${recipient.employeeId ?? "admin"}`;
      await insertNotification({
        recipientScope: recipient.scope,
        recipientEmployeeId: recipient.employeeId,
        kind: "action_item_completed",
        actionItemId: actionItem.id,
        meetingId: actionItem.meeting_id,
        projectId: projectIds[0] ?? null,
        chatThreadId: context.chatThreadId ?? null,
        deadlineAt: actionItem.deadline_at,
        remindAt: null,
        reminderWindow: null,
        dedupeKey,
        title: `Completed: ${actionItem.title}`,
        body: buildCompletionBody(actionItem, doer?.name ?? actionItem.doer_name ?? "Unknown owner", context),
        meta: {
          meetingTitle: actionItem.meeting_title,
          meetingAt: new Date(actionItem.meeting_at).toISOString(),
          actionItemTitle: actionItem.title,
          actionItemDescription: actionItem.description,
          doerEmployeeId: actionItem.doer_employee_id,
          doerName: doer?.name ?? actionItem.doer_name,
          reportTo: normalizeReportToPeople(actionItem.report_to_people_json),
          deadlineText: actionItem.deadline_text,
          deadlineAt: actionItem.deadline_at ? new Date(actionItem.deadline_at).toISOString() : null,
          howTo: normalizeStringArray(actionItem.how_to_json),
          howNotTo: normalizeStringArray(actionItem.how_not_to_json),
          completedAt: new Date(actionItem.completed_at).toISOString(),
          projectIds,
          reviewStatus: context.source === "chatbot_review" ? "chat_review_available" : "no_chat_review",
          chatReviewAvailable: context.source === "chatbot_review",
          chatThreadId: context.chatThreadId ?? null,
          chatReviewMessages:
            context.source === "chatbot_review"
              ? (context.reviewMessages ?? []).map((message) => ({
                  id: message.id,
                  role: message.role,
                  content: message.content,
                  createdAt: message.createdAt ?? null
                }))
              : [],
          actorEmployeeId: context.actorEmployeeId,
          recipientReason: recipient.reason
        }
      });
    }
  }
}

async function enqueueDeadlineNotifications() {
  const [actionItems, employees, admin, projectsByActionItem] = await Promise.all([
    loadIncompleteActionItemsWithDeadlines(),
    loadEmployees(),
    getSeedAdmin(),
    loadAllProjectsByActionItem()
  ]);

  if (!admin) {
    return;
  }

  const windows: Array<{ label: ReminderWindow; ms: number; text: string }> = [
    { label: "1_day", ms: 24 * 60 * 60 * 1000, text: "Due in 1 day" },
    { label: "1_hour", ms: 60 * 60 * 1000, text: "Due in 1 hour" }
  ];
  const now = Date.now();

  for (const actionItem of actionItems) {
    if (!actionItem.deadline_at) {
      continue;
    }

    const deadlineAt = new Date(actionItem.deadline_at);
    if (deadlineAt.getTime() <= now) {
      continue;
    }

    const recipients = resolveRecipientsForDeadline(actionItem, employees, admin.id);
    const projectIds = projectsByActionItem.get(actionItem.id)?.map((project) => project.id) ?? [];
    const doer = actionItem.doer_employee_id
      ? employees.find((employee) => employee.id === actionItem.doer_employee_id) ?? null
      : null;

    for (const window of windows) {
      const remindAt = new Date(deadlineAt.getTime() - window.ms);
      if (now < remindAt.getTime()) {
        continue;
      }

      for (const recipient of recipients) {
        await insertNotification({
          recipientScope: recipient.scope,
          recipientEmployeeId: recipient.employeeId,
          kind: "deadline_reminder",
          actionItemId: actionItem.id,
          meetingId: actionItem.meeting_id,
          projectId: projectIds[0] ?? null,
          chatThreadId: null,
          deadlineAt,
          remindAt,
          reminderWindow: window.label,
          dedupeKey: `deadline:${actionItem.id}:${window.label}:${recipient.scope}:${recipient.employeeId ?? "admin"}`,
          title: `${window.text}: ${actionItem.title}`,
          body: buildDeadlineBody(actionItem, doer?.name ?? actionItem.doer_name ?? "Unknown owner"),
          meta: {
            meetingTitle: actionItem.meeting_title,
            meetingAt: new Date(actionItem.meeting_at).toISOString(),
            actionItemTitle: actionItem.title,
            actionItemDescription: actionItem.description,
            doerEmployeeId: actionItem.doer_employee_id,
            doerName: doer?.name ?? actionItem.doer_name,
            reportTo: normalizeReportToPeople(actionItem.report_to_people_json),
            deadlineText: actionItem.deadline_text,
            deadlineAt: deadlineAt.toISOString(),
            howTo: normalizeStringArray(actionItem.how_to_json),
            howNotTo: normalizeStringArray(actionItem.how_not_to_json),
            projectIds,
            recipientReason: recipient.reason
          }
        });
      }
    }
  }
}

async function listNotifications(scope: "admin" | "employee", employeeId: string) {
  const result = await pool.query<NotificationRecord>(
    `
      SELECT *
      FROM notifications
      WHERE recipient_scope = $1
        AND recipient_employee_id IS NOT DISTINCT FROM $2
      ORDER BY dismissed_at ASC NULLS FIRST, created_at DESC
    `,
    [scope, employeeId]
  );

  return {
    notifications: result.rows.map(mapNotification),
    unreadCount: result.rows.filter((notification) => !notification.dismissed_at).length
  };
}

async function dismissNotification(scope: "admin" | "employee", employeeId: string, notificationId: string) {
  const result = await pool.query<NotificationRecord>(
    `
      UPDATE notifications
      SET
        dismissed_at = NOW(),
        updated_at = NOW()
      WHERE id = $1
        AND recipient_scope = $2
        AND recipient_employee_id IS NOT DISTINCT FROM $3
      RETURNING *
    `,
    [notificationId, scope, employeeId]
  );

  return result.rows[0] ? mapNotification(result.rows[0]) : null;
}

async function insertNotification(input: {
  recipientScope: "admin" | "employee";
  recipientEmployeeId: string | null;
  kind: "deadline_reminder" | "action_item_completed";
  actionItemId: string | null;
  meetingId: string | null;
  projectId: string | null;
  chatThreadId: string | null;
  deadlineAt: Date | null;
  remindAt: Date | null;
  reminderWindow: ReminderWindow | null;
  dedupeKey: string;
  title: string;
  body: string;
  meta: Record<string, unknown>;
}) {
  await pool.query(
    `
      INSERT INTO notifications (
        id,
        recipient_scope,
        recipient_employee_id,
        kind,
        action_item_id,
        meeting_id,
        project_id,
        chat_thread_id,
        deadline_at,
        remind_at,
        reminder_window,
        dedupe_key,
        title,
        body,
        meta_json,
        created_at,
        updated_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8,
        $9, $10, $11, $12, $13, $14, $15::jsonb, NOW(), NOW()
      )
      ON CONFLICT (dedupe_key) DO NOTHING
    `,
    [
      randomUUID(),
      input.recipientScope,
      input.recipientEmployeeId,
      input.kind,
      input.actionItemId,
      input.meetingId,
      input.projectId,
      input.chatThreadId,
      input.deadlineAt,
      input.remindAt,
      input.reminderWindow,
      input.dedupeKey,
      input.title,
      input.body,
      JSON.stringify(input.meta)
    ]
  );
}

function resolveRecipientsForDeadline(
  actionItem: ActionItemWithContext,
  employees: EmployeeRecord[],
  adminEmployeeId: string
) {
  const recipients = new Map<string, { scope: "admin" | "employee"; employeeId: string; reason: string }>();

  addRecipient(recipients, { scope: "admin", employeeId: adminEmployeeId, reason: "admin_global" });

  const doer = actionItem.doer_employee_id
    ? employees.find((employee) => employee.id === actionItem.doer_employee_id) ?? null
    : null;

  if (doer && !doer.is_seed_admin) {
    addRecipient(recipients, { scope: "employee", employeeId: doer.id, reason: "own_deadline" });
    for (const manager of buildManagerChain(employees, doer.id)) {
      if (!manager.is_seed_admin) {
        addRecipient(recipients, { scope: "employee", employeeId: manager.id, reason: "subordinate_deadline" });
      }
    }
  }

  const explicitReportTo = resolveReportToEmployees(actionItem, employees);

  if (explicitReportTo.length > 0) {
    for (const employee of explicitReportTo) {
      addRecipient(recipients, { scope: "employee", employeeId: employee.id, reason: "report_to" });
    }
  } else {
    const fallbackLeader = findHighestDepartmentLeader(actionItem, employees);
    if (fallbackLeader && !fallbackLeader.is_seed_admin) {
      addRecipient(recipients, { scope: "employee", employeeId: fallbackLeader.id, reason: "department_fallback" });
    }
  }

  return [...recipients.values()];
}

function resolveRecipientsForCompletion(
  actionItem: ActionItemWithContext,
  employees: EmployeeRecord[],
  adminEmployeeId: string
) {
  const recipients = new Map<string, { scope: "admin" | "employee"; employeeId: string; reason: string }>();
  addRecipient(recipients, { scope: "admin", employeeId: adminEmployeeId, reason: "admin_global" });

  const doer = actionItem.doer_employee_id
    ? employees.find((employee) => employee.id === actionItem.doer_employee_id) ?? null
    : null;

  if (doer) {
    for (const manager of buildManagerChain(employees, doer.id)) {
      if (!manager.is_seed_admin) {
        addRecipient(recipients, { scope: "employee", employeeId: manager.id, reason: "subordinate_completed" });
      }
    }
  }

  const explicitReportTo = resolveReportToEmployees(actionItem, employees);

  if (explicitReportTo.length > 0) {
    for (const employee of explicitReportTo) {
      addRecipient(recipients, { scope: "employee", employeeId: employee.id, reason: "report_to" });
    }
  } else {
    const fallbackLeader = findHighestDepartmentLeader(actionItem, employees);
    if (fallbackLeader && !fallbackLeader.is_seed_admin) {
      addRecipient(recipients, { scope: "employee", employeeId: fallbackLeader.id, reason: "department_fallback" });
    }
  }

  return [...recipients.values()];
}

function buildManagerChain(employees: EmployeeRecord[], employeeId: string) {
  const byId = new Map(employees.map((employee) => [employee.id, employee] as const));
  const managers: EmployeeRecord[] = [];
  const seen = new Set<string>();
  let cursor = byId.get(employeeId)?.manager_id ?? null;

  while (cursor) {
    if (seen.has(cursor)) {
      break;
    }
    seen.add(cursor);
    const manager = byId.get(cursor);
    if (!manager) {
      break;
    }
    managers.push(manager);
    cursor = manager.manager_id;
  }

  return managers;
}

function findHighestDepartmentLeader(actionItem: ActionItemWithContext, employees: EmployeeRecord[]) {
  const doer = actionItem.doer_employee_id
    ? employees.find((employee) => employee.id === actionItem.doer_employee_id) ?? null
    : null;
  const department =
    doer?.department ??
    extractDepartmentFromSourceIdentity(actionItem.source_identity_json) ??
    null;

  if (!department) {
    return null;
  }

  if (doer) {
    let current: EmployeeRecord = doer;
    let nextManager = current.manager_id
      ? employees.find((employee) => employee.id === current.manager_id) ?? null
      : null;

    while (nextManager && nextManager.department === department && !nextManager.is_seed_admin) {
      current = nextManager;
      nextManager = current.manager_id
        ? employees.find((employee) => employee.id === current.manager_id) ?? null
        : null;
    }

    if (current && !current.is_seed_admin) {
      return current;
    }
  }

  const departmentEmployees = employees.filter(
    (employee) => employee.department === department && !employee.is_seed_admin
  );

  if (departmentEmployees.length === 0) {
    return null;
  }

  const topCandidates = departmentEmployees.filter((employee) => {
    const manager = employee.manager_id
      ? employees.find((candidate) => candidate.id === employee.manager_id) ?? null
      : null;
    return !manager || manager.department !== department;
  });

  return [...(topCandidates.length > 0 ? topCandidates : departmentEmployees)].sort((left, right) =>
    left.name.localeCompare(right.name)
  )[0] ?? null;
}

function extractDepartmentFromSourceIdentity(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const sourceIdentity = value as Record<string, unknown>;
  return typeof sourceIdentity.resolvedDepartment === "string" && sourceIdentity.resolvedDepartment.trim()
    ? sourceIdentity.resolvedDepartment.trim()
    : null;
}

function buildDeadlineBody(actionItem: ActionItemWithContext, doerName: string) {
  return `${doerName} needs to complete "${actionItem.title}" from "${actionItem.meeting_title}" by ${
    actionItem.deadline_text ?? "the upcoming deadline"
  }.`;
}

function buildCompletionBody(
  actionItem: ActionItemWithContext,
  doerName: string,
  context: CompletionNotificationContext
) {
  if (context.source === "chatbot_review") {
    return `${doerName} marked "${actionItem.title}" complete and provided chatbot review answers you can inspect.`;
  }

  return `${doerName} marked "${actionItem.title}" complete without chatbot review evidence.`;
}

function addRecipient(
  recipients: Map<string, { scope: "admin" | "employee"; employeeId: string; reason: string }>,
  recipient: { scope: "admin" | "employee"; employeeId: string; reason: string }
) {
  const key = `${recipient.scope}:${recipient.employeeId}`;
  if (!recipients.has(key)) {
    recipients.set(key, recipient);
  }
}

function resolveReportToEmployees(actionItem: MeetingActionItemRecord, employees: EmployeeRecord[]) {
  const fromJson = normalizeReportToPeople(actionItem.report_to_people_json)
    .filter((person) => person.employeeId)
    .map((person) => employees.find((employee) => employee.id === person.employeeId) ?? null)
    .filter((employee): employee is EmployeeRecord => employee !== null && !employee.is_seed_admin);

  if (fromJson.length > 0) {
    return fromJson;
  }

  if (!actionItem.report_to_employee_id) {
    return [];
  }

  const legacyEmployee = employees.find((employee) => employee.id === actionItem.report_to_employee_id) ?? null;
  return legacyEmployee && !legacyEmployee.is_seed_admin ? [legacyEmployee] : [];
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

async function loadIncompleteActionItemsWithDeadlines() {
  const result = await pool.query<ActionItemWithContext>(
    `
      SELECT action_item.*, meeting.title AS meeting_title, meeting.meeting_at AS meeting_at
      FROM meeting_action_items AS action_item
      INNER JOIN meetings AS meeting ON meeting.id = action_item.meeting_id
      WHERE action_item.deadline_at IS NOT NULL
        AND action_item.completion_status = 'incomplete'
      ORDER BY action_item.deadline_at ASC
    `
  );

  return result.rows;
}

async function loadActionItemsWithContext(actionItemIds: string[]) {
  if (actionItemIds.length === 0) {
    return [];
  }

  const result = await pool.query<ActionItemWithContext>(
    `
      SELECT action_item.*, meeting.title AS meeting_title, meeting.meeting_at AS meeting_at
      FROM meeting_action_items AS action_item
      INNER JOIN meetings AS meeting ON meeting.id = action_item.meeting_id
      WHERE action_item.id = ANY($1::uuid[])
      ORDER BY action_item.created_at ASC
    `,
    [actionItemIds]
  );

  return result.rows;
}

async function loadProjectsByActionItemIds(actionItemIds: string[]) {
  const map = new Map<string, ActionItemProjectRecord[]>();

  if (actionItemIds.length === 0) {
    return map;
  }

  const result = await pool.query<ActionItemProjectRecord & { action_item_id: string }>(
    `
      SELECT project.*, link.action_item_id
      FROM action_item_projects AS project
      INNER JOIN action_item_project_links AS link ON link.project_id = project.id
      WHERE link.action_item_id = ANY($1::uuid[])
      ORDER BY project.latest_at DESC NULLS LAST, project.created_at DESC
    `,
    [actionItemIds]
  );

  for (const row of result.rows) {
    const bucket = map.get(row.action_item_id) ?? [];
    bucket.push(row);
    map.set(row.action_item_id, bucket);
  }

  return map;
}

async function loadAllProjectsByActionItem() {
  const result = await pool.query<ActionItemProjectRecord & { action_item_id: string }>(
    `
      SELECT project.*, link.action_item_id
      FROM action_item_projects AS project
      INNER JOIN action_item_project_links AS link ON link.project_id = project.id
      ORDER BY project.latest_at DESC NULLS LAST, project.created_at DESC
    `
  );

  const map = new Map<string, ActionItemProjectRecord[]>();
  for (const row of result.rows) {
    const bucket = map.get(row.action_item_id) ?? [];
    bucket.push(row);
    map.set(row.action_item_id, bucket);
  }

  return map;
}

function normalizeReportToPeople(value: unknown) {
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

function normalizeStringArray(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean)
    : [];
}
