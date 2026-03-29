export type UtteranceInput = {
  speaker: number | null;
  transcript: string;
  start: number;
  end: number;
};

export type EmployeeCandidate = {
  id: string;
  name: string;
  position: string;
  department: string;
  location: string;
  timezone: string;
  expertiseTags: string[];
  projectKeywords: string[];
  profileSummary: string;
};

export type DepartmentCandidate = {
  id: string;
  name: string;
};

export type SpeakerArchetype =
  | "host"
  | "agenda_owner"
  | "participant"
  | "guest"
  | "observer"
  | "unknown";

export type ExtractedTranscriptName = {
  normalizedName: string;
  transcriptForm: string;
  utteranceIndexes: number[];
  evidenceQuotes: string[];
  reason: string;
};

export type FuzzyNameMatch = {
  transcriptForm: string;
  normalizedTranscriptForm: string;
  employeeId: string;
  employeeName: string;
  similarity: number;
  matchKind: "exact" | "first_name" | "last_name" | "fuzzy";
  reason: string;
};

export type MentionWindow = {
  mentionId: string;
  transcriptName: string;
  normalizedTranscriptName: string;
  mentionUtteranceIndex: number;
  currentSpeakerId: number | null;
  previousUtterance: {
    utteranceIndex: number;
    speakerId: number | null;
    text: string;
  } | null;
  currentUtterance: {
    utteranceIndex: number;
    speakerId: number | null;
    text: string;
  };
  nextUtterance: {
    utteranceIndex: number;
    speakerId: number | null;
    text: string;
  } | null;
  fuzzyMatches: FuzzyNameMatch[];
};

export type MentionWindowDecision = {
  mentionId: string;
  transcriptName: string;
  likelySpeakerRelation: "previous" | "next" | "neither" | "unclear";
  confidence: number;
  reason: string;
  matchedEmployeeId: string | null;
  matchedEmployeeName: string | null;
  relationSpeakerId: number | null;
};

export type SpeakerGroup = {
  speakerId: number;
  utteranceIndexes: number[];
  utteranceCount: number;
  utterances: Array<{
    utteranceIndex: number;
    start: number;
    end: number;
    text: string;
  }>;
  fullText: string;
};

export type SpeakerProfile = {
  speakerId: number;
  summary: string;
  speakerArchetype: SpeakerArchetype;
  roleConfidence: number;
  archetypeReason: string;
  supportingQuotes: string[];
  likelyDepartmentClues: string[];
  likelyRoleClues: string[];
  recurringTopics: string[];
  explicitNameMentions: string[];
  keyPhrases: string[];
  strongEvidence: boolean;
};

export type MentionEventType =
  | "direct_address_next"
  | "direct_address_previous"
  | "prompt_response"
  | "welcome_response"
  | "gratitude_previous"
  | "self_intro_current"
  | "shadowing_relation"
  | "third_person_only"
  | "external_reference";

export type MentionEvent = {
  eventId: string;
  mentionId: string | null;
  transcriptName: string;
  utteranceIndex: number;
  sourceSpeakerId: number | null;
  targetSpeakerId: number | null;
  relationType: MentionEventType;
  matchedEmployeeId: string | null;
  matchedEmployeeName: string | null;
  confidence: number;
  reason: string;
};

export type LongRangeFact = {
  factId: string;
  speakerId: number | null;
  utteranceIndex: number;
  factType:
    | "host_behavior"
    | "agenda_handoff"
    | "welcome"
    | "gratitude_callback"
    | "shadowing_relation"
    | "self_intro"
    | "agenda_ownership";
  transcriptName: string | null;
  normalizedTranscriptName: string | null;
  targetSpeakerRelation: "current" | "previous" | "next" | "host" | "agenda_owner" | "unknown";
  matchedEmployeeId: string | null;
  confidence: number;
  quote: string;
  reason: string;
};

export type LongRangeLink = {
  speakerId: number;
  transcriptName: string;
  employeeId: string | null;
  employeeName: string | null;
  relationType:
    | "host_reference"
    | "shadowing_relation"
    | "agenda_handoff"
    | "gratitude_callback"
    | "self_intro"
    | "welcome";
  confidence: number;
  reason: string;
  supportingFactIds: string[];
};

export type EmployeeShortlistCandidate = {
  employeeId: string;
  employeeName: string;
  score: number;
  reasons: string[];
};

export type NamedSpeakerDecision = {
  speakerId: number;
  chosenTranscriptName: string | null;
  employeeId: string | null;
  confidence: number;
  reason: string;
  evidence: string[];
};

export type NamelessSpeakerDecision = {
  speakerId: number;
  employeeId: string | null;
  confidence: number;
  reason: string;
  evidence: string[];
};

export type DepartmentDecision = {
  speakerId: number;
  departmentId: string | null;
  confidence: number;
  reason: string;
  evidence: string[];
};

export type FinalDebugArtifacts = {
  extractedNames: ExtractedTranscriptName[];
  mentionEvents: MentionEvent[];
  mentionWindows: MentionWindow[];
  windowDecisions: MentionWindowDecision[];
  fuzzyMatches: FuzzyNameMatch[];
  namedResolution: NamedSpeakerDecision | null;
  speakerProfile: SpeakerProfile | null;
  speakerArchetype: SpeakerArchetype | null;
  speakerRole: SpeakerArchetype | null;
  roleConfidence: number | null;
  longRangeFacts: LongRangeFact[];
  longRangeLinks: LongRangeLink[];
  longRangeRelations: LongRangeLink[];
  retroactiveHints: LongRangeHint[];
  winningLongRangeReason: string | null;
  personEvidenceSummary: {
    candidateNames: string[];
    matchedEmployeeIds: string[];
    unmatchedNames: string[];
    contradictions: string[];
    localEvidence: string[];
    longRangeEvidence: string[];
  };
  verification: {
    status: "pass" | "warn";
    summary: string;
    warnings: string[];
  } | null;
  employeeShortlist: EmployeeShortlistCandidate[];
  departmentDecision: DepartmentDecision | null;
  finalDecision: {
    assignmentType: "employee" | "department" | "unresolved";
    employeeId: string | null;
    departmentId: string | null;
    confidence: number;
  };
};

export type SpeakerResolutionResult = {
  speaker: number;
  assignmentType: "employee" | "department" | "unresolved";
  employeeId: string | null;
  departmentId: string | null;
  assignedName: string;
  resolvedPosition: string;
  resolvedDepartment: string;
  needsEmployeeAdd: boolean;
  missingEmployeeName: string | null;
  basis:
    | "name_window"
    | "named_resolution"
    | "long_range"
    | "profile_match"
    | "department_topic"
    | "unknown";
  confidence: number;
  reason: string;
  evidence: string[];
  debug: FinalDebugArtifacts;
};

export type GeminiEnvelope<T> = {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
};

export type LongRangeHint = {
  link: LongRangeLink;
  accepted: boolean;
  reason: string;
};

export type SpeakerAssignmentVerification = {
  speakerId: number;
  status: "pass" | "warn";
  summary: string;
  warnings: string[];
};
