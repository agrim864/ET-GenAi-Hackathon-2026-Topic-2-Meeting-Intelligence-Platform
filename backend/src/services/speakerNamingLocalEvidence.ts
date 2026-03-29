import { config } from "../config.js";
import type {
  DepartmentCandidate,
  EmployeeCandidate,
  ExtractedTranscriptName,
  GeminiEnvelope,
  LongRangeFact,
  LongRangeLink,
  MentionWindow,
  MentionWindowDecision,
  NamedSpeakerDecision,
  NamelessSpeakerDecision,
  SpeakerAssignmentVerification,
  SpeakerGroup,
  SpeakerProfile,
  UtteranceInput
} from "./speakerNamingTypes.js";

const extractedNameSchema = {
  type: "OBJECT",
  properties: {
    names: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          transcriptForm: { type: "STRING" },
          utteranceIndexes: { type: "ARRAY", items: { type: "INTEGER" } },
          evidenceQuotes: { type: "ARRAY", items: { type: "STRING" } },
          reason: { type: "STRING" }
        },
        required: ["transcriptForm", "utteranceIndexes", "evidenceQuotes", "reason"]
      }
    }
  },
  required: ["names"]
} as const;

const windowDecisionSchema = {
  type: "OBJECT",
  properties: {
    decisions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          mentionId: { type: "STRING" },
          transcriptName: { type: "STRING" },
          likelySpeakerRelation: {
            type: "STRING",
            enum: ["previous", "next", "neither", "unclear"]
          },
          confidence: { type: "NUMBER" },
          reason: { type: "STRING" },
          matchedEmployeeId: { type: "STRING", nullable: true }
        },
        required: [
          "mentionId",
          "transcriptName",
          "likelySpeakerRelation",
          "confidence",
          "reason",
          "matchedEmployeeId"
        ]
      }
    }
  },
  required: ["decisions"]
} as const;

const namedSpeakerDecisionSchema = {
  type: "OBJECT",
  properties: {
    chosenTranscriptName: { type: "STRING", nullable: true },
    employeeId: { type: "STRING", nullable: true },
    confidence: { type: "NUMBER" },
    reason: { type: "STRING" },
    evidence: { type: "ARRAY", items: { type: "STRING" } }
  },
  required: ["chosenTranscriptName", "employeeId", "confidence", "reason", "evidence"]
} as const;

const speakerProfileSchema = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    speakerArchetype: {
      type: "STRING",
        enum: ["host", "agenda_owner", "participant", "guest", "observer", "unknown"]
    },
    roleConfidence: { type: "NUMBER" },
    archetypeReason: { type: "STRING" },
    supportingQuotes: { type: "ARRAY", items: { type: "STRING" } },
    likelyDepartmentClues: { type: "ARRAY", items: { type: "STRING" } },
    likelyRoleClues: { type: "ARRAY", items: { type: "STRING" } },
    recurringTopics: { type: "ARRAY", items: { type: "STRING" } },
    explicitNameMentions: { type: "ARRAY", items: { type: "STRING" } },
    keyPhrases: { type: "ARRAY", items: { type: "STRING" } },
    strongEvidence: { type: "BOOLEAN" }
  },
  required: [
    "summary",
    "speakerArchetype",
    "roleConfidence",
    "archetypeReason",
    "supportingQuotes",
    "likelyDepartmentClues",
    "likelyRoleClues",
    "recurringTopics",
    "explicitNameMentions",
    "keyPhrases",
    "strongEvidence"
  ]
} as const;

const assignmentVerificationSchema = {
  type: "OBJECT",
  properties: {
    speakerChecks: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          speakerId: { type: "INTEGER" },
          status: { type: "STRING", enum: ["pass", "warn"] },
          summary: { type: "STRING" },
          warnings: { type: "ARRAY", items: { type: "STRING" } }
        },
        required: ["speakerId", "status", "summary", "warnings"]
      }
    }
  },
  required: ["speakerChecks"]
} as const;

const longRangeFactSchema = {
  type: "OBJECT",
  properties: {
    facts: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          factId: { type: "STRING" },
          speakerId: { type: "INTEGER", nullable: true },
          utteranceIndex: { type: "INTEGER" },
          factType: {
            type: "STRING",
            enum: [
              "host_behavior",
              "agenda_handoff",
              "welcome",
              "gratitude_callback",
              "shadowing_relation",
              "self_intro",
              "agenda_ownership"
            ]
          },
          transcriptName: { type: "STRING", nullable: true },
          normalizedTranscriptName: { type: "STRING", nullable: true },
          targetSpeakerRelation: {
            type: "STRING",
            enum: ["current", "previous", "next", "host", "agenda_owner", "unknown"]
          },
          matchedEmployeeId: { type: "STRING", nullable: true },
          confidence: { type: "NUMBER" },
          quote: { type: "STRING" },
          reason: { type: "STRING" }
        },
        required: [
          "factId",
          "speakerId",
          "utteranceIndex",
          "factType",
          "transcriptName",
          "normalizedTranscriptName",
          "targetSpeakerRelation",
          "matchedEmployeeId",
          "confidence",
          "quote",
          "reason"
        ]
      }
    }
  },
  required: ["facts"]
} as const;

const longRangeLinkSchema = {
  type: "OBJECT",
  properties: {
    links: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          speakerId: { type: "INTEGER" },
          transcriptName: { type: "STRING" },
          employeeId: { type: "STRING", nullable: true },
          relationType: {
            type: "STRING",
            enum: [
              "host_reference",
              "shadowing_relation",
              "agenda_handoff",
              "gratitude_callback",
              "self_intro",
              "welcome"
            ]
          },
          confidence: { type: "NUMBER" },
          reason: { type: "STRING" },
          supportingFactIds: { type: "ARRAY", items: { type: "STRING" } }
        },
        required: [
          "speakerId",
          "transcriptName",
          "employeeId",
          "relationType",
          "confidence",
          "reason",
          "supportingFactIds"
        ]
      }
    }
  },
  required: ["links"]
} as const;

const namelessResolutionSchema = {
  type: "OBJECT",
  properties: {
    employeeId: { type: "STRING", nullable: true },
    confidence: { type: "NUMBER" },
    reason: { type: "STRING" },
    evidence: { type: "ARRAY", items: { type: "STRING" } }
  },
  required: ["employeeId", "confidence", "reason", "evidence"]
} as const;

const departmentDecisionSchema = {
  type: "OBJECT",
  properties: {
    departmentId: { type: "STRING", nullable: true },
    confidence: { type: "NUMBER" },
    reason: { type: "STRING" },
    evidence: { type: "ARRAY", items: { type: "STRING" } }
  },
  required: ["departmentId", "confidence", "reason", "evidence"]
} as const;

type ExtractTranscriptNamesPayload = {
  names: Array<Omit<ExtractedTranscriptName, "normalizedName">>;
};

type AnalyzeMentionWindowsPayload = {
  decisions: Array<Omit<MentionWindowDecision, "relationSpeakerId" | "matchedEmployeeName">>;
};

export async function extractTranscriptNames(utterances: Array<UtteranceInput & { utteranceIndex: number }>) {
  const extracted: ExtractedTranscriptName[] = [];
  const batchSize = config.cerebrasApiKey ? 20 : 60;
  const batches = chunkItems(utterances, batchSize);

  for (const batch of batches) {
    const payload = await extractTranscriptNamesBatch(batch);

    for (const item of payload.names) {
      extracted.push({
        transcriptForm: item.transcriptForm.trim(),
        normalizedName: normalizeName(item.transcriptForm),
        utteranceIndexes: [...new Set(item.utteranceIndexes.filter(isFiniteNumber))].sort((left, right) => left - right),
        evidenceQuotes: uniqueStrings(item.evidenceQuotes),
        reason: item.reason.trim()
      });
    }
  }

  return dedupeExtractedNames(extracted);
}

export async function analyzeMentionWindows(windows: MentionWindow[], employees: EmployeeCandidate[]) {
  const decisions: MentionWindowDecision[] = [];
  const batchSize = config.cerebrasApiKey ? 8 : 24;
  const batches = chunkItems(windows, batchSize);

  for (const batch of batches) {
    const payload = await analyzeMentionWindowBatch(batch, employees);

    for (const decision of payload.decisions) {
      const window = batch.find((item) => item.mentionId === decision.mentionId);
      const relationSpeakerId =
        decision.likelySpeakerRelation === "previous"
          ? window?.previousUtterance?.speakerId ?? null
          : decision.likelySpeakerRelation === "next"
            ? window?.nextUtterance?.speakerId ?? null
            : null;
      const matchedEmployeeName =
        employees.find((employee) => employee.id === decision.matchedEmployeeId)?.name ?? null;

      decisions.push({
        mentionId: decision.mentionId,
        transcriptName: decision.transcriptName,
        likelySpeakerRelation: decision.likelySpeakerRelation,
        confidence: clampConfidence(decision.confidence),
        reason: decision.reason.trim(),
        matchedEmployeeId: decision.matchedEmployeeId,
        matchedEmployeeName,
        relationSpeakerId
      });
    }
  }

  return decisions;
}

async function extractTranscriptNamesBatch(
  batch: Array<UtteranceInput & { utteranceIndex: number }>
): Promise<ExtractTranscriptNamesPayload> {
  try {
    return await callLlmJson<ExtractTranscriptNamesPayload>(
      buildTranscriptNamePrompt(batch),
      extractedNameSchema
    );
  } catch (error) {
    if (config.cerebrasApiKey && batch.length > 1 && isRetryableCerebrasJsonError(error)) {
      const midpoint = Math.ceil(batch.length / 2);
      const [left, right] = [batch.slice(0, midpoint), batch.slice(midpoint)];
      const [leftPayload, rightPayload]: [ExtractTranscriptNamesPayload, ExtractTranscriptNamesPayload] = await Promise.all([
        extractTranscriptNamesBatch(left),
        extractTranscriptNamesBatch(right)
      ]);

      return {
        names: [...leftPayload.names, ...rightPayload.names]
      };
    }

    throw error;
  }
}

async function analyzeMentionWindowBatch(
  windows: MentionWindow[],
  employees: EmployeeCandidate[]
): Promise<AnalyzeMentionWindowsPayload> {
  try {
    return await callLlmJson<AnalyzeMentionWindowsPayload>(
      buildMentionWindowPrompt(windows, employees),
      windowDecisionSchema
    );
  } catch (error) {
    if (config.cerebrasApiKey && windows.length > 1 && isRetryableCerebrasJsonError(error)) {
      const midpoint = Math.ceil(windows.length / 2);
      const [left, right] = [windows.slice(0, midpoint), windows.slice(midpoint)];
      const [leftPayload, rightPayload]: [AnalyzeMentionWindowsPayload, AnalyzeMentionWindowsPayload] = await Promise.all([
        analyzeMentionWindowBatch(left, employees),
        analyzeMentionWindowBatch(right, employees)
      ]);

      return {
        decisions: [...leftPayload.decisions, ...rightPayload.decisions]
      };
    }

    throw error;
  }
}

export async function resolveNamedSpeaker(
  speakerGroup: SpeakerGroup,
  candidateNames: Array<{
    transcriptName: string;
    employeeId: string | null;
    employeeName: string | null;
    reasons: string[];
  }>,
  employees: EmployeeCandidate[]
) {
  const payload = await callLlmJson<Omit<NamedSpeakerDecision, "speakerId">>(
    buildNamedSpeakerPrompt(speakerGroup, candidateNames, employees),
    namedSpeakerDecisionSchema
  );

  return {
    speakerId: speakerGroup.speakerId,
    chosenTranscriptName: payload.chosenTranscriptName,
    employeeId: payload.employeeId,
    confidence: clampConfidence(payload.confidence),
    reason: payload.reason.trim(),
    evidence: uniqueStrings(payload.evidence)
  } satisfies NamedSpeakerDecision;
}

export async function buildSpeakerProfile(
  speakerGroup: SpeakerGroup,
  departments: DepartmentCandidate[]
) {
  const payload = await callLlmJson<Omit<SpeakerProfile, "speakerId">>(
    buildSpeakerProfilePrompt(speakerGroup, departments),
    speakerProfileSchema
  );

  return {
    speakerId: speakerGroup.speakerId,
    summary: payload.summary.trim(),
    speakerArchetype: payload.speakerArchetype,
    roleConfidence: clampConfidence(payload.roleConfidence),
    archetypeReason: payload.archetypeReason.trim(),
    supportingQuotes: uniqueStrings(payload.supportingQuotes),
    likelyDepartmentClues: uniqueStrings(payload.likelyDepartmentClues),
    likelyRoleClues: uniqueStrings(payload.likelyRoleClues),
    recurringTopics: uniqueStrings(payload.recurringTopics),
    explicitNameMentions: uniqueStrings(payload.explicitNameMentions),
    keyPhrases: uniqueStrings(payload.keyPhrases),
    strongEvidence: Boolean(payload.strongEvidence)
  } satisfies SpeakerProfile;
}

export async function extractLongRangeFacts(
  speakerGroups: SpeakerGroup[],
  speakerProfiles: SpeakerProfile[],
  interestingTurns: Array<{
    utteranceIndex: number;
    speakerId: number | null;
    text: string;
    previousText: string | null;
    nextText: string | null;
  }>,
  extractedNames: ExtractedTranscriptName[],
  employees: EmployeeCandidate[]
) {
  const payload = await callLlmJson<{ facts: LongRangeFact[] }>(
    buildLongRangeFactsPrompt(speakerGroups, speakerProfiles, interestingTurns, extractedNames, employees),
    longRangeFactSchema
  );

  return payload.facts.map((fact) => ({
    ...fact,
    confidence: clampConfidence(fact.confidence),
    transcriptName: fact.transcriptName?.trim() ?? null,
    normalizedTranscriptName: fact.normalizedTranscriptName?.trim() ?? null,
    quote: fact.quote.trim(),
    reason: fact.reason.trim()
  }));
}

export async function resolveLongRangeLinks(
  speakerProfiles: SpeakerProfile[],
  longRangeFacts: LongRangeFact[],
  mentionWindowDecisions: MentionWindowDecision[],
  fuzzyMatches: Array<{
    transcriptForm: string;
    employeeId: string;
    employeeName: string;
    similarity: number;
    reason: string;
  }>,
  employees: EmployeeCandidate[]
) {
  const payload = await callLlmJson<{ links: Array<Omit<LongRangeLink, "employeeName">> }>(
    buildLongRangeLinksPrompt(speakerProfiles, longRangeFacts, mentionWindowDecisions, fuzzyMatches, employees),
    longRangeLinkSchema
  );

  return payload.links.map((link) => ({
    ...link,
    employeeName: employees.find((employee) => employee.id === link.employeeId)?.name ?? null,
    confidence: clampConfidence(link.confidence),
    reason: link.reason.trim(),
    supportingFactIds: uniqueStrings(link.supportingFactIds)
  })) satisfies LongRangeLink[];
}

export async function resolveNamelessSpeakerFromProfile(
  speakerProfile: SpeakerProfile,
  speakerGroup: SpeakerGroup,
  shortlist: Array<{
    employeeId: string;
    employeeName: string;
    reasons: string[];
  }>
) {
  const payload = await callLlmJson<Omit<NamelessSpeakerDecision, "speakerId">>(
    buildNamelessSpeakerPrompt(speakerProfile, speakerGroup, shortlist),
    namelessResolutionSchema
  );

  return {
    speakerId: speakerGroup.speakerId,
    employeeId: payload.employeeId,
    confidence: clampConfidence(payload.confidence),
    reason: payload.reason.trim(),
    evidence: uniqueStrings(payload.evidence)
  } satisfies NamelessSpeakerDecision;
}

export async function resolveDepartmentForUnknownSpeaker(
  speakerProfile: SpeakerProfile,
  speakerGroup: SpeakerGroup,
  departments: DepartmentCandidate[]
) {
  const payload = await callLlmJson<{
    departmentId: string | null;
    confidence: number;
    reason: string;
    evidence: string[];
  }>(buildDepartmentPrompt(speakerProfile, speakerGroup, departments), departmentDecisionSchema);

  return {
    speakerId: speakerGroup.speakerId,
    departmentId: payload.departmentId,
    confidence: clampConfidence(payload.confidence),
    reason: payload.reason.trim(),
    evidence: uniqueStrings(payload.evidence)
  };
}

export async function verifySpeakerAssignments(
  assignments: Array<{
    speaker: number;
    assignmentType: string;
    assignedName: string;
    resolvedPosition: string;
    resolvedDepartment: string;
    confidence: number;
    basis: string;
    reason: string;
    evidence: string[];
    debug: unknown;
  }>,
  speakerGroups: SpeakerGroup[]
) {
  const payload = await callLlmJson<{ speakerChecks: SpeakerAssignmentVerification[] }>(
    buildAssignmentVerificationPrompt(assignments, speakerGroups),
    assignmentVerificationSchema
  );

  return payload.speakerChecks.map((item) => ({
    speakerId: item.speakerId,
    status: item.status,
    summary: item.summary.trim(),
    warnings: uniqueStrings(item.warnings)
  })) satisfies SpeakerAssignmentVerification[];
}

function buildTranscriptNamePrompt(batch: Array<UtteranceInput & { utteranceIndex: number }>) {
  return [
    "Extract every human person name explicitly mentioned in these meeting turns.",
    "Rules:",
    "- Return rare or uncommon names too.",
    "- Preserve transcript spelling exactly, including misspellings.",
    "- Ignore department names, product names, company names, acronyms, filler words, and generic nouns.",
    "- Only return person names that are actually mentioned in the text.",
    "- Include utterance indexes where the name appears and short evidence quotes.",
    "",
    `Turns: ${JSON.stringify(batch)}`
  ].join("\n");
}

function buildMentionWindowPrompt(windows: MentionWindow[], employees: EmployeeCandidate[]) {
  return [
    "For each name mention window, decide whether the named person is most likely the previous speaker, the next speaker, neither, or unclear.",
    "Rules:",
    "- Do not force a name onto a speaker.",
    "- A name mention can refer to a non-speaking or non-roster person.",
    "- Use only the local conversational context in the provided window.",
    "- Treat agenda handoffs like 'Phil has', 'Bill you've got G', or 'Thomas, over to you' as strong evidence for the next speaker.",
    "- Treat welcomes like 'welcome Alan' followed by a short reply as strong evidence for the next speaker.",
    "- Treat gratitude like 'Thanks, Thomas' or 'Thank you, Omar' as evidence for the previous speaker unless the current turn clearly thanks someone absent.",
    "- Distinguish direct address from third-person mention. A name mentioned in explanation text may refer to someone not currently speaking.",
    "- If a roster match is supported, return its employeeId; otherwise return null.",
    "- Prefer 'unclear' over guessing.",
    "",
    `Roster context: ${JSON.stringify(employees.map((employee) => ({ id: employee.id, name: employee.name, department: employee.department, position: employee.position })))}`,
    `Windows: ${JSON.stringify(windows)}`
  ].join("\n");
}

function buildNamedSpeakerPrompt(
  speakerGroup: SpeakerGroup,
  candidateNames: Array<{
    transcriptName: string;
    employeeId: string | null;
    employeeName: string | null;
    reasons: string[];
  }>,
  employees: EmployeeCandidate[]
) {
  return [
    "Resolve this diarized speaker only if the evidence is strong.",
    "Rules:",
    "- Choose one transcript name only if this speaker is very likely that person.",
    "- If that name maps cleanly to a roster employee, return the employeeId.",
    "- If the best name is not a roster employee, return the transcript name and employeeId null.",
    "- If evidence is weak or conflicting, return nulls.",
    "- Do not invent names.",
    "- Nearby direct-address evidence is important. If another speaker says 'Phil has', 'Bill you've got G', 'Thomas, over to you', or 'Thanks, Fernando' immediately around this speaker's turn, that is strong support for this speaker being that person.",
    "- Short replies like 'Thank you' after a welcome or handoff can still be enough when the named person is unambiguous.",
    "- Prefer the roster employee only when the local evidence clearly points to this speaker, not just because the name exists somewhere in the meeting.",
    "",
    `Speaker group: ${JSON.stringify(speakerGroup)}`,
    `Candidate names: ${JSON.stringify(candidateNames)}`,
    `Roster context: ${JSON.stringify(employees.map((employee) => ({ id: employee.id, name: employee.name, department: employee.department, position: employee.position })))}`,
    "Return a conservative answer."
  ].join("\n");
}

function buildSpeakerProfilePrompt(speakerGroup: SpeakerGroup, departments: DepartmentCandidate[]) {
  const behaviorSignals = buildSpeakerBehaviorSignals(speakerGroup);

  return [
    "Summarize this speaker's observable working profile from their utterances only.",
    "Rules:",
    "- Do not assign an identity.",
    "- Also classify the meeting-role archetype as one of: host, agenda_owner, participant, guest, observer, unknown.",
    "- host: opens/runs the meeting, hands off agenda items, welcomes people, steers discussion.",
    "- agenda_owner: drives one or more agenda sections but is not clearly the overall host.",
    "- guest: appears briefly for a focused contribution or intro.",
    "- observer: explicitly shadowing, observing, or attending mainly to learn.",
    "- Return roleConfidence as a numeric confidence for the chosen archetype.",
    "- supportingQuotes must contain 1-3 short excerpts from this speaker that justify the archetype.",
    "- Extract likely department clues, role clues, recurring topics, explicit names they mention, and key phrases.",
    "- strongEvidence should be true only if the speaker consistently discusses a clear work area or responsibility.",
    "",
    `Departments: ${JSON.stringify(departments)}`,
    `Behavior signals: ${JSON.stringify(behaviorSignals)}`,
    `Speaker group: ${JSON.stringify(speakerGroup)}`
  ].join("\n");
}

function buildNamelessSpeakerPrompt(
  speakerProfile: SpeakerProfile,
  speakerGroup: SpeakerGroup,
  shortlist: Array<{
    employeeId: string;
    employeeName: string;
    reasons: string[];
  }>
) {
  return [
    "Match this speaker profile to one shortlist employee only if the fit is strong.",
    "Rules:",
    "- Choose an employee only if the profile clearly aligns.",
    "- If alignment is weak or ambiguous, return employeeId null.",
    "- Use the shortlist reasons as evidence, but do not overfit.",
    "",
    `Speaker profile: ${JSON.stringify(speakerProfile)}`,
    `Speaker excerpts: ${JSON.stringify(speakerGroup.utterances.slice(0, 8))}`,
    `Employee shortlist: ${JSON.stringify(shortlist)}`
  ].join("\n");
}

function buildDepartmentPrompt(
  speakerProfile: SpeakerProfile,
  speakerGroup: SpeakerGroup,
  departments: DepartmentCandidate[]
) {
  return [
    "Choose the most likely department for this speaker only if the speaker's content supports it.",
    "Rules:",
    "- This is the final fallback after employee matching failed.",
    "- If the evidence is not good enough, return departmentId null.",
    "- Prefer null over guessing.",
    "",
    `Speaker profile: ${JSON.stringify(speakerProfile)}`,
    `Speaker excerpts: ${JSON.stringify(speakerGroup.utterances.slice(0, 8))}`,
    `Departments: ${JSON.stringify(departments)}`
  ].join("\n");
}

function buildLongRangeFactsPrompt(
  speakerGroups: SpeakerGroup[],
  speakerProfiles: SpeakerProfile[],
  interestingTurns: Array<{
    utteranceIndex: number;
    speakerId: number | null;
    text: string;
    previousText: string | null;
    nextText: string | null;
  }>,
  extractedNames: ExtractedTranscriptName[],
  employees: EmployeeCandidate[]
) {
  const speakerBehaviorSignals = speakerGroups.map((speakerGroup) => ({
    speakerId: speakerGroup.speakerId,
    ...buildSpeakerBehaviorSignals(speakerGroup)
  }));

  return [
    "Extract long-range identity facts from compact meeting evidence.",
    "Rules:",
    "- Use only the provided speaker summaries and interesting turns.",
    "- Focus on: host behavior, agenda handoffs, welcomes, gratitude callbacks, self-intros, shadowing relations, agenda ownership.",
    "- If a speaker opens or steers the meeting, repeatedly hands off agenda items, welcomes attendees, or closes the meeting, that is strong host/moderator evidence.",
    "- If someone says they are shadowing a named person, the current speaker is not that person. The named person is usually a more senior host or agenda owner.",
    "- Late references can identify an earlier speaker if the role pattern matches strongly.",
    "- targetSpeakerRelation means where the named person most likely points: current, previous, next, host, agenda_owner, or unknown.",
    "- If a name maps clearly to one roster employee, include matchedEmployeeId; otherwise null.",
    "- Prefer fewer high-quality facts over many weak ones.",
    "",
    `Speaker behavior signals: ${JSON.stringify(speakerBehaviorSignals)}`,
    `Speaker profiles: ${JSON.stringify(speakerProfiles.map((profile) => ({
      speakerId: profile.speakerId,
      archetype: profile.speakerArchetype,
      roleConfidence: profile.roleConfidence,
      archetypeReason: profile.archetypeReason,
      supportingQuotes: profile.supportingQuotes,
      summary: profile.summary,
      utteranceCount: speakerGroups.find((group) => group.speakerId === profile.speakerId)?.utteranceCount ?? 0
    })))}`,
    `Interesting turns: ${JSON.stringify(interestingTurns)}`,
    `Extracted names: ${JSON.stringify(extractedNames.map((item) => ({
      transcriptForm: item.transcriptForm,
      utteranceIndexes: item.utteranceIndexes
    })))}`,
    `Roster context: ${JSON.stringify(employees.map((employee) => ({ id: employee.id, name: employee.name })))}`,
    "Return conservative facts only."
  ].join("\n");
}

function buildLongRangeLinksPrompt(
  speakerProfiles: SpeakerProfile[],
  longRangeFacts: LongRangeFact[],
  mentionWindowDecisions: MentionWindowDecision[],
  fuzzyMatches: Array<{
    transcriptForm: string;
    employeeId: string;
    employeeName: string;
    similarity: number;
    reason: string;
  }>,
  employees: EmployeeCandidate[]
) {
  return [
    "Resolve conservative long-range name links from the meeting facts.",
    "Rules:",
    "- Create a link only if the named person likely maps to a specific speaker over long range.",
    "- Speaker archetypes are LLM-generated hints, not hard rules. Use them as advisory context only.",
    "- Prefer speaker-role patterns such as host/moderator, agenda owner, guest, or observer when deciding where a late-mentioned name belongs.",
    "- When a speaker says they are shadowing a named person, map that named person to the strongest host/moderator candidate if one speaker clearly fits that role.",
    "- Do not guess when multiple speakers are plausible.",
    "- Do not create links for non-roster names unless the employee mapping is unique and supported.",
    "- Do not override strong nearby evidence; use it only as supporting context.",
    "",
    `Speaker profiles: ${JSON.stringify(speakerProfiles.map((profile) => ({
      speakerId: profile.speakerId,
      archetype: profile.speakerArchetype,
      roleConfidence: profile.roleConfidence,
      archetypeReason: profile.archetypeReason,
      supportingQuotes: profile.supportingQuotes,
      summary: profile.summary
    })))}`,
    `Long-range facts: ${JSON.stringify(longRangeFacts)}`,
    `Nearby mention decisions: ${JSON.stringify(mentionWindowDecisions.filter((decision) => decision.confidence >= 0.75))}`,
    `Fuzzy matches: ${JSON.stringify(fuzzyMatches)}`,
    `Roster: ${JSON.stringify(employees.map((employee) => ({ id: employee.id, name: employee.name })))}`,
    "Return only high-confidence links."
  ].join("\n");
}

function buildAssignmentVerificationPrompt(
  assignments: Array<{
    speaker: number;
    assignmentType: string;
    assignedName: string;
    resolvedPosition: string;
    resolvedDepartment: string;
    confidence: number;
    basis: string;
    reason: string;
    evidence: string[];
    debug: unknown;
  }>,
  speakerGroups: SpeakerGroup[]
) {
  return [
    "Audit these final speaker assignments for coherence. This is audit only and must not reassign speakers.",
    "Rules:",
    "- Return status 'warn' only when there is a meaningful contradiction or a fragile inference worth surfacing.",
    "- Look for: self-address contradictions, a speaker addressing the same named person as if different, the same employee assigned to multiple speakers, and host/name mismatches.",
    "- If an assignment is plausible but somewhat fragile, warn briefly instead of marking it wrong.",
    "- Do not suggest new assignments; only explain concerns.",
    "",
    `Assignments: ${JSON.stringify(assignments)}`,
    `Speaker excerpts: ${JSON.stringify(
      speakerGroups.map((group) => ({
        speakerId: group.speakerId,
        excerpts: group.utterances.slice(0, 3).concat(group.utterances.slice(-2))
      }))
    )}`
  ].join("\n");
}

function dedupeExtractedNames(names: ExtractedTranscriptName[]) {
  const byName = new Map<string, ExtractedTranscriptName>();

  for (const item of names) {
    if (!item.transcriptForm || !item.normalizedName) {
      continue;
    }

    const existing = byName.get(item.normalizedName);
    if (!existing) {
      byName.set(item.normalizedName, {
        ...item,
        utteranceIndexes: [...item.utteranceIndexes],
        evidenceQuotes: [...item.evidenceQuotes]
      });
      continue;
    }

    existing.utteranceIndexes = [...new Set([...existing.utteranceIndexes, ...item.utteranceIndexes])].sort(
      (left, right) => left - right
    );
    existing.evidenceQuotes = uniqueStrings([...existing.evidenceQuotes, ...item.evidenceQuotes]);
    if (item.transcriptForm.length > existing.transcriptForm.length) {
      existing.transcriptForm = item.transcriptForm;
    }
    existing.reason = uniqueStrings([existing.reason, item.reason]).join(" ");
  }

  return [...byName.values()].sort((left, right) => left.transcriptForm.localeCompare(right.transcriptForm));
}

function chunkItems<T>(items: T[], size: number) {
  const chunks: T[][] = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function buildSpeakerBehaviorSignals(speakerGroup: SpeakerGroup) {
  const utterances = speakerGroup.utterances;
  const joinedText = utterances.map((utterance) => utterance.text).join(" ");
  const firstUtterance = utterances[0]?.text ?? "";
  const lastUtterance = utterances.at(-1)?.text ?? "";

  return {
    utteranceCount: speakerGroup.utteranceCount,
    firstUtteranceIndex: utterances[0]?.utteranceIndex ?? null,
    lastUtteranceIndex: utterances.at(-1)?.utteranceIndex ?? null,
    opensMeetingLike:
      /(welcome everyone|let's get started|our meeting|agenda|glad you're here)/i.test(firstUtterance),
    closesMeetingLike: /(thanks, everybody|have a great day|we're out of time|cool\. thanks, everybody)/i.test(
      lastUtterance
    ),
    agendaHandoffCount: countPattern(joinedText, /\b(you've got|you got|item [a-z]|read only|has\.)\b/gi),
    welcomeCount: countPattern(joinedText, /\b(welcome|glad you're here)\b/gi),
    gratitudeCount: countPattern(joinedText, /\b(thanks|thank you|appreciate)\b/gi),
    questionCount: countPattern(joinedText, /\?/g),
    shadowingMentionCount: countPattern(joinedText, /\bshadow(ing)?\b/gi),
    selfIntroLikeCount: countPattern(
      joinedText,
      /\b(i'm|i am|this is|here\.)\b/gi
    )
  };
}

function countPattern(value: string, pattern: RegExp) {
  return value.match(pattern)?.length ?? 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isRetryableCerebrasJsonError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  return /Cerebras returned malformed JSON|Cerebras returned an empty response|Unterminated string|Unexpected end of JSON input/i.test(
    error.message
  );
}

function isRetryableOpenRouterError(status: number, errorText: string) {
  if (status === 429 || status >= 500) {
    return true;
  }

  return /temporarily rate-limited|provider returned error|too many requests|upstream/i.test(errorText);
}

function clampConfidence(value: number) {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.max(0, Math.min(1, value));
}

function normalizeName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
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
            name: "speaker_naming",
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
            name: "speaker_naming",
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

  const payload = (await response.json()) as GeminiEnvelope<T>;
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
