import assert from "node:assert/strict";
import test from "node:test";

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
  ExtractedTranscriptName,
  MentionWindowDecision,
  LongRangeFact,
  LongRangeLink,
  SpeakerProfile,
  UtteranceInput
} from "./speakerNamingTypes.js";

const departments: DepartmentCandidate[] = [
  { id: "dept-eng", name: "Engineering" },
  { id: "dept-hr", name: "HR" }
];

const employees: EmployeeCandidate[] = [
  {
    id: "alan",
    name: "Alan Ford",
    position: "Senior Engineer",
    department: "Engineering",
    location: "London",
    timezone: "Europe/London",
    expertiseTags: ["security", "containers"],
    projectKeywords: ["fedramp", "scanner"],
    profileSummary: "Owns security container scanning and fedramp work."
  },
  {
    id: "mon",
    name: "Mon",
    position: "ML Engineer",
    department: "Engineering",
    location: "Remote",
    timezone: "Asia/Kolkata",
    expertiseTags: ["mlops", "data science"],
    projectKeywords: ["modelops", "anti abuse"],
    profileSummary: "Works on data science and model operations."
  },
  {
    id: "thomas",
    name: "Thomas Woodham",
    position: "Senior EM",
    department: "HR",
    location: "Remote",
    timezone: "US/Eastern",
    expertiseTags: ["people leadership"],
    projectKeywords: ["talent assessment"],
    profileSummary: "Leads people processes and talent programs."
  }
];

test("rare and misspelled names can still produce fuzzy roster matches", () => {
  const extractedNames: ExtractedTranscriptName[] = [
    {
      transcriptForm: "Maum",
      normalizedName: "maum",
      utteranceIndexes: [4],
      evidenceQuotes: ["Maum, did you want to say anything more about data science?"],
      reason: "Rare person name mention."
    }
  ];

  const matches = buildFuzzyNameMatches(extractedNames, employees);

  assert.equal(matches.length, 1);
  assert.equal(matches[0].employeeId, "mon");
  assert.equal(matches[0].matchKind, "fuzzy");
});

test("fuzzy matching does not overreach across different leading sounds", () => {
  const roster: EmployeeCandidate[] = [
    ...employees,
    {
      id: "amar",
      name: "Amar Patel",
      position: "Engineer",
      department: "Engineering",
      location: "Remote",
      timezone: "Asia/Kolkata",
      expertiseTags: ["platform"],
      projectKeywords: ["ops"],
      profileSummary: "Platform engineer."
    }
  ];
  const extractedNames: ExtractedTranscriptName[] = [
    {
      transcriptForm: "Omar",
      normalizedName: "omar",
      utteranceIndexes: [9],
      evidenceQuotes: ["Thank you, Omar."],
      reason: "Direct address."
    }
  ];

  const matches = buildFuzzyNameMatches(extractedNames, roster);

  assert.equal(matches.length, 0);
});

test("welcome-response evidence can directly resolve the next speaker", () => {
  const utterances: UtteranceInput[] = [
    { speaker: 0, transcript: "Hi, Alan. Glad you're here.", start: 0, end: 1 },
    { speaker: 1, transcript: "Thank you.", start: 1, end: 2 }
  ];
  const extractedNames: ExtractedTranscriptName[] = [
    {
      transcriptForm: "Alan",
      normalizedName: "alan",
      utteranceIndexes: [0],
      evidenceQuotes: ["Hi, Alan. Glad you're here."],
      reason: "Direct mention"
    }
  ];
  const fuzzyMatches = buildFuzzyNameMatches(extractedNames, employees);
  const windows = buildMentionWindows(utterances, extractedNames, fuzzyMatches);
  const decisions: MentionWindowDecision[] = [
    {
      mentionId: "alan:0",
      transcriptName: "Alan",
      likelySpeakerRelation: "next",
      confidence: 0.79,
      reason: "The next speaker is a short acknowledgment after greeting Alan.",
      matchedEmployeeId: "alan",
      matchedEmployeeName: "Alan Ford",
      relationSpeakerId: 1
    }
  ];

  const candidateMap = buildNamedCandidateMap(decisions, extractedNames, fuzzyMatches, employees);

  assert.equal(candidateMap.get(1)?.length, 1);
  assert.equal(candidateMap.get(1)?.[0].employeeId, "alan");

  const groups = buildSpeakerGroups(utterances);
  const results = finalizeSpeakerAssignments(
    [0, 1],
    employees,
    departments,
    groups,
    extractedNames,
    windows,
    decisions,
    fuzzyMatches,
    [
      {
        speakerId: 1,
        chosenTranscriptName: "Alan",
        employeeId: null,
        confidence: 0.6,
        reason: "Soft support only.",
        evidence: ["Soft local reply support."]
      }
    ],
    [],
    [],
    [],
    new Map(),
    [],
    []
  );

  assert.equal(results[1].assignmentType, "employee");
  assert.equal(results[1].assignedName, "Alan Ford");
});

test("non-roster names stay as evidence and do not become employees", () => {
  const utterances: UtteranceInput[] = [
    { speaker: 0, transcript: "Thanks, Omar.", start: 0, end: 1 }
  ];
  const extractedNames: ExtractedTranscriptName[] = [
    {
      transcriptForm: "Omar",
      normalizedName: "omar",
      utteranceIndexes: [0],
      evidenceQuotes: ["Thanks, Omar."],
      reason: "Name mention"
    }
  ];
  const fuzzyMatches = buildFuzzyNameMatches(extractedNames, employees);

  assert.equal(fuzzyMatches.length, 0);

  const groups = buildSpeakerGroups(utterances);
  const results = finalizeSpeakerAssignments(
    [0],
    employees,
    departments,
    groups,
    extractedNames,
    buildMentionWindows(utterances, extractedNames, fuzzyMatches),
    [],
    fuzzyMatches,
    [
      {
        speakerId: 0,
        chosenTranscriptName: "Omar",
        employeeId: null,
        confidence: 0.92,
        reason: "Omar is named, but no roster match exists.",
        evidence: ["No matching employee."]
      }
    ],
    [],
    [],
    [],
    new Map(),
    [],
    []
  );

  assert.equal(results[0].assignmentType, "unresolved");
  assert.equal(results[0].assignedName, "Omar");
  assert.equal(results[0].basis, "named_resolution");
});

test("strong gratitude evidence can contextually fuzzy-match Omar to Amar", () => {
  const roster: EmployeeCandidate[] = [
    ...employees,
    {
      id: "amar",
      name: "Amar Patel",
      position: "Engineer",
      department: "Engineering",
      location: "Remote",
      timezone: "Asia/Kolkata",
      expertiseTags: ["platform"],
      projectKeywords: ["ops"],
      profileSummary: "Platform engineer."
    }
  ];
  const utterances: UtteranceInput[] = [
    { speaker: 6, transcript: "but just refinement itself.", start: 0, end: 1 },
    {
      speaker: 0,
      transcript:
        "I should stop talking on mute. Thank you, Omar. Thomas, you want to verbalize your comment?",
      start: 1,
      end: 2
    }
  ];
  const extractedNames: ExtractedTranscriptName[] = [
    {
      transcriptForm: "Omar",
      normalizedName: "omar",
      utteranceIndexes: [1],
      evidenceQuotes: ["Thank you, Omar."],
      reason: "Direct gratitude."
    }
  ];
  const groups = buildSpeakerGroups(utterances);
  const fuzzyMatches = buildFuzzyNameMatches(extractedNames, roster);
  const windows = buildMentionWindows(utterances, extractedNames, fuzzyMatches);
  const decisions: MentionWindowDecision[] = [
    {
      mentionId: "omar:1",
      transcriptName: "Omar",
      likelySpeakerRelation: "previous",
      confidence: 0.95,
      reason: "The current speaker thanks the person who just finished speaking.",
      matchedEmployeeId: null,
      matchedEmployeeName: null,
      relationSpeakerId: 6
    }
  ];

  const results = finalizeSpeakerAssignments(
    [0, 6],
    roster,
    departments,
    groups,
    extractedNames,
    windows,
    decisions,
    fuzzyMatches,
    [],
    [],
    [],
    [],
    new Map([[0, []], [6, []]]),
    [],
    []
  );

  assert.equal(results[1].assignmentType, "employee");
  assert.equal(results[1].assignedName, "Amar Patel");
});

test("speaker profile shortlist can identify nameless speakers from richer employee fields", () => {
  const profile: SpeakerProfile = {
    speakerId: 3,
    summary: "Discusses fedramp remediation and container scanning.",
    speakerArchetype: "participant",
    roleConfidence: 0.9,
    archetypeReason: "Focused technical contributor.",
    supportingQuotes: ["Discusses fedramp remediation and container scanning."],
    likelyDepartmentClues: ["Engineering"],
    likelyRoleClues: ["Engineer"],
    recurringTopics: ["fedramp", "containers"],
    explicitNameMentions: [],
    keyPhrases: ["security", "scanner", "London"],
    strongEvidence: true
  };

  const shortlist = buildEmployeeShortlist(profile, employees);

  assert.equal(shortlist[0].employeeId, "alan");
  assert.ok(shortlist[0].score > shortlist[1].score);
});

test("department fallback triggers only after employee matching fails", () => {
  const utterances: UtteranceInput[] = [
    { speaker: 6, transcript: "We need to revisit hiring and manager sign-off in Workday.", start: 0, end: 1 }
  ];
  const groups = buildSpeakerGroups(utterances);
  const profile: SpeakerProfile = {
    speakerId: 6,
    summary: "Discusses hiring, manager workflow, and Workday.",
    speakerArchetype: "agenda_owner",
    roleConfidence: 0.9,
    archetypeReason: "Owns a process-heavy section.",
    supportingQuotes: ["Discusses hiring, manager workflow, and Workday."],
    likelyDepartmentClues: ["HR"],
    likelyRoleClues: ["manager"],
    recurringTopics: ["workday", "hiring"],
    explicitNameMentions: [],
    keyPhrases: ["Workday", "manager sign-off"],
    strongEvidence: true
  };

  const results = finalizeSpeakerAssignments(
    [6],
    employees,
    departments,
    groups,
    [],
    [],
    [],
    [],
    [],
    [profile],
    [],
    [],
    new Map([[6, []]]),
    [],
    [
      {
        speakerId: 6,
        departmentId: "dept-hr",
        confidence: 0.86,
        reason: "The speaker consistently discusses HR workflows and Workday.",
        evidence: ["hiring", "manager sign-off", "Workday"]
      }
    ]
  );

  assert.equal(results[0].assignmentType, "department");
  assert.equal(results[0].resolvedDepartment, "HR");
});

test("moderate named resolution with strong nearby handoff still assigns the employee", () => {
  const utterances: UtteranceInput[] = [
    { speaker: 0, transcript: "And C, Phil has.", start: 0, end: 1 },
    { speaker: 1, transcript: "Hi, welcome Alan to the meeting.", start: 1, end: 2 }
  ];
  const roster: EmployeeCandidate[] = [
    ...employees,
    {
      id: "phil",
      name: "Phil Calder",
      position: "Senior EM",
      department: "Leadership",
      location: "Remote",
      timezone: "US/Pacific",
      expertiseTags: ["leadership"],
      projectKeywords: ["staff meetings"],
      profileSummary: "Runs engineering agenda sections."
    }
  ];
  const groups = buildSpeakerGroups(utterances);
  const extractedNames: ExtractedTranscriptName[] = [
    {
      transcriptForm: "Phil",
      normalizedName: "phil",
      utteranceIndexes: [0],
      evidenceQuotes: ["And C, Phil has."],
      reason: "Agenda handoff."
    }
  ];
  const fuzzyMatches = buildFuzzyNameMatches(extractedNames, roster);
  const windows = buildMentionWindows(utterances, extractedNames, fuzzyMatches);
  const decisions: MentionWindowDecision[] = [
    {
      mentionId: "phil:0",
      transcriptName: "Phil",
      likelySpeakerRelation: "next",
      confidence: 0.82,
      reason: "Agenda handoff strongly suggests the next speaker is Phil.",
      matchedEmployeeId: "phil",
      matchedEmployeeName: "Phil Calder",
      relationSpeakerId: 1
    }
  ];

  const results = finalizeSpeakerAssignments(
    [0, 1],
    roster,
    departments,
    groups,
    extractedNames,
    windows,
    decisions,
    fuzzyMatches,
    [
      {
        speakerId: 1,
        chosenTranscriptName: "Phil",
        employeeId: "phil",
        confidence: 0.82,
        reason: "The agenda handoff immediately points to this speaker.",
        evidence: ["Agenda handoff to Phil right before this turn."]
      }
    ],
    [],
    [],
    [],
    new Map([[0, []], [1, []]]),
    [],
    []
  );

  assert.equal(results[1].assignmentType, "employee");
  assert.equal(results[1].assignedName, "Phil Calder");
});

test("prompt-response plus fuzzy alias can recover Mon from Maum", () => {
  const utterances: UtteranceInput[] = [
    { speaker: 1, transcript: "Maum, did you want to say anything more about data science or ModelOps?", start: 0, end: 1 },
    { speaker: 2, transcript: "No, I think for us we just roll up to data science, everything else stays the same.", start: 1, end: 2 }
  ];
  const groups = buildSpeakerGroups(utterances);
  const extractedNames: ExtractedTranscriptName[] = [
    {
      transcriptForm: "Maum",
      normalizedName: "maum",
      utteranceIndexes: [0],
      evidenceQuotes: ["Maum, did you want to say anything more about data science or ModelOps?"],
      reason: "Prompted by name."
    }
  ];
  const fuzzyMatches = buildFuzzyNameMatches(extractedNames, employees);
  const windows = buildMentionWindows(utterances, extractedNames, fuzzyMatches);
  const decisions: MentionWindowDecision[] = [
    {
      mentionId: "maum:0",
      transcriptName: "Maum",
      likelySpeakerRelation: "next",
      confidence: 0.8,
      reason: "The next speaker directly answers the named prompt.",
      matchedEmployeeId: "mon",
      matchedEmployeeName: "Mon",
      relationSpeakerId: 2
    }
  ];

  const results = finalizeSpeakerAssignments(
    [1, 2],
    employees,
    departments,
    groups,
    extractedNames,
    windows,
    decisions,
    fuzzyMatches,
    [],
    [],
    [],
    [],
    new Map([[1, []], [2, []]]),
    [],
    []
  );

  assert.equal(results[0].assignmentType, "unresolved");
  assert.equal(results[1].assignmentType, "employee");
  assert.equal(results[1].assignedName, "Mon");
});

test("interesting long-range turns capture late shadowing reference and agenda cues", () => {
  const utterances: UtteranceInput[] = [
    { speaker: 0, transcript: "Welcome everyone. Let's get started with the agenda.", start: 0, end: 1 },
    { speaker: 7, transcript: "And hey, Fernando here. So I'm shadowing Wayne now just to introduce myself.", start: 1, end: 2 }
  ];
  const extractedNames: ExtractedTranscriptName[] = [
    {
      transcriptForm: "Wayne",
      normalizedName: "wayne",
      utteranceIndexes: [1],
      evidenceQuotes: ["I'm shadowing Wayne now just to introduce myself."],
      reason: "Name mention"
    }
  ];

  const turns = buildInterestingLongRangeTurns(utterances, extractedNames);

  assert.equal(turns.length, 2);
  assert.equal(turns[1].text.includes("shadowing Wayne"), true);
});

test("long-range shadowing link can identify the host speaker", () => {
  const utterances: UtteranceInput[] = [
    { speaker: 0, transcript: "Welcome everyone. Let's get started with the agenda.", start: 0, end: 1 },
    { speaker: 7, transcript: "And hey, Fernando here. So I'm shadowing Wayne now just to introduce myself.", start: 1, end: 2 }
  ];
  const groups = buildSpeakerGroups(utterances);
  const extractedNames: ExtractedTranscriptName[] = [
    {
      transcriptForm: "Wayne",
      normalizedName: "wayne",
      utteranceIndexes: [1],
      evidenceQuotes: ["I'm shadowing Wayne now just to introduce myself."],
      reason: "Name mention"
    }
  ];
  const wayneEmployee: EmployeeCandidate = {
    id: "wayne",
    name: "Wayne",
    position: "Director",
    department: "Engineering",
    location: "Remote",
    timezone: "US/Pacific",
    expertiseTags: ["leadership"],
    projectKeywords: ["agenda"],
    profileSummary: "Runs engineering leadership meetings."
  };
  const roster = [...employees, wayneEmployee];
  const fuzzyMatches = buildFuzzyNameMatches(extractedNames, roster);
  const profiles: SpeakerProfile[] = [
    {
      speakerId: 0,
      summary: "Leads the meeting and opens the agenda.",
      speakerArchetype: "host",
      roleConfidence: 0.98,
      archetypeReason: "Opens and steers the meeting.",
      supportingQuotes: ["Welcome everyone. Let's get started with the agenda."],
      likelyDepartmentClues: ["Engineering"],
      likelyRoleClues: ["lead"],
      recurringTopics: ["agenda"],
      explicitNameMentions: [],
      keyPhrases: ["agenda"],
      strongEvidence: true
    },
    {
      speakerId: 7,
      summary: "Introduces himself and says he is shadowing Wayne.",
      speakerArchetype: "observer",
      roleConfidence: 0.96,
      archetypeReason: "Self-introduces as someone shadowing another person.",
      supportingQuotes: ["I'm shadowing Wayne now just to introduce myself."],
      likelyDepartmentClues: ["Engineering"],
      likelyRoleClues: ["observer"],
      recurringTopics: ["introduction"],
      explicitNameMentions: ["Wayne"],
      keyPhrases: ["shadowing Wayne"],
      strongEvidence: true
    }
  ];
  const longRangeFacts: LongRangeFact[] = [
    {
      factId: "fact-1",
      speakerId: 7,
      utteranceIndex: 1,
      factType: "shadowing_relation",
      transcriptName: "Wayne",
      normalizedTranscriptName: "wayne",
      targetSpeakerRelation: "host",
      matchedEmployeeId: "wayne",
      confidence: 0.98,
      quote: "I'm shadowing Wayne now just to introduce myself.",
      reason: "Current speaker says they are shadowing Wayne, who is likely the host."
    }
  ];
  const longRangeLinks: LongRangeLink[] = [
    {
      speakerId: 0,
      transcriptName: "Wayne",
      employeeId: "wayne",
      employeeName: "Wayne",
      relationType: "shadowing_relation",
      confidence: 0.96,
      reason: "Fernando says he is shadowing Wayne, and speaker 0 is the host.",
      supportingFactIds: ["fact-1"]
    }
  ];

  const results = finalizeSpeakerAssignments(
    [0, 7],
    roster,
    departments,
    groups,
    extractedNames,
    [],
    [],
    fuzzyMatches,
    [],
    profiles,
    longRangeFacts,
    longRangeLinks,
    new Map([[0, []], [7, []]]),
    [],
    []
  );

  assert.equal(results[0].assignmentType, "employee");
  assert.equal(results[0].assignedName, "Wayne");
});

test("high-confidence long-range fact can still identify the host when the link step returns nothing", () => {
  const utterances: UtteranceInput[] = [
    { speaker: 0, transcript: "Welcome everyone. Let's get started with the agenda.", start: 0, end: 1 },
    { speaker: 7, transcript: "And hey, Fernando here. So I'm shadowing Wayne now just to introduce myself.", start: 1, end: 2 }
  ];
  const groups = buildSpeakerGroups(utterances);
  const roster: EmployeeCandidate[] = [
    ...employees,
    {
      id: "wayne",
      name: "Wayne",
      position: "Director",
      department: "Engineering",
      location: "Remote",
      timezone: "US/Pacific",
      expertiseTags: ["leadership"],
      projectKeywords: ["agenda"],
      profileSummary: "Runs engineering leadership meetings."
    }
  ];
  const profiles: SpeakerProfile[] = [
    {
      speakerId: 0,
      summary: "Leads the meeting and opens the agenda.",
      speakerArchetype: "host",
      roleConfidence: 0.98,
      archetypeReason: "Opens and steers the meeting.",
      supportingQuotes: ["Welcome everyone. Let's get started with the agenda."],
      likelyDepartmentClues: ["Engineering"],
      likelyRoleClues: ["lead"],
      recurringTopics: ["agenda"],
      explicitNameMentions: [],
      keyPhrases: ["agenda"],
      strongEvidence: true
    },
    {
      speakerId: 7,
      summary: "Introduces himself and says he is shadowing Wayne.",
      speakerArchetype: "observer",
      roleConfidence: 0.96,
      archetypeReason: "Self-introduces as someone shadowing another person.",
      supportingQuotes: ["I'm shadowing Wayne now just to introduce myself."],
      likelyDepartmentClues: ["Engineering"],
      likelyRoleClues: ["observer"],
      recurringTopics: ["introduction"],
      explicitNameMentions: ["Wayne"],
      keyPhrases: ["shadowing Wayne"],
      strongEvidence: true
    }
  ];
  const longRangeFacts: LongRangeFact[] = [
    {
      factId: "fact-1",
      speakerId: 7,
      utteranceIndex: 1,
      factType: "shadowing_relation",
      transcriptName: "Wayne",
      normalizedTranscriptName: "wayne",
      targetSpeakerRelation: "host",
      matchedEmployeeId: "wayne",
      confidence: 0.97,
      quote: "I'm shadowing Wayne now just to introduce myself.",
      reason: "The named person is the host being shadowed by the current speaker."
    }
  ];

  const results = finalizeSpeakerAssignments(
    [0, 7],
    roster,
    departments,
    groups,
    [],
    [],
    [],
    [],
    [],
    profiles,
    longRangeFacts,
    [],
    new Map([[0, []], [7, []]]),
    [],
    []
  );

  assert.equal(results[0].assignmentType, "employee");
  assert.equal(results[0].assignedName, "Wayne");
});

test("long-range host recovery still works when Wayne is only a transcript name match and the archetype is not perfect", () => {
  const utterances: UtteranceInput[] = [
    {
      speaker: 0,
      transcript:
        "News and events. Let's get started. Hi, Alan. Glad you're here. B is read only. And C, Phil has. Thanks, everybody. Have a great day.",
      start: 0,
      end: 1
    },
    {
      speaker: 7,
      transcript: "And hey, Fernando here. So I'm shadowing Wayne now just to introduce myself.",
      start: 1,
      end: 2
    }
  ];
  const groups = buildSpeakerGroups(utterances);
  const extractedNames: ExtractedTranscriptName[] = [
    {
      transcriptForm: "Wayne",
      normalizedName: "wayne",
      utteranceIndexes: [1],
      evidenceQuotes: ["I'm shadowing Wayne now just to introduce myself."],
      reason: "Name mention"
    }
  ];
  const roster: EmployeeCandidate[] = [
    ...employees,
    {
      id: "wayne-haber",
      name: "Wayne Haber",
      position: "Director",
      department: "Leadership",
      location: "Remote",
      timezone: "US/Pacific",
      expertiseTags: ["leadership"],
      projectKeywords: ["agenda", "staff"],
      profileSummary: "Runs leadership meetings and steers cross-team agenda items."
    }
  ];
  const fuzzyMatches = buildFuzzyNameMatches(extractedNames, roster);
  const profiles: SpeakerProfile[] = [
    {
      speakerId: 0,
      summary: "Steers the meeting and hands off agenda items, but the archetype is only agenda owner.",
      speakerArchetype: "agenda_owner",
      roleConfidence: 0.71,
      archetypeReason: "Drives multiple agenda items.",
      supportingQuotes: ["And C, Phil has.", "Thanks, everybody. Have a great day."],
      likelyDepartmentClues: ["Leadership"],
      likelyRoleClues: ["manager"],
      recurringTopics: ["agenda"],
      explicitNameMentions: ["Alan", "Phil"],
      keyPhrases: ["News and events", "read only"],
      strongEvidence: true
    },
    {
      speakerId: 7,
      summary: "Introduces himself and says he is shadowing Wayne.",
      speakerArchetype: "observer",
      roleConfidence: 0.95,
      archetypeReason: "Shadowing another person.",
      supportingQuotes: ["I'm shadowing Wayne now just to introduce myself."],
      likelyDepartmentClues: ["Sales"],
      likelyRoleClues: ["observer"],
      recurringTopics: ["introduction"],
      explicitNameMentions: ["Wayne"],
      keyPhrases: ["shadowing Wayne"],
      strongEvidence: true
    }
  ];
  const longRangeFacts: LongRangeFact[] = [
    {
      factId: "fact-shadow-wayne",
      speakerId: 7,
      utteranceIndex: 1,
      factType: "shadowing_relation",
      transcriptName: "Wayne",
      normalizedTranscriptName: "wayne",
      targetSpeakerRelation: "host",
      matchedEmployeeId: null,
      confidence: 0.97,
      quote: "I'm shadowing Wayne now just to introduce myself.",
      reason: "The named person is the meeting host being shadowed by the current speaker."
    }
  ];

  const results = finalizeSpeakerAssignments(
    [0, 7],
    roster,
    departments,
    groups,
    extractedNames,
    [],
    [],
    fuzzyMatches,
    [],
    profiles,
    longRangeFacts,
    [],
    new Map([[0, []], [7, []]]),
    [],
    []
  );

  assert.equal(results[0].assignmentType, "employee");
  assert.equal(results[0].assignedName, "Wayne Haber");
});

test("person-level evidence beats profile and department fallback for unresolved speakers", () => {
  const roster: EmployeeCandidate[] = [
    ...employees,
    {
      id: "platform-admin",
      name: "Platform Admin",
      position: "Administrator",
      department: "Leadership",
      location: "HQ",
      timezone: "UTC",
      expertiseTags: ["leadership"],
      projectKeywords: ["staff"],
      profileSummary: "Default admin account."
    }
  ];
  const utterances: UtteranceInput[] = [
    { speaker: 0, transcript: "Let's get started with the agenda.", start: 0, end: 1 }
  ];
  const groups = buildSpeakerGroups(utterances);
  const profiles: SpeakerProfile[] = [
    {
      speakerId: 0,
      summary: "Leads the meeting.",
      speakerArchetype: "agenda_owner",
      roleConfidence: 0.74,
      archetypeReason: "Runs the agenda.",
      supportingQuotes: ["Let's get started with the agenda."],
      likelyDepartmentClues: ["Leadership"],
      likelyRoleClues: ["administrator"],
      recurringTopics: ["agenda"],
      explicitNameMentions: [],
      keyPhrases: ["agenda"],
      strongEvidence: true
    }
  ];
  const longRangeLinks: LongRangeLink[] = [
    {
      speakerId: 0,
      transcriptName: "Wayne",
      employeeId: null,
      employeeName: null,
      relationType: "host_reference",
      confidence: 0.93,
      reason: "Late shadowing reference points to this host speaker.",
      supportingFactIds: ["fact-1"]
    }
  ];
  const namelessDecisions = [
    {
      speakerId: 0,
      employeeId: "platform-admin",
      confidence: 0.95,
      reason: "Generic leadership profile fit.",
      evidence: ["Leadership clue"]
    }
  ];
  const departmentDecisions = [
    {
      speakerId: 0,
      departmentId: "dept-eng",
      confidence: 0.91,
      reason: "Technical meeting.",
      evidence: ["Agenda mentions engineering work."]
    }
  ];

  const results = finalizeSpeakerAssignments(
    [0],
    roster,
    departments,
    groups,
    [],
    [],
    [],
    [],
    [],
    profiles,
    [],
    longRangeLinks,
    new Map([[0, [{ employeeId: "platform-admin", employeeName: "Platform Admin", score: 6, reasons: ["Leadership"] }]]]),
    namelessDecisions,
    departmentDecisions
  );

  assert.equal(results[0].assignmentType, "unresolved");
  assert.equal(results[0].assignedName, "Wayne");
});

test("long-range evidence does not override a stronger nearby contradiction", () => {
  const utterances: UtteranceInput[] = [
    { speaker: 0, transcript: "Thanks Wayne.", start: 0, end: 1 },
    { speaker: 1, transcript: "And hey, Fernando here. So I'm shadowing Wayne now just to introduce myself.", start: 1, end: 2 }
  ];
  const groups = buildSpeakerGroups(utterances);
  const roster: EmployeeCandidate[] = [
    ...employees,
    {
      id: "wayne",
      name: "Wayne",
      position: "Director",
      department: "Engineering",
      location: "Remote",
      timezone: "US/Pacific",
      expertiseTags: ["leadership"],
      projectKeywords: ["agenda"],
      profileSummary: "Runs engineering leadership meetings."
    }
  ];
  const windowDecisions: MentionWindowDecision[] = [
    {
      mentionId: "wayne:0",
      transcriptName: "Wayne",
      likelySpeakerRelation: "next",
      confidence: 0.94,
      reason: "The next speaker replies after being thanked.",
      matchedEmployeeId: "wayne",
      matchedEmployeeName: "Wayne",
      relationSpeakerId: 1
    }
  ];
  const profiles: SpeakerProfile[] = [
    {
      speakerId: 0,
      summary: "Brief thanks.",
      speakerArchetype: "participant",
      roleConfidence: 0.7,
      archetypeReason: "Just one short utterance.",
      supportingQuotes: ["Thanks Wayne."],
      likelyDepartmentClues: [],
      likelyRoleClues: [],
      recurringTopics: [],
      explicitNameMentions: ["Wayne"],
      keyPhrases: ["thanks"],
      strongEvidence: false
    },
    {
      speakerId: 1,
      summary: "Introduces himself and mentions shadowing Wayne.",
      speakerArchetype: "observer",
      roleConfidence: 0.94,
      archetypeReason: "Shadowing another person.",
      supportingQuotes: ["Fernando here. So I'm shadowing Wayne now just to introduce myself."],
      likelyDepartmentClues: [],
      likelyRoleClues: [],
      recurringTopics: [],
      explicitNameMentions: ["Wayne"],
      keyPhrases: ["shadowing Wayne"],
      strongEvidence: true
    }
  ];
  const longRangeLinks: LongRangeLink[] = [
    {
      speakerId: 0,
      transcriptName: "Wayne",
      employeeId: "wayne",
      employeeName: "Wayne",
      relationType: "shadowing_relation",
      confidence: 0.97,
      reason: "Host reference.",
      supportingFactIds: ["fact-1"]
    }
  ];

  const results = finalizeSpeakerAssignments(
    [0, 1],
    roster,
    departments,
    groups,
    [],
    [],
    windowDecisions,
    [],
    [],
    profiles,
    [],
    longRangeLinks,
    new Map([[0, []], [1, []]]),
    [],
    []
  );

  assert.equal(results[0].assignmentType, "unresolved");
});
