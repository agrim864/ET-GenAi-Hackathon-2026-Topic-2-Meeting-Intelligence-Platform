import assert from "node:assert/strict";
import test from "node:test";

import {
  buildActionGraph,
  buildProjectClusters,
  groupUtterancesBySpeaker,
  resolveActionItem
} from "./meetingInsights.js";
import type {
  ActionItemProjectRecord,
  EmployeeRecord,
  MeetingActionItemRecord,
  MeetingRecord,
  MeetingSpeakerIdentityRecord,
  MeetingUtteranceRecord
} from "../db/index.js";

function createMeeting(overrides: Partial<MeetingRecord> = {}): MeetingRecord {
  return {
    id: overrides.id ?? "meeting-1",
    title: overrides.title ?? "Planning",
    organizer: overrides.organizer ?? null,
    meeting_at: overrides.meeting_at ?? new Date("2026-03-29T10:00:00.000Z"),
    uploaded_at: overrides.uploaded_at ?? new Date("2026-03-29T10:00:00.000Z"),
    source_filename: overrides.source_filename ?? "meeting.mp4",
    stored_filename: overrides.stored_filename ?? "meeting.mp4",
    mime_type: overrides.mime_type ?? "video/mp4",
    file_size: overrides.file_size ?? 1024,
    status: overrides.status ?? "completed",
    transcript: overrides.transcript ?? "",
    utterance_count: overrides.utterance_count ?? 0,
    deepgram_request_id: overrides.deepgram_request_id ?? null,
    processing_error: overrides.processing_error ?? null,
    speaker_naming_status: overrides.speaker_naming_status ?? "completed",
    speaker_naming_error: overrides.speaker_naming_error ?? null,
    insights_status: overrides.insights_status ?? "completed",
    insights_error: overrides.insights_error ?? null,
    summary_text: overrides.summary_text ?? null,
    action_item_count: overrides.action_item_count ?? 0,
    project_count: overrides.project_count ?? 0,
    created_at: overrides.created_at ?? new Date("2026-03-29T10:00:00.000Z"),
    updated_at: overrides.updated_at ?? new Date("2026-03-29T10:00:00.000Z")
  };
}

function createUtterance(overrides: Partial<MeetingUtteranceRecord> = {}): MeetingUtteranceRecord {
  return {
    id: overrides.id ?? `utt-${Math.random()}`,
    meeting_id: overrides.meeting_id ?? "meeting-1",
    utterance_index: overrides.utterance_index ?? 0,
    start_seconds: overrides.start_seconds ?? 0,
    end_seconds: overrides.end_seconds ?? 1,
    speaker: overrides.speaker ?? 0,
    confidence: overrides.confidence ?? 0.99,
    transcript: overrides.transcript ?? "",
    words_json: overrides.words_json ?? [],
    created_at: overrides.created_at ?? new Date("2026-03-29T10:00:00.000Z")
  };
}

function createIdentity(overrides: Partial<MeetingSpeakerIdentityRecord> = {}): MeetingSpeakerIdentityRecord {
  return {
    id: overrides.id ?? `identity-${Math.random()}`,
    meeting_id: overrides.meeting_id ?? "meeting-1",
    speaker: overrides.speaker ?? 0,
    assignment_type: overrides.assignment_type ?? "employee",
    employee_id: overrides.employee_id ?? "emp-1",
    department_id: overrides.department_id ?? "dept-1",
    assigned_name: overrides.assigned_name ?? "Wayne Haber",
    resolved_position: overrides.resolved_position ?? "Director",
    resolved_department: overrides.resolved_department ?? "Leadership",
    needs_employee_add: overrides.needs_employee_add ?? false,
    missing_employee_name: overrides.missing_employee_name ?? null,
    confidence: overrides.confidence ?? 1,
    source: overrides.source ?? "test",
    basis: overrides.basis ?? "manual",
    reasoning: overrides.reasoning ?? "test",
    evidence_json: overrides.evidence_json ?? [],
    debug_json: overrides.debug_json ?? {},
    needs_review: overrides.needs_review ?? false,
    review_status: overrides.review_status ?? "accepted",
    review_reasons_json: overrides.review_reasons_json ?? [],
    created_at: overrides.created_at ?? new Date("2026-03-29T10:00:00.000Z"),
    updated_at: overrides.updated_at ?? new Date("2026-03-29T10:00:00.000Z")
  };
}

function createEmployee(overrides: Partial<EmployeeRecord> = {}): EmployeeRecord {
  return {
    id: overrides.id ?? "emp-1",
    name: overrides.name ?? "Wayne Haber",
    email: overrides.email ?? "wayne@example.com",
    department: overrides.department ?? "Leadership",
    department_id: overrides.department_id ?? "dept-1",
    position: overrides.position ?? "Director",
    location: overrides.location ?? "Remote",
    timezone: overrides.timezone ?? "UTC",
    expertise_tags: overrides.expertise_tags ?? ["planning"],
    project_keywords: overrides.project_keywords ?? ["roadmap"],
    profile_summary: overrides.profile_summary ?? "Leader",
    manager_id: overrides.manager_id ?? null,
    is_seed_admin: overrides.is_seed_admin ?? false,
    created_at: overrides.created_at ?? new Date("2026-03-29T10:00:00.000Z"),
    updated_at: overrides.updated_at ?? new Date("2026-03-29T10:00:00.000Z")
  };
}

function createActionItemRow(overrides: Partial<MeetingActionItemRecord> & { meeting_title?: string; meeting_at?: Date } = {}) {
  return {
    id: overrides.id ?? `action-${Math.random()}`,
    meeting_id: overrides.meeting_id ?? "meeting-1",
    source_speaker: overrides.source_speaker ?? 0,
    source_identity_json: overrides.source_identity_json ?? { assignedName: "Wayne Haber" },
    title: overrides.title ?? "Follow up on roadmap",
    description: overrides.description ?? "Send the roadmap update to the team.",
    doer_employee_id: overrides.doer_employee_id ?? "emp-1",
    doer_speaker: overrides.doer_speaker ?? null,
    doer_name: overrides.doer_name ?? "Wayne Haber",
    report_to_employee_id: overrides.report_to_employee_id ?? null,
    report_to_name: overrides.report_to_name ?? null,
    report_to_people_json: overrides.report_to_people_json ?? [],
    deadline_text: overrides.deadline_text ?? "next week",
    deadline_at: overrides.deadline_at ?? new Date("2026-04-05T00:00:00.000Z"),
    how_to_json: overrides.how_to_json ?? ["Post it in the issue"],
    how_not_to_json: overrides.how_not_to_json ?? [],
    proof_json: overrides.proof_json ?? [
      { utteranceIndex: 3, excerpt: "I'll send the roadmap update.", speaker: 0, speakerName: "Wayne Haber", assignmentType: "employee" }
    ],
    confidence: overrides.confidence ?? 0.9,
    status: overrides.status ?? "assigned",
    completion_status: overrides.completion_status ?? "incomplete",
    completed_at: overrides.completed_at ?? null,
    needs_review: overrides.needs_review ?? false,
    review_status: overrides.review_status ?? "accepted",
    flag_reasons_json: overrides.flag_reasons_json ?? [],
    owner_resolution_source: overrides.owner_resolution_source ?? "explicit_employee",
    deadline_resolution_source: overrides.deadline_resolution_source ?? "explicit",
    historical_context_used: overrides.historical_context_used ?? false,
    historical_context_summary_json: overrides.historical_context_summary_json ?? [],
    manual_override_json: overrides.manual_override_json ?? {},
    debug_json: overrides.debug_json ?? {},
    created_at: overrides.created_at ?? new Date("2026-03-29T10:00:00.000Z"),
    updated_at: overrides.updated_at ?? new Date("2026-03-29T10:00:00.000Z"),
    meeting_title: overrides.meeting_title ?? "Planning",
    meeting_at: overrides.meeting_at ?? new Date("2026-03-29T10:00:00.000Z")
  };
}

test("groupUtterancesBySpeaker preserves utterance order inside each speaker block", () => {
  const utterances = [
    createUtterance({ utterance_index: 0, speaker: 0, transcript: "Intro" }),
    createUtterance({ utterance_index: 1, speaker: 1, transcript: "Question" }),
    createUtterance({ utterance_index: 2, speaker: 0, transcript: "Answer" })
  ];
  const identities = [
    createIdentity({ speaker: 0, assigned_name: "Wayne Haber" }),
    createIdentity({ speaker: 1, assigned_name: "Phil Calder", employee_id: "emp-2" })
  ];

  const grouped = groupUtterancesBySpeaker(utterances, identities);

  assert.equal(grouped.length, 2);
  assert.deepEqual(grouped[0].utteranceIndexes, [0, 2]);
  assert.match(grouped[0].transcript, /#0/);
  assert.match(grouped[0].transcript, /#2/);
});

test("resolveActionItem keeps self-commitments assigned to the current speaker", () => {
  const meeting = createMeeting();
  const utterances = [createUtterance({ utterance_index: 7, speaker: 0, transcript: "I'll send the recap next week." })];
  const identities = [createIdentity({ speaker: 0, assigned_name: "Wayne Haber", employee_id: "emp-1" })];
  const employees = [createEmployee({ id: "emp-1", name: "Wayne Haber" })];

  const resolved = resolveActionItem(
    {
      sourceSpeaker: 0,
      item: {
        title: "Send recap",
        description: "Send the recap to the team.",
        doerReferenceType: "self",
        doerName: null,
        reportToName: null,
        deadlineText: "next week",
        howTo: ["Send it in email"],
        howNotTo: [],
        proofUtteranceIndexes: [7],
        confidence: 0.92,
        reason: "Explicit self-commitment."
      }
    },
    meeting,
    utterances,
    identities,
    employees
  );

  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].doerEmployeeId, "emp-1");
  assert.equal(resolved[0].status, "assigned");
  assert.equal(resolved[0].deadlineAt?.toISOString(), "2026-04-05T10:00:00.000Z");
});

test("resolveActionItem keeps unresolved named doers when no employee exists", () => {
  const meeting = createMeeting();
  const utterances = [createUtterance({ utterance_index: 4, speaker: 0, transcript: "Omar, please post the update." })];
  const identities = [createIdentity({ speaker: 0, assigned_name: "Wayne Haber", employee_id: "emp-1" })];
  const employees = [createEmployee({ id: "emp-1", name: "Wayne Haber" })];

  const resolved = resolveActionItem(
    {
      sourceSpeaker: 0,
      item: {
        title: "Post update",
        description: "Post the update in the issue.",
        doerReferenceType: "named_person",
        doerName: "Omar",
        reportToName: null,
        deadlineText: null,
        howTo: ["Use the issue comment"],
        howNotTo: [],
        proofUtteranceIndexes: [4],
        confidence: 0.88,
        reason: "Explicit ask to Omar."
      }
    },
    meeting,
    utterances,
    identities,
    employees
  );

  assert.equal(resolved[0].doerEmployeeId, null);
  assert.equal(resolved[0].doerName, "Omar");
  assert.equal(resolved[0].status, "unresolved");
  assert.equal(resolved[0].needsReview, true);
});

test("resolveActionItem defaults deadline to one week and adds manager plus speaker fallback report-to", () => {
  const meeting = createMeeting();
  const utterances = [createUtterance({ utterance_index: 8, speaker: 0, transcript: "Please handle the scanner follow-up." })];
  const identities = [
    createIdentity({ speaker: 0, assigned_name: "Wayne Haber", employee_id: "wayne" }),
    createIdentity({ speaker: 2, assigned_name: "Alan Ford", employee_id: "alan" })
  ];
  const employees = [
    createEmployee({ id: "wayne", name: "Wayne Haber" }),
    createEmployee({ id: "manager", name: "Phil Calder" }),
    createEmployee({ id: "alan", name: "Alan Ford", manager_id: "manager" })
  ];

  const resolved = resolveActionItem(
    {
      sourceSpeaker: 0,
      item: {
        title: "Scanner follow-up",
        description: "Handle the scanner follow-up.",
        doerReferenceType: "named_person",
        doerName: "Alan Ford",
        reportToName: null,
        deadlineText: null,
        howTo: [],
        howNotTo: [],
        proofUtteranceIndexes: [8],
        confidence: 0.85,
        reason: "Explicit ask."
      }
    },
    meeting,
    utterances,
    identities,
    employees
  );

  assert.equal(resolved[0].deadlineText, "1 week after meeting");
  assert.equal(resolved[0].deadlineAt?.toISOString(), "2026-04-05T10:00:00.000Z");
  assert.deepEqual(
    resolved[0].reportTo.map((person) => ({ name: person.name, kind: person.kind })),
    [
      { name: "Phil Calder", kind: "manager_fallback" },
      { name: "Wayne Haber", kind: "speaker_fallback" }
    ]
  );
});

test("buildProjectClusters merges same-doer similar-topic action items across meetings", () => {
  const meetings = [
    createMeeting({ id: "meeting-1", title: "Planning", meeting_at: new Date("2026-03-29T10:00:00.000Z") }),
    createMeeting({ id: "meeting-2", title: "Follow-up", meeting_at: new Date("2026-04-12T10:00:00.000Z") })
  ];
  const actionItems = [
    createActionItemRow({
      id: "action-1",
      meeting_id: "meeting-1",
      title: "FedRAMP scanner follow-up",
      description: "Share the FedRAMP scanner remediation plan."
    }),
    createActionItemRow({
      id: "action-2",
      meeting_id: "meeting-2",
      title: "FedRAMP scanner update",
      description: "Post the FedRAMP scanner status update."
    })
  ];

  const clusters = buildProjectClusters(actionItems, meetings);

  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].actionItemIds.length, 2);
  assert.equal(clusters[0].timeline.length, 2);
});

test("buildActionGraph connects speakers to action items, doers, and projects", () => {
  const meetings = [createMeeting()];
  const speakerIdentities = [createIdentity({ meeting_id: "meeting-1", speaker: 0, assigned_name: "Wayne Haber" })];
  const actionItems: MeetingActionItemRecord[] = [
    createActionItemRow({
      id: "action-1",
      doer_employee_id: "emp-1",
      doer_name: "Wayne Haber"
    })
  ];
  const projects: ActionItemProjectRecord[] = [
    {
      id: "project-1",
      doer_employee_id: "emp-1",
      doer_name: "Wayne Haber",
      title: "Roadmap rollout",
      summary: "Two roadmap follow-ups",
      topic_key: "roadmap followup",
      start_at: new Date("2026-03-29T10:00:00.000Z"),
      latest_at: new Date("2026-04-05T10:00:00.000Z"),
      timeline_json: [
        {
          actionItemId: "action-1",
          meetingId: "meeting-1",
          meetingTitle: "Planning",
          meetingAt: "2026-03-29T10:00:00.000Z",
          title: "Follow up on roadmap",
          deadlineText: "next week",
          deadlineAt: "2026-04-05T00:00:00.000Z",
          proof: [{ utteranceIndex: 3, excerpt: "I'll send the roadmap update.", speaker: 0, speakerName: "Wayne Haber", assignmentType: "employee" }]
        }
      ],
      proof_json: [{ utteranceIndex: 3, excerpt: "I'll send the roadmap update.", speaker: 0, speakerName: "Wayne Haber", assignmentType: "employee" }],
      created_at: new Date("2026-03-29T10:00:00.000Z"),
      updated_at: new Date("2026-03-29T10:00:00.000Z")
    }
  ];

  const graph = buildActionGraph(actionItems, projects, meetings, speakerIdentities, null);

  assert.ok(graph.nodes.some((node) => node.type === "speaker"));
  assert.ok(graph.nodes.some((node) => node.type === "action_item"));
  assert.ok(graph.nodes.some((node) => node.type === "doer"));
  assert.ok(graph.nodes.some((node) => node.type === "project"));
  assert.ok(graph.edges.some((edge) => edge.type === "said"));
  assert.ok(graph.edges.some((edge) => edge.type === "assigned_to"));
  assert.ok(graph.edges.some((edge) => edge.type === "grouped_into"));
});
