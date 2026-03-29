import type {
  DepartmentCandidate,
  EmployeeCandidate,
  EmployeeShortlistCandidate,
  ExtractedTranscriptName,
  FinalDebugArtifacts,
  FuzzyNameMatch,
  LongRangeFact,
  LongRangeHint,
  LongRangeLink,
  MentionEvent,
  MentionEventType,
  MentionWindow,
  MentionWindowDecision,
  NamedSpeakerDecision,
  NamelessSpeakerDecision,
  SpeakerAssignmentVerification,
  SpeakerGroup,
  SpeakerProfile,
  SpeakerResolutionResult,
  UtteranceInput
} from "./speakerNamingTypes.js";

const WINDOW_ASSIGNMENT_THRESHOLD = 0.88;
const NAMED_ASSIGNMENT_THRESHOLD = 0.85;
const SUPPORTED_LOCAL_ASSIGNMENT_THRESHOLD = 0.78;
const LONG_RANGE_ASSIGNMENT_THRESHOLD = 0.9;
const PROFILE_ASSIGNMENT_THRESHOLD = 0.88;
const DEPARTMENT_ASSIGNMENT_THRESHOLD = 0.8;

export function buildSpeakerGroups(utterances: UtteranceInput[]) {
  const groups = new Map<number, SpeakerGroup>();

  utterances.forEach((utterance, utteranceIndex) => {
    if (!isNumber(utterance.speaker)) {
      return;
    }

    const group =
      groups.get(utterance.speaker) ??
      {
        speakerId: utterance.speaker,
        utteranceIndexes: [],
        utteranceCount: 0,
        utterances: [],
        fullText: ""
      };

    group.utteranceIndexes.push(utteranceIndex);
    group.utterances.push({
      utteranceIndex,
      start: utterance.start,
      end: utterance.end,
      text: utterance.transcript
    });
    group.utteranceCount = group.utterances.length;
    group.fullText = group.utterances.map((item) => item.text).join(" ").trim();
    groups.set(utterance.speaker, group);
  });

  return [...groups.values()].sort((left, right) => left.speakerId - right.speakerId);
}

export function buildInterestingLongRangeTurns(
  utterances: UtteranceInput[],
  extractedNames: ExtractedTranscriptName[]
) {
  const namedIndexes = new Set(extractedNames.flatMap((item) => item.utteranceIndexes));
  const interestingIndexes = new Set<number>();
  const keywordPattern =
    /\b(shadow|shadowing|welcome|thanks|thank you|agenda|read only|you've got|you got|glad you're here|introduce myself|guest speaker|item [a-z])\b/i;

  utterances.forEach((utterance, utteranceIndex) => {
    if (namedIndexes.has(utteranceIndex) || keywordPattern.test(utterance.transcript)) {
      interestingIndexes.add(utteranceIndex);
    }
  });

  return [...interestingIndexes]
    .sort((left, right) => left - right)
    .slice(0, 48)
    .map((utteranceIndex) => ({
      utteranceIndex,
      speakerId: utterances[utteranceIndex]?.speaker ?? null,
      text: utterances[utteranceIndex]?.transcript ?? "",
      previousText: utteranceIndex > 0 ? utterances[utteranceIndex - 1]?.transcript ?? null : null,
      nextText: utteranceIndex + 1 < utterances.length ? utterances[utteranceIndex + 1]?.transcript ?? null : null
    }));
}

export function buildFuzzyNameMatches(
  extractedNames: ExtractedTranscriptName[],
  employees: EmployeeCandidate[]
) {
  const matches: FuzzyNameMatch[] = [];

  for (const extractedName of extractedNames) {
    const candidates = employees
      .flatMap((employee) =>
        buildEmployeeVariants(employee.name).map((variant) => ({
          employee,
          variant,
          similarity: fuzzySimilarity(normalizeText(extractedName.transcriptForm), normalizeText(variant)),
          matchKind: inferMatchKind(extractedName.transcriptForm, variant, employee.name)
        }))
      )
      .sort((left, right) => right.similarity - left.similarity);

    const best = candidates[0];
    const second = candidates[1];

    if (!best) {
      continue;
    }

    const normalizedTranscriptForm = normalizeText(extractedName.transcriptForm);
    const bestVariant = normalizeText(best.variant);
    const isExactish = best.matchKind !== "fuzzy";
    const fuzzyAccepted =
      best.similarity >= 0.8 &&
      best.similarity - (second?.similarity ?? 0) >= 0.05 &&
      normalizedTranscriptForm[0] === bestVariant[0] &&
      Math.abs(normalizedTranscriptForm.length - bestVariant.length) <= 2;
    const shortNameAccepted =
      bestVariant.length <= 4 &&
      normalizedTranscriptForm.startsWith(bestVariant[0] ?? "") &&
      levenshtein(normalizedTranscriptForm, bestVariant) <= 3;

    if (!isExactish && !fuzzyAccepted && !shortNameAccepted) {
      continue;
    }

    matches.push({
      transcriptForm: extractedName.transcriptForm,
      normalizedTranscriptForm: extractedName.normalizedName,
      employeeId: best.employee.id,
      employeeName: best.employee.name,
      similarity: roundScore(best.similarity),
      matchKind: best.matchKind,
      reason:
        best.matchKind === "fuzzy"
          ? `Transcript form "${extractedName.transcriptForm}" is a strong fuzzy match for "${best.employee.name}".`
          : `Transcript form "${extractedName.transcriptForm}" matches employee "${best.employee.name}".`
    });
  }

  return dedupeFuzzyMatches(matches);
}

export function buildMentionWindows(
  utterances: UtteranceInput[],
  extractedNames: ExtractedTranscriptName[],
  fuzzyMatches: FuzzyNameMatch[]
) {
  const windows: MentionWindow[] = [];

  for (const extractedName of extractedNames) {
    for (const utteranceIndex of extractedName.utteranceIndexes) {
      const currentUtterance = utterances[utteranceIndex];

      if (!currentUtterance) {
        continue;
      }

      windows.push({
        mentionId: `${extractedName.normalizedName}:${utteranceIndex}`,
        transcriptName: extractedName.transcriptForm,
        normalizedTranscriptName: extractedName.normalizedName,
        mentionUtteranceIndex: utteranceIndex,
        currentSpeakerId: currentUtterance.speaker,
        previousUtterance:
          utteranceIndex > 0
            ? {
                utteranceIndex: utteranceIndex - 1,
                speakerId: utterances[utteranceIndex - 1]?.speaker ?? null,
                text: utterances[utteranceIndex - 1]?.transcript ?? ""
              }
            : null,
        currentUtterance: {
          utteranceIndex,
          speakerId: currentUtterance.speaker,
          text: currentUtterance.transcript
        },
        nextUtterance:
          utteranceIndex + 1 < utterances.length
            ? {
                utteranceIndex: utteranceIndex + 1,
                speakerId: utterances[utteranceIndex + 1]?.speaker ?? null,
                text: utterances[utteranceIndex + 1]?.transcript ?? ""
              }
            : null,
        fuzzyMatches: fuzzyMatches.filter(
          (match) => match.normalizedTranscriptForm === extractedName.normalizedName
        )
      });
    }
  }

  return windows;
}

export function buildNamedCandidateMap(
  decisions: MentionWindowDecision[],
  extractedNames: ExtractedTranscriptName[],
  fuzzyMatches: FuzzyNameMatch[],
  employees: EmployeeCandidate[]
) {
  const map = new Map<
    number,
    Array<{
      transcriptName: string;
      employeeId: string | null;
      employeeName: string | null;
      reasons: string[];
    }>
  >();

  for (const decision of decisions) {
    if (
      !isNumber(decision.relationSpeakerId) ||
      decision.confidence < 0.65 ||
      decision.likelySpeakerRelation === "neither" ||
      decision.likelySpeakerRelation === "unclear"
    ) {
      continue;
    }

    const fuzzyMatch = fuzzyMatches.find(
      (match) => match.normalizedTranscriptForm === normalizeText(decision.transcriptName)
    );
    const contextualFuzzyMatch =
      fuzzyMatch ?? findContextualFuzzyRosterMatch(decision.transcriptName, decision, employees);
    const employee =
      employees.find((candidate) => candidate.id === decision.matchedEmployeeId) ??
      employees.find((candidate) => candidate.id === contextualFuzzyMatch?.employeeId) ??
      null;
    const candidate = {
      transcriptName: extractedNames.find((item) => item.normalizedName === normalizeText(decision.transcriptName))
        ?.transcriptForm ?? decision.transcriptName,
      employeeId: employee?.id ?? null,
      employeeName: employee?.name ?? null,
      reasons: uniqueStrings([
        decision.reason,
        decision.matchedEmployeeName ? `LLM aligned the name with roster employee ${decision.matchedEmployeeName}.` : "",
        contextualFuzzyMatch?.reason ?? ""
      ])
    };

    const existing = map.get(decision.relationSpeakerId) ?? [];
    const duplicate = existing.find(
      (item) => normalizeText(item.transcriptName) === normalizeText(candidate.transcriptName)
    );

    if (duplicate) {
      duplicate.reasons = uniqueStrings([...duplicate.reasons, ...candidate.reasons]);
    } else {
      existing.push(candidate);
    }

    map.set(decision.relationSpeakerId, existing);
  }

  return map;
}

function buildMentionEvents(
  mentionWindows: MentionWindow[],
  windowDecisions: MentionWindowDecision[],
  fuzzyMatches: FuzzyNameMatch[],
  employees: EmployeeCandidate[]
) {
  const events: MentionEvent[] = [];

  for (const window of mentionWindows) {
    const decision = windowDecisions.find((item) => item.mentionId === window.mentionId);
    const contextualFuzzyMatch =
      fuzzyMatches.find((match) => match.normalizedTranscriptForm === window.normalizedTranscriptName) ??
      findContextualFuzzyRosterMatch(window.transcriptName, decision, employees);
    const matchedEmployee =
      employees.find((employee) => employee.id === decision?.matchedEmployeeId) ??
      employees.find((employee) => employee.id === contextualFuzzyMatch?.employeeId) ??
      null;
    const currentText = window.currentUtterance.text;

    const relationType = classifyMentionRelation(window, decision);
    const targetSpeakerId =
      relationType === "self_intro_current"
        ? window.currentSpeakerId
        : relationType === "shadowing_relation" || relationType === "third_person_only" || relationType === "external_reference"
          ? null
          : decision?.relationSpeakerId ?? null;
    const confidence = deriveMentionEventConfidence(relationType, decision);

    events.push({
      eventId: `${window.mentionId}:${relationType}`,
      mentionId: window.mentionId,
      transcriptName: window.transcriptName,
      utteranceIndex: window.mentionUtteranceIndex,
      sourceSpeakerId: window.currentSpeakerId,
      targetSpeakerId,
      relationType,
      matchedEmployeeId: matchedEmployee?.id ?? null,
      matchedEmployeeName: matchedEmployee?.name ?? null,
      confidence,
      reason:
        relationType === "self_intro_current"
          ? `The current speaker appears to self-identify as ${window.transcriptName}.`
          : relationType === "shadowing_relation"
            ? `${window.transcriptName} is mentioned as someone being shadowed, so the current speaker is not ${window.transcriptName}.`
            : relationType === "gratitude_previous"
              ? `${window.transcriptName} is thanked immediately after the previous speaker finishes.`
              : relationType === "welcome_response"
                ? `${window.transcriptName} is welcomed and the next speaker likely replies.`
                : relationType === "prompt_response"
                  ? `${window.transcriptName} is explicitly prompted to speak and the next speaker likely answers.`
                  : relationType === "direct_address_next"
                    ? `${window.transcriptName} is directly addressed and the next speaker is the most likely target.`
                    : relationType === "direct_address_previous"
                      ? `${window.transcriptName} is directly addressed as the previous speaker's contribution is acknowledged.`
                      : isLikelyExternalReference(currentText)
                        ? `${window.transcriptName} is mentioned as an external or non-speaking person in context.`
                        : `${window.transcriptName} is mentioned without enough speaking evidence to force a target speaker.`
    });
  }

  return dedupeMentionEvents(events);
}

export function buildEmployeeShortlist(
  speakerProfile: SpeakerProfile,
  employees: EmployeeCandidate[]
) {
  const ranked = employees
    .map((employee) => {
      const reasons: string[] = [];
      let score = 0;

      const departmentHits = overlapCount(
        speakerProfile.likelyDepartmentClues,
        [employee.department]
      );
      if (departmentHits > 0) {
        score += departmentHits * 3;
        reasons.push(`Department clues overlap with ${employee.department}.`);
      }

      const roleHits = overlapCount(
        speakerProfile.likelyRoleClues,
        employee.position.split(/[\s,/-]+/)
      );
      if (roleHits > 0) {
        score += roleHits * 2;
        reasons.push(`Role clues overlap with ${employee.position}.`);
      }

      const topicHits = overlapCount(
        speakerProfile.recurringTopics,
        [...employee.expertiseTags, ...employee.projectKeywords]
      );
      if (topicHits > 0) {
        score += topicHits * 1.5;
        reasons.push("Recurring topics overlap with expertise or project keywords.");
      }

      const summaryHits = overlapCount(
        speakerProfile.keyPhrases,
        employee.profileSummary.split(/[\s,.;:/-]+/)
      );
      if (summaryHits > 0) {
        score += Math.min(2, summaryHits);
        reasons.push("Speaker phrasing overlaps with the employee profile summary.");
      }

      const locationHits = overlapCount(
        speakerProfile.keyPhrases,
        [employee.location, employee.timezone]
      );
      if (locationHits > 0) {
        score += locationHits;
        reasons.push("Location or timezone clues overlap.");
      }

      return {
        employeeId: employee.id,
        employeeName: employee.name,
        score: roundScore(score),
        reasons
      } satisfies EmployeeShortlistCandidate;
    })
    .filter((candidate) => candidate.score > 0 && candidate.reasons.length > 0)
    .sort((left, right) => right.score - left.score);

  return ranked.slice(0, 3);
}

export function finalizeSpeakerAssignments(
  speakerIds: number[],
  employees: EmployeeCandidate[],
  departments: DepartmentCandidate[],
  groups: SpeakerGroup[],
  extractedNames: ExtractedTranscriptName[],
  mentionWindows: MentionWindow[],
  windowDecisions: MentionWindowDecision[],
  fuzzyMatches: FuzzyNameMatch[],
  namedDecisions: NamedSpeakerDecision[],
  profiles: SpeakerProfile[],
  longRangeFacts: LongRangeFact[],
  longRangeLinks: LongRangeLink[],
  shortlists: Map<number, EmployeeShortlistCandidate[]>,
  namelessDecisions: NamelessSpeakerDecision[],
  departmentDecisions: Array<{
    speakerId: number;
    departmentId: string | null;
    confidence: number;
    reason: string;
    evidence: string[];
  }>
) {
  const resultsBySpeaker = new Map<number, SpeakerResolutionResult>();
  const assignedEmployees = new Set<string>();
  const mentionEvents = buildMentionEvents(mentionWindows, windowDecisions, fuzzyMatches, employees);
  const effectiveLongRangeLinks = deriveLongRangeLinksFromFacts(
    longRangeLinks,
    longRangeFacts,
    profiles,
    groups,
    employees,
    fuzzyMatches
  );
  const longRangeHints = buildLongRangeHints(effectiveLongRangeLinks, windowDecisions, profiles);
  const personEvidenceBySpeaker = buildPersonEvidenceSummary(
    speakerIds,
    mentionEvents,
    effectiveLongRangeLinks,
    longRangeHints
  );

  const strongMentionAssignments = mentionEvents
    .filter(
      (event) =>
        isNumber(event.targetSpeakerId) &&
        event.matchedEmployeeId &&
        event.confidence >= 0.9 &&
        [
          "self_intro_current",
          "prompt_response",
          "welcome_response",
          "gratitude_previous",
          "direct_address_next"
        ].includes(event.relationType)
    )
    .sort((left, right) => right.confidence - left.confidence);

  for (const event of strongMentionAssignments) {
    const speakerId = event.targetSpeakerId!;
    if (resultsBySpeaker.has(speakerId) || assignedEmployees.has(event.matchedEmployeeId!)) {
      continue;
    }

    const employee = employees.find((item) => item.id === event.matchedEmployeeId);
    if (!employee) {
      continue;
    }

    resultsBySpeaker.set(
      speakerId,
      buildEmployeeResult(employee, speakerId, {
        basis: "name_window",
        confidence: event.confidence,
        reason: event.reason,
        evidence: [event.reason],
        extractedNames,
        mentionEvents,
        personEvidenceSummary: personEvidenceBySpeaker.get(speakerId) ?? buildEmptyPersonEvidenceSummary(),
        mentionWindows,
        windowDecisions,
        fuzzyMatches,
        namedDecision: namedDecisions.find((item) => item.speakerId === speakerId) ?? null,
        profile: profiles.find((item) => item.speakerId === speakerId) ?? null,
        longRangeFacts,
        longRangeLinks: effectiveLongRangeLinks,
        longRangeHints,
        shortlist: shortlists.get(speakerId) ?? [],
        departmentDecision: departmentDecisions.find((item) => item.speakerId === speakerId) ?? null,
        winningLongRangeReason: null
      })
    );
    assignedEmployees.add(employee.id);
  }

  const strongWindowAssignments = windowDecisions
    .filter(
      (decision) =>
        isNumber(decision.relationSpeakerId) &&
        decision.confidence >= WINDOW_ASSIGNMENT_THRESHOLD &&
        decision.matchedEmployeeId
    )
    .sort((left, right) => right.confidence - left.confidence);

  for (const decision of strongWindowAssignments) {
    const speakerId = decision.relationSpeakerId!;
    if (resultsBySpeaker.has(speakerId) || assignedEmployees.has(decision.matchedEmployeeId!)) {
      continue;
    }

    const employee = employees.find((item) => item.id === decision.matchedEmployeeId);
    if (!employee) {
      continue;
    }

    resultsBySpeaker.set(
      speakerId,
      buildEmployeeResult(employee, speakerId, {
        basis: "name_window",
        confidence: decision.confidence,
        reason: decision.reason,
        evidence: [decision.reason],
        extractedNames,
        mentionEvents,
        personEvidenceSummary: personEvidenceBySpeaker.get(speakerId) ?? buildEmptyPersonEvidenceSummary(),
        mentionWindows,
        windowDecisions,
        fuzzyMatches,
        namedDecision: namedDecisions.find((item) => item.speakerId === speakerId) ?? null,
        profile: profiles.find((item) => item.speakerId === speakerId) ?? null,
        longRangeFacts,
        longRangeLinks: effectiveLongRangeLinks,
        longRangeHints,
        shortlist: shortlists.get(speakerId) ?? [],
        departmentDecision: departmentDecisions.find((item) => item.speakerId === speakerId) ?? null,
        winningLongRangeReason: null
      })
    );
    assignedEmployees.add(employee.id);
  }

  const strongNamedAssignments = namedDecisions
    .filter((decision) => decision.employeeId && decision.confidence >= NAMED_ASSIGNMENT_THRESHOLD)
    .sort((left, right) => right.confidence - left.confidence);

  for (const decision of strongNamedAssignments) {
    if (resultsBySpeaker.has(decision.speakerId) || assignedEmployees.has(decision.employeeId!)) {
      continue;
    }

    const employee = employees.find((item) => item.id === decision.employeeId);
    if (!employee) {
      continue;
    }

    resultsBySpeaker.set(
      decision.speakerId,
      buildEmployeeResult(employee, decision.speakerId, {
        basis: "named_resolution",
        confidence: decision.confidence,
        reason: decision.reason,
        evidence: decision.evidence,
        extractedNames,
        mentionEvents,
        personEvidenceSummary:
          personEvidenceBySpeaker.get(decision.speakerId) ?? buildEmptyPersonEvidenceSummary(),
        mentionWindows,
        windowDecisions,
        fuzzyMatches,
        namedDecision: decision,
        profile: profiles.find((item) => item.speakerId === decision.speakerId) ?? null,
        longRangeFacts,
        longRangeLinks: effectiveLongRangeLinks,
        longRangeHints,
        shortlist: shortlists.get(decision.speakerId) ?? [],
        departmentDecision: departmentDecisions.find((item) => item.speakerId === decision.speakerId) ?? null,
        winningLongRangeReason: null
      })
    );
    assignedEmployees.add(employee.id);
  }

  const supportedLocalNamedAssignments = namedDecisions
    .filter(
      (decision) =>
        decision.employeeId &&
        decision.confidence >= SUPPORTED_LOCAL_ASSIGNMENT_THRESHOLD &&
        decision.confidence < NAMED_ASSIGNMENT_THRESHOLD &&
        hasSupportingLocalWindowDecision(decision, windowDecisions)
    )
    .sort((left, right) => right.confidence - left.confidence);

  for (const decision of supportedLocalNamedAssignments) {
    if (resultsBySpeaker.has(decision.speakerId) || assignedEmployees.has(decision.employeeId!)) {
      continue;
    }

    if (hasConflictingHighConfidenceWindowDecision(decision, windowDecisions)) {
      continue;
    }

    const employee = employees.find((item) => item.id === decision.employeeId);
    if (!employee) {
      continue;
    }

    resultsBySpeaker.set(
      decision.speakerId,
      buildEmployeeResult(employee, decision.speakerId, {
        basis: "named_resolution",
        confidence: decision.confidence,
        reason: `${decision.reason} Nearby handoff/address evidence also supports this speaker.`,
        evidence: [...decision.evidence, "Nearby handoff/address evidence supports this mapping."],
        extractedNames,
        mentionEvents,
        personEvidenceSummary:
          personEvidenceBySpeaker.get(decision.speakerId) ?? buildEmptyPersonEvidenceSummary(),
        mentionWindows,
        windowDecisions,
        fuzzyMatches,
        namedDecision: decision,
        profile: profiles.find((item) => item.speakerId === decision.speakerId) ?? null,
        longRangeFacts,
        longRangeLinks: effectiveLongRangeLinks,
        longRangeHints,
        shortlist: shortlists.get(decision.speakerId) ?? [],
        departmentDecision: departmentDecisions.find((item) => item.speakerId === decision.speakerId) ?? null,
        winningLongRangeReason: null
      })
    );
    assignedEmployees.add(employee.id);
  }

  const strongLongRangeAssignments = longRangeHints
    .filter((hint) => hint.accepted && hint.link.employeeId && hint.link.confidence >= LONG_RANGE_ASSIGNMENT_THRESHOLD)
    .sort((left, right) => right.link.confidence - left.link.confidence);

  for (const hint of strongLongRangeAssignments) {
    const speakerId = hint.link.speakerId;
    if (resultsBySpeaker.has(speakerId) || assignedEmployees.has(hint.link.employeeId!)) {
      continue;
    }

    const employee = employees.find((item) => item.id === hint.link.employeeId);
    if (!employee) {
      continue;
    }

    resultsBySpeaker.set(
      speakerId,
      buildEmployeeResult(employee, speakerId, {
        basis: "long_range",
        confidence: hint.link.confidence,
        reason: hint.link.reason,
        evidence: [hint.link.reason],
        extractedNames,
        mentionEvents,
        personEvidenceSummary: personEvidenceBySpeaker.get(speakerId) ?? buildEmptyPersonEvidenceSummary(),
        mentionWindows,
        windowDecisions,
        fuzzyMatches,
        namedDecision: namedDecisions.find((item) => item.speakerId === speakerId) ?? null,
        profile: profiles.find((item) => item.speakerId === speakerId) ?? null,
        longRangeFacts,
        longRangeLinks: effectiveLongRangeLinks,
        longRangeHints,
        shortlist: shortlists.get(speakerId) ?? [],
        departmentDecision: departmentDecisions.find((item) => item.speakerId === speakerId) ?? null,
        winningLongRangeReason: hint.reason
      })
    );
    assignedEmployees.add(employee.id);
  }

  const strongProfileAssignments = namelessDecisions
    .filter(
      (decision) =>
        decision.employeeId &&
        decision.confidence >= PROFILE_ASSIGNMENT_THRESHOLD &&
        !hasStrongPersonIdentityEvidence(
          personEvidenceBySpeaker.get(decision.speakerId) ?? buildEmptyPersonEvidenceSummary()
        )
    )
    .sort((left, right) => right.confidence - left.confidence);

  for (const decision of strongProfileAssignments) {
    if (resultsBySpeaker.has(decision.speakerId) || assignedEmployees.has(decision.employeeId!)) {
      continue;
    }

    const employee = employees.find((item) => item.id === decision.employeeId);
    if (!employee) {
      continue;
    }

    resultsBySpeaker.set(
      decision.speakerId,
      buildEmployeeResult(employee, decision.speakerId, {
        basis: "profile_match",
        confidence: decision.confidence,
        reason: decision.reason,
        evidence: decision.evidence,
        extractedNames,
        mentionEvents,
        personEvidenceSummary:
          personEvidenceBySpeaker.get(decision.speakerId) ?? buildEmptyPersonEvidenceSummary(),
        mentionWindows,
        windowDecisions,
        fuzzyMatches,
        namedDecision: namedDecisions.find((item) => item.speakerId === decision.speakerId) ?? null,
        profile: profiles.find((item) => item.speakerId === decision.speakerId) ?? null,
        longRangeFacts,
        longRangeLinks: effectiveLongRangeLinks,
        longRangeHints,
        shortlist: shortlists.get(decision.speakerId) ?? [],
        departmentDecision: departmentDecisions.find((item) => item.speakerId === decision.speakerId) ?? null,
        winningLongRangeReason: null
      })
    );
    assignedEmployees.add(employee.id);
  }

  const strongNonRosterNamedSignals = namedDecisions
    .filter(
      (decision) =>
        !resultsBySpeaker.has(decision.speakerId) &&
        !decision.employeeId &&
        Boolean(decision.chosenTranscriptName) &&
        decision.confidence >= NAMED_ASSIGNMENT_THRESHOLD
    )
    .sort((left, right) => right.confidence - left.confidence);

  for (const decision of strongNonRosterNamedSignals) {
    resultsBySpeaker.set(
      decision.speakerId,
      {
        speaker: decision.speakerId,
        assignmentType: "unresolved",
        employeeId: null,
        departmentId: null,
        assignedName: decision.chosenTranscriptName ?? "Unknown",
        resolvedPosition: "NA",
        resolvedDepartment: "NA",
        needsEmployeeAdd: false,
        missingEmployeeName: null,
        basis: "named_resolution",
        confidence: decision.confidence,
        reason: `${decision.reason} The transcript strongly suggests this name, but it does not map cleanly to a current employee, so the speaker is left unresolved rather than forcing a department guess.`,
        evidence: uniqueStrings([
          ...decision.evidence,
          "Strong person-level evidence exists, but there is no reliable current-employee match."
        ]).slice(0, 8),
        debug: buildDebugArtifacts(
          decision.speakerId,
          extractedNames,
          mentionEvents,
          mentionWindows,
          windowDecisions,
          fuzzyMatches,
          decision,
          profiles.find((item) => item.speakerId === decision.speakerId) ?? null,
          longRangeFacts,
          effectiveLongRangeLinks,
          longRangeHints,
          personEvidenceBySpeaker.get(decision.speakerId) ?? buildEmptyPersonEvidenceSummary(),
          shortlists.get(decision.speakerId) ?? [],
          departmentDecisions.find((item) => item.speakerId === decision.speakerId) ?? null,
          {
            assignmentType: "unresolved",
            employeeId: null,
            departmentId: null,
            confidence: decision.confidence
          },
          null
        )
      }
    );
  }

  for (const speakerId of speakerIds) {
    if (resultsBySpeaker.has(speakerId)) {
      continue;
    }

    const personEvidenceSummary =
      personEvidenceBySpeaker.get(speakerId) ?? buildEmptyPersonEvidenceSummary();

    if (!hasStrongPersonIdentityEvidence(personEvidenceSummary)) {
      continue;
    }

    const relatedNamedDecision = namedDecisions.find((item) => item.speakerId === speakerId) ?? null;
    const bestEvidenceName = pickBestPersonEvidenceName(personEvidenceSummary, relatedNamedDecision);
    const basis =
      personEvidenceSummary.longRangeEvidence.length > 0 &&
      personEvidenceSummary.localEvidence.length === 0
        ? "long_range"
        : "named_resolution";

    resultsBySpeaker.set(
      speakerId,
      {
        speaker: speakerId,
        assignmentType: "unresolved",
        employeeId: null,
        departmentId: null,
        assignedName: bestEvidenceName ?? "Unknown",
        resolvedPosition: "NA",
        resolvedDepartment: "NA",
        needsEmployeeAdd: false,
        missingEmployeeName: null,
        basis,
        confidence: 0.72,
        reason:
          "Person-level evidence exists for this speaker, but it is not reliable enough to force a current employee. Profile and department fallbacks were skipped to avoid overwriting the name evidence.",
        evidence: uniqueStrings([
          ...personEvidenceSummary.localEvidence,
          ...personEvidenceSummary.longRangeEvidence,
          "Person-level evidence took precedence over profile and department fallback."
        ]).slice(0, 8),
        debug: buildDebugArtifacts(
          speakerId,
          extractedNames,
          mentionEvents,
          mentionWindows,
          windowDecisions,
          fuzzyMatches,
          relatedNamedDecision,
          profiles.find((item) => item.speakerId === speakerId) ?? null,
          longRangeFacts,
          effectiveLongRangeLinks,
          longRangeHints,
          personEvidenceSummary,
          shortlists.get(speakerId) ?? [],
          departmentDecisions.find((item) => item.speakerId === speakerId) ?? null,
          {
            assignmentType: "unresolved",
            employeeId: null,
            departmentId: null,
            confidence: 0.72
          },
          null
        )
      }
    );
  }

  for (const speakerId of speakerIds) {
    if (resultsBySpeaker.has(speakerId)) {
      continue;
    }

    const departmentDecision = departmentDecisions.find((item) => item.speakerId === speakerId) ?? null;
    if (
      departmentDecision?.departmentId &&
      departmentDecision.confidence >= DEPARTMENT_ASSIGNMENT_THRESHOLD
    ) {
      const department = departments.find((item) => item.id === departmentDecision.departmentId);

      if (department) {
        resultsBySpeaker.set(
          speakerId,
          {
            speaker: speakerId,
            assignmentType: "department",
            employeeId: null,
            departmentId: department.id,
            assignedName: "NA",
            resolvedPosition: "NA",
            resolvedDepartment: department.name,
            needsEmployeeAdd: false,
            missingEmployeeName: null,
            basis: "department_topic",
            confidence: departmentDecision.confidence,
            reason: departmentDecision.reason,
            evidence: departmentDecision.evidence,
            debug: buildDebugArtifacts(
              speakerId,
              extractedNames,
              mentionEvents,
              mentionWindows,
              windowDecisions,
              fuzzyMatches,
              namedDecisions.find((item) => item.speakerId === speakerId) ?? null,
              profiles.find((item) => item.speakerId === speakerId) ?? null,
              longRangeFacts,
              effectiveLongRangeLinks,
              longRangeHints,
              personEvidenceBySpeaker.get(speakerId) ?? buildEmptyPersonEvidenceSummary(),
              shortlists.get(speakerId) ?? [],
              departmentDecision,
              {
                assignmentType: "department",
                employeeId: null,
                departmentId: department.id,
                confidence: departmentDecision.confidence
              },
              null
            )
          }
        );
        continue;
      }
    }

    resultsBySpeaker.set(
      speakerId,
      {
        speaker: speakerId,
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
        reason: "Evidence was not strong enough to assign an employee or department.",
        evidence: [],
        debug: buildDebugArtifacts(
          speakerId,
          extractedNames,
          mentionEvents,
          mentionWindows,
          windowDecisions,
          fuzzyMatches,
          namedDecisions.find((item) => item.speakerId === speakerId) ?? null,
          profiles.find((item) => item.speakerId === speakerId) ?? null,
          longRangeFacts,
          effectiveLongRangeLinks,
          longRangeHints,
          personEvidenceBySpeaker.get(speakerId) ?? buildEmptyPersonEvidenceSummary(),
          shortlists.get(speakerId) ?? [],
          departmentDecision,
          {
            assignmentType: "unresolved",
            employeeId: null,
            departmentId: null,
            confidence: 0
          },
          null
        )
      }
    );
  }

  return speakerIds.map((speakerId) => resultsBySpeaker.get(speakerId)!);
}

function deriveLongRangeLinksFromFacts(
  longRangeLinks: LongRangeLink[],
  longRangeFacts: LongRangeFact[],
  profiles: SpeakerProfile[],
  groups: SpeakerGroup[],
  employees: EmployeeCandidate[],
  fuzzyMatches: FuzzyNameMatch[]
) {
  const links = [...longRangeLinks];
  const existingKeys = new Set(
    longRangeLinks.map((link) => `${link.speakerId}:${link.employeeId ?? ""}:${normalizeText(link.transcriptName)}`)
  );
  const groupBySpeaker = new Map(groups.map((group) => [group.speakerId, group]));
  const profileBySpeaker = new Map(profiles.map((profile) => [profile.speakerId, profile]));

  for (const fact of longRangeFacts) {
    if (!fact.transcriptName || fact.confidence < LONG_RANGE_ASSIGNMENT_THRESHOLD) {
      continue;
    }

    const matchedEmployeeId =
      fact.matchedEmployeeId ??
      findLongRangeRosterMatch(fact.transcriptName, employees, fuzzyMatches)?.employeeId ??
      null;

    if (!matchedEmployeeId) {
      continue;
    }

    let speakerId: number | null = null;

    if (fact.targetSpeakerRelation === "current" && isNumber(fact.speakerId)) {
      speakerId = fact.speakerId;
    } else if (fact.targetSpeakerRelation === "host" || fact.targetSpeakerRelation === "agenda_owner") {
      speakerId = pickDominantMeetingLead(
        fact.targetSpeakerRelation,
        groups,
        profileBySpeaker,
        longRangeFacts
      );
    }

    if (!isNumber(speakerId)) {
      continue;
    }

    const key = `${speakerId}:${matchedEmployeeId}:${normalizeText(fact.transcriptName)}`;
    if (existingKeys.has(key)) {
      continue;
    }

    links.push({
      speakerId,
      transcriptName: fact.transcriptName,
      employeeId: matchedEmployeeId,
      employeeName: employees.find((employee) => employee.id === matchedEmployeeId)?.name ?? null,
      relationType:
        fact.factType === "shadowing_relation"
          ? "shadowing_relation"
          : fact.factType === "self_intro"
            ? "self_intro"
            : fact.factType === "gratitude_callback"
              ? "gratitude_callback"
              : fact.factType === "agenda_handoff"
                ? "agenda_handoff"
                : fact.factType === "welcome"
                  ? "welcome"
                  : "host_reference",
      confidence: fact.confidence,
      reason: `Derived from long-range fact: ${fact.reason}`,
      supportingFactIds: [fact.factId]
    });
    existingKeys.add(key);
  }

  return links;
}

function findLongRangeRosterMatch(
  transcriptName: string,
  employees: EmployeeCandidate[],
  fuzzyMatches: FuzzyNameMatch[]
) {
  const normalizedTranscript = normalizeText(transcriptName);
  const exactishMatches = fuzzyMatches.filter(
    (match) =>
      match.normalizedTranscriptForm === normalizedTranscript &&
      ["exact", "first_name", "last_name"].includes(match.matchKind)
  );

  if (exactishMatches.length === 1) {
    return exactishMatches[0];
  }

  const contextualMatches = employees
    .flatMap((employee) =>
      buildEmployeeVariants(employee.name).map((variant) => {
        const normalizedVariant = normalizeText(variant);
        return {
          transcriptForm: transcriptName,
          normalizedTranscriptForm: normalizedTranscript,
          employeeId: employee.id,
          employeeName: employee.name,
          matchKind: inferMatchKind(transcriptName, variant, employee.name),
          similarity: fuzzySimilarity(normalizedTranscript, normalizedVariant),
          reason: `Long-range transcript name "${transcriptName}" aligns with roster employee "${employee.name}".`
        } satisfies FuzzyNameMatch;
      })
    )
    .filter(
      (match) =>
        match.normalizedTranscriptForm === normalizedTranscript &&
        ["exact", "first_name", "last_name"].includes(match.matchKind)
    );

  if (contextualMatches.length === 1) {
    return contextualMatches[0];
  }

  return null;
}

function pickDominantMeetingLead(
  targetRelation: "host" | "agenda_owner",
  groups: SpeakerGroup[],
  profileBySpeaker: Map<number, SpeakerProfile>,
  longRangeFacts: LongRangeFact[]
) {
  const ranked = groups
    .map((group) => {
      const profile = profileBySpeaker.get(group.speakerId) ?? null;
      const score = scoreMeetingLeadCandidate(group, profile, longRangeFacts, targetRelation);
      return {
        speakerId: group.speakerId,
        score
      };
    })
    .sort((left, right) => right.score - left.score);

  const best = ranked[0];
  const second = ranked[1];

  if (!best) {
    return null;
  }

  if (best.score < 4.5) {
    return null;
  }

  if (second && best.score - second.score < 1.5) {
    return null;
  }

  return best.speakerId;
}

function scoreMeetingLeadCandidate(
  group: SpeakerGroup,
  profile: SpeakerProfile | null,
  longRangeFacts: LongRangeFact[],
  targetRelation: "host" | "agenda_owner"
) {
  let score = 0;
  const fullText = group.fullText.toLowerCase();
  const firstUtteranceIndex = group.utteranceIndexes[0] ?? Number.MAX_SAFE_INTEGER;

  if (firstUtteranceIndex <= 1) {
    score += targetRelation === "host" ? 2.5 : 1;
  }

  if (profile?.speakerArchetype === "host") {
    score += 3 + profile.roleConfidence;
  } else if (profile?.speakerArchetype === "agenda_owner") {
    score += 2.2 + profile.roleConfidence * 0.8;
  } else if (profile?.speakerArchetype === "participant") {
    score += 0.4;
  }

  const hostCuePatterns = [
    /\bwelcome\b/i,
    /\bglad you're here\b/i,
    /\blet's get started\b/i,
    /\bnews and events\b/i,
    /\bread only\b/i,
    /\byou'?ve got\b/i,
    /\byou got item\b/i,
    /\bthanks, everybody\b/i,
    /\bhave a great day\b/i,
    /\bout of time\b/i
  ];

  const cueHits = hostCuePatterns.filter((pattern) => pattern.test(fullText)).length;
  score += cueHits * (targetRelation === "host" ? 0.9 : 0.55);

  if (group.utteranceCount >= 8) {
    score += Math.min(2.5, group.utteranceCount / 8);
  }

  const supportingFacts = longRangeFacts.filter((fact) => fact.speakerId === group.speakerId);
  for (const fact of supportingFacts) {
    if (fact.factType === "host_behavior") {
      score += 1.8 * fact.confidence;
    } else if (fact.factType === "agenda_handoff" || fact.factType === "agenda_ownership") {
      score += 1.2 * fact.confidence;
    } else if (fact.factType === "welcome") {
      score += 0.9 * fact.confidence;
    }
  }

  return score;
}

function buildEmployeeResult(
  employee: EmployeeCandidate,
  speakerId: number,
  input: {
    basis: SpeakerResolutionResult["basis"];
    confidence: number;
    reason: string;
    evidence: string[];
    extractedNames: ExtractedTranscriptName[];
    mentionEvents: MentionEvent[];
    personEvidenceSummary: FinalDebugArtifacts["personEvidenceSummary"];
    mentionWindows: MentionWindow[];
    windowDecisions: MentionWindowDecision[];
    fuzzyMatches: FuzzyNameMatch[];
    namedDecision: NamedSpeakerDecision | null;
    profile: SpeakerProfile | null;
    longRangeFacts: LongRangeFact[];
    longRangeLinks: LongRangeLink[];
    longRangeHints: LongRangeHint[];
    shortlist: EmployeeShortlistCandidate[];
    departmentDecision: {
      speakerId: number;
      departmentId: string | null;
      confidence: number;
      reason: string;
      evidence: string[];
    } | null;
    winningLongRangeReason: string | null;
  }
) {
  return {
    speaker: speakerId,
    assignmentType: "employee",
    employeeId: employee.id,
    departmentId: null,
    assignedName: employee.name,
    resolvedPosition: employee.position,
    resolvedDepartment: employee.department,
    needsEmployeeAdd: false,
    missingEmployeeName: null,
    basis: input.basis,
    confidence: input.confidence,
    reason: input.reason,
    evidence: uniqueStrings(input.evidence).slice(0, 8),
    debug: buildDebugArtifacts(
      speakerId,
      input.extractedNames,
      input.mentionEvents,
      input.mentionWindows,
      input.windowDecisions,
      input.fuzzyMatches,
      input.namedDecision,
      input.profile,
      input.longRangeFacts,
      input.longRangeLinks,
      input.longRangeHints,
      input.personEvidenceSummary,
      input.shortlist,
      input.departmentDecision,
      {
        assignmentType: "employee",
        employeeId: employee.id,
        departmentId: null,
        confidence: input.confidence
      },
      input.winningLongRangeReason
    )
  } satisfies SpeakerResolutionResult;
}

function buildDebugArtifacts(
  speakerId: number,
  extractedNames: ExtractedTranscriptName[],
  mentionEvents: MentionEvent[],
  mentionWindows: MentionWindow[],
  windowDecisions: MentionWindowDecision[],
  fuzzyMatches: FuzzyNameMatch[],
  namedResolution: NamedSpeakerDecision | null,
  speakerProfile: SpeakerProfile | null,
  longRangeFacts: LongRangeFact[],
  longRangeLinks: LongRangeLink[],
  retroactiveHints: LongRangeHint[],
  personEvidenceSummary: FinalDebugArtifacts["personEvidenceSummary"],
  employeeShortlist: EmployeeShortlistCandidate[],
  departmentDecision: {
    speakerId: number;
    departmentId: string | null;
    confidence: number;
    reason: string;
    evidence: string[];
  } | null,
  finalDecision: FinalDebugArtifacts["finalDecision"],
  winningLongRangeReason: string | null
) {
  return {
    extractedNames,
    mentionEvents: mentionEvents.filter(
      (event) => event.sourceSpeakerId === speakerId || event.targetSpeakerId === speakerId
    ),
    mentionWindows: mentionWindows.filter(
      (window) =>
        window.currentSpeakerId === speakerId ||
        window.previousUtterance?.speakerId === speakerId ||
        window.nextUtterance?.speakerId === speakerId
    ),
    windowDecisions: windowDecisions.filter((decision) => decision.relationSpeakerId === speakerId),
    fuzzyMatches,
    namedResolution,
    speakerProfile,
    speakerArchetype: speakerProfile?.speakerArchetype ?? null,
    speakerRole: speakerProfile?.speakerArchetype ?? null,
    roleConfidence: speakerProfile?.roleConfidence ?? null,
    longRangeFacts: longRangeFacts.filter((fact) => fact.speakerId === speakerId),
    longRangeLinks: longRangeLinks.filter((link) => link.speakerId === speakerId),
    longRangeRelations: longRangeLinks.filter((link) => link.speakerId === speakerId),
    retroactiveHints: retroactiveHints.filter((hint) => hint.link.speakerId === speakerId),
    winningLongRangeReason,
    personEvidenceSummary,
    verification: null,
    employeeShortlist,
    departmentDecision,
    finalDecision
  } satisfies FinalDebugArtifacts;
}

function buildLongRangeHints(
  longRangeLinks: LongRangeLink[],
  windowDecisions: MentionWindowDecision[],
  profiles: SpeakerProfile[]
) {
  const hints: LongRangeHint[] = [];

  for (const link of longRangeLinks) {
    const conflictingLocalDecision = windowDecisions.find(
      (decision) =>
        decision.transcriptName.toLowerCase() === link.transcriptName.toLowerCase() &&
        decision.relationSpeakerId !== link.speakerId &&
        decision.confidence >= 0.9
    );

    if (conflictingLocalDecision) {
      hints.push({
        link,
        accepted: false,
        reason: "A stronger nearby name decision points to a different speaker."
      });
      continue;
    }

    const profile = profiles.find((item) => item.speakerId === link.speakerId);
    if (!profile) {
      hints.push({
        link,
        accepted: true,
        reason: "No speaker profile exists, but the long-range link has no strong nearby conflict."
      });
      continue;
    }

    hints.push({
      link,
      accepted: true,
      reason: `Long-range link has no strong nearby conflict. LLM archetype context (${profile.speakerArchetype}) is advisory only.`
    });
  }

  return hints;
}

function buildPersonEvidenceSummary(
  speakerIds: number[],
  mentionEvents: MentionEvent[],
  longRangeLinks: LongRangeLink[],
  longRangeHints: LongRangeHint[]
) {
  return new Map(
    speakerIds.map((speakerId) => {
      const localEvents = mentionEvents.filter(
        (event) => event.targetSpeakerId === speakerId || event.sourceSpeakerId === speakerId
      );
      const localCandidateEvents = localEvents.filter((event) => event.targetSpeakerId === speakerId);
      const relatedLongRange = longRangeLinks.filter((link) => link.speakerId === speakerId);
      const rejectedHints = longRangeHints
        .filter((hint) => hint.link.speakerId === speakerId && !hint.accepted)
        .map((hint) => hint.reason);

      return [
        speakerId,
        {
          candidateNames: uniqueStrings([
            ...localCandidateEvents.map((event) => event.transcriptName),
            ...relatedLongRange.map((link) => link.transcriptName)
          ]),
          matchedEmployeeIds: uniqueStrings(
            [
              ...localCandidateEvents.map((event) => event.matchedEmployeeId),
              ...relatedLongRange.map((link) => link.employeeId)
            ].filter((value): value is string => Boolean(value))
          ),
          unmatchedNames: uniqueStrings(
            [
              ...localCandidateEvents
                .filter((event) => !event.matchedEmployeeId)
                .map((event) => event.transcriptName),
              ...relatedLongRange
                .filter((link) => !link.employeeId)
                .map((link) => link.transcriptName)
            ]
          ),
          contradictions: uniqueStrings(rejectedHints),
          localEvidence: uniqueStrings(localCandidateEvents.map((event) => event.reason)).slice(0, 8),
          longRangeEvidence: uniqueStrings(relatedLongRange.map((link) => link.reason)).slice(0, 8)
        } satisfies FinalDebugArtifacts["personEvidenceSummary"]
      ];
    })
  );
}

function buildEmptyPersonEvidenceSummary(): FinalDebugArtifacts["personEvidenceSummary"] {
  return {
    candidateNames: [],
    matchedEmployeeIds: [],
    unmatchedNames: [],
    contradictions: [],
    localEvidence: [],
    longRangeEvidence: []
  };
}

function hasStrongPersonIdentityEvidence(
  summary: FinalDebugArtifacts["personEvidenceSummary"]
) {
  return (
    summary.candidateNames.length > 0 ||
    summary.unmatchedNames.length > 0 ||
    summary.matchedEmployeeIds.length > 0 ||
    summary.longRangeEvidence.length > 0
  );
}

function pickBestPersonEvidenceName(
  summary: FinalDebugArtifacts["personEvidenceSummary"],
  namedDecision: NamedSpeakerDecision | null
) {
  if (namedDecision?.chosenTranscriptName) {
    return namedDecision.chosenTranscriptName;
  }

  if (summary.unmatchedNames.length > 0) {
    return summary.unmatchedNames[0];
  }

  if (summary.candidateNames.length > 0) {
    return summary.candidateNames[0];
  }

  return null;
}

function classifyMentionRelation(
  window: MentionWindow,
  decision: MentionWindowDecision | undefined
): MentionEventType {
  const currentText = window.currentUtterance.text;
  const normalizedName = normalizeText(window.transcriptName);

  if (looksLikeSelfIntro(currentText, window.transcriptName)) {
    return "self_intro_current";
  }

  if (new RegExp(`\\bshadow(ing)?\\s+${escapeRegExp(window.transcriptName)}\\b`, "i").test(currentText)) {
    return "shadowing_relation";
  }

  if (decision?.likelySpeakerRelation === "next") {
    if (/\b(did you want|you got|you've got|over to you|has\.)\b/i.test(currentText)) {
      return "prompt_response";
    }

    if (/\b(welcome|glad you're here|hi[,!]?)\b/i.test(currentText)) {
      return "welcome_response";
    }

    return "direct_address_next";
  }

  if (decision?.likelySpeakerRelation === "previous") {
    if (/\b(thanks|thank you|appreciate)\b/i.test(currentText)) {
      return "gratitude_previous";
    }

    return "direct_address_previous";
  }

  if (isLikelyExternalReference(currentText, normalizedName)) {
    return "external_reference";
  }

  return "third_person_only";
}

function deriveMentionEventConfidence(
  relationType: MentionEventType,
  decision: MentionWindowDecision | undefined
) {
  const baseConfidence = decision?.confidence ?? 0.7;

  switch (relationType) {
    case "self_intro_current":
      return 0.98;
    case "shadowing_relation":
      return 0.96;
    case "prompt_response":
      return Math.max(baseConfidence, 0.94);
    case "welcome_response":
      return Math.max(baseConfidence, 0.92);
    case "gratitude_previous":
      return Math.max(baseConfidence, 0.92);
    case "direct_address_next":
    case "direct_address_previous":
      return Math.max(baseConfidence, 0.82);
    case "external_reference":
      return 0.45;
    default:
      return Math.max(baseConfidence, 0.5);
  }
}

function dedupeMentionEvents(events: MentionEvent[]) {
  const byKey = new Map<string, MentionEvent>();

  for (const event of events) {
    const key = `${event.utteranceIndex}:${event.relationType}:${event.targetSpeakerId ?? "na"}:${normalizeText(event.transcriptName)}`;
    const existing = byKey.get(key);

    if (!existing || event.confidence > existing.confidence) {
      byKey.set(key, event);
    }
  }

  return [...byKey.values()].sort((left, right) => left.utteranceIndex - right.utteranceIndex);
}

function dedupeFuzzyMatches(matches: FuzzyNameMatch[]) {
  const byKey = new Map<string, FuzzyNameMatch>();

  for (const match of matches) {
    const key = `${match.normalizedTranscriptForm}:${match.employeeId}`;
    const existing = byKey.get(key);

    if (!existing || match.similarity > existing.similarity) {
      byKey.set(key, match);
    }
  }

  return [...byKey.values()].sort((left, right) => right.similarity - left.similarity);
}

function hasSupportingLocalWindowDecision(
  decision: NamedSpeakerDecision,
  windowDecisions: MentionWindowDecision[]
) {
  const normalizedChosenName = normalizeText(decision.chosenTranscriptName ?? "");
  if (!normalizedChosenName) {
    return false;
  }

  return windowDecisions.some(
    (windowDecision) =>
      windowDecision.relationSpeakerId === decision.speakerId &&
      normalizeText(windowDecision.transcriptName) === normalizedChosenName &&
      windowDecision.confidence >= 0.74 &&
      windowDecision.likelySpeakerRelation !== "neither" &&
      windowDecision.likelySpeakerRelation !== "unclear"
  );
}

function hasConflictingHighConfidenceWindowDecision(
  decision: NamedSpeakerDecision,
  windowDecisions: MentionWindowDecision[]
) {
  const normalizedChosenName = normalizeText(decision.chosenTranscriptName ?? "");
  if (!normalizedChosenName) {
    return false;
  }

  return windowDecisions.some(
    (windowDecision) =>
      normalizeText(windowDecision.transcriptName) === normalizedChosenName &&
      windowDecision.relationSpeakerId !== decision.speakerId &&
      windowDecision.confidence >= 0.9
  );
}

function looksLikeSelfIntro(text: string, transcriptName: string) {
  return new RegExp(`\\b(i'm|i am|this is)\\s+${escapeRegExp(transcriptName)}\\b`, "i").test(text) ||
    new RegExp(`\\b${escapeRegExp(transcriptName)}\\s+here\\b`, "i").test(text);
}

function isLikelyExternalReference(text: string, normalizedName?: string) {
  const lowered = text.toLowerCase();
  const referencePatterns = [
    /\bfrom\s+[a-z]/i,
    /\brun it by\b/i,
    /\blooking for feedback from\b/i,
    /\bused by\b/i,
    /\bupdate from\b/i,
    /\btook as an action item\b/i,
    /\bpopped back on slack\b/i
  ];

  if (referencePatterns.some((pattern) => pattern.test(lowered))) {
    return true;
  }

  if (!normalizedName) {
    return false;
  }

  return lowered.includes(`from ${normalizedName}`) || lowered.includes(`by ${normalizedName}`);
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildEmployeeVariants(name: string) {
  const parts = name
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  return [...new Set([name, parts[0] ?? name, parts.at(-1) ?? name])];
}

function findContextualFuzzyRosterMatch(
  transcriptName: string,
  decision: MentionWindowDecision | undefined,
  employees: EmployeeCandidate[]
) {
  if (
    !decision ||
    !["previous", "next"].includes(decision.likelySpeakerRelation) ||
    decision.confidence < 0.88
  ) {
    return null;
  }

  const normalizedTranscript = normalizeText(transcriptName);
  if (normalizedTranscript.length < 3) {
    return null;
  }

  const candidates = employees
    .flatMap((employee) =>
      buildEmployeeVariants(employee.name).map((variant) => {
        const normalizedVariant = normalizeText(variant);
        const suffixLength = commonSuffixLength(normalizedTranscript, normalizedVariant);
        return {
          employeeId: employee.id,
          employeeName: employee.name,
          variant,
          similarity: fuzzySimilarity(normalizedTranscript, normalizedVariant),
          distance: levenshtein(normalizedTranscript, normalizedVariant),
          variantLength: normalizedVariant.length,
          suffixLength
        };
      })
    )
    .filter(
      (candidate) =>
        candidate.variantLength <= 5 &&
        candidate.distance <= 1 &&
        Math.abs(candidate.variantLength - normalizedTranscript.length) <= 1 &&
        (candidate.similarity >= 0.84 ||
          candidate.suffixLength >= Math.min(3, Math.max(1, normalizedTranscript.length - 1)))
    )
    .sort((left, right) => {
      if (left.distance !== right.distance) {
        return left.distance - right.distance;
      }

      if (left.suffixLength !== right.suffixLength) {
        return right.suffixLength - left.suffixLength;
      }

      return right.similarity - left.similarity;
    });

  const best = candidates[0];
  const second = candidates[1];

  if (!best) {
    return null;
  }

  const uniqueEnough =
    !second ||
    best.distance < second.distance ||
    best.suffixLength > second.suffixLength ||
    best.similarity - second.similarity >= 0.08;

  if (!uniqueEnough) {
    return null;
  }

  return {
    transcriptForm: transcriptName,
    normalizedTranscriptForm: normalizedTranscript,
    employeeId: best.employeeId,
    employeeName: best.employeeName,
    similarity: roundScore(best.similarity),
    matchKind: "fuzzy" as const,
    reason: `Strong local speaking evidence plus a close short-name fuzzy match suggests "${transcriptName}" may refer to "${best.employeeName}".`
  };
}

function inferMatchKind(
  inputName: string,
  variant: string,
  employeeName: string
): FuzzyNameMatch["matchKind"] {
  const normalizedInput = normalizeText(inputName);
  const normalizedVariant = normalizeText(variant);
  const normalizedEmployee = normalizeText(employeeName);

  if (normalizedInput === normalizedEmployee) {
    return "exact";
  }

  const firstName = normalizeText(employeeName.split(/\s+/)[0] ?? employeeName);
  if (normalizedInput === firstName && normalizedVariant === firstName) {
    return "first_name";
  }

  const lastName = normalizeText(employeeName.split(/\s+/).at(-1) ?? employeeName);
  if (normalizedInput === lastName && normalizedVariant === lastName) {
    return "last_name";
  }

  return "fuzzy";
}

function overlapCount(left: string[], right: string[]) {
  const rightSet = new Set(right.map(normalizeText).filter(Boolean));
  return [...new Set(left.map(normalizeText).filter(Boolean))].filter((item) => rightSet.has(item)).length;
}

function normalizeText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function commonSuffixLength(left: string, right: string) {
  let length = 0;

  while (
    length < left.length &&
    length < right.length &&
    left[left.length - 1 - length] === right[right.length - 1 - length]
  ) {
    length += 1;
  }

  return length;
}

function fuzzySimilarity(left: string, right: string) {
  if (!left || !right) {
    return 0;
  }

  if (left === right) {
    return 1;
  }

  const jaroWinklerScore = jaroWinkler(left, right);
  const editScore = 1 - levenshtein(left, right) / Math.max(left.length, right.length);
  return Math.max(jaroWinklerScore, editScore);
}

function jaroWinkler(left: string, right: string) {
  const matchDistance = Math.max(Math.floor(Math.max(left.length, right.length) / 2) - 1, 0);
  const leftMatches = new Array<boolean>(left.length).fill(false);
  const rightMatches = new Array<boolean>(right.length).fill(false);
  let matches = 0;

  for (let leftIndex = 0; leftIndex < left.length; leftIndex += 1) {
    const start = Math.max(0, leftIndex - matchDistance);
    const end = Math.min(leftIndex + matchDistance + 1, right.length);

    for (let rightIndex = start; rightIndex < end; rightIndex += 1) {
      if (rightMatches[rightIndex] || left[leftIndex] !== right[rightIndex]) {
        continue;
      }

      leftMatches[leftIndex] = true;
      rightMatches[rightIndex] = true;
      matches += 1;
      break;
    }
  }

  if (matches === 0) {
    return 0;
  }

  let transpositions = 0;
  let rightCursor = 0;

  for (let leftIndex = 0; leftIndex < left.length; leftIndex += 1) {
    if (!leftMatches[leftIndex]) {
      continue;
    }

    while (!rightMatches[rightCursor]) {
      rightCursor += 1;
    }

    if (left[leftIndex] !== right[rightCursor]) {
      transpositions += 1;
    }

    rightCursor += 1;
  }

  const jaro =
    (matches / left.length + matches / right.length + (matches - transpositions / 2) / matches) / 3;
  let prefix = 0;

  while (prefix < 4 && prefix < left.length && prefix < right.length && left[prefix] === right[prefix]) {
    prefix += 1;
  }

  return jaro + prefix * 0.1 * (1 - jaro);
}

function levenshtein(left: string, right: string) {
  const matrix = Array.from({ length: left.length + 1 }, () => new Array<number>(right.length + 1).fill(0));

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

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function roundScore(value: number) {
  return Math.round(value * 100) / 100;
}

function isNumber(value: number | null): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
