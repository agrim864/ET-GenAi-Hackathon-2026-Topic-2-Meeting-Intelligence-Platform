import { randomUUID } from "node:crypto";

import { config } from "../config.js";
import { pool } from "../db/index.js";
import {
  analyzeMentionWindows,
  buildSpeakerProfile,
  extractLongRangeFacts,
  extractTranscriptNames,
  resolveDepartmentForUnknownSpeaker,
  resolveLongRangeLinks,
  resolveNamedSpeaker,
  resolveNamelessSpeakerFromProfile,
  verifySpeakerAssignments
} from "./speakerNamingLocalEvidence.js";
import { refreshMeetingInsights } from "./meetingInsights.js";
import {
  buildEmployeeShortlist,
  buildFuzzyNameMatches,
  buildInterestingLongRangeTurns,
  buildMentionWindows,
  buildNamedCandidateMap,
  buildSpeakerGroups,
  finalizeSpeakerAssignments
} from "./speakerNamingResolver.js";
import type {
  DepartmentCandidate,
  EmployeeCandidate,
  SpeakerResolutionResult,
  UtteranceInput
} from "./speakerNamingTypes.js";

export async function nameMeetingSpeakers(
  meetingId: string,
  utterances: UtteranceInput[],
  _organizer: string | null
) {
  const speakerIds = [...new Set(utterances.map((utterance) => utterance.speaker).filter(isNumber))].sort(
    (left, right) => left - right
  );

  await pool.query(
    `
      UPDATE meetings
      SET
        speaker_naming_status = 'processing',
        speaker_naming_error = NULL,
        updated_at = NOW()
      WHERE id = $1
    `,
    [meetingId]
  );

  if (speakerIds.length === 0) {
    await markNamingComplete(meetingId);
    return;
  }

  if (!config.cerebrasApiKey && !config.openrouterApiKey && !config.geminiApiKey) {
    await markNamingFailed(
      meetingId,
      "No LLM API key is configured. Set CEREBRAS_API_KEY, GEMINI_API_KEY, or OPENROUTER_API_KEY."
    );
    return;
  }

  try {
    const [employees, departments] = await Promise.all([loadEmployees(), loadDepartments()]);
    const indexedUtterances = utterances.map((utterance, utteranceIndex) => ({ ...utterance, utteranceIndex }));
    const speakerGroups = buildSpeakerGroups(utterances);

    if (employees.length === 0) {
      await persistAssignments(
        meetingId,
        speakerIds.map((speaker) => buildEmptyUnresolvedResult(speaker))
      );
      return;
    }

    const extractedNames = await extractTranscriptNames(indexedUtterances);
    const fuzzyMatches = buildFuzzyNameMatches(extractedNames, employees);
    const mentionWindows = buildMentionWindows(utterances, extractedNames, fuzzyMatches);
    const windowDecisions = await analyzeMentionWindows(mentionWindows, employees);
    const namedCandidateMap = buildNamedCandidateMap(windowDecisions, extractedNames, fuzzyMatches, employees);

    const namedDecisions = await Promise.all(
      speakerGroups.map(async (speakerGroup) => {
        const candidates = namedCandidateMap.get(speakerGroup.speakerId) ?? [];

        if (candidates.length === 0) {
          return {
            speakerId: speakerGroup.speakerId,
            chosenTranscriptName: null,
            employeeId: null,
            confidence: 0,
            reason: "No strong nearby name evidence existed for this speaker.",
            evidence: []
          };
        }

        return resolveNamedSpeaker(speakerGroup, candidates, employees);
      })
    );

    const profiles = await Promise.all(
      speakerGroups.map((speakerGroup) => buildSpeakerProfile(speakerGroup, departments))
    );

    const interestingTurns = buildInterestingLongRangeTurns(utterances, extractedNames);
    const longRangeFacts = await extractLongRangeFacts(
      speakerGroups,
      profiles,
      interestingTurns,
      extractedNames,
      employees
    );
    const longRangeLinks = await resolveLongRangeLinks(
      profiles,
      longRangeFacts,
      windowDecisions,
      fuzzyMatches.map((match) => ({
        transcriptForm: match.transcriptForm,
        employeeId: match.employeeId,
        employeeName: match.employeeName,
        similarity: match.similarity,
        reason: match.reason
      })),
      employees
    );
    const personEvidenceLockedSpeakerIds = buildPersonEvidenceLockedSpeakerIds(
      windowDecisions,
      namedDecisions,
      longRangeLinks
    );

    const shortlists = new Map(
      profiles.map((profile) => [profile.speakerId, buildEmployeeShortlist(profile, employees)])
    );

    const namelessDecisions = await Promise.all(
      speakerGroups.map(async (speakerGroup) => {
        const namedDecision = namedDecisions.find((item) => item.speakerId === speakerGroup.speakerId);

        if (personEvidenceLockedSpeakerIds.has(speakerGroup.speakerId)) {
          return {
            speakerId: speakerGroup.speakerId,
            employeeId: null,
            confidence: 0,
            reason: "Person-level nearby or long-range evidence already covered this speaker.",
            evidence: []
          };
        }

        const profile = profiles.find((item) => item.speakerId === speakerGroup.speakerId)!;
        const shortlist = shortlists.get(speakerGroup.speakerId) ?? [];

        if (shortlist.length === 0) {
          return {
            speakerId: speakerGroup.speakerId,
            employeeId: null,
            confidence: 0,
            reason: "No employee shortlist could be built from the speaker profile.",
            evidence: []
          };
        }

        return resolveNamelessSpeakerFromProfile(
          profile,
          speakerGroup,
          shortlist.map((candidate) => ({
            employeeId: candidate.employeeId,
            employeeName: candidate.employeeName,
            reasons: candidate.reasons
          }))
        );
      })
    );

    const departmentDecisions = await Promise.all(
      speakerGroups.map(async (speakerGroup) => {
        if (personEvidenceLockedSpeakerIds.has(speakerGroup.speakerId)) {
          return {
            speakerId: speakerGroup.speakerId,
            departmentId: null,
            confidence: 0,
            reason: "Department fallback skipped because person-level evidence exists for this speaker.",
            evidence: []
          };
        }

        const profile = profiles.find((item) => item.speakerId === speakerGroup.speakerId)!;
        return resolveDepartmentForUnknownSpeaker(profile, speakerGroup, departments);
      })
    );

    const assignments = finalizeSpeakerAssignments(
      speakerIds,
      employees,
      departments,
      speakerGroups,
      extractedNames,
      mentionWindows,
      windowDecisions,
      fuzzyMatches,
      namedDecisions,
      profiles,
      longRangeFacts,
      longRangeLinks,
      shortlists,
      namelessDecisions,
      departmentDecisions
    );

    const verification = await verifySpeakerAssignments(
      assignments.map((assignment) => ({
        speaker: assignment.speaker,
        assignmentType: assignment.assignmentType,
        assignedName: assignment.assignedName,
        resolvedPosition: assignment.resolvedPosition,
        resolvedDepartment: assignment.resolvedDepartment,
        confidence: assignment.confidence,
        basis: assignment.basis,
        reason: assignment.reason,
        evidence: assignment.evidence,
        debug: assignment.debug
      })),
      speakerGroups
    );

    for (const assignment of assignments) {
      assignment.debug.verification =
        verification.find((item) => item.speakerId === assignment.speaker) ?? {
          speakerId: assignment.speaker,
          status: "pass",
          summary: "No verifier concerns.",
          warnings: []
        };
    }

    await persistAssignments(meetingId, assignments);
    await refreshMeetingInsights(meetingId);
  } catch (error) {
    await markNamingFailed(meetingId, error instanceof Error ? error.message : "Speaker naming failed.");
  }
}

export async function retryMeetingSpeakerResolution(meetingId: string) {
  const utteranceResult = await pool.query<{
    speaker: number | null;
    transcript: string;
    start_seconds: number;
    end_seconds: number;
  }>(
    `
      SELECT speaker, transcript, start_seconds, end_seconds
      FROM meeting_utterances
      WHERE meeting_id = $1
      ORDER BY utterance_index ASC
    `,
    [meetingId]
  );

  await nameMeetingSpeakers(
    meetingId,
    utteranceResult.rows.map((row) => ({
      speaker: row.speaker,
      transcript: row.transcript,
      start: row.start_seconds,
      end: row.end_seconds
    })),
    null
  );
}

async function loadEmployees() {
  const result = await pool.query<EmployeeCandidate>(
    `
      SELECT
        id,
        name,
        position,
        department,
        location,
        timezone,
        expertise_tags AS "expertiseTags",
        project_keywords AS "projectKeywords",
        profile_summary AS "profileSummary"
      FROM employees
      WHERE COALESCE(is_seed_admin, FALSE) = FALSE
      ORDER BY name ASC
    `
  );

  return result.rows.map((row) => ({
    ...row,
    timezone: row.timezone ?? "",
    expertiseTags: normalizeStringArray(row.expertiseTags),
    projectKeywords: normalizeStringArray(row.projectKeywords),
    profileSummary: row.profileSummary ?? ""
  }));
}

async function loadDepartments() {
  const result = await pool.query<DepartmentCandidate>(
    `
      SELECT id, name
      FROM departments
      ORDER BY name ASC
    `
  );

  return result.rows;
}

async function persistAssignments(meetingId: string, assignments: SpeakerResolutionResult[]) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM meeting_speaker_identities WHERE meeting_id = $1", [meetingId]);

    for (const assignment of assignments) {
      const reviewState = buildSpeakerReviewState(assignment);
      await client.query(
        `
          INSERT INTO meeting_speaker_identities (
            id,
            meeting_id,
            speaker,
            assignment_type,
            employee_id,
            department_id,
            assigned_name,
            resolved_position,
            resolved_department,
            needs_employee_add,
            missing_employee_name,
            confidence,
            source,
            basis,
            reasoning,
            evidence_json,
            debug_json,
            needs_review,
            review_status,
            review_reasons_json,
            created_at,
            updated_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE, NULL, $10, 'evidence_pipeline', $11, $12, $13::jsonb, $14::jsonb, $15, $16, $17::jsonb, NOW(), NOW())
        `,
        [
          randomUUID(),
          meetingId,
          assignment.speaker,
          assignment.assignmentType,
          assignment.employeeId,
          assignment.departmentId,
          assignment.assignedName,
          assignment.resolvedPosition,
          assignment.resolvedDepartment,
          assignment.confidence,
          assignment.basis,
          assignment.reason,
          JSON.stringify(assignment.evidence),
          JSON.stringify(assignment.debug),
          reviewState.needsReview,
          reviewState.reviewStatus,
          JSON.stringify(reviewState.reviewReasons)
        ]
      );
    }

    await markNamingCompleteInTransaction(client, meetingId);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function buildEmptyUnresolvedResult(speaker: number): SpeakerResolutionResult {
  return {
    speaker,
    assignmentType: "unresolved",
    employeeId: null,
    departmentId: null,
    assignedName: "Unknown",
    resolvedPosition: "NA",
    resolvedDepartment: "NA",
    needsEmployeeAdd: false,
    missingEmployeeName: null,
    basis: "unknown",
    confidence: 0,
    reason: "No employees exist in the current roster to match against.",
    evidence: [],
    debug: {
      extractedNames: [],
      mentionEvents: [],
      mentionWindows: [],
      windowDecisions: [],
      fuzzyMatches: [],
      namedResolution: null,
      speakerProfile: null,
      speakerArchetype: null,
      speakerRole: null,
      roleConfidence: null,
      longRangeFacts: [],
      longRangeLinks: [],
      longRangeRelations: [],
      retroactiveHints: [],
      winningLongRangeReason: null,
      personEvidenceSummary: {
        candidateNames: [],
        matchedEmployeeIds: [],
        unmatchedNames: [],
        contradictions: [],
        localEvidence: [],
        longRangeEvidence: []
      },
      verification: null,
      employeeShortlist: [],
      departmentDecision: null,
      finalDecision: {
        assignmentType: "unresolved",
        employeeId: null,
        departmentId: null,
        confidence: 0
      }
    }
  };
}

async function markNamingComplete(meetingId: string) {
  await pool.query(
    `
      UPDATE meetings
      SET
        speaker_naming_status = 'completed',
        speaker_naming_error = NULL,
        updated_at = NOW()
      WHERE id = $1
    `,
    [meetingId]
  );
}

async function markNamingCompleteInTransaction(
  client: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  meetingId: string
) {
  await client.query(
    `
      UPDATE meetings
      SET
        speaker_naming_status = 'completed',
        speaker_naming_error = NULL,
        updated_at = NOW()
      WHERE id = $1
    `,
    [meetingId]
  );
}

async function markNamingFailed(meetingId: string, reason: string) {
  await pool.query(
    `
      UPDATE meetings
      SET
        speaker_naming_status = 'failed',
        speaker_naming_error = $2,
        updated_at = NOW()
      WHERE id = $1
    `,
    [meetingId, reason]
  );
}

function normalizeStringArray(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function buildPersonEvidenceLockedSpeakerIds(
  windowDecisions: Array<{
    confidence: number;
    relationSpeakerId: number | null;
  }>,
  namedDecisions: Array<{
    speakerId: number;
    chosenTranscriptName: string | null;
    confidence: number;
  }>,
  longRangeLinks: Array<{
    speakerId: number;
    confidence: number;
  }>
) {
  return new Set<number>([
    ...windowDecisions
      .filter((decision) => isNumber(decision.relationSpeakerId) && decision.confidence >= 0.75)
      .map((decision) => decision.relationSpeakerId!),
    ...namedDecisions
      .filter((decision) => Boolean(decision.chosenTranscriptName) && decision.confidence >= 0.7)
      .map((decision) => decision.speakerId),
    ...longRangeLinks
      .filter((link) => link.confidence >= 0.85)
      .map((link) => link.speakerId)
  ]);
}

function isNumber(value: number | null): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function buildSpeakerReviewState(assignment: SpeakerResolutionResult) {
  const verification =
    assignment.debug && typeof assignment.debug === "object" && !Array.isArray(assignment.debug)
      ? (assignment.debug.verification as
          | {
              status?: "pass" | "warn";
              warnings?: string[];
            }
          | null
          | undefined)
      : null;
  const reviewReasons = [
    assignment.assignmentType === "unresolved" ? "Speaker is still unresolved." : "",
    typeof assignment.confidence === "number" && assignment.confidence < 0.8 ? "Speaker confidence is low." : "",
    assignment.basis === "long_range" ? "Speaker relies on long-range evidence." : "",
    assignment.basis === "named_resolution" && assignment.confidence < 0.9
      ? "Speaker relies on fuzzy or indirect name evidence."
      : "",
    assignment.basis === "profile_match" ? "Speaker was assigned from profile matching." : "",
    verification?.status === "warn" ? verification.warnings?.join(" | ") ?? "Verifier warning present." : ""
  ].filter(Boolean);

  return {
    needsReview: reviewReasons.length > 0,
    reviewStatus: reviewReasons.length > 0 ? ("pending" as const) : ("accepted" as const),
    reviewReasons
  };
}
