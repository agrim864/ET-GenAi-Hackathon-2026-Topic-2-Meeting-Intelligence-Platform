import { randomUUID } from "node:crypto";
import { Pool } from "pg";

import { config } from "../config.js";

export type EmployeeRecord = {
  id: string;
  name: string;
  email: string;
  department: string;
  department_id: string | null;
  position: string;
  location: string;
  timezone: string | null;
  expertise_tags: unknown;
  project_keywords: unknown;
  profile_summary: string | null;
  manager_id: string | null;
  is_seed_admin: boolean;
  created_at: Date;
  updated_at: Date;
};

export type DepartmentRecord = {
  id: string;
  name: string;
  created_at: Date;
  updated_at: Date;
};

export type MeetingRecord = {
  id: string;
  title: string;
  organizer: string | null;
  meeting_at: Date;
  uploaded_at: Date;
  source_filename: string;
  stored_filename: string;
  mime_type: string;
  file_size: string | number;
  status: "uploaded" | "processing" | "completed" | "failed";
  transcript: string | null;
  utterance_count: number;
  deepgram_request_id: string | null;
  processing_error: string | null;
  speaker_naming_status: "pending" | "processing" | "completed" | "failed";
  speaker_naming_error: string | null;
  insights_status: "pending" | "processing" | "completed" | "failed";
  insights_error: string | null;
  summary_text?: string | null;
  action_item_count?: number | string;
  project_count?: number | string;
  created_at: Date;
  updated_at: Date;
};

export type MeetingUtteranceRecord = {
  id: string;
  meeting_id: string;
  utterance_index: number;
  start_seconds: number;
  end_seconds: number;
  speaker: number | null;
  confidence: number | null;
  transcript: string;
  words_json: unknown;
  created_at: Date;
};

export type MeetingSpeakerIdentityRecord = {
  id: string;
  meeting_id: string;
  speaker: number;
  assignment_type: "employee" | "department" | "missing_employee" | "unresolved";
  employee_id: string | null;
  department_id: string | null;
  assigned_name: string | null;
  resolved_position: string | null;
  resolved_department: string | null;
  needs_employee_add: boolean;
  missing_employee_name: string | null;
  confidence: number | null;
  source: string;
  basis: string | null;
  reasoning: string | null;
  evidence_json: unknown;
  debug_json: unknown;
  needs_review: boolean;
  review_status: "pending" | "accepted" | "edited";
  review_reasons_json: unknown;
  created_at: Date;
  updated_at: Date;
};

export type MeetingSummaryRecord = {
  id: string;
  meeting_id: string;
  summary_text: string;
  highlights_json: unknown;
  grouped_speakers_json: unknown;
  created_at: Date;
  updated_at: Date;
};

export type MeetingActionItemRecord = {
  id: string;
  meeting_id: string;
  source_speaker: number;
  source_identity_json: unknown;
  title: string;
  description: string;
  doer_employee_id: string | null;
  doer_speaker: number | null;
  doer_name: string | null;
  report_to_employee_id: string | null;
  report_to_name: string | null;
  report_to_people_json: unknown;
  deadline_text: string | null;
  deadline_at: Date | null;
  how_to_json: unknown;
  how_not_to_json: unknown;
  proof_json: unknown;
  confidence: number | null;
  status: "unresolved" | "assigned";
  completion_status: "incomplete" | "completed";
  completed_at: Date | null;
  needs_review: boolean;
  review_status: "pending" | "accepted" | "edited";
  flag_reasons_json: unknown;
  owner_resolution_source: string | null;
  deadline_resolution_source: string | null;
  historical_context_used: boolean;
  historical_context_summary_json: unknown;
  manual_override_json: unknown;
  debug_json: unknown;
  created_at: Date;
  updated_at: Date;
};

export type ActionItemProjectRecord = {
  id: string;
  doer_employee_id: string | null;
  doer_name: string | null;
  title: string;
  summary: string;
  topic_key: string;
  start_at: Date | null;
  latest_at: Date | null;
  timeline_json: unknown;
  proof_json: unknown;
  created_at: Date;
  updated_at: Date;
};

export type ActionItemProjectLinkRecord = {
  id: string;
  project_id: string;
  action_item_id: string;
  created_at: Date;
};

export type ChatThreadRecord = {
  id: string;
  scope: "admin" | "employee";
  owner_employee_id: string | null;
  title: string;
  state_json: unknown;
  last_message_at: Date;
  created_at: Date;
  updated_at: Date;
};

export type ChatMessageRecord = {
  id: string;
  thread_id: string;
  role: "user" | "assistant" | "tool_result" | "system";
  content: string;
  meta_json: unknown;
  created_at: Date;
};

export type ChatPendingActionRecord = {
  id: string;
  thread_id: string;
  scope: "admin" | "employee";
  owner_employee_id: string | null;
  action_type:
    | "mark_action_item_complete"
    | "mark_action_item_incomplete"
    | "edit_action_item"
    | "mark_project_complete"
    | "mark_project_incomplete";
  status: "pending" | "confirmed" | "cancelled" | "applied";
  summary: string;
  payload_json: unknown;
  preview_json: unknown;
  created_at: Date;
  updated_at: Date;
};

export type NotificationRecord = {
  id: string;
  recipient_scope: "admin" | "employee";
  recipient_employee_id: string | null;
  kind: "deadline_reminder" | "action_item_completed";
  action_item_id: string | null;
  meeting_id: string | null;
  project_id: string | null;
  chat_thread_id: string | null;
  deadline_at: Date | null;
  remind_at: Date | null;
  reminder_window: "1_day" | "1_hour" | null;
  dedupe_key: string;
  title: string;
  body: string;
  meta_json: unknown;
  dismissed_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

export type AdminNotificationRecord = {
  id: string;
  kind: "deadline_reminder";
  action_item_id: string | null;
  deadline_at: Date | null;
  remind_at: Date | null;
  reminder_window: "1_day" | "1_hour";
  title: string;
  body: string;
  meta_json: unknown;
  dismissed_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

export const pool = new Pool({
  connectionString: config.databaseUrl
});

export async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS departments (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS employees (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      department TEXT NOT NULL,
      position TEXT NOT NULL,
      team TEXT NOT NULL,
      location TEXT NOT NULL,
      timezone TEXT NOT NULL DEFAULT '',
      expertise_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
      project_keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
      profile_summary TEXT NOT NULL DEFAULT '',
      manager_id UUID REFERENCES employees(id) ON DELETE SET NULL,
      is_seed_admin BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE employees ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id) ON DELETE SET NULL;
    ALTER TABLE employees ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT '';
    ALTER TABLE employees ADD COLUMN IF NOT EXISTS expertise_tags JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE employees ADD COLUMN IF NOT EXISTS project_keywords JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE employees ADD COLUMN IF NOT EXISTS profile_summary TEXT NOT NULL DEFAULT '';

    CREATE INDEX IF NOT EXISTS employees_manager_id_idx ON employees(manager_id);

    CREATE TABLE IF NOT EXISTS meetings (
      id UUID PRIMARY KEY,
      title TEXT NOT NULL,
      organizer TEXT,
      meeting_at TIMESTAMPTZ NOT NULL,
      uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      source_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size BIGINT NOT NULL,
      status TEXT NOT NULL,
      transcript TEXT,
      utterance_count INTEGER NOT NULL DEFAULT 0,
      deepgram_request_id TEXT,
      processing_error TEXT,
      speaker_naming_status TEXT NOT NULL DEFAULT 'pending',
      speaker_naming_error TEXT,
      insights_status TEXT NOT NULL DEFAULT 'pending',
      insights_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS meetings_meeting_at_idx ON meetings(meeting_at DESC, uploaded_at DESC);

    CREATE TABLE IF NOT EXISTS meeting_utterances (
      id UUID PRIMARY KEY,
      meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      utterance_index INTEGER NOT NULL,
      start_seconds DOUBLE PRECISION NOT NULL,
      end_seconds DOUBLE PRECISION NOT NULL,
      speaker INTEGER,
      confidence DOUBLE PRECISION,
      transcript TEXT NOT NULL,
      words_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS meeting_utterances_meeting_id_idx ON meeting_utterances(meeting_id, utterance_index);

    CREATE TABLE IF NOT EXISTS meeting_speaker_identities (
      id UUID PRIMARY KEY,
      meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      speaker INTEGER NOT NULL,
      assignment_type TEXT NOT NULL DEFAULT 'unresolved',
      employee_id UUID REFERENCES employees(id) ON DELETE SET NULL,
      department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
      assigned_name TEXT,
      resolved_position TEXT,
      resolved_department TEXT,
      needs_employee_add BOOLEAN NOT NULL DEFAULT FALSE,
      missing_employee_name TEXT,
      confidence DOUBLE PRECISION,
      source TEXT NOT NULL,
      basis TEXT,
      reasoning TEXT,
      evidence_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      debug_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      needs_review BOOLEAN NOT NULL DEFAULT FALSE,
      review_status TEXT NOT NULL DEFAULT 'pending',
      review_reasons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (meeting_id, speaker)
    );

    CREATE INDEX IF NOT EXISTS meeting_speaker_identities_meeting_id_idx ON meeting_speaker_identities(meeting_id, speaker);

    ALTER TABLE meetings ADD COLUMN IF NOT EXISTS speaker_naming_status TEXT NOT NULL DEFAULT 'pending';
    ALTER TABLE meetings ADD COLUMN IF NOT EXISTS speaker_naming_error TEXT;
    ALTER TABLE meetings ADD COLUMN IF NOT EXISTS insights_status TEXT NOT NULL DEFAULT 'pending';
    ALTER TABLE meetings ADD COLUMN IF NOT EXISTS insights_error TEXT;
    ALTER TABLE meeting_speaker_identities ADD COLUMN IF NOT EXISTS assignment_type TEXT NOT NULL DEFAULT 'unresolved';
    ALTER TABLE meeting_speaker_identities ADD COLUMN IF NOT EXISTS employee_id UUID REFERENCES employees(id) ON DELETE SET NULL;
    ALTER TABLE meeting_speaker_identities ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id) ON DELETE SET NULL;
    ALTER TABLE meeting_speaker_identities ADD COLUMN IF NOT EXISTS resolved_position TEXT;
    ALTER TABLE meeting_speaker_identities ADD COLUMN IF NOT EXISTS resolved_department TEXT;
    ALTER TABLE meeting_speaker_identities ADD COLUMN IF NOT EXISTS needs_employee_add BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE meeting_speaker_identities ADD COLUMN IF NOT EXISTS missing_employee_name TEXT;
    ALTER TABLE meeting_speaker_identities ADD COLUMN IF NOT EXISTS basis TEXT;
    ALTER TABLE meeting_speaker_identities ADD COLUMN IF NOT EXISTS debug_json JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE meeting_speaker_identities ADD COLUMN IF NOT EXISTS needs_review BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE meeting_speaker_identities ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'pending';
    ALTER TABLE meeting_speaker_identities ADD COLUMN IF NOT EXISTS review_reasons_json JSONB NOT NULL DEFAULT '[]'::jsonb;

    CREATE TABLE IF NOT EXISTS meeting_summaries (
      id UUID PRIMARY KEY,
      meeting_id UUID NOT NULL UNIQUE REFERENCES meetings(id) ON DELETE CASCADE,
      summary_text TEXT NOT NULL,
      highlights_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      grouped_speakers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS meeting_action_items (
      id UUID PRIMARY KEY,
      meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      source_speaker INTEGER NOT NULL,
      source_identity_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      doer_employee_id UUID REFERENCES employees(id) ON DELETE SET NULL,
      doer_speaker INTEGER,
      doer_name TEXT,
      report_to_employee_id UUID REFERENCES employees(id) ON DELETE SET NULL,
      report_to_name TEXT,
      report_to_people_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      deadline_text TEXT,
      deadline_at TIMESTAMPTZ,
      how_to_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      how_not_to_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      proof_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      confidence DOUBLE PRECISION,
      status TEXT NOT NULL DEFAULT 'unresolved',
      completion_status TEXT NOT NULL DEFAULT 'incomplete',
      completed_at TIMESTAMPTZ,
      needs_review BOOLEAN NOT NULL DEFAULT FALSE,
      review_status TEXT NOT NULL DEFAULT 'pending',
      flag_reasons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      owner_resolution_source TEXT,
      deadline_resolution_source TEXT,
      historical_context_used BOOLEAN NOT NULL DEFAULT FALSE,
      historical_context_summary_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      manual_override_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      debug_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS meeting_action_items_meeting_id_idx ON meeting_action_items(meeting_id, created_at);
    CREATE INDEX IF NOT EXISTS meeting_action_items_doer_employee_idx ON meeting_action_items(doer_employee_id, created_at);
    ALTER TABLE meeting_action_items ADD COLUMN IF NOT EXISTS report_to_people_json JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE meeting_action_items ADD COLUMN IF NOT EXISTS completion_status TEXT NOT NULL DEFAULT 'incomplete';
    ALTER TABLE meeting_action_items ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
    ALTER TABLE meeting_action_items ADD COLUMN IF NOT EXISTS needs_review BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE meeting_action_items ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'pending';
    ALTER TABLE meeting_action_items ADD COLUMN IF NOT EXISTS flag_reasons_json JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE meeting_action_items ADD COLUMN IF NOT EXISTS owner_resolution_source TEXT;
    ALTER TABLE meeting_action_items ADD COLUMN IF NOT EXISTS deadline_resolution_source TEXT;
    ALTER TABLE meeting_action_items ADD COLUMN IF NOT EXISTS historical_context_used BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE meeting_action_items ADD COLUMN IF NOT EXISTS historical_context_summary_json JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE meeting_action_items ADD COLUMN IF NOT EXISTS manual_override_json JSONB NOT NULL DEFAULT '{}'::jsonb;

    CREATE TABLE IF NOT EXISTS action_item_projects (
      id UUID PRIMARY KEY,
      doer_employee_id UUID REFERENCES employees(id) ON DELETE SET NULL,
      doer_name TEXT,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      topic_key TEXT NOT NULL,
      start_at TIMESTAMPTZ,
      latest_at TIMESTAMPTZ,
      timeline_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      proof_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS action_item_projects_doer_idx ON action_item_projects(doer_employee_id, doer_name);

    CREATE TABLE IF NOT EXISTS action_item_project_links (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES action_item_projects(id) ON DELETE CASCADE,
      action_item_id UUID NOT NULL REFERENCES meeting_action_items(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (project_id, action_item_id)
    );

    CREATE TABLE IF NOT EXISTS chat_threads (
      id UUID PRIMARY KEY,
      scope TEXT NOT NULL,
      owner_employee_id UUID REFERENCES employees(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS chat_threads_scope_owner_idx ON chat_threads(scope, owner_employee_id, last_message_at DESC);
    ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS state_json JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

    CREATE TABLE IF NOT EXISTS chat_messages (
      id UUID PRIMARY KEY,
      thread_id UUID NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS chat_messages_thread_idx ON chat_messages(thread_id, created_at ASC);
    ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS meta_json JSONB NOT NULL DEFAULT '{}'::jsonb;

    CREATE TABLE IF NOT EXISTS chat_pending_actions (
      id UUID PRIMARY KEY,
      thread_id UUID NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
      scope TEXT NOT NULL,
      owner_employee_id UUID REFERENCES employees(id) ON DELETE CASCADE,
      action_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      summary TEXT NOT NULL,
      payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      preview_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS chat_pending_actions_thread_idx ON chat_pending_actions(thread_id, status, created_at DESC);
    ALTER TABLE chat_pending_actions ADD COLUMN IF NOT EXISTS payload_json JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE chat_pending_actions ADD COLUMN IF NOT EXISTS preview_json JSONB NOT NULL DEFAULT '{}'::jsonb;

    CREATE TABLE IF NOT EXISTS notifications (
      id UUID PRIMARY KEY,
      recipient_scope TEXT NOT NULL,
      recipient_employee_id UUID REFERENCES employees(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      action_item_id UUID REFERENCES meeting_action_items(id) ON DELETE CASCADE,
      meeting_id UUID REFERENCES meetings(id) ON DELETE CASCADE,
      project_id UUID REFERENCES action_item_projects(id) ON DELETE SET NULL,
      chat_thread_id UUID REFERENCES chat_threads(id) ON DELETE SET NULL,
      deadline_at TIMESTAMPTZ,
      remind_at TIMESTAMPTZ,
      reminder_window TEXT,
      dedupe_key TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      dismissed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS notifications_recipient_idx
      ON notifications(recipient_scope, recipient_employee_id, dismissed_at, created_at DESC);
    CREATE INDEX IF NOT EXISTS notifications_action_item_idx
      ON notifications(action_item_id, kind, created_at DESC);
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS meeting_id UUID REFERENCES meetings(id) ON DELETE CASCADE;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES action_item_projects(id) ON DELETE SET NULL;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS chat_thread_id UUID REFERENCES chat_threads(id) ON DELETE SET NULL;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS meta_json JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS reminder_window TEXT;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS recipient_scope TEXT;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS recipient_employee_id UUID REFERENCES employees(id) ON DELETE CASCADE;
    UPDATE notifications
    SET dedupe_key = COALESCE(
      NULLIF(dedupe_key, ''),
      CONCAT('legacy:', id::text)
    )
    WHERE dedupe_key IS NULL OR dedupe_key = '';
    ALTER TABLE notifications ALTER COLUMN dedupe_key SET NOT NULL;
    ALTER TABLE notifications ALTER COLUMN recipient_scope SET DEFAULT 'admin';
    UPDATE notifications
    SET recipient_scope = COALESCE(NULLIF(recipient_scope, ''), 'admin')
    WHERE recipient_scope IS NULL OR recipient_scope = '';

    CREATE TABLE IF NOT EXISTS admin_notifications (
      id UUID PRIMARY KEY,
      kind TEXT NOT NULL,
      action_item_id UUID REFERENCES meeting_action_items(id) ON DELETE CASCADE,
      deadline_at TIMESTAMPTZ,
      remind_at TIMESTAMPTZ,
      reminder_window TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      dismissed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    DROP INDEX IF EXISTS admin_notifications_action_window_idx;
    CREATE UNIQUE INDEX IF NOT EXISTS admin_notifications_action_window_unique_idx
      ON admin_notifications(action_item_id, reminder_window);
    CREATE INDEX IF NOT EXISTS admin_notifications_dismissed_idx ON admin_notifications(dismissed_at, created_at DESC);
    ALTER TABLE admin_notifications ADD COLUMN IF NOT EXISTS meta_json JSONB NOT NULL DEFAULT '{}'::jsonb;
  `);
}

export async function ensureSeedAdmin() {
  const existingAdmin = await pool.query<EmployeeRecord>(
    `
      SELECT *
      FROM employees
      WHERE email = $1
      LIMIT 1
    `,
    [config.adminEmployee.email]
  );

  if (existingAdmin.rowCount === 0) {
    await pool.query(
      `
        INSERT INTO employees (
          id,
          name,
          email,
          department,
          position,
          team,
          location,
          timezone,
          expertise_tags,
          project_keywords,
          profile_summary,
          manager_id,
          is_seed_admin,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, '', '[]'::jsonb, '[]'::jsonb, '', NULL, TRUE, NOW(), NOW())
      `,
      [
        randomUUID(),
        config.adminEmployee.name,
        config.adminEmployee.email,
        config.adminEmployee.department,
        config.adminEmployee.position,
        config.adminEmployee.team,
        config.adminEmployee.location
      ]
    );

    return;
  }

  await pool.query(
    `
      UPDATE employees
      SET
        name = $2,
        department = $3,
        position = $4,
        team = $5,
        location = $6,
        timezone = '',
        expertise_tags = '[]'::jsonb,
        project_keywords = '[]'::jsonb,
        profile_summary = '',
        manager_id = NULL,
        is_seed_admin = TRUE,
        updated_at = NOW()
      WHERE email = $1
    `,
    [
      config.adminEmployee.email,
      config.adminEmployee.name,
      config.adminEmployee.department,
      config.adminEmployee.position,
      config.adminEmployee.team,
      config.adminEmployee.location
    ]
  );
}

export async function ensureDepartmentBackfill() {
  const existingDepartments = await pool.query<DepartmentRecord>(
    `
      SELECT *
      FROM departments
    `
  );

  const departmentNames = new Set(existingDepartments.rows.map((department) => department.name.toLowerCase()));
  const employeeDepartments = await pool.query<{ department: string }>(
    `
      SELECT DISTINCT department
      FROM employees
      WHERE department IS NOT NULL AND TRIM(department) <> ''
    `
  );

  for (const row of employeeDepartments.rows) {
    const name = row.department.trim();

    if (!name || departmentNames.has(name.toLowerCase())) {
      continue;
    }

    await pool.query(
      `
        INSERT INTO departments (id, name, created_at, updated_at)
        VALUES ($1, $2, NOW(), NOW())
      `,
      [randomUUID(), name]
    );
    departmentNames.add(name.toLowerCase());
  }

  await pool.query(
    `
      UPDATE employees AS employee
      SET
        department_id = department.id,
        department = department.name,
        team = department.name,
        updated_at = NOW()
      FROM departments AS department
      WHERE LOWER(TRIM(employee.department)) = LOWER(TRIM(department.name))
        AND (
          employee.department_id IS DISTINCT FROM department.id
          OR employee.department IS DISTINCT FROM department.name
          OR employee.team IS DISTINCT FROM department.name
        )
    `
  );
}

export function mapEmployee(record: EmployeeRecord) {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    department: record.department,
    departmentId: record.department_id,
    position: record.position,
    location: record.location,
    timezone: record.timezone ?? "",
    expertiseTags: normalizeJsonStringArray(record.expertise_tags),
    projectKeywords: normalizeJsonStringArray(record.project_keywords),
    profileSummary: record.profile_summary ?? "",
    managerId: record.manager_id,
    isSeedAdmin: record.is_seed_admin,
    createdAt: new Date(record.created_at).toISOString(),
    updatedAt: new Date(record.updated_at).toISOString()
  };
}

export function mapDepartment(record: DepartmentRecord) {
  return {
    id: record.id,
    name: record.name,
    createdAt: new Date(record.created_at).toISOString(),
    updatedAt: new Date(record.updated_at).toISOString()
  };
}

export async function getSeedAdmin() {
  const result = await pool.query<EmployeeRecord>(
    `
      SELECT *
      FROM employees
      WHERE is_seed_admin = TRUE
      ORDER BY created_at ASC
      LIMIT 1
    `
  );

  return result.rows[0] ?? null;
}

export function mapMeeting(record: MeetingRecord) {
  return {
    id: record.id,
    title: record.title,
    organizer: record.organizer,
    meetingAt: new Date(record.meeting_at).toISOString(),
    uploadedAt: new Date(record.uploaded_at).toISOString(),
    sourceFilename: record.source_filename,
    storedFilename: record.stored_filename,
    mimeType: record.mime_type,
    fileSize: Number(record.file_size),
    status: record.status,
    transcript: record.transcript ?? "",
    utteranceCount: record.utterance_count,
    deepgramRequestId: record.deepgram_request_id,
    processingError: record.processing_error,
    speakerNamingStatus: record.speaker_naming_status,
    speakerNamingError: record.speaker_naming_error,
    insightsStatus: record.insights_status,
    insightsError: record.insights_error,
    summary: record.summary_text ?? "",
    actionItemCount: Number(record.action_item_count ?? 0),
    projectCount: Number(record.project_count ?? 0),
    createdAt: new Date(record.created_at).toISOString(),
    updatedAt: new Date(record.updated_at).toISOString()
  };
}

export function mapMeetingUtterance(record: MeetingUtteranceRecord) {
  return {
    id: record.id,
    meetingId: record.meeting_id,
    utteranceIndex: record.utterance_index,
    startSeconds: record.start_seconds,
    endSeconds: record.end_seconds,
    speaker: record.speaker,
    confidence: record.confidence,
    transcript: record.transcript,
    words: record.words_json,
    createdAt: new Date(record.created_at).toISOString()
  };
}

export function mapMeetingSpeakerIdentity(record: MeetingSpeakerIdentityRecord) {
  return {
    id: record.id,
    meetingId: record.meeting_id,
    speaker: record.speaker,
    assignmentType: record.assignment_type,
    employeeId: record.employee_id,
    departmentId: record.department_id,
    assignedName: record.assigned_name,
    resolvedPosition: record.resolved_position ?? "NA",
    resolvedDepartment: record.resolved_department ?? "NA",
    needsEmployeeAdd: record.needs_employee_add,
    missingEmployeeName: record.missing_employee_name,
    confidence: record.confidence,
    source: record.source,
    basis: record.basis,
    reasoning: record.reasoning,
    evidence: record.evidence_json,
    debug: record.debug_json,
    needsReview: record.needs_review,
    reviewStatus: record.review_status,
    reviewReasons: normalizeJsonStringArray(record.review_reasons_json),
    createdAt: new Date(record.created_at).toISOString(),
    updatedAt: new Date(record.updated_at).toISOString()
  };
}

export function mapMeetingSummary(record: MeetingSummaryRecord) {
  return {
    id: record.id,
    meetingId: record.meeting_id,
    summary: record.summary_text,
    highlights: normalizeJsonStringArray(record.highlights_json),
    groupedSpeakers: Array.isArray(record.grouped_speakers_json) ? record.grouped_speakers_json : [],
    createdAt: new Date(record.created_at).toISOString(),
    updatedAt: new Date(record.updated_at).toISOString()
  };
}

export function mapMeetingActionItem(record: MeetingActionItemRecord) {
  const reportTo = normalizeReportToPeople(record.report_to_people_json);
  const primaryReportTo = reportTo[0] ?? null;

  return {
    id: record.id,
    meetingId: record.meeting_id,
    sourceSpeaker: record.source_speaker,
    sourceIdentity: normalizeJsonObject(record.source_identity_json),
    title: record.title,
    description: record.description,
    doerEmployeeId: record.doer_employee_id,
    doerSpeaker: record.doer_speaker,
    doerName: record.doer_name,
    reportToEmployeeId: primaryReportTo?.employeeId ?? record.report_to_employee_id,
    reportToName: primaryReportTo?.name ?? record.report_to_name,
    reportTo,
    deadlineText: record.deadline_text,
    deadlineAt: record.deadline_at ? new Date(record.deadline_at).toISOString() : null,
    howTo: normalizeJsonStringArray(record.how_to_json),
    howNotTo: normalizeJsonStringArray(record.how_not_to_json),
    proof: Array.isArray(record.proof_json) ? record.proof_json : [],
    confidence: record.confidence,
    status: record.status,
    completionStatus: record.completion_status,
    completedAt: record.completed_at ? new Date(record.completed_at).toISOString() : null,
    needsReview: record.needs_review,
    reviewStatus: record.review_status,
    flagReasons: normalizeJsonStringArray(record.flag_reasons_json),
    ownerResolutionSource: record.owner_resolution_source ?? "unknown",
    deadlineResolutionSource: record.deadline_resolution_source ?? "unknown",
    historicalContextUsed: record.historical_context_used,
    historicalContextSummary: normalizeJsonStringArray(record.historical_context_summary_json),
    manualOverride: normalizeJsonObject(record.manual_override_json),
    debug: normalizeJsonObject(record.debug_json),
    createdAt: new Date(record.created_at).toISOString(),
    updatedAt: new Date(record.updated_at).toISOString()
  };
}

export function mapActionItemProject(record: ActionItemProjectRecord) {
  return {
    id: record.id,
    doerEmployeeId: record.doer_employee_id,
    doerName: record.doer_name,
    title: record.title,
    summary: record.summary,
    topicKey: record.topic_key,
    startAt: record.start_at ? new Date(record.start_at).toISOString() : null,
    latestAt: record.latest_at ? new Date(record.latest_at).toISOString() : null,
    timeline: Array.isArray(record.timeline_json) ? record.timeline_json : [],
    proof: Array.isArray(record.proof_json) ? record.proof_json : [],
    createdAt: new Date(record.created_at).toISOString(),
    updatedAt: new Date(record.updated_at).toISOString()
  };
}

export function mapChatThread(record: ChatThreadRecord) {
  return {
    id: record.id,
    scope: record.scope,
    ownerEmployeeId: record.owner_employee_id,
    title: record.title,
    state: normalizeJsonObject(record.state_json),
    lastMessageAt: new Date(record.last_message_at).toISOString(),
    createdAt: new Date(record.created_at).toISOString(),
    updatedAt: new Date(record.updated_at).toISOString()
  };
}

export function mapChatMessage(record: ChatMessageRecord) {
  return {
    id: record.id,
    threadId: record.thread_id,
    role: record.role,
    content: record.content,
    meta: normalizeJsonObject(record.meta_json),
    createdAt: new Date(record.created_at).toISOString()
  };
}

export function mapChatPendingAction(record: ChatPendingActionRecord) {
  return {
    id: record.id,
    threadId: record.thread_id,
    scope: record.scope,
    ownerEmployeeId: record.owner_employee_id,
    actionType: record.action_type,
    status: record.status,
    summary: record.summary,
    payload: normalizeJsonObject(record.payload_json),
    preview: normalizeJsonObject(record.preview_json),
    createdAt: new Date(record.created_at).toISOString(),
    updatedAt: new Date(record.updated_at).toISOString()
  };
}

export function mapNotification(record: NotificationRecord) {
  return {
    id: record.id,
    recipientScope: record.recipient_scope,
    recipientEmployeeId: record.recipient_employee_id,
    kind: record.kind,
    actionItemId: record.action_item_id,
    meetingId: record.meeting_id,
    projectId: record.project_id,
    chatThreadId: record.chat_thread_id,
    deadlineAt: record.deadline_at ? new Date(record.deadline_at).toISOString() : null,
    remindAt: record.remind_at ? new Date(record.remind_at).toISOString() : null,
    reminderWindow: record.reminder_window,
    title: record.title,
    body: record.body,
    meta: normalizeJsonObject(record.meta_json),
    dismissedAt: record.dismissed_at ? new Date(record.dismissed_at).toISOString() : null,
    createdAt: new Date(record.created_at).toISOString(),
    updatedAt: new Date(record.updated_at).toISOString()
  };
}

export function mapAdminNotification(record: AdminNotificationRecord) {
  return {
    id: record.id,
    kind: record.kind,
    actionItemId: record.action_item_id,
    deadlineAt: record.deadline_at ? new Date(record.deadline_at).toISOString() : null,
    remindAt: record.remind_at ? new Date(record.remind_at).toISOString() : null,
    reminderWindow: record.reminder_window,
    title: record.title,
    body: record.body,
    meta: normalizeJsonObject(record.meta_json),
    dismissedAt: record.dismissed_at ? new Date(record.dismissed_at).toISOString() : null,
    createdAt: new Date(record.created_at).toISOString(),
    updatedAt: new Date(record.updated_at).toISOString()
  };
}

function normalizeJsonStringArray(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeJsonObject(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return value;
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
          "kind" in item &&
          typeof (item as Record<string, unknown>).name === "string" &&
          typeof (item as Record<string, unknown>).kind === "string"
      )
  );
}
