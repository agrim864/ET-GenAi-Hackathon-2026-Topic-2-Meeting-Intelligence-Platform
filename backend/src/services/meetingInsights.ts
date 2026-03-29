import { randomUUID } from "node:crypto";

import { config } from "../config.js";
import {
  mapActionItemProject,
  mapEmployee,
  mapMeetingActionItem,
  mapMeetingSpeakerIdentity,
  mapMeetingSummary,
  pool,
  type ActionItemProjectRecord,
  type EmployeeRecord,
  type MeetingActionItemRecord,
  type MeetingRecord,
  type MeetingSpeakerIdentityRecord,
  type MeetingSummaryRecord,
  type MeetingUtteranceRecord
} from "../db/index.js";
import {
  emitCompletionNotifications,
  type CompletionNotificationContext
} from "./notifications.js";

type MeetingSummaryPayload = {
  summaryText: string;
  highlights: string[];
};

type ActionItemExtraction = {
  title: string;
  description: string;
  doerReferenceType: "self" | "named_person" | "unknown";
  doerName: string | null;
  reportToName: string | null;
  deadlineText: string | null;
  howTo: string[];
  howNotTo: string[];
  proofUtteranceIndexes: number[];
  confidence: number;
  reason: string;
};

type ActionItemProof = {
  utteranceIndex: number;
  excerpt: string;
  speaker: number;
  speakerName: string | null;
  assignmentType: MeetingSpeakerIdentityRecord["assignment_type"] | "unresolved";
};

type ReportToPerson = {
  employeeId: string | null;
  name: string;
  kind: "explicit" | "manager_fallback" | "speaker_fallback" | "manual";
};

type GroupedSpeakerBlock = {
  speaker: number;
  label: string;
  assignmentType: MeetingSpeakerIdentityRecord["assignment_type"];
  assignedName: string | null;
  resolvedDepartment: string | null;
  resolvedPosition: string | null;
  utteranceIndexes: number[];
  utteranceCount: number;
  startSeconds: number;
  endSeconds: number;
  transcript: string;
  proof: Array<{
    utteranceIndex: number;
    startSeconds: number;
    endSeconds: number;
    text: string;
  }>;
};

type ResolvedActionItem = {
  id: string;
  meetingId: string;
  sourceSpeaker: number;
  sourceIdentity: ReturnType<typeof mapMeetingSpeakerIdentity> | null;
  title: string;
  description: string;
  doerEmployeeId: string | null;
  doerSpeaker: number | null;
  doerName: string | null;
  explicitReportToEmployeeId: string | null;
  explicitReportToName: string | null;
  reportToEmployeeId: string | null;
  reportToName: string | null;
  reportTo: ReportToPerson[];
  deadlineText: string | null;
  deadlineAt: Date | null;
  howTo: string[];
  howNotTo: string[];
  proof: ActionItemProof[];
  confidence: number;
  status: "assigned" | "unresolved";
  completionStatus: "incomplete" | "completed";
  completedAt: Date | null;
  needsReview: boolean;
  reviewStatus: "pending" | "accepted" | "edited";
  flagReasons: string[];
  ownerResolutionSource: string;
  deadlineResolutionSource: string;
  historicalContextUsed: boolean;
  historicalContextSummary: string[];
  manualOverride: Record<string, unknown>;
  debug: Record<string, unknown>;
};

type HistoricalActionItemContext = {
  meetingId: string;
  meetingTitle: string;
  meetingAt: string;
  reason: string;
  actionItems: Array<{
    title: string;
    description: string;
    doerName: string | null;
    doerEmployeeId: string | null;
    ownerResolutionSource: string | null;
    reviewStatus: string;
    manualOverrideSummary: string | null;
  }>;
  projects: Array<{
    title: string;
    summary: string;
    doerName: string | null;
    timelineHighlights: string[];
  }>;
};

type OwnerFitDecision = {
  employeeId: string | null;
  confidence: number;
  reason: string;
  historicalContextUsed: boolean;
  historicalContextSummary: string[];
};

type ActionItemProjectCluster = {
  id: string;
  doerEmployeeId: string | null;
  doerName: string | null;
  title: string;
  summary: string;
  topicKey: string;
  startAt: Date | null;
  latestAt: Date | null;
  timeline: Array<{
    actionItemId: string;
    meetingId: string;
    meetingTitle: string;
    meetingAt: string;
    title: string;
    deadlineText: string | null;
    deadlineAt: string | null;
    proof: ActionItemProof[];
  }>;
  proof: ActionItemProof[];
  actionItemIds: string[];
};

type GraphNodeKind = "speaker" | "action_item" | "doer" | "project";

type GraphNodePayload = {
  id: string;
  type: GraphNodeKind;
  label: string;
  meta: string[];
  proof: ActionItemProof[];
  data: Record<string, unknown>;
};

type GraphEdgePayload = {
  id: string;
  source: string;
  target: string;
  type: "said" | "assigned_to" | "reported_to" | "grouped_into";
  label: string;
  proof: ActionItemProof[];
  data: Record<string, unknown>;
};

type GlobalActionItemsPayload = {
  employees: Array<{
    employee: ReturnType<typeof mapEmployee>;
    actionItems: ReturnType<typeof mapMeetingActionItem>[];
    projects: ReturnType<typeof mapActionItemProject>[];
  }>;
  unresolvedDoers: Array<{
    label: string;
    actionItems: ReturnType<typeof mapMeetingActionItem>[];
    projects: ReturnType<typeof mapActionItemProject>[];
  }>;
  projects: ReturnType<typeof mapActionItemProject>[];
};

type MeetingInsightsPayload = {
  summary: ReturnType<typeof mapMeetingSummary> | null;
  actionItems: ReturnType<typeof mapMeetingActionItem>[];
  projects: ReturnType<typeof mapActionItemProject>[];
};

type EmployeeProjectBundle = {
  project: ReturnType<typeof mapActionItemProject> | null;
  actionItems: ReturnType<typeof mapMeetingActionItem>[];
  sortDeadlineAt: string | null;
};

type EmployeeWorkspacePayload = {
  employee: ReturnType<typeof mapEmployee>;
  subordinates: ReturnType<typeof mapEmployee>[];
  myProjects: EmployeeProjectBundle[];
  teamProjects: EmployeeProjectBundle[];
};

type GlobalActionItemRow = MeetingActionItemRecord & {
  meeting_title: string;
  meeting_at: Date;
};

type LlmEnvelope<T> = {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
};

const summarySchema = {
  type: "OBJECT",
  properties: {
    summaryText: { type: "STRING" },
    highlights: { type: "ARRAY", items: { type: "STRING" } }
  },
  required: ["summaryText", "highlights"]
} as const;

const actionItemsSchema = {
  type: "OBJECT",
  properties: {
    actionItems: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING" },
          description: { type: "STRING" },
          doerReferenceType: { type: "STRING", enum: ["self", "named_person", "unknown"] },
          doerName: { type: "STRING", nullable: true },
          reportToName: { type: "STRING", nullable: true },
          deadlineText: { type: "STRING", nullable: true },
          howTo: { type: "ARRAY", items: { type: "STRING" } },
          howNotTo: { type: "ARRAY", items: { type: "STRING" } },
          proofUtteranceIndexes: { type: "ARRAY", items: { type: "INTEGER" } },
          confidence: { type: "NUMBER" },
          reason: { type: "STRING" }
        },
        required: [
          "title",
          "description",
          "doerReferenceType",
          "doerName",
          "reportToName",
          "deadlineText",
          "howTo",
          "howNotTo",
          "proofUtteranceIndexes",
          "confidence",
          "reason"
        ]
      }
    }
  },
  required: ["actionItems"]
} as const;

const ownerFitSchema = {
  type: "OBJECT",
  properties: {
    employeeId: { type: "STRING", nullable: true },
    confidence: { type: "NUMBER" },
    reason: { type: "STRING" },
    historicalContextUsed: { type: "BOOLEAN" },
    historicalContextSummary: {
      type: "ARRAY",
      items: { type: "STRING" }
    }
  },
  required: ["employeeId", "confidence", "reason", "historicalContextUsed", "historicalContextSummary"]
} as const;

const stopWords = new Set([
  "the",
  "and",
  "for",
  "that",
  "with",
  "this",
  "from",
  "into",
  "will",
  "have",
  "just",
  "they",
  "them",
  "their",
  "about",
  "after",
  "before",
  "need",
  "needs",
  "make",
  "take",
  "look",
  "read",
  "only",
  "item",
  "items",
  "team",
  "meeting"
]);

export async function refreshMeetingInsights(meetingId: string) {
  await pool.query(
    `
      UPDATE meetings
      SET
        insights_status = 'processing',
        insights_error = NULL,
        updated_at = NOW()
      WHERE id = $1
    `,
    [meetingId]
  );

  try {
    const [meeting, utterances, speakerIdentities, employees] = await Promise.all([
      loadMeeting(meetingId),
      loadMeetingUtterances(meetingId),
      loadMeetingSpeakerIdentities(meetingId),
      loadEmployees()
    ]);

    if (!meeting) {
      throw new Error("Meeting not found for insights.");
    }

    const groupedSpeakers = groupUtterancesBySpeaker(utterances, speakerIdentities);
    const summaryPayload = await summarizeMeeting(meeting, groupedSpeakers);
    const extractedActionItems = await extractActionItems(meeting, groupedSpeakers, speakerIdentities, employees);
    const initiallyResolvedActionItems = extractedActionItems.flatMap((item) =>
      resolveActionItem(item, meeting, utterances, speakerIdentities, employees)
    );
    const [allPriorActionItems, allPriorProjects, allMeetings] = await Promise.all([
      loadAllActionItems(),
      loadAllProjects(),
      loadMeetingsForInsights()
    ]);
    const resolvedActionItems = await enrichActionItemsWithOwnerHistory(
      initiallyResolvedActionItems,
      meeting,
      groupedSpeakers,
      speakerIdentities,
      employees,
      allPriorActionItems.filter((item) => item.meeting_id !== meeting.id),
      allPriorProjects.filter(
        (project) =>
          !normalizeTimelineArray(project.timeline_json).some((entry) => entry.meetingId === meeting.id)
      ),
      allMeetings.filter((item) => item.id !== meeting.id)
    );

    await persistMeetingInsights(meetingId, summaryPayload, groupedSpeakers, resolvedActionItems);
    await rebuildActionItemProjects();

    await pool.query(
      `
        UPDATE meetings
        SET
          insights_status = 'completed',
          insights_error = NULL,
          updated_at = NOW()
        WHERE id = $1
      `,
      [meetingId]
    );
  } catch (error) {
    await pool.query(
      `
        UPDATE meetings
        SET
          insights_status = 'failed',
          insights_error = $2,
          updated_at = NOW()
        WHERE id = $1
      `,
      [meetingId, error instanceof Error ? error.message : "Meeting insights failed."]
    );

    throw error;
  }
}

export async function getGlobalActionItemsPayload(): Promise<GlobalActionItemsPayload> {
  const [employees, actionItems, projects] = await Promise.all([
    loadEmployees(),
    loadAllActionItems(),
    loadAllProjects()
  ]);

  const mappedActionItems = actionItems.map(mapMeetingActionItem);
  const mappedProjects = projects.map(mapActionItemProject);

  const employeeGroups = employees.map((employee) => ({
    employee: mapEmployee(employee),
    actionItems: mappedActionItems.filter((item) => item.doerEmployeeId === employee.id),
    projects: mappedProjects.filter((project) => project.doerEmployeeId === employee.id)
  }));

  const unresolvedByName = new Map<
    string,
    { label: string; actionItems: ReturnType<typeof mapMeetingActionItem>[]; projects: ReturnType<typeof mapActionItemProject>[] }
  >();

  for (const actionItem of mappedActionItems.filter((item) => !item.doerEmployeeId)) {
    const label = actionItem.doerName?.trim() || "Unresolved doer";
    const key = normalizeText(label);
    const bucket =
      unresolvedByName.get(key) ?? {
        label,
        actionItems: [],
        projects: []
      };

    bucket.actionItems.push(actionItem);
    unresolvedByName.set(key, bucket);
  }

  for (const project of mappedProjects.filter((item) => !item.doerEmployeeId)) {
    const label = project.doerName?.trim() || "Unresolved doer";
    const key = normalizeText(label);
    const bucket =
      unresolvedByName.get(key) ?? {
        label,
        actionItems: [],
        projects: []
      };

    bucket.projects.push(project);
    unresolvedByName.set(key, bucket);
  }

  return {
    employees: employeeGroups,
    unresolvedDoers: [...unresolvedByName.values()].sort((left, right) => left.label.localeCompare(right.label)),
    projects: mappedProjects
  };
}

export async function getEmployeeWorkspacePayload(employeeId: string): Promise<EmployeeWorkspacePayload | null> {
  const [employees, actionItems, projects] = await Promise.all([
    loadEmployees(),
    loadAllActionItems(),
    loadAllProjects()
  ]);

  const employee = employees.find((item) => item.id === employeeId) ?? null;

  if (!employee) {
    return null;
  }

  const mappedEmployee = mapEmployee(employee);
  const mappedSubordinates = buildSubordinateEmployees(employees, employeeId).map(mapEmployee);
  const subordinateIds = new Set(mappedSubordinates.map((item) => item.id));
  const mappedActionItems = actionItems.map(mapMeetingActionItem);
  const mappedProjects = projects.map(mapActionItemProject);

  const myActionItems = mappedActionItems.filter((item) => item.doerEmployeeId === employeeId);
  const teamActionItems = mappedActionItems.filter((item) => {
    const sourceEmployeeId =
      item.sourceIdentity &&
      typeof item.sourceIdentity === "object" &&
      "employeeId" in item.sourceIdentity &&
      typeof item.sourceIdentity.employeeId === "string"
        ? item.sourceIdentity.employeeId
        : null;

    return Boolean(
      (item.doerEmployeeId && subordinateIds.has(item.doerEmployeeId)) ||
        (sourceEmployeeId === employeeId && item.doerEmployeeId !== employeeId)
    );
  });

  return {
    employee: mappedEmployee,
    subordinates: mappedSubordinates,
    myProjects: buildEmployeeProjectBundles(myActionItems, mappedProjects),
    teamProjects: buildEmployeeProjectBundles(teamActionItems, mappedProjects)
  };
}

export async function getMeetingInsightsPayload(meetingId: string): Promise<MeetingInsightsPayload> {
  const [summary, actionItems, projects] = await Promise.all([
    loadMeetingSummary(meetingId),
    loadMeetingActionItems(meetingId),
    loadProjectsForMeeting(meetingId)
  ]);

  return {
    summary: summary ? mapMeetingSummary(summary) : null,
    actionItems: actionItems.map(mapMeetingActionItem),
    projects: projects.map(mapActionItemProject)
  };
}

export async function getGlobalActionGraphPayload() {
  const [actionItems, projects, meetings, speakerIdentities] = await Promise.all([
    loadAllActionItems(),
    loadAllProjects(),
    loadMeetingsForInsights(),
    loadAllSpeakerIdentities()
  ]);

  return buildActionGraph(actionItems, projects, meetings, speakerIdentities, null);
}

export async function getMeetingActionGraphPayload(meetingId: string) {
  const [actionItems, projects, meetings, speakerIdentities] = await Promise.all([
    loadMeetingActionItems(meetingId),
    loadProjectsForMeeting(meetingId),
    loadMeetingsForInsights(),
    loadSpeakerIdentitiesForMeeting(meetingId)
  ]);

  return buildActionGraph(actionItems, projects, meetings, speakerIdentities, meetingId);
}

export async function updateEmployeeActionItemCompletion(
  actionItemId: string,
  employeeId: string,
  completionStatus: "incomplete" | "completed"
) {
  const [employees, actionItem] = await Promise.all([loadEmployees(), loadActionItemById(actionItemId)]);

  if (!actionItem) {
    return null;
  }

  const subordinateIds = new Set(buildSubordinateEmployees(employees, employeeId).map((employee) => employee.id));
  const sourceIdentity = actionItem.source_identity_json;
  const sourceEmployeeId =
    sourceIdentity &&
    typeof sourceIdentity === "object" &&
    !Array.isArray(sourceIdentity) &&
    "employeeId" in sourceIdentity &&
    typeof (sourceIdentity as Record<string, unknown>).employeeId === "string"
      ? ((sourceIdentity as Record<string, string>).employeeId as string)
      : null;
  const canEdit =
    actionItem.doer_employee_id === employeeId ||
    (actionItem.doer_employee_id ? subordinateIds.has(actionItem.doer_employee_id) : false) ||
    sourceEmployeeId === employeeId;

  if (!canEdit) {
    return false;
  }

  await setManyActionItemsCompletionStatus([actionItemId], completionStatus, {
    source: "employee_direct",
    actorEmployeeId: employeeId
  });

  return true;
}

export async function setActionItemCompletionStatus(
  actionItemId: string,
  completionStatus: "incomplete" | "completed",
  notificationContext?: CompletionNotificationContext
) {
  const rows = await setManyActionItemsCompletionStatus([actionItemId], completionStatus, notificationContext);
  return rows[0] ?? null;
}

export async function setManyActionItemsCompletionStatus(
  actionItemIds: string[],
  completionStatus: "incomplete" | "completed",
  notificationContext?: CompletionNotificationContext
) {
  if (actionItemIds.length === 0) {
    return [];
  }

  const previousResult = await pool.query<MeetingActionItemRecord>(
    `
      SELECT *
      FROM meeting_action_items
      WHERE id = ANY($1::uuid[])
    `,
    [actionItemIds]
  );
  const previousById = new Map(previousResult.rows.map((row) => [row.id, row] as const));

  const result = await pool.query<MeetingActionItemRecord>(
    `
      UPDATE meeting_action_items
      SET
        completion_status = $2,
        completed_at = CASE
          WHEN $2 = 'completed' AND completion_status <> 'completed' THEN NOW()
          WHEN $2 = 'completed' THEN completed_at
          ELSE NULL
        END,
        updated_at = NOW()
      WHERE id = ANY($1::uuid[])
      RETURNING *
    `,
    [actionItemIds, completionStatus]
  );

  if (completionStatus === "completed") {
    const newlyCompleted = result.rows.filter((row) => previousById.get(row.id)?.completion_status !== "completed");
    if (newlyCompleted.length > 0) {
      await emitCompletionNotifications(newlyCompleted, notificationContext ?? {
        source: "manual_update",
        actorEmployeeId: null
      });
    }
  }

  return result.rows;
}

export async function getMappedActionItemById(actionItemId: string) {
  const actionItem = await loadActionItemById(actionItemId);
  return actionItem ? mapMeetingActionItem(actionItem) : null;
}

export async function acceptActionItemReview(actionItemId: string) {
  const result = await pool.query<MeetingActionItemRecord>(
    `
      UPDATE meeting_action_items
      SET
        needs_review = FALSE,
        review_status = 'accepted',
        updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `,
    [actionItemId]
  );

  const actionItem = result.rows[0] ?? null;
  if (!actionItem) {
    return null;
  }

  await rebuildActionItemProjects();
  return actionItem;
}

export async function updateActionItemReview(
  actionItemId: string,
  updates: {
    title: string;
    description: string;
    doerEmployeeId: string | null;
    doerName: string | null;
    reportTo: ReportToPerson[];
    deadlineText: string | null;
    deadlineAt: Date | null;
    howTo: string[];
    howNotTo: string[];
    reviewNote: string | null;
  }
) {
  const [actionItem, employees] = await Promise.all([
    loadActionItemById(actionItemId),
    loadEmployees()
  ]);

  if (!actionItem) {
    return null;
  }

  const employee = updates.doerEmployeeId
    ? employees.find((candidate) => candidate.id === updates.doerEmployeeId) ?? null
    : null;
  const reportTo = dedupeReportToPeople(
    updates.reportTo.map((person) => ({
      employeeId: person.employeeId,
      name:
        person.employeeId
          ? employees.find((candidate) => candidate.id === person.employeeId)?.name ?? person.name
          : person.name,
      kind: person.kind === "explicit" || person.kind === "manual" ? "manual" : person.kind
    }))
  );
  const manualOverride = {
    previous: {
      doerEmployeeId: actionItem.doer_employee_id,
      doerName: actionItem.doer_name,
      deadlineText: actionItem.deadline_text,
      deadlineAt: actionItem.deadline_at ? new Date(actionItem.deadline_at).toISOString() : null,
      reportTo: normalizeReportToPeople(actionItem.report_to_people_json)
    },
    reviewNote: updates.reviewNote ?? null,
    changedAt: new Date().toISOString()
  };

  const updatedResult = await pool.query<MeetingActionItemRecord>(
    `
      UPDATE meeting_action_items
      SET
        title = $2,
        description = $3,
        doer_employee_id = $4,
        doer_speaker = NULL,
        doer_name = $5,
        report_to_employee_id = $6,
        report_to_name = $7,
        report_to_people_json = $8::jsonb,
        deadline_text = $9,
        deadline_at = $10,
        how_to_json = $11::jsonb,
        how_not_to_json = $12::jsonb,
        status = $13,
        needs_review = FALSE,
        review_status = 'edited',
        owner_resolution_source = 'manual_override',
        deadline_resolution_source = 'manual_override',
        historical_context_used = FALSE,
        historical_context_summary_json = '[]'::jsonb,
        manual_override_json = $14::jsonb,
        updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `,
    [
      actionItemId,
      updates.title.trim(),
      updates.description.trim(),
      employee?.id ?? null,
      employee?.name ?? (updates.doerName?.trim() || null),
      reportTo[0]?.employeeId ?? null,
      reportTo[0]?.name ?? null,
      JSON.stringify(reportTo),
      updates.deadlineText?.trim() || null,
      updates.deadlineAt,
      JSON.stringify(uniqueStrings(updates.howTo.map((item) => item.trim()).filter(Boolean))),
      JSON.stringify(uniqueStrings(updates.howNotTo.map((item) => item.trim()).filter(Boolean))),
      employee?.id ? "assigned" : "unresolved",
      JSON.stringify(manualOverride)
    ]
  );

  await rebuildActionItemProjects();
  return updatedResult.rows[0] ?? null;
}

export function groupUtterancesBySpeaker(
  utterances: MeetingUtteranceRecord[],
  speakerIdentities: MeetingSpeakerIdentityRecord[]
) {
  const bySpeaker = new Map<number, GroupedSpeakerBlock>();

  for (const utterance of utterances) {
    if (!isNumber(utterance.speaker)) {
      continue;
    }

    const identity = speakerIdentities.find((item) => item.speaker === utterance.speaker) ?? null;
    const block =
      bySpeaker.get(utterance.speaker) ??
      {
        speaker: utterance.speaker,
        label: identityLabel(identity, utterance.speaker),
        assignmentType: identity?.assignment_type ?? "unresolved",
        assignedName: identity?.assigned_name ?? null,
        resolvedDepartment: identity?.resolved_department ?? null,
        resolvedPosition: identity?.resolved_position ?? null,
        utteranceIndexes: [],
        utteranceCount: 0,
        startSeconds: utterance.start_seconds,
        endSeconds: utterance.end_seconds,
        transcript: "",
        proof: []
      };

    block.utteranceIndexes.push(utterance.utterance_index);
    block.utteranceCount += 1;
    block.startSeconds = Math.min(block.startSeconds, utterance.start_seconds);
    block.endSeconds = Math.max(block.endSeconds, utterance.end_seconds);
    block.proof.push({
      utteranceIndex: utterance.utterance_index,
      startSeconds: utterance.start_seconds,
      endSeconds: utterance.end_seconds,
      text: utterance.transcript
    });
    block.transcript = block.proof.map((item) => `[#${item.utteranceIndex}] ${item.text}`).join("\n");
    bySpeaker.set(utterance.speaker, block);
  }

  return [...bySpeaker.values()].sort((left, right) => left.speaker - right.speaker);
}

export function resolveActionItem(
  extraction: { sourceSpeaker: number; item: ActionItemExtraction },
  meeting: MeetingRecord,
  utterances: MeetingUtteranceRecord[],
  speakerIdentities: MeetingSpeakerIdentityRecord[],
  employees: EmployeeRecord[]
): ResolvedActionItem[] {
  const sourceIdentityRecord = speakerIdentities.find((item) => item.speaker === extraction.sourceSpeaker) ?? null;
  const sourceIdentity = sourceIdentityRecord ? mapMeetingSpeakerIdentity(sourceIdentityRecord) : null;
  const proof = buildProof(extraction.item.proofUtteranceIndexes, utterances, speakerIdentities);

  if (proof.length === 0) {
    return [];
  }

  const doerResolution = resolvePersonReference(
    extraction.item.doerReferenceType === "self"
      ? sourceIdentityRecord?.assigned_name ?? `Speaker ${extraction.sourceSpeaker}`
      : extraction.item.doerName,
    extraction.item.doerReferenceType,
    extraction.sourceSpeaker,
    speakerIdentities,
    employees
  );
  const reportToResolution = resolvePersonReference(
    extraction.item.reportToName,
    extraction.item.reportToName ? "named_person" : "unknown",
    extraction.sourceSpeaker,
    speakerIdentities,
    employees
  );
  const normalizedDeadline = normalizeDeadline(meeting.meeting_at, extraction.item.deadlineText);
  const ownerResolutionSource = resolveOwnerResolutionSource(doerResolution.basis);
  const baseItem: ResolvedActionItem = {
    id: randomUUID(),
    meetingId: meeting.id,
    sourceSpeaker: extraction.sourceSpeaker,
    sourceIdentity,
    title: extraction.item.title.trim(),
    description: extraction.item.description.trim(),
    doerEmployeeId: doerResolution.employeeId,
    doerSpeaker: doerResolution.speaker,
    doerName: doerResolution.employeeName ?? doerResolution.speakerName ?? doerResolution.name ?? null,
    explicitReportToEmployeeId: reportToResolution.employeeId,
    explicitReportToName: reportToResolution.employeeName ?? reportToResolution.name,
    reportToEmployeeId: null,
    reportToName: null,
    reportTo: [],
    deadlineText: normalizedDeadline.text,
    deadlineAt: normalizedDeadline.date,
    howTo: uniqueStrings(extraction.item.howTo.map((item) => item.trim()).filter(Boolean)),
    howNotTo: uniqueStrings(extraction.item.howNotTo.map((item) => item.trim()).filter(Boolean)),
    proof,
    confidence: clamp(extraction.item.confidence, 0, 1),
    status: doerResolution.employeeId ? "assigned" : "unresolved",
    completionStatus: "incomplete",
    completedAt: null,
    needsReview: false,
    reviewStatus: "accepted",
    flagReasons: [],
    ownerResolutionSource,
    deadlineResolutionSource: normalizedDeadline.source,
    historicalContextUsed: false,
    historicalContextSummary: [],
    manualOverride: {},
    debug: {
      extractionReason: extraction.item.reason,
      doerReferenceType: extraction.item.doerReferenceType,
      doerResolution,
      reportToResolution,
      proofUtteranceIndexes: extraction.item.proofUtteranceIndexes
    }
  };

  return [finalizeResolvedActionItem(baseItem, speakerIdentities, employees)];
}

export function buildProjectClusters(
  actionItems: GlobalActionItemRow[],
  meetings: MeetingRecord[]
): ActionItemProjectCluster[] {
  const clusters = new Map<string, ActionItemProjectCluster[]>();

  for (const item of actionItems) {
    const doerKey = item.doer_employee_id
      ? `emp:${item.doer_employee_id}`
      : item.doer_name
        ? `name:${normalizeText(item.doer_name)}`
        : null;

    if (!doerKey) {
      continue;
    }

    const titleTokens = topicTokens(`${item.title} ${item.description}`);
    const bucket = clusters.get(doerKey) ?? [];
    let target = bucket.find((cluster) => topicOverlap(cluster.topicKey, titleTokens.join(" ")) >= 2);

    if (!target) {
      target = {
        id: randomUUID(),
        doerEmployeeId: item.doer_employee_id,
        doerName: item.doer_name,
        title: item.title,
        summary: item.description,
        topicKey: titleTokens.join(" "),
        startAt: item.deadline_at ?? null,
        latestAt: item.deadline_at ?? null,
        timeline: [],
        proof: [],
        actionItemIds: []
      };
      bucket.push(target);
      clusters.set(doerKey, bucket);
    }

    const meeting = meetings.find((candidate) => candidate.id === item.meeting_id);
    const proof = normalizeProofArray(item.proof_json);

    target.title = chooseProjectTitle(target.title, item.title);
    target.summary = summarizeProject(target.summary, item.description);
    target.topicKey = mergeTopicKeys(target.topicKey, titleTokens.join(" "));
    target.startAt = minDate(target.startAt, meeting?.meeting_at ?? null);
    target.latestAt = maxDate(target.latestAt, meeting?.meeting_at ?? null);
    target.timeline.push({
      actionItemId: item.id,
      meetingId: item.meeting_id,
      meetingTitle: meeting?.title ?? item.meeting_title,
      meetingAt: (meeting?.meeting_at ?? item.meeting_at).toISOString(),
      title: item.title,
      deadlineText: item.deadline_text,
      deadlineAt: item.deadline_at ? new Date(item.deadline_at).toISOString() : null,
      proof
    });
    target.proof = uniqueProof([...target.proof, ...proof]);
    target.actionItemIds.push(item.id);
  }

  return [...clusters.values()]
    .flat()
    .map((cluster) => ({
      ...cluster,
      timeline: cluster.timeline.sort((left, right) => left.meetingAt.localeCompare(right.meetingAt))
    }))
    .sort((left, right) => (right.latestAt?.getTime() ?? 0) - (left.latestAt?.getTime() ?? 0));
}

export function buildActionGraph(
  actionItems: Array<MeetingActionItemRecord | GlobalActionItemRow>,
  projects: ActionItemProjectRecord[],
  meetings: MeetingRecord[],
  speakerIdentities: MeetingSpeakerIdentityRecord[],
  meetingFilter: string | null
) {
  const nodes = new Map<string, GraphNodePayload>();
  const edges = new Map<string, GraphEdgePayload>();
  const filteredActionItems = meetingFilter
    ? actionItems.filter((item) => item.meeting_id === meetingFilter)
    : actionItems;

  for (const item of filteredActionItems) {
    const meeting = meetings.find((candidate) => candidate.id === item.meeting_id);
    const sourceIdentity =
      typeof item.source_identity_json === "object" && item.source_identity_json && !Array.isArray(item.source_identity_json)
        ? (item.source_identity_json as Record<string, unknown>)
        : {};
    const proof = normalizeProofArray(item.proof_json);
    const speakerNodeId = `speaker:${item.meeting_id}:${item.source_speaker}`;
    const speakerLabel =
      typeof sourceIdentity.assignedName === "string" && sourceIdentity.assignedName
        ? `${sourceIdentity.assignedName} · ${meeting?.title ?? "Meeting"}`
        : `Speaker ${item.source_speaker} · ${meeting?.title ?? "Meeting"}`;

    ensureNode(nodes, {
      id: speakerNodeId,
      type: "speaker",
      label: speakerLabel,
      meta: [meeting?.title ?? "Meeting", `Speaker ${item.source_speaker}`],
      proof,
      data: {
        meetingId: item.meeting_id,
        speaker: item.source_speaker,
        sourceIdentity
      }
    });

    ensureNode(nodes, {
      id: `action:${item.id}`,
      type: "action_item",
      label: item.title,
      meta: [item.status, item.deadline_text ?? "No deadline"],
      proof,
      data: {
        meetingId: item.meeting_id,
        description: item.description,
        howTo: normalizeStringArray(item.how_to_json),
        howNotTo: normalizeStringArray(item.how_not_to_json),
        confidence: item.confidence
      }
    });

    ensureEdge(edges, {
      id: `said:${speakerNodeId}:${item.id}`,
      source: speakerNodeId,
      target: `action:${item.id}`,
      type: "said",
      label: "said",
      proof,
      data: {}
    });

    const doerNode = ensureDoerNode(nodes, item, proof);
    if (doerNode) {
      ensureEdge(edges, {
        id: `assigned:${item.id}:${doerNode.id}`,
        source: `action:${item.id}`,
        target: doerNode.id,
        type: "assigned_to",
        label: "assigned to",
        proof,
        data: {}
      });
    }

    const reportNodes = ensureReportNodes(nodes, item, proof, speakerIdentities);
    for (const reportNode of reportNodes) {
      ensureEdge(edges, {
        id: `report:${item.id}:${reportNode.id}`,
        source: `action:${item.id}`,
        target: reportNode.id,
        type: "reported_to",
        label: "report to",
        proof,
        data: {}
      });
    }
  }

  const filteredProjects = meetingFilter
    ? projects.filter((project) =>
        normalizeTimelineArray(project.timeline_json).some((entry) => entry.meetingId === meetingFilter)
      )
    : projects;

  for (const project of filteredProjects) {
    const proof = normalizeProofArray(project.proof_json);

    ensureNode(nodes, {
      id: `project:${project.id}`,
      type: "project",
      label: project.title,
      meta: [project.summary],
      proof,
      data: {
        projectId: project.id,
        timeline: normalizeTimelineArray(project.timeline_json)
      }
    });

    for (const entry of normalizeTimelineArray(project.timeline_json)) {
      ensureEdge(edges, {
        id: `grouped:${entry.actionItemId}:${project.id}`,
        source: `action:${entry.actionItemId}`,
        target: `project:${project.id}`,
        type: "grouped_into",
        label: "grouped into",
        proof: normalizeProof(entry.proof),
        data: {}
      });
    }
  }

  return {
    nodes: [...nodes.values()],
    edges: [...edges.values()]
  };
}

async function summarizeMeeting(meeting: MeetingRecord, groupedSpeakers: GroupedSpeakerBlock[]) {
  const prompt = [
    "You summarize meetings conservatively.",
    "Use only explicit information from the grouped speaker blocks.",
    "Return a concise summary paragraph and 3-6 highlights.",
    "Do not invent decisions or commitments.",
    `Meeting title: ${meeting.title}`,
    `Meeting time: ${meeting.meeting_at.toISOString()}`,
    "Grouped speaker blocks:",
    groupedSpeakers
      .map(
        (block) =>
          `Speaker ${block.speaker} (${block.label})\nUtterances: ${block.utteranceIndexes.join(", ")}\nTranscript:\n${truncate(block.transcript, 3200)}`
      )
      .join("\n\n")
  ].join("\n");

  const payload = await callLlmJson<MeetingSummaryPayload>(prompt, summarySchema);
  return {
    summaryText: payload.summaryText.trim(),
    highlights: uniqueStrings(payload.highlights.map((item) => item.trim()).filter(Boolean))
  };
}

async function extractActionItems(
  meeting: MeetingRecord,
  groupedSpeakers: GroupedSpeakerBlock[],
  speakerIdentities: MeetingSpeakerIdentityRecord[],
  employees: EmployeeRecord[]
) {
  const employeeRoster = employees.map((employee) => employee.name).join(", ");
  const speakerRoster = speakerIdentities
    .map((identity) => `Speaker ${identity.speaker}: ${identity.assigned_name ?? "Unknown"} (${identity.assignment_type})`)
    .join("\n");
  const results: Array<{ sourceSpeaker: number; item: ActionItemExtraction }> = [];

  for (const block of groupedSpeakers) {
    const prompt = [
      "Extract only explicit action items from this single speaker's utterances.",
      "Action items include direct asks, assignments, and explicit self-commitments.",
      "If the work is only discussed generally, do not create an action item.",
      "Every field must be grounded in proof utterance indexes from this speaker block.",
      "Use doerReferenceType=self when the speaker commits to doing the work themselves.",
      "Use doerReferenceType=named_person only when a specific person is explicitly asked or assigned.",
      "Use doerReferenceType=unknown if the action item is explicit but the doer is not clear.",
      "Only include howTo or howNotTo lists when explicitly stated.",
      `Meeting title: ${meeting.title}`,
      `Meeting time: ${meeting.meeting_at.toISOString()}`,
      `Known employee roster: ${employeeRoster}`,
      `Known speaker identities:\n${speakerRoster}`,
      `Current speaker: Speaker ${block.speaker} (${block.label})`,
      `Utterance indexes: ${block.utteranceIndexes.join(", ")}`,
      `Transcript:\n${truncate(block.transcript, 4200)}`
    ].join("\n");

    const payload = await callLlmJson<{ actionItems: ActionItemExtraction[] }>(prompt, actionItemsSchema);

    for (const item of payload.actionItems) {
      if (!item.title.trim() || item.proofUtteranceIndexes.length === 0) {
        continue;
      }

      results.push({
        sourceSpeaker: block.speaker,
        item: {
          ...item,
          title: item.title.trim(),
          description: item.description.trim(),
          doerName: item.doerName?.trim() || null,
          reportToName: item.reportToName?.trim() || null,
          deadlineText: item.deadlineText?.trim() || null,
          howTo: uniqueStrings(item.howTo.map((entry) => entry.trim()).filter(Boolean)),
          howNotTo: uniqueStrings(item.howNotTo.map((entry) => entry.trim()).filter(Boolean)),
          proofUtteranceIndexes: [...new Set(item.proofUtteranceIndexes)].sort((left, right) => left - right),
          confidence: clamp(item.confidence, 0, 1),
          reason: item.reason.trim()
        }
      });
    }
  }

  return results;
}

async function enrichActionItemsWithOwnerHistory(
  actionItems: ResolvedActionItem[],
  meeting: MeetingRecord,
  groupedSpeakers: GroupedSpeakerBlock[],
  speakerIdentities: MeetingSpeakerIdentityRecord[],
  employees: EmployeeRecord[],
  priorActionItems: GlobalActionItemRow[],
  priorProjects: ActionItemProjectRecord[],
  priorMeetings: MeetingRecord[]
) {
  const groupedSpeakerById = new Map(groupedSpeakers.map((group) => [group.speaker, group]));

  return Promise.all(
    actionItems.map(async (item) => {
      if (item.doerEmployeeId || item.doerSpeaker !== null) {
        return finalizeResolvedActionItem(item, speakerIdentities, employees);
      }

      const sourceGroup = groupedSpeakerById.get(item.sourceSpeaker) ?? null;
      const historicalContext = buildHistoricalActionItemContext(
        item,
        meeting,
        priorActionItems,
        priorProjects,
        priorMeetings
      );
      const ownerCandidates = buildOwnerFitCandidates(item, employees, item.sourceIdentity);

      if (ownerCandidates.length === 0) {
        return finalizeResolvedActionItem(item, speakerIdentities, employees);
      }

      const ownerFit = await inferActionItemOwnerWithHistory(item, meeting, sourceGroup, ownerCandidates, historicalContext);
      if (!ownerFit || !ownerFit.employeeId || ownerFit.confidence < 0.78) {
        return finalizeResolvedActionItem(item, speakerIdentities, employees);
      }

      const employee = employees.find((candidate) => candidate.id === ownerFit.employeeId) ?? null;
      if (!employee) {
        return finalizeResolvedActionItem(item, speakerIdentities, employees);
      }

      return finalizeResolvedActionItem(
        {
          ...item,
          doerEmployeeId: employee.id,
          doerSpeaker: null,
          doerName: employee.name,
          status: "assigned",
          ownerResolutionSource: ownerFit.historicalContextUsed ? "ai_with_history" : "ai_best_fit",
          historicalContextUsed: ownerFit.historicalContextUsed,
          historicalContextSummary: ownerFit.historicalContextSummary,
          debug: {
            ...item.debug,
            ownerFit: {
              employeeId: employee.id,
              employeeName: employee.name,
              confidence: ownerFit.confidence,
              reason: ownerFit.reason,
              historicalContextUsed: ownerFit.historicalContextUsed,
              historicalContextSummary: ownerFit.historicalContextSummary
            }
          }
        },
        speakerIdentities,
        employees
      );
    })
  );
}

async function inferActionItemOwnerWithHistory(
  actionItem: ResolvedActionItem,
  meeting: MeetingRecord,
  sourceGroup: GroupedSpeakerBlock | null,
  candidates: EmployeeRecord[],
  historicalContext: HistoricalActionItemContext[]
) {
  const prompt = [
    "You assign the best-fit owner for an explicit action item conservatively.",
    "Current-meeting explicit evidence always wins over historical context.",
    "Use historical context only to break ties or raise confidence when the current meeting alone is insufficient.",
    "Return employeeId=null if the best fit is not strong and unique.",
    `Meeting title: ${meeting.title}`,
    `Meeting time: ${meeting.meeting_at.toISOString()}`,
    `Action item title: ${actionItem.title}`,
    `Action item description: ${actionItem.description}`,
    `Current doer signal: ${actionItem.doerName ?? "none"}`,
    `How to: ${actionItem.howTo.join(" | ") || "none"}`,
    `How not to: ${actionItem.howNotTo.join(" | ") || "none"}`,
    `Proof: ${actionItem.proof.map((proof) => `[#${proof.utteranceIndex}] ${proof.excerpt}`).join(" | ")}`,
    `Source speaker: ${
      typeof actionItem.sourceIdentity?.assignedName === "string" ? actionItem.sourceIdentity.assignedName : `Speaker ${actionItem.sourceSpeaker}`
    }`,
    sourceGroup
      ? `Source speaker grouped utterances:\n${truncate(sourceGroup.transcript, 2800)}`
      : "Source speaker grouped utterances: unavailable",
    "Candidate employees:",
    candidates
      .map(
        (employee) =>
          `- ${employee.id}: ${employee.name} | ${employee.position} | ${employee.department} | manager=${employee.manager_id ?? "none"} | expertise=${normalizeStringArray(employee.expertise_tags).join(", ") || "none"} | keywords=${normalizeStringArray(employee.project_keywords).join(", ") || "none"} | summary=${employee.profile_summary ?? "none"}`
      )
      .join("\n"),
    historicalContext.length > 0
      ? `Relevant prior meeting context:\n${historicalContext
          .map(
            (context) =>
              `- ${context.meetingTitle} (${context.meetingAt}) because ${context.reason}\n  Action items: ${context.actionItems
                .map(
                  (item) =>
                    `${item.title} -> ${item.doerName ?? "unknown"} [source=${item.ownerResolutionSource ?? "unknown"}${
                      item.manualOverrideSummary ? `, override=${item.manualOverrideSummary}` : ""
                    }]`
                )
                .join(" | ") || "none"}\n  Projects: ${context.projects
                .map((project) => `${project.title} -> ${project.doerName ?? "unknown"} (${project.timelineHighlights.join("; ")})`)
                .join(" | ") || "none"}`
          )
          .join("\n\n")}`
      : "Relevant prior meeting context: none"
  ].join("\n");

  const payload = await callLlmJson<OwnerFitDecision>(prompt, ownerFitSchema);
  return {
    employeeId: payload.employeeId,
    confidence: clamp(payload.confidence, 0, 1),
    reason: payload.reason.trim(),
    historicalContextUsed: Boolean(payload.historicalContextUsed),
    historicalContextSummary: uniqueStrings(payload.historicalContextSummary.map((item) => item.trim()).filter(Boolean))
  } satisfies OwnerFitDecision;
}

function buildHistoricalActionItemContext(
  actionItem: ResolvedActionItem,
  meeting: MeetingRecord,
  priorActionItems: GlobalActionItemRow[],
  priorProjects: ActionItemProjectRecord[],
  priorMeetings: MeetingRecord[]
) {
  const currentSourceName =
    typeof actionItem.sourceIdentity?.assignedName === "string" ? actionItem.sourceIdentity.assignedName : null;
  const currentTopicText = `${actionItem.title} ${actionItem.description}`;
  const candidates = new Map<
    string,
    HistoricalActionItemContext & { score: number; actionItemIds: Set<string> }
  >();

  for (const prior of priorActionItems) {
    if (prior.meeting_at.getTime() >= meeting.meeting_at.getTime()) {
      continue;
    }

    const reasons: string[] = [];
    let score = 0;
    const priorSourceIdentity =
      typeof prior.source_identity_json === "object" && prior.source_identity_json && !Array.isArray(prior.source_identity_json)
        ? (prior.source_identity_json as Record<string, unknown>)
        : {};
    const priorSourceName =
      typeof priorSourceIdentity.assignedName === "string" ? priorSourceIdentity.assignedName : null;

    if (currentSourceName && priorSourceName && normalizeText(currentSourceName) === normalizeText(priorSourceName)) {
      reasons.push("same source speaker");
      score += 3;
    }

    if (
      actionItem.doerName &&
      prior.doer_name &&
      (normalizeText(actionItem.doerName) === normalizeText(prior.doer_name) ||
        fuzzySimilarity(normalizeText(actionItem.doerName), normalizeText(prior.doer_name)) >= 0.84)
    ) {
      reasons.push("same possible doer");
      score += 4;
    }

    if (topicOverlap(currentTopicText, `${prior.title} ${prior.description}`) >= 2) {
      reasons.push("same topic cluster");
      score += 2;
    }

    if (score === 0) {
      continue;
    }

    const key = prior.meeting_id;
    const meetingRecord = priorMeetings.find((candidate) => candidate.id === prior.meeting_id);
    const bucket =
      candidates.get(key) ??
      {
        meetingId: prior.meeting_id,
        meetingTitle: meetingRecord?.title ?? prior.meeting_title,
        meetingAt: (meetingRecord?.meeting_at ?? prior.meeting_at).toISOString(),
        reason: reasons.join(", "),
        actionItems: [],
        projects: [],
        score: 0,
        actionItemIds: new Set<string>()
      };

    bucket.score += score;
    bucket.reason = uniqueStrings([...bucket.reason.split(", ").filter(Boolean), ...reasons]).join(", ");
    if (!bucket.actionItemIds.has(prior.id)) {
      bucket.actionItems.push({
        title: prior.title,
        description: prior.description,
        doerName: prior.doer_name,
        doerEmployeeId: prior.doer_employee_id,
        ownerResolutionSource: prior.owner_resolution_source ?? null,
        reviewStatus: prior.review_status,
        manualOverrideSummary: summarizeManualOverride(prior.manual_override_json)
      });
      bucket.actionItemIds.add(prior.id);
    }
    candidates.set(key, bucket);
  }

  const selected = [...candidates.values()]
    .sort((left, right) => {
      const dateDiff = new Date(right.meetingAt).getTime() - new Date(left.meetingAt).getTime();
      return right.score - left.score || dateDiff;
    })
    .slice(0, 5);

  for (const context of selected) {
    const relatedProjects = priorProjects.filter(
      (project) =>
        normalizeTimelineArray(project.timeline_json).some((entry) => entry.meetingId === context.meetingId) &&
        (topicOverlap(currentTopicText, `${project.title} ${project.summary}`) >= 2 ||
          Boolean(
            actionItem.doerName &&
              project.doer_name &&
              fuzzySimilarity(normalizeText(actionItem.doerName), normalizeText(project.doer_name)) >= 0.84
          ))
    );

    context.projects = relatedProjects.slice(0, 2).map((project) => ({
      title: project.title,
      summary: project.summary,
      doerName: project.doer_name,
      timelineHighlights: normalizeTimelineArray(project.timeline_json)
        .slice(0, 3)
        .map((entry) => `${entry.meetingTitle}: ${entry.title}`)
    }));
  }

  return selected.map(({ score: _score, actionItemIds: _actionItemIds, ...context }) => context);
}

function buildOwnerFitCandidates(
  actionItem: ResolvedActionItem,
  employees: EmployeeRecord[],
  sourceIdentity: ReturnType<typeof mapMeetingSpeakerIdentity> | null
) {
  const currentTopicText = `${actionItem.title} ${actionItem.description} ${actionItem.howTo.join(" ")} ${actionItem.howNotTo.join(" ")}`;
  const sourceDepartment =
    sourceIdentity && typeof sourceIdentity.resolvedDepartment === "string"
      ? normalizeText(sourceIdentity.resolvedDepartment)
      : "";

  return employees
    .map((employee) => {
      let score = 0;
      const normalizedName = normalizeText(employee.name);

      if (actionItem.doerName) {
        const similarity = fuzzySimilarity(normalizeText(actionItem.doerName), normalizedName);
        if (similarity >= 0.9) {
          score += 6;
        } else if (similarity >= 0.82) {
          score += 4;
        }
      }

      score += topicOverlap(currentTopicText, normalizeStringArray(employee.expertise_tags).join(" ")) * 2;
      score += topicOverlap(currentTopicText, normalizeStringArray(employee.project_keywords).join(" ")) * 2;
      score += topicOverlap(currentTopicText, employee.profile_summary ?? "");

      if (sourceDepartment && normalizeText(employee.department) === sourceDepartment) {
        score += 1;
      }

      return { employee, score };
    })
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score || left.employee.name.localeCompare(right.employee.name))
    .slice(0, 8)
    .map((candidate) => candidate.employee);
}

async function persistMeetingInsights(
  meetingId: string,
  summaryPayload: MeetingSummaryPayload,
  groupedSpeakers: GroupedSpeakerBlock[],
  actionItems: ResolvedActionItem[]
) {
  const client = await pool.connect();
  const existingActionItems = await loadMeetingActionItems(meetingId);
  const existingByKey = new Map(
    existingActionItems.map((item) => [actionItemPersistenceKeyFromRecord(item), item] as const)
  );

  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM meeting_summaries WHERE meeting_id = $1", [meetingId]);
    await client.query(
      `
        DELETE FROM action_item_project_links
        WHERE action_item_id IN (
          SELECT id
          FROM meeting_action_items
          WHERE meeting_id = $1
        )
      `,
      [meetingId]
    );
    await client.query("DELETE FROM meeting_action_items WHERE meeting_id = $1", [meetingId]);

    await client.query(
      `
        INSERT INTO meeting_summaries (
          id,
          meeting_id,
          summary_text,
          highlights_json,
          grouped_speakers_json,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, NOW(), NOW())
      `,
      [
        randomUUID(),
        meetingId,
        summaryPayload.summaryText,
        JSON.stringify(summaryPayload.highlights),
        JSON.stringify(groupedSpeakers)
      ]
    );

    for (const item of actionItems) {
      const existing = existingByKey.get(actionItemPersistenceKeyFromResolved(item)) ?? null;
      const completionStatus = existing?.completion_status ?? item.completionStatus;
      const completedAt = existing?.completed_at ?? item.completedAt;

      await client.query(
        `
          INSERT INTO meeting_action_items (
            id,
            meeting_id,
            source_speaker,
            source_identity_json,
            title,
            description,
            doer_employee_id,
          doer_speaker,
          doer_name,
          report_to_employee_id,
          report_to_name,
          report_to_people_json,
          deadline_text,
          deadline_at,
          how_to_json,
          how_not_to_json,
          proof_json,
          confidence,
          status,
          completion_status,
          completed_at,
          needs_review,
          review_status,
          flag_reasons_json,
          owner_resolution_source,
          deadline_resolution_source,
          historical_context_used,
          historical_context_summary_json,
          manual_override_json,
          debug_json,
          created_at,
          updated_at
        )
        VALUES (
          $1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14,
          $15::jsonb, $16::jsonb, $17::jsonb, $18, $19, $20, $21, $22, $23, $24::jsonb, $25, $26, $27, $28::jsonb, $29::jsonb, $30::jsonb, NOW(), NOW()
        )
      `,
        [
          item.id,
          item.meetingId,
          item.sourceSpeaker,
          JSON.stringify(item.sourceIdentity ?? {}),
          item.title,
          item.description,
          item.doerEmployeeId,
          item.doerSpeaker,
          item.doerName,
          item.reportToEmployeeId,
          item.reportToName,
          JSON.stringify(item.reportTo),
          item.deadlineText,
          item.deadlineAt,
          JSON.stringify(item.howTo),
          JSON.stringify(item.howNotTo),
          JSON.stringify(item.proof),
          item.confidence,
          item.status,
          completionStatus,
          completedAt,
          item.needsReview,
          item.reviewStatus,
          JSON.stringify(item.flagReasons),
          item.ownerResolutionSource,
          item.deadlineResolutionSource,
          item.historicalContextUsed,
          JSON.stringify(item.historicalContextSummary),
          JSON.stringify(item.manualOverride),
          JSON.stringify(item.debug)
        ]
      );
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function actionItemPersistenceKeyFromResolved(item: ResolvedActionItem) {
  const proofIndexes = item.proof.map((proof) => proof.utteranceIndex).sort((left, right) => left - right);
  return `${item.sourceSpeaker}|${normalizeText(item.title)}|${normalizeText(item.description)}|${proofIndexes.join(",")}`;
}

function actionItemPersistenceKeyFromRecord(item: MeetingActionItemRecord) {
  const proofIndexes = normalizeProof(item.proof_json)
    .map((proof) => proof.utteranceIndex)
    .sort((left, right) => left - right);
  return `${item.source_speaker}|${normalizeText(item.title)}|${normalizeText(item.description)}|${proofIndexes.join(",")}`;
}

export async function rebuildActionItemProjects() {
  const [actionItems, meetings] = await Promise.all([loadAllActionItems(), loadMeetingsForInsights()]);
  const clusters = buildProjectClusters(actionItems, meetings);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM action_item_project_links");
    await client.query("DELETE FROM action_item_projects");

    for (const cluster of clusters) {
      await client.query(
        `
          INSERT INTO action_item_projects (
            id,
            doer_employee_id,
            doer_name,
            title,
            summary,
            topic_key,
            start_at,
            latest_at,
            timeline_json,
            proof_json,
            created_at,
            updated_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, NOW(), NOW())
        `,
        [
          cluster.id,
          cluster.doerEmployeeId,
          cluster.doerName,
          cluster.title,
          cluster.summary,
          cluster.topicKey,
          cluster.startAt,
          cluster.latestAt,
          JSON.stringify(cluster.timeline),
          JSON.stringify(cluster.proof)
        ]
      );

      for (const actionItemId of cluster.actionItemIds) {
        await client.query(
          `
            INSERT INTO action_item_project_links (
              id,
              project_id,
              action_item_id,
              created_at
            )
            VALUES ($1, $2, $3, NOW())
          `,
          [randomUUID(), cluster.id, actionItemId]
        );
      }
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function loadMeeting(meetingId: string) {
  const result = await pool.query<MeetingRecord>(
    `
      SELECT *
      FROM meetings
      WHERE id = $1
      LIMIT 1
    `,
    [meetingId]
  );

  return result.rows[0] ?? null;
}

async function loadMeetingUtterances(meetingId: string) {
  const result = await pool.query<MeetingUtteranceRecord>(
    `
      SELECT *
      FROM meeting_utterances
      WHERE meeting_id = $1
      ORDER BY utterance_index ASC
    `,
    [meetingId]
  );

  return result.rows;
}

async function loadMeetingSpeakerIdentities(meetingId: string) {
  const result = await pool.query<MeetingSpeakerIdentityRecord>(
    `
      SELECT *
      FROM meeting_speaker_identities
      WHERE meeting_id = $1
      ORDER BY speaker ASC
    `,
    [meetingId]
  );

  return result.rows;
}

async function loadEmployees() {
  const result = await pool.query<EmployeeRecord>(
    `
      SELECT *
      FROM employees
      ORDER BY is_seed_admin DESC, name ASC
    `
  );

  return result.rows.filter((employee) => !employee.is_seed_admin);
}

async function loadMeetingSummary(meetingId: string) {
  const result = await pool.query<MeetingSummaryRecord>(
    `
      SELECT *
      FROM meeting_summaries
      WHERE meeting_id = $1
      LIMIT 1
    `,
    [meetingId]
  );

  return result.rows[0] ?? null;
}

async function loadMeetingActionItems(meetingId: string) {
  const result = await pool.query<MeetingActionItemRecord>(
    `
      SELECT *
      FROM meeting_action_items
      WHERE meeting_id = $1
      ORDER BY created_at ASC, title ASC
    `,
    [meetingId]
  );

  return result.rows;
}

async function loadActionItemById(actionItemId: string) {
  const result = await pool.query<MeetingActionItemRecord>(
    `
      SELECT *
      FROM meeting_action_items
      WHERE id = $1
      LIMIT 1
    `,
    [actionItemId]
  );

  return result.rows[0] ?? null;
}

async function loadAllActionItems() {
  const result = await pool.query<GlobalActionItemRow>(
    `
      SELECT
        action_item.*,
        meeting.title AS meeting_title,
        meeting.meeting_at AS meeting_at
      FROM meeting_action_items AS action_item
      INNER JOIN meetings AS meeting ON meeting.id = action_item.meeting_id
      ORDER BY meeting.meeting_at ASC, action_item.created_at ASC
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

async function loadProjectsForMeeting(meetingId: string) {
  const result = await pool.query<ActionItemProjectRecord>(
    `
      SELECT DISTINCT project.*
      FROM action_item_projects AS project
      INNER JOIN action_item_project_links AS link ON link.project_id = project.id
      INNER JOIN meeting_action_items AS action_item ON action_item.id = link.action_item_id
      WHERE action_item.meeting_id = $1
      ORDER BY project.latest_at DESC NULLS LAST, project.created_at DESC
    `,
    [meetingId]
  );

  return result.rows;
}

async function loadMeetingsForInsights() {
  const result = await pool.query<MeetingRecord>(
    `
      SELECT *
      FROM meetings
      ORDER BY meeting_at ASC
    `
  );

  return result.rows;
}

async function loadAllSpeakerIdentities() {
  const result = await pool.query<MeetingSpeakerIdentityRecord>(
    `
      SELECT *
      FROM meeting_speaker_identities
      ORDER BY meeting_id ASC, speaker ASC
    `
  );

  return result.rows;
}

async function loadSpeakerIdentitiesForMeeting(meetingId: string) {
  const result = await pool.query<MeetingSpeakerIdentityRecord>(
    `
      SELECT *
      FROM meeting_speaker_identities
      WHERE meeting_id = $1
      ORDER BY speaker ASC
    `,
    [meetingId]
  );

  return result.rows;
}

async function loadSpeakerIdentitiesForActionItem(actionItemId: string) {
  const result = await pool.query<MeetingSpeakerIdentityRecord>(
    `
      SELECT identity.*
      FROM meeting_speaker_identities AS identity
      INNER JOIN meeting_action_items AS action_item ON action_item.meeting_id = identity.meeting_id
      WHERE action_item.id = $1
      ORDER BY identity.speaker ASC
    `,
    [actionItemId]
  );

  return result.rows;
}

function buildProof(
  proofUtteranceIndexes: number[],
  utterances: MeetingUtteranceRecord[],
  speakerIdentities: MeetingSpeakerIdentityRecord[]
) {
  return proofUtteranceIndexes
    .map((utteranceIndex) => {
      const utterance = utterances.find((item) => item.utterance_index === utteranceIndex);

      if (!utterance || !isNumber(utterance.speaker)) {
        return null;
      }

      const identity = speakerIdentities.find((item) => item.speaker === utterance.speaker) ?? null;

      return {
        utteranceIndex,
        excerpt: truncate(utterance.transcript, 240),
        speaker: utterance.speaker,
        speakerName: identity?.assigned_name ?? null,
        assignmentType: identity?.assignment_type ?? "unresolved"
      } satisfies ActionItemProof;
    })
    .filter((item): item is ActionItemProof => item !== null);
}

function resolvePersonReference(
  rawName: string | null,
  referenceType: "self" | "named_person" | "unknown",
  sourceSpeaker: number,
  speakerIdentities: MeetingSpeakerIdentityRecord[],
  employees: EmployeeRecord[]
) {
  if (referenceType === "self") {
    const identity = speakerIdentities.find((item) => item.speaker === sourceSpeaker) ?? null;

    if (!identity) {
      return {
        employeeId: null,
        employeeName: null,
        speaker: sourceSpeaker,
        speakerName: null,
        name: rawName,
        basis: "self_speaker"
      };
    }

    if (identity.assignment_type === "employee" && identity.employee_id) {
      return {
        employeeId: identity.employee_id,
        employeeName: identity.assigned_name,
        speaker: sourceSpeaker,
        speakerName: identity.assigned_name,
        name: identity.assigned_name,
        basis: "self_employee"
      };
    }

    return {
      employeeId: null,
      employeeName: null,
      speaker: sourceSpeaker,
      speakerName: identity.assigned_name,
      name: identity.assigned_name,
      basis: "self_speaker"
    };
  }

  const name = rawName?.trim() ?? "";

  if (!name) {
    return {
      employeeId: null,
      employeeName: null,
      speaker: null,
      speakerName: null,
      name: null,
      basis: "unknown"
    };
  }

  const exactEmployee = employees.find((employee) => normalizeText(employee.name) === normalizeText(name));
  if (exactEmployee) {
    return {
      employeeId: exactEmployee.id,
      employeeName: exactEmployee.name,
      speaker: null,
      speakerName: null,
      name: exactEmployee.name,
      basis: "exact_employee"
    };
  }

  const exactSpeaker = speakerIdentities.find(
    (identity) => Boolean(identity.assigned_name) && normalizeText(identity.assigned_name ?? "") === normalizeText(name)
  );
  if (exactSpeaker) {
    return {
      employeeId: exactSpeaker.employee_id,
      employeeName: exactSpeaker.assigned_name,
      speaker: exactSpeaker.speaker,
      speakerName: exactSpeaker.assigned_name,
      name: exactSpeaker.assigned_name,
      basis: "exact_speaker"
    };
  }

  const fuzzy = findBestEmployeeNameMatch(name, employees);
  if (fuzzy && fuzzy.similarity >= 0.84 && fuzzy.margin >= 0.06) {
    return {
      employeeId: fuzzy.employee.id,
      employeeName: fuzzy.employee.name,
      speaker: null,
      speakerName: null,
      name: fuzzy.employee.name,
      basis: "fuzzy_employee"
    };
  }

  return {
    employeeId: null,
    employeeName: null,
    speaker: null,
    speakerName: null,
    name,
    basis: "unresolved_name"
  };
}

function finalizeResolvedActionItem(
  item: ResolvedActionItem,
  speakerIdentities: MeetingSpeakerIdentityRecord[],
  employees: EmployeeRecord[]
): ResolvedActionItem {
  const reportTo = buildReportToPeople(item, speakerIdentities, employees);
  const flagReasons = buildActionItemFlagReasons(item, reportTo);
  const needsReview = flagReasons.length > 0;
  const status: ResolvedActionItem["status"] =
    item.doerEmployeeId || item.doerSpeaker !== null ? "assigned" : "unresolved";
  const reviewStatus: ResolvedActionItem["reviewStatus"] =
    item.reviewStatus === "edited" ? "edited" : needsReview ? "pending" : "accepted";

  return {
    ...item,
    reportTo,
    reportToEmployeeId: reportTo[0]?.employeeId ?? null,
    reportToName: reportTo[0]?.name ?? null,
    status,
    needsReview,
    reviewStatus,
    flagReasons
  };
}

function buildReportToPeople(
  item: ResolvedActionItem,
  speakerIdentities: MeetingSpeakerIdentityRecord[],
  employees: EmployeeRecord[]
) {
  const reportTo: ReportToPerson[] = [];

  if (item.explicitReportToEmployeeId || item.explicitReportToName) {
    reportTo.push({
      employeeId: item.explicitReportToEmployeeId,
      name: item.explicitReportToName ?? "Assigned",
      kind: "explicit"
    });
  } else {
    if (item.doerEmployeeId) {
      const doerEmployee = employees.find((employee) => employee.id === item.doerEmployeeId) ?? null;
      if (doerEmployee?.manager_id) {
        const manager = employees.find((employee) => employee.id === doerEmployee.manager_id) ?? null;
        if (manager) {
          reportTo.push({
            employeeId: manager.id,
            name: manager.name,
            kind: "manager_fallback"
          });
        }
      }
    }

    const sourceSpeakerIdentity =
      speakerIdentities.find((identity) => identity.speaker === item.sourceSpeaker) ?? null;
    const sourceEmployeeId = sourceSpeakerIdentity?.employee_id ?? null;
    const sourceName = sourceSpeakerIdentity?.assigned_name ?? null;
    const sameAsDoer =
      (item.doerEmployeeId && sourceEmployeeId && item.doerEmployeeId === sourceEmployeeId) ||
      (!!item.doerName && !!sourceName && normalizeText(item.doerName) === normalizeText(sourceName));

    if (!sameAsDoer && sourceName) {
      reportTo.push({
        employeeId: sourceEmployeeId,
        name: sourceName,
        kind: "speaker_fallback"
      });
    }
  }

  return dedupeReportToPeople(reportTo);
}

function buildActionItemFlagReasons(item: ResolvedActionItem, reportTo: ReportToPerson[]) {
  const reasons: string[] = [];

  if (item.ownerResolutionSource === "fuzzy_match") {
    reasons.push("Owner inferred from fuzzy name matching.");
  }
  if (item.ownerResolutionSource === "ai_best_fit") {
    reasons.push("Owner inferred by AI best-fit matching.");
  }
  if (item.ownerResolutionSource === "ai_with_history") {
    reasons.push("Owner inferred from prior meeting context.");
  }
  if (item.ownerResolutionSource === "unresolved_named") {
    reasons.push("Owner is a named person who does not map to a current employee.");
  }
  if (item.ownerResolutionSource === "unresolved_unknown") {
    reasons.push("Owner is still unresolved.");
  }
  if (item.deadlineResolutionSource === "default_one_week") {
    reasons.push("Deadline defaulted to 1 week after the meeting.");
  }
  if (
    !item.explicitReportToEmployeeId &&
    !item.explicitReportToName &&
    reportTo.some((person) => person.kind === "manager_fallback" || person.kind === "speaker_fallback")
  ) {
    reasons.push("Report-to was inferred from hierarchy or speaker context.");
  }
  if (item.historicalContextUsed && !reasons.includes("Owner inferred from prior meeting context.")) {
    reasons.push("Prior meeting context contributed to the owner decision.");
  }

  return uniqueStrings(reasons);
}

function buildSubordinateEmployees(employees: EmployeeRecord[], managerId: string) {
  const byManager = new Map<string, EmployeeRecord[]>();

  for (const employee of employees) {
    if (!employee.manager_id) {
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

  return subordinates.sort((left, right) => left.name.localeCompare(right.name));
}

function buildEmployeeProjectBundles(
  actionItems: ReturnType<typeof mapMeetingActionItem>[],
  projects: ReturnType<typeof mapActionItemProject>[]
): EmployeeProjectBundle[] {
  const actionItemsById = new Map(actionItems.map((item) => [item.id, item] as const));
  const projectBundles: EmployeeProjectBundle[] = [];
  const includedActionIds = new Set<string>();

  for (const project of projects) {
    const projectActionItems = project.timeline
      .map((entry) => actionItemsById.get(entry.actionItemId))
      .filter((item): item is ReturnType<typeof mapMeetingActionItem> => Boolean(item));

    if (projectActionItems.length === 0) {
      continue;
    }

    projectActionItems.forEach((item) => includedActionIds.add(item.id));
    projectBundles.push({
      project,
      actionItems: sortMappedActionItems(projectActionItems),
      sortDeadlineAt: earliestActionItemDeadline(projectActionItems)
    });
  }

  const standalone = actionItems.filter((item) => !includedActionIds.has(item.id));
  if (standalone.length > 0) {
    projectBundles.push({
      project: null,
      actionItems: sortMappedActionItems(standalone),
      sortDeadlineAt: earliestActionItemDeadline(standalone)
    });
  }

  return projectBundles.sort((left, right) => compareDeadlineStrings(left.sortDeadlineAt, right.sortDeadlineAt));
}

function sortMappedActionItems(actionItems: ReturnType<typeof mapMeetingActionItem>[]) {
  return [...actionItems].sort((left, right) => {
    const completionDiff =
      Number(left.completionStatus === "completed") - Number(right.completionStatus === "completed");
    if (completionDiff !== 0) {
      return completionDiff;
    }

    return compareDeadlineStrings(left.deadlineAt, right.deadlineAt) || left.title.localeCompare(right.title);
  });
}

function earliestActionItemDeadline(actionItems: ReturnType<typeof mapMeetingActionItem>[]) {
  const sortedDeadlines = actionItems
    .map((item) => item.deadlineAt)
    .filter((item): item is string => Boolean(item))
    .sort((left, right) => new Date(left).getTime() - new Date(right).getTime());

  return sortedDeadlines[0] ?? null;
}

function resolveOwnerResolutionSource(basis: string) {
  switch (basis) {
    case "self_employee":
    case "exact_employee":
      return "explicit_employee";
    case "self_speaker":
    case "exact_speaker":
      return "explicit_speaker";
    case "fuzzy_employee":
      return "fuzzy_match";
    case "unresolved_name":
      return "unresolved_named";
    default:
      return "unresolved_unknown";
  }
}

function normalizeDeadline(meetingAt: Date, deadlineText: string | null) {
  if (!deadlineText) {
    const value = new Date(meetingAt);
    value.setUTCDate(value.getUTCDate() + 7);
    return {
      text: "1 week after meeting",
      date: value,
      source: "default_one_week"
    } as const;
  }

  const normalized = deadlineText.trim().toLowerCase();
  if (!normalized) {
    const value = new Date(meetingAt);
    value.setUTCDate(value.getUTCDate() + 7);
    return {
      text: "1 week after meeting",
      date: value,
      source: "default_one_week"
    } as const;
  }

  const explicitDate = new Date(deadlineText);
  if (!Number.isNaN(explicitDate.getTime())) {
    return {
      text: deadlineText.trim(),
      date: explicitDate,
      source: "explicit"
    } as const;
  }

  if (/\bnext week\b/.test(normalized)) {
    const value = new Date(meetingAt);
    value.setUTCDate(value.getUTCDate() + 7);
    return {
      text: deadlineText.trim(),
      date: value,
      source: "explicit"
    } as const;
  }

  if (/\bend of quarter\b/.test(normalized)) {
    return {
      text: deadlineText.trim(),
      date: endOfQuarter(meetingAt),
      source: "explicit"
    } as const;
  }

  if (/\bend of month\b/.test(normalized)) {
    return {
      text: deadlineText.trim(),
      date: new Date(Date.UTC(meetingAt.getUTCFullYear(), meetingAt.getUTCMonth() + 1, 0)),
      source: "explicit"
    } as const;
  }

  const byWeekday = normalized.match(/\bby (monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/);
  if (byWeekday) {
    return {
      text: deadlineText.trim(),
      date: nextWeekday(meetingAt, byWeekday[1]),
      source: "explicit"
    } as const;
  }

  if (/\btomorrow\b/.test(normalized)) {
    const value = new Date(meetingAt);
    value.setUTCDate(value.getUTCDate() + 1);
    return {
      text: deadlineText.trim(),
      date: value,
      source: "explicit"
    } as const;
  }

  if (/\btoday\b/.test(normalized)) {
    return {
      text: deadlineText.trim(),
      date: new Date(meetingAt),
      source: "explicit"
    } as const;
  }

  const value = new Date(meetingAt);
  value.setUTCDate(value.getUTCDate() + 7);
  return {
    text: "1 week after meeting",
    date: value,
    source: "default_one_week"
  } as const;
}

function identityLabel(identity: MeetingSpeakerIdentityRecord | null, speaker: number) {
  if (!identity) {
    return `Speaker ${speaker}`;
  }

  if (identity.assignment_type === "employee" && identity.assigned_name) {
    return identity.assigned_name;
  }

  if (identity.assignment_type === "department" && identity.resolved_department) {
    return `Dept: ${identity.resolved_department}`;
  }

  return identity.assigned_name ?? `Speaker ${speaker}`;
}

function ensureNode(map: Map<string, GraphNodePayload>, node: GraphNodePayload) {
  if (!map.has(node.id)) {
    map.set(node.id, node);
  }

  return map.get(node.id)!;
}

function ensureEdge(map: Map<string, GraphEdgePayload>, edge: GraphEdgePayload) {
  if (!map.has(edge.id)) {
    map.set(edge.id, edge);
  }

  return map.get(edge.id)!;
}

function ensureDoerNode(
  map: Map<string, GraphNodePayload>,
  item: MeetingActionItemRecord | GlobalActionItemRow,
  proof: ActionItemProof[]
) {
  if (item.doer_employee_id) {
    return ensureNode(map, {
      id: `doer:employee:${item.doer_employee_id}`,
      type: "doer",
      label: item.doer_name ?? "Assigned employee",
      meta: ["Employee doer"],
      proof,
      data: {
        employeeId: item.doer_employee_id,
        doerName: item.doer_name
      }
    });
  }

  if (item.doer_name) {
    return ensureNode(map, {
      id: `doer:name:${normalizeText(item.doer_name)}`,
      type: "doer",
      label: item.doer_name,
      meta: ["Unresolved doer"],
      proof,
      data: {
        doerName: item.doer_name
      }
    });
  }

  return null;
}

function ensureReportNodes(
  map: Map<string, GraphNodePayload>,
  item: MeetingActionItemRecord | GlobalActionItemRow,
  proof: ActionItemProof[],
  speakerIdentities: MeetingSpeakerIdentityRecord[]
) {
  const people = normalizeReportToPeople(item.report_to_people_json);
  const fallbackPeople =
    people.length > 0
      ? people
      : item.report_to_employee_id || item.report_to_name
        ? [
            {
              employeeId: item.report_to_employee_id,
              name: item.report_to_name ?? "Report to",
              kind: "explicit" as const
            }
          ]
        : [];

  return fallbackPeople.map((person) => {
    if (person.employeeId) {
      return ensureNode(map, {
        id: `doer:employee:${person.employeeId}`,
        type: "doer",
        label: person.name,
        meta: [`Report to · ${person.kind}`],
        proof,
        data: {
          employeeId: person.employeeId,
          doerName: person.name
        }
      });
    }

    const speakerIdentity = speakerIdentities.find(
      (identity) =>
        Boolean(identity.assigned_name) &&
        normalizeText(identity.assigned_name ?? "") === normalizeText(person.name)
    );

    return ensureNode(map, {
      id: `doer:report:${normalizeText(speakerIdentity?.assigned_name ?? person.name)}`,
      type: "doer",
      label: speakerIdentity?.assigned_name ?? person.name,
      meta: [`Report to · ${person.kind}`],
      proof,
      data: {
        doerName: speakerIdentity?.assigned_name ?? person.name
      }
    });
  });
}

function chooseProjectTitle(current: string, incoming: string) {
  return current.length <= incoming.length ? current : incoming;
}

function summarizeProject(current: string, incoming: string) {
  if (normalizeText(current) === normalizeText(incoming)) {
    return current;
  }

  return truncate(`${current} ${incoming}`, 320);
}

function mergeTopicKeys(left: string, right: string) {
  return uniqueStrings([...left.split(" "), ...right.split(" ")]).slice(0, 8).join(" ");
}

function topicTokens(value: string) {
  return uniqueStrings(
    value
      .toLowerCase()
      .split(/[^a-z0-9]+/g)
      .map((token) => token.trim())
      .filter((token) => token.length > 2 && !stopWords.has(token))
  ).slice(0, 8);
}

function topicOverlap(left: string, right: string) {
  const leftTokens = new Set(topicTokens(left));
  const rightTokens = topicTokens(right);
  return rightTokens.filter((token) => leftTokens.has(token)).length;
}

function normalizeProofArray(value: unknown) {
  return Array.isArray(value) ? normalizeProof(value) : [];
}

function normalizeTimelineArray(value: unknown) {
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
          "meetingTitle" in item &&
          "meetingAt" in item &&
          "title" in item
      )
  );
}

function normalizeProof(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter(
    (item): item is ActionItemProof =>
      Boolean(
        item &&
          typeof item === "object" &&
          "utteranceIndex" in item &&
          "excerpt" in item &&
          "speaker" in item &&
          typeof (item as Record<string, unknown>).utteranceIndex === "number" &&
          typeof (item as Record<string, unknown>).excerpt === "string" &&
          typeof (item as Record<string, unknown>).speaker === "number"
      )
  );
}

function normalizeReportToPeople(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter(
    (
      item
    ): item is ReportToPerson =>
      Boolean(
        item &&
          typeof item === "object" &&
          "name" in item &&
          "kind" in item &&
          typeof (item as Record<string, unknown>).name === "string" &&
          typeof (item as Record<string, unknown>).kind === "string"
      )
  );
}

function normalizeStringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

function dedupeReportToPeople(values: ReportToPerson[]) {
  const seen = new Set<string>();
  return values.filter((item) => {
    const key = `${item.employeeId ?? "none"}:${normalizeText(item.name)}:${item.kind}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function uniqueProof(values: ActionItemProof[]) {
  const seen = new Set<string>();
  return values.filter((item) => {
    const key = `${item.utteranceIndex}:${item.speaker}:${item.excerpt}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function minDate(current: Date | null, candidate: Date | null) {
  if (!candidate) {
    return current;
  }

  if (!current) {
    return candidate;
  }

  return current.getTime() <= candidate.getTime() ? current : candidate;
}

function maxDate(current: Date | null, candidate: Date | null) {
  if (!candidate) {
    return current;
  }

  if (!current) {
    return candidate;
  }

  return current.getTime() >= candidate.getTime() ? current : candidate;
}

function summarizeManualOverride(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const reviewNote = typeof (value as Record<string, unknown>).reviewNote === "string"
    ? ((value as Record<string, unknown>).reviewNote as string)
    : null;
  return reviewNote?.trim() || "manual override";
}

function findBestEmployeeNameMatch(name: string, employees: EmployeeRecord[]) {
  const normalized = normalizeText(name);
  const ranked = employees
    .map((employee) => ({
      employee,
      similarity: fuzzySimilarity(normalized, normalizeText(employee.name))
    }))
    .sort((left, right) => right.similarity - left.similarity);

  const best = ranked[0];
  const second = ranked[1];
  if (!best) {
    return null;
  }

  return {
    employee: best.employee,
    similarity: best.similarity,
    margin: best.similarity - (second?.similarity ?? 0)
  };
}

function fuzzySimilarity(left: string, right: string) {
  if (!left || !right) {
    return 0;
  }

  if (left === right) {
    return 1;
  }

  const distance = levenshtein(left, right);
  return 1 - distance / Math.max(left.length, right.length, 1);
}

function levenshtein(left: string, right: string) {
  const matrix = Array.from({ length: left.length + 1 }, () => Array<number>(right.length + 1).fill(0));
  for (let row = 0; row <= left.length; row += 1) {
    matrix[row][0] = row;
  }
  for (let column = 0; column <= right.length; column += 1) {
    matrix[0][column] = column;
  }
  for (let row = 1; row <= left.length; row += 1) {
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      matrix[row][column] = Math.min(
        matrix[row - 1][column] + 1,
        matrix[row][column - 1] + 1,
        matrix[row - 1][column - 1] + cost
      );
    }
  }

  return matrix[left.length][right.length];
}

function normalizeText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function truncate(value: string, maxLength: number) {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength - 1)}…`;
}

function nextWeekday(date: Date, dayName: string) {
  const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const target = days.indexOf(dayName);
  const current = date.getUTCDay();
  let offset = target - current;

  if (offset <= 0) {
    offset += 7;
  }

  const value = new Date(date);
  value.setUTCDate(value.getUTCDate() + offset);
  return value;
}

function endOfQuarter(date: Date) {
  const quarterEndMonth = Math.floor(date.getUTCMonth() / 3) * 3 + 3;
  return new Date(Date.UTC(date.getUTCFullYear(), quarterEndMonth, 0));
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function compareDeadlineStrings(left: string | null, right: string | null) {
  if (left && right) {
    return new Date(left).getTime() - new Date(right).getTime();
  }

  if (left) {
    return -1;
  }

  if (right) {
    return 1;
  }

  return 0;
}

function isNumber(value: number | null): value is number {
  return typeof value === "number" && Number.isFinite(value);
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
  const modelsToTry = [...new Set([config.cerebrasModel, "llama3.1-8b"])];
  let lastError = "Cerebras returned an empty response.";

  for (const model of modelsToTry) {
    const response = await fetchWithTimeout("https://api.cerebras.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.cerebrasApiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.1,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "meeting_insights",
            strict: true,
            schema: normalizeStructuredOutputSchema(responseSchema)
          }
        }
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      lastError = `Cerebras request failed for model ${model}: ${response.status} ${errorText}`;
      if (response.status === 404 && /model_not_found|not_found_error|does not exist/i.test(errorText)) {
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
    const firstMessage = payload.choices?.[0]?.message;
    const text =
      typeof firstMessage?.content === "string"
        ? firstMessage.content.trim()
        : Array.isArray(firstMessage?.content)
          ? firstMessage.content
              .map((part) => part.text ?? "")
              .join("")
              .trim()
          : "";

    if (!text) {
      lastError = `Cerebras returned an empty response for model ${model}.`;
      continue;
    }

    try {
      return parseStructuredJson<T>(text);
    } catch (error) {
      lastError = `Cerebras returned malformed JSON for model ${model}: ${
        error instanceof Error ? error.message : "Unknown parse failure."
      }`;
      continue;
    }
  }

  throw new Error(lastError);
}

function isRetryableOpenRouterError(status: number, errorText: string) {
  if (status === 429 || status >= 500) {
    return true;
  }

  return /temporarily rate-limited|provider returned error|too many requests|upstream/i.test(errorText);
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
            name: "meeting_insights",
            strict: true,
            schema: normalizeStructuredOutputSchema(responseSchema)
          }
        }
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      lastError = `OpenRouter request failed for model ${model}: ${response.status} ${errorText}`;

      if (isRetryableOpenRouterError(response.status, errorText)) {
        continue;
      }

      throw new Error(lastError);
    }

    const payload = (await response.json()) as {
      choices?: Array<{
        message?: {
          content?: string | Array<{ type?: string; text?: string }>;
          reasoning?: string;
        };
      }>;
    };
    const firstMessage = payload.choices?.[0]?.message;
    const text =
      typeof firstMessage?.content === "string"
        ? firstMessage.content.trim()
        : Array.isArray(firstMessage?.content)
          ? firstMessage.content
              .map((part) => part.text ?? "")
              .join("")
              .trim()
          : "";

    if (!text) {
      const fallbackReasoning =
        typeof firstMessage?.reasoning === "string" ? firstMessage.reasoning.trim().slice(0, 300) : "";
      lastError = fallbackReasoning
        ? `OpenRouter returned no JSON content for model ${model}. Reasoning preview: ${fallbackReasoning}`
        : `OpenRouter returned an empty response for model ${model}.`;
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

  const payload = (await response.json()) as LlmEnvelope<T>;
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

  throw new Error(
    `${lastError?.message ?? "Invalid JSON."} Response preview: ${rawText.slice(0, 240)}`
  );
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

  const arrayStart = trimmed.indexOf("[");
  const arrayEnd = trimmed.lastIndexOf("]");
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    candidates.add(trimmed.slice(arrayStart, arrayEnd + 1));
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
