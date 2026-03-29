import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import path from "node:path";

import { config } from "../config.js";
import { pool, type MeetingRecord } from "../db/index.js";
import { nameMeetingSpeakers } from "./speakerNaming.js";

type DeepgramWord = {
  word: string;
  start: number;
  end: number;
  confidence?: number;
  speaker?: number;
  punctuated_word?: string;
};

type DeepgramUtterance = {
  id?: string;
  start: number;
  end: number;
  confidence?: number;
  channel?: number;
  transcript: string;
  speaker?: number;
  words?: DeepgramWord[];
};

type DeepgramResponse = {
  metadata?: {
    request_id?: string;
  };
  results?: {
    utterances?: DeepgramUtterance[];
    channels?: Array<{
      alternatives?: Array<{
        transcript?: string;
      }>;
    }>;
  };
};

export async function startMeetingTranscription(meetingId: string) {
  void transcribeMeeting(meetingId);
}

async function transcribeMeeting(meetingId: string) {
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
    return;
  }

  await pool.query(
    `
      UPDATE meetings
      SET
        status = 'processing',
        processing_error = NULL,
        updated_at = NOW()
      WHERE id = $1
    `,
    [meetingId]
  );

  if (!config.deepgramApiKey) {
    await markMeetingFailed(meetingId, "DEEPGRAM_API_KEY is not configured.");
    return;
  }

  try {
    const filePath = path.join(config.uploadsDir, meeting.stored_filename);
    const stream = createReadStream(filePath);

    const response = await fetch(
      "https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&utterances=true&diarize=true",
      {
        method: "POST",
        headers: {
          Authorization: `Token ${config.deepgramApiKey}`,
          "Content-Type": meeting.mime_type || "video/mp4"
        },
        duplex: "half",
        body: stream as unknown as BodyInit
      } as RequestInit & { duplex: "half" }
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Deepgram request failed: ${response.status} ${errorText}`);
    }

    const payload = (await response.json()) as DeepgramResponse;
    const utterances = payload.results?.utterances ?? [];
    const transcript =
      payload.results?.channels?.[0]?.alternatives?.[0]?.transcript ??
      utterances.map((utterance) => utterance.transcript).join(" ").trim();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM meeting_utterances WHERE meeting_id = $1", [meetingId]);

      for (const [index, utterance] of utterances.entries()) {
        await client.query(
          `
            INSERT INTO meeting_utterances (
              id,
              meeting_id,
              utterance_index,
              start_seconds,
              end_seconds,
              speaker,
              confidence,
              transcript,
              words_json,
              created_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, NOW())
          `,
          [
            randomUUID(),
            meetingId,
            index,
            utterance.start,
            utterance.end,
            utterance.speaker ?? inferSpeaker(utterance.words),
            utterance.confidence ?? null,
            utterance.transcript,
            JSON.stringify(utterance.words ?? [])
          ]
        );
      }

      await client.query(
        `
          UPDATE meetings
          SET
            status = 'completed',
            transcript = $2,
            utterance_count = $3,
            deepgram_request_id = $4,
            processing_error = NULL,
            speaker_naming_status = 'processing',
            speaker_naming_error = NULL,
            insights_status = 'pending',
            insights_error = NULL,
            updated_at = NOW()
          WHERE id = $1
        `,
        [meetingId, transcript, utterances.length, payload.metadata?.request_id ?? null]
      );

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    await nameMeetingSpeakers(
      meetingId,
      utterances.map((utterance) => ({
        speaker: utterance.speaker ?? inferSpeaker(utterance.words),
        transcript: utterance.transcript,
        start: utterance.start,
        end: utterance.end
      })),
      meeting.organizer
    );
  } catch (error) {
    await markMeetingFailed(meetingId, error instanceof Error ? error.message : "Transcription failed.");
  }
}

function inferSpeaker(words: DeepgramWord[] | undefined) {
  const speaker = words?.find((word) => typeof word.speaker === "number")?.speaker;
  return typeof speaker === "number" ? speaker : null;
}

async function markMeetingFailed(meetingId: string, reason: string) {
  await pool.query(
    `
      UPDATE meetings
      SET
        status = 'failed',
        processing_error = $2,
        updated_at = NOW()
      WHERE id = $1
    `,
    [meetingId, reason]
  );
}
