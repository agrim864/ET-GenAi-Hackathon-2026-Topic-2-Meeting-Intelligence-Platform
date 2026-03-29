import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, unlinkSync } from "node:fs";
import path from "node:path";

import multer from "multer";
import { Router } from "express";
import { z } from "zod";

import { config } from "../config.js";
import {
  type EmployeeRecord,
  mapMeeting,
  mapActionItemProject,
  mapMeetingActionItem,
  mapMeetingSpeakerIdentity,
  mapMeetingSummary,
  mapMeetingUtterance,
  pool,
  type MeetingRecord,
  type MeetingSpeakerIdentityRecord,
  type MeetingUtteranceRecord
} from "../db/index.js";
import { requireAdmin } from "../middleware/adminAuth.js";
import { startMeetingTranscription } from "../services/deepgram.js";
import {
  rebuildActionItemProjects,
  getMeetingActionGraphPayload,
  getMeetingInsightsPayload,
  refreshMeetingInsights
} from "../services/meetingInsights.js";
import { retryMeetingSpeakerResolution } from "../services/speakerNaming.js";

const router = Router();

const meetingSelectColumns = `
  meeting.*,
  summary.summary_text AS summary_text,
  COALESCE(action_counts.action_item_count, 0) AS action_item_count,
  COALESCE(project_counts.project_count, 0) AS project_count
`;

mkdirSync(config.uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_request, _file, callback) => {
    callback(null, config.uploadsDir);
  },
  filename: (_request, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase() || ".mp4";
    callback(null, `${Date.now()}-${randomUUID()}${extension}`);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 1024 * 1024 * 1024
  },
  fileFilter: (_request, file, callback) => {
    const isMp4 =
      file.mimetype === "video/mp4" ||
      file.mimetype === "audio/mp4" ||
      path.extname(file.originalname).toLowerCase() === ".mp4";

    if (!isMp4) {
      callback(new Error("Only MP4 meeting files are supported right now."));
      return;
    }

    callback(null, true);
  }
});

const meetingCreateSchema = z.object({
  title: z.string().trim().min(1, "Meeting title is required"),
  organizer: z.string().trim().optional().transform((value) => value || null),
  meetingAt: z
    .string()
    .min(1, "Meeting date and time are required")
    .refine((value) => !Number.isNaN(new Date(value).getTime()), "Meeting date and time are invalid")
});

const speakerVerifierActionSchema = z
  .object({
    action: z.enum(["accept_review", "accept_verifier", "change_speaker"]),
    employeeId: z.string().uuid().optional()
  })
  .superRefine((value, context) => {
    if (value.action === "change_speaker" && !value.employeeId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "An employee must be selected to change the speaker."
      });
    }
  });

router.use(requireAdmin);

router.get("/meetings", async (_request, response) => {
  const result = await pool.query<MeetingRecord>(
    `
      SELECT ${meetingSelectColumns}
      FROM meetings AS meeting
      LEFT JOIN meeting_summaries AS summary ON summary.meeting_id = meeting.id
      LEFT JOIN (
        SELECT meeting_id, COUNT(*)::int AS action_item_count
        FROM meeting_action_items
        GROUP BY meeting_id
      ) AS action_counts ON action_counts.meeting_id = meeting.id
      LEFT JOIN (
        SELECT action_item.meeting_id, COUNT(DISTINCT link.project_id)::int AS project_count
        FROM meeting_action_items AS action_item
        INNER JOIN action_item_project_links AS link ON link.action_item_id = action_item.id
        GROUP BY action_item.meeting_id
      ) AS project_counts ON project_counts.meeting_id = meeting.id
      ORDER BY meeting.meeting_at DESC, meeting.uploaded_at DESC
    `
  );

  response.json({
    meetings: result.rows.map(mapMeeting)
  });
});

router.get("/meetings/:meetingId", async (request, response) => {
  const { meetingId } = request.params;

  const meetingResult = await pool.query<MeetingRecord>(
    `
      SELECT ${meetingSelectColumns}
      FROM meetings AS meeting
      LEFT JOIN meeting_summaries AS summary ON summary.meeting_id = meeting.id
      LEFT JOIN (
        SELECT meeting_id, COUNT(*)::int AS action_item_count
        FROM meeting_action_items
        GROUP BY meeting_id
      ) AS action_counts ON action_counts.meeting_id = meeting.id
      LEFT JOIN (
        SELECT action_item.meeting_id, COUNT(DISTINCT link.project_id)::int AS project_count
        FROM meeting_action_items AS action_item
        INNER JOIN action_item_project_links AS link ON link.action_item_id = action_item.id
        GROUP BY action_item.meeting_id
      ) AS project_counts ON project_counts.meeting_id = meeting.id
      WHERE meeting.id = $1
      LIMIT 1
    `,
    [meetingId]
  );

  const meeting = meetingResult.rows[0];

  if (!meeting) {
    response.status(404).json({
      error: "Meeting not found."
    });
    return;
  }

  const utteranceResult = await pool.query<MeetingUtteranceRecord>(
    `
      SELECT *
      FROM meeting_utterances
      WHERE meeting_id = $1
      ORDER BY utterance_index ASC
    `,
    [meetingId]
  );

  const identityResult = await pool.query<MeetingSpeakerIdentityRecord>(
    `
      SELECT *
      FROM meeting_speaker_identities
      WHERE meeting_id = $1
      ORDER BY speaker ASC
    `,
    [meetingId]
  );

  response.json({
    meeting: mapMeeting(meeting),
    utterances: utteranceResult.rows.map(mapMeetingUtterance),
    speakerIdentities: identityResult.rows.map(mapMeetingSpeakerIdentity)
  });
});

router.get("/meetings/:meetingId/insights", async (request, response) => {
  const { meetingId } = request.params;

  const meetingResult = await pool.query<MeetingRecord>(
    `
      SELECT ${meetingSelectColumns}
      FROM meetings AS meeting
      LEFT JOIN meeting_summaries AS summary ON summary.meeting_id = meeting.id
      LEFT JOIN (
        SELECT meeting_id, COUNT(*)::int AS action_item_count
        FROM meeting_action_items
        GROUP BY meeting_id
      ) AS action_counts ON action_counts.meeting_id = meeting.id
      LEFT JOIN (
        SELECT action_item.meeting_id, COUNT(DISTINCT link.project_id)::int AS project_count
        FROM meeting_action_items AS action_item
        INNER JOIN action_item_project_links AS link ON link.action_item_id = action_item.id
        GROUP BY action_item.meeting_id
      ) AS project_counts ON project_counts.meeting_id = meeting.id
      WHERE meeting.id = $1
      LIMIT 1
    `,
    [meetingId]
  );

  const meeting = meetingResult.rows[0];

  if (!meeting) {
    response.status(404).json({
      error: "Meeting not found."
    });
    return;
  }

  const insights = await getMeetingInsightsPayload(meetingId);

  response.json({
    meeting: mapMeeting(meeting),
    summary: insights.summary,
    actionItems: insights.actionItems,
    projects: insights.projects,
    groupedSpeakers: Array.isArray(insights.summary?.groupedSpeakers) ? insights.summary.groupedSpeakers : []
  });
});

router.get("/meetings/:meetingId/action-graph", async (request, response) => {
  const { meetingId } = request.params;

  const meetingResult = await pool.query<MeetingRecord>(
    `
      SELECT id
      FROM meetings
      WHERE id = $1
      LIMIT 1
    `,
    [meetingId]
  );

  if (meetingResult.rowCount === 0) {
    response.status(404).json({
      error: "Meeting not found."
    });
    return;
  }

  const graph = await getMeetingActionGraphPayload(meetingId);

  response.json(graph);
});

router.post("/meetings/upload", upload.single("file"), async (request, response) => {
  const parsed = meetingCreateSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: parsed.error.flatten()
    });
    return;
  }

  if (!request.file) {
    response.status(400).json({
      error: "An MP4 meeting file is required."
    });
    return;
  }

  const meetingId = randomUUID();
  await pool.query<MeetingRecord>(
    `
      INSERT INTO meetings (
        id,
        title,
        organizer,
        meeting_at,
        uploaded_at,
        source_filename,
        stored_filename,
        mime_type,
        file_size,
        status,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, $4, NOW(), $5, $6, $7, $8, 'uploaded', NOW(), NOW())
      RETURNING *
    `,
    [
      meetingId,
      parsed.data.title,
      parsed.data.organizer,
      new Date(parsed.data.meetingAt),
      request.file.originalname,
      request.file.filename,
      request.file.mimetype || "video/mp4",
      request.file.size
    ]
  );

  await pool.query(
    `
      UPDATE meetings
      SET status = 'processing', updated_at = NOW()
      WHERE id = $1
    `,
    [meetingId]
  );

  await startMeetingTranscription(meetingId);

  const meetingResult = await pool.query<MeetingRecord>(
    `
      SELECT *
      FROM meetings
      WHERE id = $1
      LIMIT 1
    `,
    [meetingId]
  );

  response.status(201).json({
    meeting: mapMeeting(meetingResult.rows[0]),
    message: "Meeting uploaded. Deepgram transcription started automatically."
  });
});

router.post("/meetings/:meetingId/retry", async (request, response) => {
  const { meetingId } = request.params;

  const meetingResult = await pool.query<MeetingRecord>(
    `
      SELECT *
      FROM meetings
      WHERE id = $1
      LIMIT 1
    `,
    [meetingId]
  );

  const meeting = meetingResult.rows[0];

  if (!meeting) {
    response.status(404).json({
      error: "Meeting not found."
    });
    return;
  }

  await pool.query(
    `
      DELETE FROM meeting_utterances
      WHERE meeting_id = $1
    `,
    [meetingId]
  );

  await pool.query(
    `
      DELETE FROM meeting_speaker_identities
      WHERE meeting_id = $1
    `,
    [meetingId]
  );
  await pool.query(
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
  await pool.query(
    `
      DELETE FROM meeting_action_items
      WHERE meeting_id = $1
    `,
    [meetingId]
  );
  await pool.query(
    `
      DELETE FROM meeting_summaries
      WHERE meeting_id = $1
    `,
    [meetingId]
  );

  await pool.query(
    `
      UPDATE meetings
      SET
        status = 'processing',
        transcript = NULL,
        utterance_count = 0,
        deepgram_request_id = NULL,
        processing_error = NULL,
        speaker_naming_status = 'pending',
        speaker_naming_error = NULL,
        insights_status = 'pending',
        insights_error = NULL,
        updated_at = NOW()
      WHERE id = $1
    `,
    [meetingId]
  );

  await startMeetingTranscription(meetingId);

  const refreshedResult = await pool.query<MeetingRecord>(
    `
      SELECT *
      FROM meetings
      WHERE id = $1
      LIMIT 1
    `,
    [meetingId]
  );

  response.json({
    meeting: mapMeeting(refreshedResult.rows[0]),
    message: "Meeting transcription retried."
  });
});

router.post("/meetings/:meetingId/retry-speakers", async (request, response) => {
  const { meetingId } = request.params;

  const meetingResult = await pool.query<MeetingRecord>(
    `
      SELECT *
      FROM meetings
      WHERE id = $1
      LIMIT 1
    `,
    [meetingId]
  );

  const meeting = meetingResult.rows[0];

  if (!meeting) {
    response.status(404).json({
      error: "Meeting not found."
    });
    return;
  }

  if (meeting.status !== "completed") {
    response.status(400).json({
      error: "Speaker resolution can only be retried after transcription is completed."
    });
    return;
  }

  if (meeting.speaker_naming_status === "processing") {
    response.status(409).json({
      error: "Speaker resolution is already running for this meeting."
    });
    return;
  }

  await pool.query(
    `
      UPDATE meetings
      SET
        speaker_naming_status = 'processing',
        speaker_naming_error = NULL,
        insights_status = 'processing',
        insights_error = NULL,
        updated_at = NOW()
      WHERE id = $1
    `,
    [meetingId]
  );

  void retryMeetingSpeakerResolution(meetingId).catch(async (error) => {
    console.error("Speaker resolution retry failed", error);

    await pool.query(
      `
        UPDATE meetings
        SET
          speaker_naming_status = 'failed',
          speaker_naming_error = $2,
          updated_at = NOW()
        WHERE id = $1
      `,
      [meetingId, error instanceof Error ? error.message : "Speaker resolution retry failed."]
    );
  });

  const refreshedResult = await pool.query<MeetingRecord>(
    `
      SELECT *
      FROM meetings
      WHERE id = $1
      LIMIT 1
    `,
    [meetingId]
  );

  response.json({
    meeting: mapMeeting(refreshedResult.rows[0]),
    message: "Speaker resolution started."
  });
});

router.patch("/meetings/:meetingId/speakers/:speaker", async (request, response) => {
  const { meetingId, speaker } = request.params;
  const parsed = speakerVerifierActionSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      error: parsed.error.flatten()
    });
    return;
  }

  const speakerNumber = Number.parseInt(speaker, 10);

  if (!Number.isFinite(speakerNumber)) {
    response.status(400).json({
      error: "Speaker id is invalid."
    });
    return;
  }

  const identityResult = await pool.query<MeetingSpeakerIdentityRecord>(
    `
      SELECT *
      FROM meeting_speaker_identities
      WHERE meeting_id = $1 AND speaker = $2
      LIMIT 1
    `,
    [meetingId, speakerNumber]
  );

  const identity = identityResult.rows[0];

  if (!identity) {
    response.status(404).json({
      error: "Speaker identity not found."
    });
    return;
  }

  const currentDebug =
    typeof identity.debug_json === "object" && identity.debug_json !== null && !Array.isArray(identity.debug_json)
      ? (identity.debug_json as Record<string, unknown>)
      : {};
  const currentVerification =
    typeof currentDebug.verification === "object" && currentDebug.verification !== null
      ? (currentDebug.verification as Record<string, unknown>)
      : null;

  if (parsed.data.action === "accept_verifier" || parsed.data.action === "accept_review") {
    const nextDebug = {
      ...currentDebug,
      verification: {
        status: "pass",
        summary: "Speaker review accepted by admin.",
        warnings: [],
        acceptedAt: new Date().toISOString(),
        previousSummary:
          typeof currentVerification?.summary === "string" ? currentVerification.summary : null,
        previousWarnings: Array.isArray(currentVerification?.warnings) ? currentVerification.warnings : []
      }
    };

    const updatedResult = await pool.query<MeetingSpeakerIdentityRecord>(
      `
        UPDATE meeting_speaker_identities
        SET
          debug_json = $3::jsonb,
          needs_review = FALSE,
          review_status = 'accepted',
          review_reasons_json = '[]'::jsonb,
          updated_at = NOW()
        WHERE meeting_id = $1 AND speaker = $2
        RETURNING *
      `,
      [meetingId, speakerNumber, JSON.stringify(nextDebug)]
    );

    response.json({
      speakerIdentity: mapMeetingSpeakerIdentity(updatedResult.rows[0]),
      message: "Speaker review accepted."
    });
    return;
  }

  const employeeResult = await pool.query<EmployeeRecord>(
    `
      SELECT *
      FROM employees
      WHERE id = $1
      LIMIT 1
    `,
    [parsed.data.employeeId]
  );
  const employee = employeeResult.rows[0];

  if (!employee) {
    response.status(400).json({
      error: "Selected employee was not found."
    });
    return;
  }

  const nextDebug = {
    ...currentDebug,
    verification: {
      status: "pass",
      summary: `Speaker manually changed to ${employee.name} by admin.`,
      warnings: [],
      changedAt: new Date().toISOString(),
      previousSummary:
        typeof currentVerification?.summary === "string" ? currentVerification.summary : null,
      previousWarnings: Array.isArray(currentVerification?.warnings) ? currentVerification.warnings : []
    },
    manualOverride: {
      previousAssignedName: identity.assigned_name,
      previousAssignmentType: identity.assignment_type,
      nextAssignedName: employee.name,
      nextEmployeeId: employee.id,
      changedAt: new Date().toISOString()
    }
  };

  const updatedResult = await pool.query<MeetingSpeakerIdentityRecord>(
    `
      UPDATE meeting_speaker_identities
      SET
        assignment_type = 'employee',
        employee_id = $3,
        department_id = $4,
        assigned_name = $5,
        resolved_position = $6,
        resolved_department = $7,
        needs_employee_add = FALSE,
        missing_employee_name = NULL,
        confidence = 1,
        source = 'admin_override',
        basis = 'manual_override',
        reasoning = $8,
        evidence_json = $9::jsonb,
        debug_json = $10::jsonb,
        needs_review = FALSE,
        review_status = 'edited',
        review_reasons_json = '[]'::jsonb,
        updated_at = NOW()
      WHERE meeting_id = $1 AND speaker = $2
      RETURNING *
    `,
    [
      meetingId,
      speakerNumber,
      employee.id,
      employee.department_id,
      employee.name,
      employee.position,
      employee.department,
      `Admin changed this speaker assignment to ${employee.name} from the verifier warning panel.`,
      JSON.stringify(["Admin override from verifier warning."]),
      JSON.stringify(nextDebug)
    ]
  );

  await refreshMeetingInsights(meetingId);

  response.json({
    speakerIdentity: mapMeetingSpeakerIdentity(updatedResult.rows[0]),
    message: `Speaker changed to ${employee.name}.`
  });
});

router.delete("/meetings/:meetingId", async (request, response) => {
  const { meetingId } = request.params;

  const meetingResult = await pool.query<MeetingRecord>(
    `
      SELECT *
      FROM meetings
      WHERE id = $1
      LIMIT 1
    `,
    [meetingId]
  );

  const meeting = meetingResult.rows[0];

  if (!meeting) {
    response.status(404).json({
      error: "Meeting not found."
    });
    return;
  }

  await pool.query(
    `
      DELETE FROM meetings
      WHERE id = $1
    `,
    [meetingId]
  );

  await rebuildActionItemProjects();

  const filePath = path.join(config.uploadsDir, meeting.stored_filename);

  if (existsSync(filePath)) {
    unlinkSync(filePath);
  }

  response.json({
    deletedMeetingId: meetingId
  });
});

export { router as meetingRouter };
