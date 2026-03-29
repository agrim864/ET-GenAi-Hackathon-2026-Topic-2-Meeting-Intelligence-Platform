import { useEffect, useMemo, useState, startTransition, type Dispatch, type ReactNode, type SetStateAction } from "react";
import dagre from "dagre";
import {
  Background,
  Connection,
  Controls,
  Edge,
  Handle,
  MarkerType,
  Node,
  NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState
} from "@xyflow/react";
import { ActionGraphPanel, type ActionGraphPayload } from "./ActionGraphPanel";

type Employee = {
  id: string;
  name: string;
  email: string;
  department: string;
  departmentId: string | null;
  position: string;
  location: string;
  timezone: string;
  expertiseTags: string[];
  projectKeywords: string[];
  profileSummary: string;
  managerId: string | null;
  isSeedAdmin: boolean;
  createdAt: string;
  updatedAt: string;
};

type Department = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
};

type EmployeeNodeData = {
  label: string;
  meta: string[];
  isAdmin: boolean;
};

type EmployeeFlowNode = Node<EmployeeNodeData>;

type Meeting = {
  id: string;
  title: string;
  organizer: string | null;
  meetingAt: string;
  uploadedAt: string;
  sourceFilename: string;
  storedFilename: string;
  mimeType: string;
  fileSize: number;
  status: "uploaded" | "processing" | "completed" | "failed";
  transcript: string;
  utteranceCount: number;
  deepgramRequestId: string | null;
  processingError: string | null;
  speakerNamingStatus: "pending" | "processing" | "completed" | "failed";
  speakerNamingError: string | null;
  insightsStatus: "pending" | "processing" | "completed" | "failed";
  insightsError: string | null;
  summary: string;
  actionItemCount: number;
  projectCount: number;
  createdAt: string;
  updatedAt: string;
};

type MeetingUtterance = {
  id: string;
  meetingId: string;
  utteranceIndex: number;
  startSeconds: number;
  endSeconds: number;
  speaker: number | null;
  confidence: number | null;
  transcript: string;
  words: unknown;
  createdAt: string;
};

type SpeakerIdentity = {
  id: string;
  meetingId: string;
  speaker: number;
  assignmentType: "employee" | "department" | "missing_employee" | "unresolved";
  employeeId: string | null;
  departmentId: string | null;
  assignedName: string | null;
  resolvedPosition: string;
  resolvedDepartment: string;
  needsEmployeeAdd: boolean;
  missingEmployeeName: string | null;
  confidence: number | null;
  source: string;
  basis: string | null;
  reasoning: string | null;
  evidence: string[];
  needsReview: boolean;
  reviewStatus: "pending" | "accepted" | "edited";
  reviewReasons: string[];
  debug?: {
    extractedNames?: Array<{
      transcriptForm: string;
      normalizedName: string;
      utteranceIndexes: number[];
      evidenceQuotes: string[];
      reason: string;
    }>;
    verification?: {
      status: "pass" | "warn";
      summary: string;
      warnings: string[];
    };
  };
  createdAt: string;
  updatedAt: string;
};

type MeetingSummary = {
  id: string;
  meetingId: string;
  summary: string;
  highlights: string[];
  groupedSpeakers: Array<{
    speaker: number;
    label: string;
    assignmentType: string;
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
  }>;
  createdAt: string;
  updatedAt: string;
};

type ActionItem = {
  id: string;
  meetingId: string;
  sourceSpeaker: number;
  sourceIdentity: Record<string, unknown>;
  title: string;
  description: string;
  doerEmployeeId: string | null;
  doerSpeaker: number | null;
  doerName: string | null;
  reportToEmployeeId: string | null;
  reportToName: string | null;
  reportTo: Array<{
    employeeId: string | null;
    name: string;
    kind: "explicit" | "manager_fallback" | "speaker_fallback" | "manual";
  }>;
  deadlineText: string | null;
  deadlineAt: string | null;
  howTo: string[];
  howNotTo: string[];
  proof: Array<{
    utteranceIndex: number;
    excerpt: string;
    speaker: number;
    speakerName: string | null;
    assignmentType: string;
  }>;
  confidence: number | null;
  status: "assigned" | "unresolved";
  completionStatus: "incomplete" | "completed";
  completedAt: string | null;
  needsReview: boolean;
  reviewStatus: "pending" | "accepted" | "edited";
  flagReasons: string[];
  ownerResolutionSource: string;
  deadlineResolutionSource: string;
  historicalContextUsed: boolean;
  historicalContextSummary: string[];
  manualOverride: Record<string, unknown>;
  debug: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

type Project = {
  id: string;
  doerEmployeeId: string | null;
  doerName: string | null;
  title: string;
  summary: string;
  topicKey: string;
  startAt: string | null;
  latestAt: string | null;
  timeline: Array<{
    actionItemId: string;
    meetingId: string;
    meetingTitle: string;
    meetingAt: string;
    title: string;
    deadlineText: string | null;
    deadlineAt: string | null;
    proof: ActionItem["proof"];
  }>;
  proof: ActionItem["proof"];
  createdAt: string;
  updatedAt: string;
};

type EmployeeProjectBundle = {
  project: Project | null;
  actionItems: ActionItem[];
  sortDeadlineAt: string | null;
};

type EmployeeActionItemsPayload = {
  employees: Array<{
    employee: Employee;
    actionItems: ActionItem[];
    projects: Project[];
  }>;
  unresolvedDoers: Array<{
    label: string;
    actionItems: ActionItem[];
    projects: Project[];
  }>;
  projects: Project[];
};

type EmployeeWorkspacePayload = {
  employee: Employee;
  subordinates: Employee[];
  myProjects: EmployeeProjectBundle[];
  teamProjects: EmployeeProjectBundle[];
};

type ChatReferenceProof = {
  meetingId: string;
  meetingTitle: string;
  utteranceIndex: number;
  excerpt: string;
  speakerName: string | null;
};

type ChatThread = {
  id: string;
  scope: "admin" | "employee";
  ownerEmployeeId: string | null;
  title: string;
  state: Record<string, unknown>;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
  lastMessagePreview?: string;
  lastMessageRole?: "user" | "assistant" | "tool_result" | "system" | null;
  pendingActionCount?: number;
};

type ChatMessage = {
  id: string;
  threadId: string;
  role: "user" | "assistant" | "tool_result" | "system";
  content: string;
  meta: {
    references: {
      employees: Employee[];
      actionItems: ActionItem[];
      projects: Project[];
      meetings: Meeting[];
      proofs: ChatReferenceProof[];
    };
    pendingActionId?: string | null;
    mode?: string;
  };
  createdAt: string;
};

type ChatPendingAction = {
  id: string;
  threadId: string;
  scope: "admin" | "employee";
  ownerEmployeeId: string | null;
  actionType:
    | "mark_action_item_complete"
    | "mark_action_item_incomplete"
    | "edit_action_item"
    | "mark_project_complete"
    | "mark_project_incomplete";
  status: "pending" | "confirmed" | "cancelled" | "applied";
  summary: string;
  payload: Record<string, unknown>;
  preview: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

type ChatThreadPayload = {
  thread: ChatThread;
  messages: ChatMessage[];
  pendingActions: ChatPendingAction[];
  pendingAction?: ChatPendingAction | null;
  appliedActionId?: string;
  cancelledActionId?: string;
};

type ChatThreadListPayload = {
  threads: ChatThread[];
};

type WorkspaceNotification = {
  id: string;
  recipientScope: "admin" | "employee";
  recipientEmployeeId: string | null;
  kind: "deadline_reminder" | "action_item_completed";
  actionItemId: string | null;
  meetingId: string | null;
  projectId: string | null;
  chatThreadId: string | null;
  deadlineAt: string | null;
  remindAt: string | null;
  reminderWindow: "1_day" | "1_hour" | null;
  title: string;
  body: string;
  meta: Record<string, unknown>;
  dismissedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type WorkspaceNotificationsPayload = {
  notifications: WorkspaceNotification[];
  unreadCount: number;
};

type SessionRole = "admin" | "employee";
type EmployeeView = "myProjects" | "teamProjects" | "chat";

type ActionItemReviewDraft = {
  title: string;
  description: string;
  doerEmployeeId: string;
  doerName: string;
  reportTo: Array<{
    employeeId: string;
    name: string;
    kind: "explicit" | "manager_fallback" | "speaker_fallback" | "manual";
  }>;
  deadlineText: string;
  deadlineAt: string;
  howToText: string;
  howNotToText: string;
  reviewNote: string;
};

type MeetingInsights = {
  meeting: Meeting;
  summary: MeetingSummary | null;
  actionItems: ActionItem[];
  projects: Project[];
  groupedSpeakers: MeetingSummary["groupedSpeakers"];
};

type View =
  | "employees"
  | "addEmployee"
  | "departments"
  | "uploadMeeting"
  | "meetings"
  | "employeeActionItems"
  | "actionItemGraph"
  | "adminChat";

type EmployeeFormState = {
  name: string;
  email: string;
  departmentId: string;
  position: string;
  location: string;
  timezone: string;
  expertiseTagsText: string;
  projectKeywordsText: string;
  profileSummary: string;
  managerId: string;
};

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:4000/api";
const nodeWidth = 240;
const nodeHeight = 132;

function EmployeeNodeComponent({ data }: NodeProps) {
  const employeeData = data as EmployeeNodeData;

  return (
    <div className={employeeData.isAdmin ? "flow-node flow-node-admin" : "flow-node"}>
      <Handle type="target" position={Position.Top} />
      <div className="flow-node-title">{employeeData.label}</div>
      <div className="flow-node-meta">
        {employeeData.meta.map((item) => (
          <span key={item}>{item}</span>
        ))}
      </div>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const nodeTypes = {
  employeeNode: EmployeeNodeComponent
};

function buildHierarchyGraph(employees: Employee[]) {
  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  dagreGraph.setGraph({
    rankdir: "TB",
    nodesep: 30,
    ranksep: 76,
    marginx: 24,
    marginy: 24
  });

  const nodes: EmployeeFlowNode[] = employees.map((employee) => {
    dagreGraph.setNode(employee.id, { width: nodeWidth, height: nodeHeight });

    return {
      id: employee.id,
      type: "employeeNode",
      position: { x: 0, y: 0 },
      data: {
        label: employee.name,
        meta: [employee.position, employee.department],
        isAdmin: employee.isSeedAdmin
      }
    };
  });

  const edges: Edge[] = employees
    .filter((employee) => employee.managerId)
    .map((employee) => {
      dagreGraph.setEdge(employee.managerId!, employee.id);

      return {
        id: `${employee.managerId}-${employee.id}`,
        source: employee.managerId!,
        target: employee.id,
        type: "smoothstep",
        markerEnd: { type: MarkerType.ArrowClosed }
      };
    });

  dagre.layout(dagreGraph);

  const positionedNodes = nodes.map((node) => {
    const position = dagreGraph.node(node.id);

    return {
      ...node,
      position: {
        x: position.x - nodeWidth / 2,
        y: position.y - nodeHeight / 2
      }
    };
  });

  return { nodes: positionedNodes, edges };
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(date));
}

function formatBytes(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);
  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

function joinTagList(values: string[]) {
  return values.join(", ");
}

function parseTagList(value: string) {
  return [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))];
}

function titleForView(view: View) {
  switch (view) {
    case "employees":
      return "Current employees";
    case "addEmployee":
      return "Add employee";
    case "departments":
      return "Departments";
    case "uploadMeeting":
      return "Upload meeting";
    case "meetings":
      return "Past meetings";
    case "employeeActionItems":
      return "Employee action items";
    case "actionItemGraph":
      return "Action items graph";
    case "adminChat":
      return "Admin chat";
    default:
      return "Workspace";
  }
}

function labelSpeaker(speaker: number | null, identities: SpeakerIdentity[]) {
  if (speaker === null) {
    return "Unknown speaker";
  }

  const match = identities.find((identity) => identity.speaker === speaker);
  if (!match) {
    return `Speaker ${speaker}`;
  }

  if (match.assignmentType === "department") {
    return `Dept: ${match.resolvedDepartment}`;
  }

  if (match.assignmentType === "unresolved") {
    return "Unknown speaker";
  }

  return match.assignedName ?? `Speaker ${speaker}`;
}

function speakerReason(identity: SpeakerIdentity) {
  const evidence = identity.evidence.length > 0 ? `Evidence: ${identity.evidence.join(" | ")}` : "Evidence: none";
  const review = identity.reviewReasons.length > 0 ? `\nReview: ${identity.reviewReasons.join(" | ")}` : "";
  const verification =
    identity.debug?.verification?.status === "warn"
      ? `\nVerifier: ${identity.debug.verification.summary}${
          identity.debug.verification.warnings.length > 0
            ? `\nVerifier warnings: ${identity.debug.verification.warnings.join(" | ")}`
            : ""
        }`
      : "";
  return `Basis: ${identity.basis ?? "unknown"}\nReason: ${identity.reasoning ?? "No reason provided."}\n${evidence}${review}${verification}`;
}

function speakerDisplay(identity: SpeakerIdentity | undefined) {
  if (!identity) {
    return {
      name: "Unknown speaker",
      position: "NA",
      department: "NA"
    };
  }

  return {
    name:
      identity.assignmentType === "department"
        ? "NA"
        : identity.assignmentType === "unresolved"
          ? "Unknown"
          : (identity.assignedName ?? "NA"),
    position: identity.assignmentType === "employee" ? identity.resolvedPosition : "NA",
    department: identity.resolvedDepartment ?? "NA"
  };
}

function extractIdentifiedNames(identities: SpeakerIdentity[]) {
  const extractedNames = identities.find((identity) => identity.debug?.extractedNames?.length)?.debug?.extractedNames ?? [];
  const byName = new Map<
    string,
    {
      transcriptForm: string;
      utteranceIndexes: number[];
      evidenceQuotes: string[];
      reason: string;
    }
  >();

  for (const item of extractedNames) {
    const key = item.normalizedName || item.transcriptForm.toLowerCase();
    const existing = byName.get(key);

    if (!existing) {
      byName.set(key, {
        transcriptForm: item.transcriptForm,
        utteranceIndexes: [...item.utteranceIndexes],
        evidenceQuotes: [...item.evidenceQuotes],
        reason: item.reason
      });
      continue;
    }

    existing.utteranceIndexes = [...new Set([...existing.utteranceIndexes, ...item.utteranceIndexes])].sort(
      (left, right) => left - right
    );
    existing.evidenceQuotes = [...new Set([...existing.evidenceQuotes, ...item.evidenceQuotes])];
    if (item.transcriptForm.length > existing.transcriptForm.length) {
      existing.transcriptForm = item.transcriptForm;
    }
  }

  return [...byName.values()].sort((left, right) => left.transcriptForm.localeCompare(right.transcriptForm));
}

function CollapsibleSection({
  title,
  meta,
  defaultOpen = true,
  children
}: {
  title: string;
  meta?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="collapsible-section" open={defaultOpen}>
      <summary className="collapsible-summary">
        <span>{title}</span>
        {meta ? <span className="collapsible-meta">{meta}</span> : null}
      </summary>
      <div className="collapsible-content">{children}</div>
    </details>
  );
}

function CollapsibleCard({
  title,
  meta,
  defaultOpen = false,
  children
}: {
  title: string;
  meta?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="collapsible-card" open={defaultOpen}>
      <summary className="collapsible-card-summary">
        <span>{title}</span>
        {meta ? <span className="collapsible-meta">{meta}</span> : null}
      </summary>
      <div className="collapsible-card-body">{children}</div>
    </details>
  );
}

function actionItemDoerLabel(actionItem: ActionItem, employees: Employee[]) {
  if (actionItem.doerEmployeeId) {
    return employees.find((employee) => employee.id === actionItem.doerEmployeeId)?.name ?? actionItem.doerName ?? "Assigned";
  }

  if (actionItem.doerName) {
    return actionItem.doerName;
  }

  return "Unresolved";
}

function actionItemReportLabel(actionItem: ActionItem, employees: Employee[]) {
  if (actionItem.reportTo.length > 0) {
    return actionItem.reportTo
      .map((person) => {
        if (person.employeeId) {
          return employees.find((employee) => employee.id === person.employeeId)?.name ?? person.name;
        }

        return person.name;
      })
      .join(" | ");
  }

  if (actionItem.reportToEmployeeId) {
    return employees.find((employee) => employee.id === actionItem.reportToEmployeeId)?.name ?? actionItem.reportToName ?? "Assigned";
  }

  return actionItem.reportToName ?? "Not specified";
}

function createActionItemReviewDraft(actionItem: ActionItem): ActionItemReviewDraft {
  return {
    title: actionItem.title,
    description: actionItem.description,
    doerEmployeeId: actionItem.doerEmployeeId ?? "",
    doerName: actionItem.doerEmployeeId ? "" : actionItem.doerName ?? "",
    reportTo:
      actionItem.reportTo.length > 0
        ? actionItem.reportTo.map((person) => ({
            employeeId: person.employeeId ?? "",
            name: person.name,
            kind: person.kind
          }))
        : [],
    deadlineText: actionItem.deadlineText ?? "",
    deadlineAt: actionItem.deadlineAt ? actionItem.deadlineAt.slice(0, 16) : "",
    howToText: actionItem.howTo.join("\n"),
    howNotToText: actionItem.howNotTo.join("\n"),
    reviewNote: ""
  };
}

function deadlineSortValue(actionItem: ActionItem) {
  return actionItem.deadlineAt ? new Date(actionItem.deadlineAt).getTime() : Number.MAX_SAFE_INTEGER;
}

function projectBundleDeadline(bundle: EmployeeProjectBundle) {
  return bundle.sortDeadlineAt ? formatDate(bundle.sortDeadlineAt) : "No deadline";
}

function projectBundleTitle(bundle: EmployeeProjectBundle) {
  return bundle.project?.title ?? "Standalone action items";
}

function chatMessageRoleLabel(role: ChatMessage["role"]) {
  switch (role) {
    case "assistant":
      return "Assistant";
    case "tool_result":
      return "System update";
    case "system":
      return "System";
    case "user":
    default:
      return "You";
  }
}

function summarizeChatReferences(message: ChatMessage | null) {
  if (!message) {
    return {
      employees: [] as Employee[],
      actionItems: [] as ActionItem[],
      projects: [] as Project[],
      meetings: [] as Meeting[],
      proofs: [] as ChatReferenceProof[]
    };
  }

  return message.meta?.references ?? {
    employees: [],
    actionItems: [],
    projects: [],
    meetings: [],
    proofs: []
  };
}

function previewPromptForPendingAction(pendingAction: ChatPendingAction) {
  const preview = pendingAction.preview ?? {};
  const prompt =
    typeof preview.confirmationPrompt === "string" && preview.confirmationPrompt.trim()
      ? preview.confirmationPrompt
      : pendingAction.summary;
  return prompt;
}

function notificationMetaStrings(notification: WorkspaceNotification, field: string) {
  const value = notification.meta?.[field];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function ChatWorkspace({
  title,
  description,
  threads,
  threadLoading,
  selectedThreadId,
  threadPayload,
  messageDraft,
  onMessageDraftChange,
  onSelectThread,
  onCreateThread,
  onSendMessage,
  sendPending,
  selectedMessageId,
  onSelectMessage,
  onConfirmPendingAction,
  onCancelPendingAction,
  pendingActionId,
  notifications,
  unreadNotifications,
  onDismissNotification,
  dismissPendingId,
  onOpenNotificationActionItem,
  onOpenNotificationMeeting,
  onOpenNotificationChatThread
}: {
  title: string;
  description: string;
  threads: ChatThread[];
  threadLoading: boolean;
  selectedThreadId: string | null;
  threadPayload: ChatThreadPayload | null;
  messageDraft: string;
  onMessageDraftChange: (value: string) => void;
  onSelectThread: (threadId: string) => void;
  onCreateThread: () => void;
  onSendMessage: () => void;
  sendPending: boolean;
  selectedMessageId: string | null;
  onSelectMessage: (messageId: string) => void;
  onConfirmPendingAction: (actionId: string) => void;
  onCancelPendingAction: (actionId: string) => void;
  pendingActionId: string | null;
  notifications?: WorkspaceNotification[];
  unreadNotifications?: number;
  onDismissNotification?: (notificationId: string) => void;
  dismissPendingId?: string | null;
  onOpenNotificationActionItem?: (actionItemId: string) => void;
  onOpenNotificationMeeting?: (meetingId: string) => void;
  onOpenNotificationChatThread?: (threadId: string) => void;
}) {
  const selectedMessage =
    threadPayload?.messages.find((message) => message.id === selectedMessageId) ??
    [...(threadPayload?.messages ?? [])].reverse().find((message) => {
      const references = summarizeChatReferences(message);
      return (
        references.employees.length > 0 ||
        references.actionItems.length > 0 ||
        references.projects.length > 0 ||
        references.meetings.length > 0 ||
        references.proofs.length > 0
      );
    }) ??
    threadPayload?.messages.at(-1) ??
    null;
  const selectedReferences = summarizeChatReferences(selectedMessage);
  const activePendingActions = (threadPayload?.pendingActions ?? []).filter((action) => action.status === "pending");

  return (
    <section className="chat-layout">
      <aside className="panel chat-thread-panel">
        <div className="panel-header">
          <div>
            <h3>{title}</h3>
            <p className="panel-copy">{description}</p>
          </div>
          <button type="button" className="secondary-button" onClick={onCreateThread}>
            New thread
          </button>
        </div>
        <div className="chat-thread-list">
          {threads.map((thread) => (
            <button
              key={thread.id}
              type="button"
              className={selectedThreadId === thread.id ? "chat-thread-card chat-thread-card-active" : "chat-thread-card"}
              onClick={() => onSelectThread(thread.id)}
            >
              <div className="chat-thread-card-top">
                <strong>{thread.title}</strong>
                {thread.pendingActionCount ? <span className="warning-chip">{thread.pendingActionCount} pending</span> : null}
              </div>
              <span>{formatDate(thread.lastMessageAt)}</span>
              <p>{thread.lastMessagePreview || "No messages yet."}</p>
            </button>
          ))}
          {threadLoading && threads.length === 0 ? <div className="empty-state">Loading chat threads...</div> : null}
          {!threadLoading && threads.length === 0 ? <div className="empty-state">Start a new thread to chat with the assistant.</div> : null}
        </div>
      </aside>

      <section className="panel chat-main-panel">
        <div className="panel-header">
          <div>
            <h3>{threadPayload?.thread.title ?? "Conversation"}</h3>
            <p className="panel-copy">
              {threadPayload
                ? "Stored history stays in this thread, and any edits use a preview before they are applied."
                : "Select a thread or create a new one to start chatting."}
            </p>
          </div>
          {threadPayload ? (
            <span className="status-pill">{threadPayload.messages.length} messages</span>
          ) : null}
        </div>
        <div className="chat-message-list">
          {threadPayload ? (
            threadPayload.messages.map((message) => (
              <button
                key={message.id}
                type="button"
                className={
                  selectedMessage?.id === message.id
                    ? `chat-message-card chat-message-card-${message.role} chat-message-card-active`
                    : `chat-message-card chat-message-card-${message.role}`
                }
                onClick={() => onSelectMessage(message.id)}
              >
                <div className="chat-message-card-top">
                  <strong>{chatMessageRoleLabel(message.role)}</strong>
                  <span>{formatDate(message.createdAt)}</span>
                </div>
                <p>{message.content}</p>
              </button>
            ))
          ) : (
            <div className="empty-state">No thread selected yet.</div>
          )}
        </div>
        <div className="chat-composer">
          <textarea
            rows={4}
            placeholder="Ask about action items, projects, deadlines, or status."
            value={messageDraft}
            onChange={(event) => onMessageDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                onSendMessage();
              }
            }}
          />
          <div className="chat-composer-actions">
            <span className="hint">Press Ctrl/Cmd + Enter to send.</span>
            <button
              type="button"
              disabled={!threadPayload || sendPending || !messageDraft.trim()}
              onClick={onSendMessage}
            >
              {sendPending ? "Sending..." : "Send"}
            </button>
          </div>
        </div>
      </section>

      <aside className="panel chat-context-panel">
        {notifications ? (
          <CollapsibleSection
            title="Notifications"
            meta={`${unreadNotifications ?? 0} unread`}
            defaultOpen={true}
          >
            <div className="chat-notification-list">
              {notifications.length > 0 ? (
                notifications.map((notification) => (
                  <article key={notification.id} className="chat-notification-card">
                    <div className="chat-message-card-top">
                      <strong>{notification.title}</strong>
                      <span>
                        {notification.kind === "deadline_reminder"
                          ? notification.reminderWindow === "1_day"
                            ? "1 day"
                            : notification.reminderWindow === "1_hour"
                              ? "1 hour"
                              : "deadline"
                          : "completed"}
                      </span>
                    </div>
                    <p>{notification.body}</p>
                    <div className="identity-fields">
                      {typeof notification.meta?.actionItemDescription === "string" ? (
                        <span>{notification.meta.actionItemDescription}</span>
                      ) : null}
                      {typeof notification.meta?.doerName === "string" ? <span>Owner: {notification.meta.doerName}</span> : null}
                      {typeof notification.meta?.meetingTitle === "string" ? <span>Meeting: {notification.meta.meetingTitle}</span> : null}
                      {notification.deadlineAt ? <span>Deadline: {formatDate(notification.deadlineAt)}</span> : null}
                      {notification.remindAt ? <span>Pinged: {formatDate(notification.remindAt)}</span> : null}
                      {typeof notification.meta?.reviewStatus === "string" ? (
                        <span>Review: {notification.meta.reviewStatus === "chat_review_available" ? "Chat review available" : "No chat review"}</span>
                      ) : null}
                    </div>
                    {notificationMetaStrings(notification, "howTo").length > 0 ? (
                      <div className="proof-section">
                        <strong>How to</strong>
                        <ul>
                          {notificationMetaStrings(notification, "howTo").map((item) => (
                            <li key={`${notification.id}-howto-${item}`}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {notificationMetaStrings(notification, "howNotTo").length > 0 ? (
                      <div className="proof-section">
                        <strong>How not to</strong>
                        <ul>
                          {notificationMetaStrings(notification, "howNotTo").map((item) => (
                            <li key={`${notification.id}-hownot-${item}`}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {Array.isArray(notification.meta?.chatReviewMessages) && notification.meta.chatReviewMessages.length > 0 ? (
                      <div className="proof-section">
                        <strong>Review evidence</strong>
                        <div className="proof-list">
                          {(notification.meta.chatReviewMessages as Array<{ id?: string; role?: string; content?: string }>)
                            .slice(-3)
                            .map((message, index) => (
                              <article key={message.id ?? `${notification.id}-review-${index}`} className="proof-card">
                                <strong>{message.role ?? "message"}</strong>
                                <p>{message.content ?? ""}</p>
                              </article>
                            ))}
                        </div>
                      </div>
                    ) : null}
                    <div className="verifier-actions">
                      {notification.actionItemId && onOpenNotificationActionItem ? (
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => onOpenNotificationActionItem(notification.actionItemId!)}
                        >
                          Open action item
                        </button>
                      ) : null}
                      {notification.meetingId && onOpenNotificationMeeting ? (
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => onOpenNotificationMeeting(notification.meetingId!)}
                        >
                          Open meeting
                        </button>
                      ) : null}
                      {notification.chatThreadId && onOpenNotificationChatThread ? (
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => onOpenNotificationChatThread(notification.chatThreadId!)}
                        >
                          Open chat review
                        </button>
                      ) : null}
                      {onDismissNotification ? (
                        <button
                          type="button"
                          className="ghost-button"
                          disabled={dismissPendingId === notification.id}
                          onClick={() => onDismissNotification(notification.id)}
                        >
                          {dismissPendingId === notification.id ? "Dismissing..." : "Dismiss"}
                        </button>
                      ) : null}
                    </div>
                  </article>
                ))
              ) : (
                <div className="empty-state">No notifications right now.</div>
              )}
            </div>
          </CollapsibleSection>
        ) : null}

        <CollapsibleSection title="Pending previews" meta={`${activePendingActions.length}`} defaultOpen={true}>
          <div className="chat-pending-list">
            {activePendingActions.length > 0 ? (
              activePendingActions.map((pendingAction) => (
                <article key={pendingAction.id} className="chat-pending-card">
                  <strong>{pendingAction.summary}</strong>
                  <p>{previewPromptForPendingAction(pendingAction)}</p>
                  <div className="verifier-actions">
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={pendingActionId === pendingAction.id}
                      onClick={() => onConfirmPendingAction(pendingAction.id)}
                    >
                      {pendingActionId === pendingAction.id ? "Applying..." : "Confirm"}
                    </button>
                    <button
                      type="button"
                      className="ghost-button"
                      disabled={pendingActionId === pendingAction.id}
                      onClick={() => onCancelPendingAction(pendingAction.id)}
                    >
                      Cancel
                    </button>
                  </div>
                </article>
              ))
            ) : (
              <div className="empty-state">No pending previews in this thread.</div>
            )}
          </div>
        </CollapsibleSection>

        <CollapsibleSection title="Context" meta={selectedMessage ? chatMessageRoleLabel(selectedMessage.role) : "No selection"} defaultOpen={true}>
          {selectedMessage ? (
            <div className="chat-reference-list">
              {selectedReferences.actionItems.length > 0 ? (
                <div className="proof-section">
                  <strong>Action items</strong>
                  <div className="proof-list">
                    {selectedReferences.actionItems.map((actionItem) => (
                      <article key={actionItem.id} className="proof-card">
                        <strong>{actionItem.title}</strong>
                        <p>{actionItem.description}</p>
                        <div className="identity-fields">
                          <span>{actionItem.completionStatus}</span>
                          <span>{actionItem.deadlineText ?? "No deadline"}</span>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              ) : null}
              {selectedReferences.projects.length > 0 ? (
                <div className="proof-section">
                  <strong>Projects</strong>
                  <div className="proof-list">
                    {selectedReferences.projects.map((project) => (
                      <article key={project.id} className="proof-card">
                        <strong>{project.title}</strong>
                        <p>{project.summary}</p>
                      </article>
                    ))}
                  </div>
                </div>
              ) : null}
              {selectedReferences.employees.length > 0 ? (
                <div className="proof-section">
                  <strong>People</strong>
                  <div className="proof-list">
                    {selectedReferences.employees.map((employee) => (
                      <article key={employee.id} className="proof-card">
                        <strong>{employee.name}</strong>
                        <p>
                          {employee.position} | {employee.department}
                        </p>
                      </article>
                    ))}
                  </div>
                </div>
              ) : null}
              {selectedReferences.meetings.length > 0 ? (
                <div className="proof-section">
                  <strong>Meetings</strong>
                  <div className="proof-list">
                    {selectedReferences.meetings.map((meeting) => (
                      <article key={meeting.id} className="proof-card">
                        <strong>{meeting.title}</strong>
                        <p>{formatDate(meeting.meetingAt)}</p>
                      </article>
                    ))}
                  </div>
                </div>
              ) : null}
              {selectedReferences.proofs.length > 0 ? (
                <div className="proof-section">
                  <strong>Proof</strong>
                  <div className="proof-list">
                    {selectedReferences.proofs.map((proof) => (
                      <article key={`${proof.meetingId}-${proof.utteranceIndex}`} className="proof-card">
                        <strong>
                          {proof.meetingTitle} | Utterance {proof.utteranceIndex}
                        </strong>
                        {proof.speakerName ? <span>{proof.speakerName}</span> : null}
                        <p>{proof.excerpt}</p>
                      </article>
                    ))}
                  </div>
                </div>
              ) : null}
              {selectedReferences.employees.length === 0 &&
              selectedReferences.actionItems.length === 0 &&
              selectedReferences.projects.length === 0 &&
              selectedReferences.meetings.length === 0 &&
              selectedReferences.proofs.length === 0 ? (
                <div className="empty-state">This message does not reference any structured context.</div>
              ) : null}
            </div>
          ) : (
            <div className="empty-state">Select a message to inspect its supporting context.</div>
          )}
        </CollapsibleSection>
      </aside>
    </section>
  );
}

function EmployeeProjectBundleCard({
  bundle,
  employees,
  onOpenCompletionChat,
  completionPendingId,
  currentEmployeeId
}: {
  bundle: EmployeeProjectBundle;
  employees: Employee[];
  onOpenCompletionChat: (actionItem: ActionItem) => void;
  completionPendingId: string | null;
  currentEmployeeId: string;
}) {
  const incompleteCount = bundle.actionItems.filter((item) => item.completionStatus === "incomplete").length;

  return (
    <CollapsibleCard
      title={projectBundleTitle(bundle)}
      meta={`${bundle.actionItems.length} items · ${projectBundleDeadline(bundle)}`}
      defaultOpen={false}
    >
      {bundle.project ? <p>{bundle.project.summary}</p> : <p>These action items are not grouped into a cross-meeting project yet.</p>}
      <div className="identity-fields">
        <span>Open items: {incompleteCount}</span>
        <span>Completed: {bundle.actionItems.length - incompleteCount}</span>
        <span>Nearest deadline: {projectBundleDeadline(bundle)}</span>
      </div>
      <div className="speaker-identity-list">
        {bundle.actionItems.map((actionItem) => (
          <CollapsibleCard
            key={actionItem.id}
            title={actionItem.title}
            meta={`${actionItem.completionStatus} · ${actionItem.deadlineText ?? "No deadline"}`}
            defaultOpen={false}
          >
            <p>{actionItem.description}</p>
            <div className="identity-fields">
              <span>Owner: {actionItemDoerLabel(actionItem, employees)}</span>
              <span>Report to: {actionItemReportLabel(actionItem, employees)}</span>
              <span>Deadline: {actionItem.deadlineText ?? "Not specified"}</span>
            </div>
            <div className="identity-fields">
              <span>Status: {actionItem.completionStatus}</span>
              <span>Assigned by speaker {actionItem.sourceSpeaker}</span>
              {actionItem.completedAt ? <span>Completed: {formatDate(actionItem.completedAt)}</span> : null}
            </div>
            {actionItem.howTo.length > 0 ? (
              <div className="proof-section">
                <strong>How to</strong>
                <ul>
                  {actionItem.howTo.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {actionItem.howNotTo.length > 0 ? (
              <div className="proof-section">
                <strong>How not to</strong>
                <ul>
                  {actionItem.howNotTo.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="verifier-actions">
              <button
                type="button"
                className={actionItem.completionStatus === "completed" ? "ghost-button employee-complete-button" : "secondary-button"}
                disabled={completionPendingId === actionItem.id}
                onClick={() => onOpenCompletionChat(actionItem)}
              >
                {completionPendingId === actionItem.id
                  ? "Opening..."
                  : actionItem.completionStatus === "completed"
                    ? actionItem.doerEmployeeId === currentEmployeeId
                      ? "Reopen in chat"
                      : "Review in chat"
                    : actionItem.doerEmployeeId === currentEmployeeId
                      ? "Complete in chat"
                      : "Review in chat"}
              </button>
            </div>
            <div className="proof-list">
              {actionItem.proof.map((proof) => (
                <article key={`${actionItem.id}-${proof.utteranceIndex}`} className="proof-card">
                  <strong>
                    Utterance {proof.utteranceIndex}
                    {proof.speakerName ? ` · ${proof.speakerName}` : ""}
                  </strong>
                  <p>{proof.excerpt}</p>
                </article>
              ))}
            </div>
          </CollapsibleCard>
        ))}
      </div>
    </CollapsibleCard>
  );
}

function ActionItemCardBlock({
  actionItem,
  employees,
  reviewOpen,
  reviewDraft,
  pendingId,
  onToggleReview,
  onAcceptReview,
  onSaveReview,
  onDraftChange
}: {
  actionItem: ActionItem;
  employees: Employee[];
  reviewOpen: boolean;
  reviewDraft: ActionItemReviewDraft | null;
  pendingId: string | null;
  onToggleReview: () => void;
  onAcceptReview: () => void;
  onSaveReview: () => void;
  onDraftChange: Dispatch<SetStateAction<ActionItemReviewDraft | null>>;
}) {
  return (
    <CollapsibleCard
      title={actionItem.title}
      meta={`${actionItem.status} · ${actionItem.deadlineText ?? "No deadline"}`}
      defaultOpen={false}
    >
      <p>{actionItem.description}</p>
      <div className="identity-fields">
        <span>Owner: {actionItemDoerLabel(actionItem, employees)}</span>
        <span>Report to: {actionItemReportLabel(actionItem, employees)}</span>
        <span>Deadline: {actionItem.deadlineText ?? "Not specified"}</span>
      </div>
      <div className="identity-fields">
        <span>Owner source: {actionItem.ownerResolutionSource}</span>
        <span>Deadline source: {actionItem.deadlineResolutionSource}</span>
        <span>Review: {actionItem.reviewStatus}</span>
      </div>
      {actionItem.reportTo.length > 0 ? (
        <div className="identity-fields">
          {actionItem.reportTo.map((person) => (
            <span key={`${actionItem.id}-${person.kind}-${person.employeeId ?? person.name}`}>
              {person.name} ({person.kind})
            </span>
          ))}
        </div>
      ) : null}
      {actionItem.historicalContextUsed && actionItem.historicalContextSummary.length > 0 ? (
        <div className="proof-section">
          <strong>Historical context</strong>
          <ul>
            {actionItem.historicalContextSummary.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {actionItem.howTo.length > 0 ? (
        <div className="proof-section">
          <strong>How to</strong>
          <ul>
            {actionItem.howTo.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {actionItem.howNotTo.length > 0 ? (
        <div className="proof-section">
          <strong>How not to</strong>
          <ul>
            {actionItem.howNotTo.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {actionItem.needsReview ? (
        <button type="button" className="warning-chip warning-button" onClick={onToggleReview}>
          Review flag
        </button>
      ) : null}
      {reviewOpen && reviewDraft ? (
        <div className="verifier-panel action-review-panel">
          <strong>Flag reasons</strong>
          <p>{actionItem.flagReasons.length > 0 ? actionItem.flagReasons.join(" | ") : "No current flags."}</p>
          <div className="verifier-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={pendingId === actionItem.id}
              onClick={onAcceptReview}
            >
              {pendingId === actionItem.id ? "Saving..." : "Accept"}
            </button>
            <button
              type="button"
              className="ghost-button"
              disabled={pendingId === actionItem.id}
              onClick={onSaveReview}
            >
              Save changes
            </button>
          </div>
          <div className="action-review-grid">
            <label className="wide-field">
              Title
              <input
                value={reviewDraft.title}
                onChange={(event) =>
                  onDraftChange((current) => (current ? { ...current, title: event.target.value } : current))
                }
              />
            </label>
            <label className="wide-field">
              Description
              <textarea
                value={reviewDraft.description}
                onChange={(event) =>
                  onDraftChange((current) => (current ? { ...current, description: event.target.value } : current))
                }
              />
            </label>
            <label>
              Owner
              <select
                value={reviewDraft.doerEmployeeId}
                onChange={(event) =>
                  onDraftChange((current) =>
                    current
                      ? {
                          ...current,
                          doerEmployeeId: event.target.value,
                          doerName: event.target.value
                            ? employees.find((employee) => employee.id === event.target.value)?.name ?? ""
                            : current.doerName
                        }
                      : current
                  )
                }
              >
                <option value="">Unresolved/custom</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name} | {employee.position}
                  </option>
                ))}
              </select>
            </label>
            {!reviewDraft.doerEmployeeId ? (
              <label>
                Custom owner name
                <input
                  value={reviewDraft.doerName}
                  onChange={(event) =>
                    onDraftChange((current) => (current ? { ...current, doerName: event.target.value } : current))
                  }
                />
              </label>
            ) : null}
            <label>
              Deadline text
              <input
                value={reviewDraft.deadlineText}
                onChange={(event) =>
                  onDraftChange((current) => (current ? { ...current, deadlineText: event.target.value } : current))
                }
              />
            </label>
            <label>
              Deadline date
              <input
                type="datetime-local"
                value={reviewDraft.deadlineAt}
                onChange={(event) =>
                  onDraftChange((current) => (current ? { ...current, deadlineAt: event.target.value } : current))
                }
              />
            </label>
            <div className="wide-field report-to-editor">
              <strong>Report to</strong>
              {reviewDraft.reportTo.map((person, index) => (
                <div key={`${actionItem.id}-report-${index}`} className="report-to-row">
                  <select
                    value={person.kind}
                    onChange={(event) =>
                      onDraftChange((current) =>
                        current
                          ? {
                              ...current,
                              reportTo: current.reportTo.map((entry, entryIndex) =>
                                entryIndex === index
                                  ? {
                                      ...entry,
                                      kind: event.target.value as ActionItemReviewDraft["reportTo"][number]["kind"]
                                    }
                                  : entry
                              )
                            }
                          : current
                      )
                    }
                  >
                    <option value="explicit">Explicit</option>
                    <option value="manual">Manual</option>
                    <option value="manager_fallback">Manager fallback</option>
                    <option value="speaker_fallback">Speaker fallback</option>
                  </select>
                  <select
                    value={person.employeeId}
                    onChange={(event) =>
                      onDraftChange((current) =>
                        current
                          ? {
                              ...current,
                              reportTo: current.reportTo.map((entry, entryIndex) =>
                                entryIndex === index
                                  ? {
                                      ...entry,
                                      employeeId: event.target.value,
                                      name: event.target.value
                                        ? employees.find((employee) => employee.id === event.target.value)?.name ?? entry.name
                                        : entry.name
                                    }
                                  : entry
                              )
                            }
                          : current
                      )
                    }
                  >
                    <option value="">Custom person</option>
                    {employees.map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.name}
                      </option>
                    ))}
                  </select>
                  {!person.employeeId ? (
                    <input
                      value={person.name}
                      onChange={(event) =>
                        onDraftChange((current) =>
                          current
                            ? {
                                ...current,
                                reportTo: current.reportTo.map((entry, entryIndex) =>
                                  entryIndex === index ? { ...entry, name: event.target.value } : entry
                                )
                              }
                            : current
                        )
                      }
                      placeholder="Name"
                    />
                  ) : null}
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() =>
                      onDraftChange((current) =>
                        current
                          ? {
                              ...current,
                              reportTo: current.reportTo.filter((_, entryIndex) => entryIndex !== index)
                            }
                          : current
                      )
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="ghost-button"
                onClick={() =>
                  onDraftChange((current) =>
                    current
                      ? {
                          ...current,
                          reportTo: [
                            ...current.reportTo,
                            { employeeId: "", name: "", kind: "manual" }
                          ]
                        }
                      : current
                  )
                }
              >
                Add report-to person
              </button>
            </div>
            <label className="wide-field">
              How to
              <textarea
                value={reviewDraft.howToText}
                onChange={(event) =>
                  onDraftChange((current) => (current ? { ...current, howToText: event.target.value } : current))
                }
              />
            </label>
            <label className="wide-field">
              How not to
              <textarea
                value={reviewDraft.howNotToText}
                onChange={(event) =>
                  onDraftChange((current) => (current ? { ...current, howNotToText: event.target.value } : current))
                }
              />
            </label>
            <label className="wide-field">
              Review note
              <textarea
                value={reviewDraft.reviewNote}
                onChange={(event) =>
                  onDraftChange((current) => (current ? { ...current, reviewNote: event.target.value } : current))
                }
              />
            </label>
          </div>
        </div>
      ) : null}
      <div className="proof-list">
        {actionItem.proof.map((proof) => (
          <article key={`${actionItem.id}-${proof.utteranceIndex}`} className="proof-card">
            <strong>
              Utterance {proof.utteranceIndex} | Speaker {proof.speaker}
              {proof.speakerName ? ` (${proof.speakerName})` : ""}
            </strong>
            <p>{proof.excerpt}</p>
          </article>
        ))}
      </div>
    </CollapsibleCard>
  );
}

function App() {
  const [authInputMode, setAuthInputMode] = useState<SessionRole>(
    () => (localStorage.getItem("session-role") === "employee" ? "employee" : "admin")
  );
  const [adminEmailInput, setAdminEmailInput] = useState(() => localStorage.getItem("admin-email") ?? "");
  const [adminSessionToken, setAdminSessionToken] = useState(() => localStorage.getItem("admin-session-token") ?? "");
  const [employeeEmailInput, setEmployeeEmailInput] = useState(() => localStorage.getItem("employee-email") ?? "");
  const [employeeToken, setEmployeeToken] = useState(() => localStorage.getItem("employee-token") ?? "");
  const [sessionRole, setSessionRole] = useState<SessionRole | null>(
    () => (localStorage.getItem("session-role") === "employee" ? "employee" : localStorage.getItem("session-role") === "admin" ? "admin" : null)
  );
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [sessionError, setSessionError] = useState("");
  const [employeeSession, setEmployeeSession] = useState<Employee | null>(null);
  const [employeeWorkspace, setEmployeeWorkspace] = useState<EmployeeWorkspacePayload | null>(null);
  const [employeeWorkspaceLoading, setEmployeeWorkspaceLoading] = useState(false);
  const [employeeView, setEmployeeView] = useState<EmployeeView>("myProjects");
  const [employeeCompletionPendingId, setEmployeeCompletionPendingId] = useState<string | null>(null);
  const [employeeChatThreads, setEmployeeChatThreads] = useState<ChatThread[]>([]);
  const [employeeChatThread, setEmployeeChatThread] = useState<ChatThreadPayload | null>(null);
  const [employeeChatLoading, setEmployeeChatLoading] = useState(false);
  const [employeeChatSelectedThreadId, setEmployeeChatSelectedThreadId] = useState<string | null>(null);
  const [employeeChatSelectedMessageId, setEmployeeChatSelectedMessageId] = useState<string | null>(null);
  const [employeeChatDraft, setEmployeeChatDraft] = useState("");
  const [employeeChatPendingActionId, setEmployeeChatPendingActionId] = useState<string | null>(null);
  const [employeeChatSendPending, setEmployeeChatSendPending] = useState(false);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [activeView, setActiveView] = useState<View>("employees");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null);
  const [employeesLoading, setEmployeesLoading] = useState(false);
  const [departmentsLoading, setDepartmentsLoading] = useState(false);
  const [meetingsLoading, setMeetingsLoading] = useState(false);
  const [meetingDetailLoading, setMeetingDetailLoading] = useState(false);

  const [departments, setDepartments] = useState<Department[]>([]);
  const [employeeFormState, setEmployeeFormState] = useState<EmployeeFormState>({
    name: "",
    email: "",
    departmentId: "",
    position: "",
    location: "",
    timezone: "",
    expertiseTagsText: "",
    projectKeywordsText: "",
    profileSummary: "",
    managerId: ""
  });
  const [departmentFormName, setDepartmentFormName] = useState("");
  const [editDraft, setEditDraft] = useState<EmployeeFormState | null>(null);

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [selectedMeeting, setSelectedMeeting] = useState<Meeting | null>(null);
  const [selectedMeetingUtterances, setSelectedMeetingUtterances] = useState<MeetingUtterance[]>([]);
  const [selectedMeetingSpeakerIdentities, setSelectedMeetingSpeakerIdentities] = useState<SpeakerIdentity[]>([]);
  const [selectedMeetingInsights, setSelectedMeetingInsights] = useState<MeetingInsights | null>(null);
  const [selectedMeetingActionGraph, setSelectedMeetingActionGraph] = useState<ActionGraphPayload | null>(null);
  const [meetingInsightsLoading, setMeetingInsightsLoading] = useState(false);
  const [meetingGraphLoading, setMeetingGraphLoading] = useState(false);
  const [showMeetingGraph, setShowMeetingGraph] = useState(false);
  const [globalActionItems, setGlobalActionItems] = useState<EmployeeActionItemsPayload | null>(null);
  const [globalActionGraph, setGlobalActionGraph] = useState<ActionGraphPayload | null>(null);
  const [globalActionItemsLoading, setGlobalActionItemsLoading] = useState(false);
  const [globalActionGraphLoading, setGlobalActionGraphLoading] = useState(false);
  const [meetingFormState, setMeetingFormState] = useState({
    title: "",
    organizer: "",
    meetingAt: ""
  });
  const [meetingFile, setMeetingFile] = useState<File | null>(null);

  const [saveMessage, setSaveMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const [openReasonId, setOpenReasonId] = useState<string | null>(null);
  const [openVerifierId, setOpenVerifierId] = useState<string | null>(null);
  const [verifierChangeId, setVerifierChangeId] = useState<string | null>(null);
  const [verifierDraftEmployeeId, setVerifierDraftEmployeeId] = useState("");
  const [verifierPendingId, setVerifierPendingId] = useState<string | null>(null);
  const [selectedActionOwnerKey, setSelectedActionOwnerKey] = useState<string | null>(null);
  const [openActionItemReviewId, setOpenActionItemReviewId] = useState<string | null>(null);
  const [actionItemDraft, setActionItemDraft] = useState<ActionItemReviewDraft | null>(null);
  const [actionItemPendingId, setActionItemPendingId] = useState<string | null>(null);
  const [speakerRetryPending, setSpeakerRetryPending] = useState(false);
  const [adminChatThreads, setAdminChatThreads] = useState<ChatThread[]>([]);
  const [adminChatThread, setAdminChatThread] = useState<ChatThreadPayload | null>(null);
  const [adminChatLoading, setAdminChatLoading] = useState(false);
  const [adminChatSelectedThreadId, setAdminChatSelectedThreadId] = useState<string | null>(null);
  const [adminChatSelectedMessageId, setAdminChatSelectedMessageId] = useState<string | null>(null);
  const [adminChatDraft, setAdminChatDraft] = useState("");
  const [adminChatPendingActionId, setAdminChatPendingActionId] = useState<string | null>(null);
  const [adminChatSendPending, setAdminChatSendPending] = useState(false);
  const [adminNotifications, setAdminNotifications] = useState<WorkspaceNotification[]>([]);
  const [adminNotificationUnreadCount, setAdminNotificationUnreadCount] = useState(0);
  const [adminNotificationsLoading, setAdminNotificationsLoading] = useState(false);
  const [adminNotificationPendingId, setAdminNotificationPendingId] = useState<string | null>(null);
  const [employeeNotifications, setEmployeeNotifications] = useState<WorkspaceNotification[]>([]);
  const [employeeNotificationUnreadCount, setEmployeeNotificationUnreadCount] = useState(0);
  const [employeeNotificationsLoading, setEmployeeNotificationsLoading] = useState(false);
  const [employeeNotificationPendingId, setEmployeeNotificationPendingId] = useState<string | null>(null);

  const selectedEmployee = employees.find((employee) => employee.id === selectedEmployeeId) ?? null;
  const adminEmployee = employees.find((employee) => employee.isSeedAdmin) ?? null;
  const identifiedNames = useMemo(
    () => extractIdentifiedNames(selectedMeetingSpeakerIdentities),
    [selectedMeetingSpeakerIdentities]
  );
  const workspaceStats = useMemo(
    () => ({
      employees: employees.length,
      departments: departments.length,
      meetings: meetings.length,
      completedMeetings: meetings.filter((meeting) => meeting.status === "completed").length,
      actionItems: meetings.reduce((total, meeting) => total + (meeting.actionItemCount ?? 0), 0),
      projects: meetings.reduce((total, meeting) => total + (meeting.projectCount ?? 0), 0)
    }),
    [departments.length, employees.length, meetings]
  );
  const selectedActionGroup = useMemo(() => {
    if (!globalActionItems || !selectedActionOwnerKey) {
      return null;
    }

    if (selectedActionOwnerKey.startsWith("emp:")) {
      return (
        globalActionItems.employees.find((group) => `emp:${group.employee.id}` === selectedActionOwnerKey) ?? null
      );
    }

    return (
      globalActionItems.unresolvedDoers.find((group) => `unresolved:${group.label}` === selectedActionOwnerKey) ??
      null
    );
  }, [globalActionItems, selectedActionOwnerKey]);
  const graph = useMemo(() => buildHierarchyGraph(employees), [employees]);
  const [nodes, setNodes, onNodesChange] = useNodesState<EmployeeFlowNode>(graph.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(graph.edges);

  useEffect(() => {
    setNodes(graph.nodes);
    setEdges(graph.edges);
  }, [graph, setEdges, setNodes]);

  useEffect(() => {
    const savedRole = localStorage.getItem("session-role");

    if (savedRole === "admin" && adminSessionToken) {
      void validateAdminSession(adminSessionToken);
      return;
    }

    if (savedRole === "employee" && employeeToken) {
      void validateEmployeeSession(employeeToken);
    }
  }, []);

  useEffect(() => {
    if (!globalActionItems) {
      setSelectedActionOwnerKey(null);
      return;
    }

    if (
      selectedActionOwnerKey &&
      (globalActionItems.employees.some((group) => `emp:${group.employee.id}` === selectedActionOwnerKey) ||
        globalActionItems.unresolvedDoers.some((group) => `unresolved:${group.label}` === selectedActionOwnerKey))
    ) {
      return;
    }

    setSelectedActionOwnerKey(null);
  }, [globalActionItems, selectedActionOwnerKey]);

  useEffect(() => {
    if (!selectedEmployee) {
      setEditDraft(null);
      return;
    }

    setEditDraft({
      name: selectedEmployee.name,
      email: selectedEmployee.email,
      departmentId: selectedEmployee.departmentId ?? "",
      position: selectedEmployee.position,
      location: selectedEmployee.location,
      timezone: selectedEmployee.timezone,
      expertiseTagsText: joinTagList(selectedEmployee.expertiseTags),
      projectKeywordsText: joinTagList(selectedEmployee.projectKeywords),
      profileSummary: selectedEmployee.profileSummary,
      managerId: selectedEmployee.managerId ?? ""
    });
  }, [selectedEmployee]);

  useEffect(() => {
    if (!isAuthenticated || !selectedMeetingId) {
      return;
    }

    void loadMeetingDetail(selectedMeetingId);
    void loadMeetingInsights(selectedMeetingId);
    if (showMeetingGraph) {
      void loadMeetingActionGraph(selectedMeetingId);
    }
  }, [isAuthenticated, selectedMeetingId]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    if (activeView === "employeeActionItems") {
      void loadGlobalActionItems();
    }

    if (activeView === "actionItemGraph") {
      void loadGlobalActionGraph();
    }
  }, [activeView, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || sessionRole !== "admin" || activeView !== "adminChat") {
      return;
    }

    void loadAdminChatThreads();
    void loadAdminNotifications();
  }, [activeView, isAuthenticated, sessionRole]);

  useEffect(() => {
    if (!isAuthenticated || sessionRole !== "employee" || employeeView !== "chat") {
      return;
    }

    void loadEmployeeChatThreads();
    void loadEmployeeNotifications();
  }, [employeeView, isAuthenticated, sessionRole]);

  useEffect(() => {
    if (!isAuthenticated || sessionRole !== "admin") {
      return;
    }

    void loadAdminNotifications();

    const interval = window.setInterval(() => {
      void loadAdminNotifications();
    }, 60 * 1000);

    return () => window.clearInterval(interval);
  }, [isAuthenticated, sessionRole]);

  useEffect(() => {
    if (!isAuthenticated || sessionRole !== "employee") {
      return;
    }

    void loadEmployeeNotifications();

    const interval = window.setInterval(() => {
      void loadEmployeeNotifications();
    }, 60 * 1000);

    return () => window.clearInterval(interval);
  }, [isAuthenticated, sessionRole]);

  useEffect(() => {
    if (!adminChatThreads.length) {
      setAdminChatSelectedThreadId(null);
      setAdminChatThread(null);
      return;
    }

    const nextThreadId =
      adminChatSelectedThreadId && adminChatThreads.some((thread) => thread.id === adminChatSelectedThreadId)
        ? adminChatSelectedThreadId
        : adminChatThreads[0]?.id ?? null;

    if (nextThreadId && nextThreadId !== adminChatSelectedThreadId) {
      setAdminChatSelectedThreadId(nextThreadId);
      void loadAdminChatThread(nextThreadId);
    }
  }, [adminChatSelectedThreadId, adminChatThreads]);

  useEffect(() => {
    if (!employeeChatThreads.length) {
      setEmployeeChatSelectedThreadId(null);
      setEmployeeChatThread(null);
      return;
    }

    const nextThreadId =
      employeeChatSelectedThreadId && employeeChatThreads.some((thread) => thread.id === employeeChatSelectedThreadId)
        ? employeeChatSelectedThreadId
        : employeeChatThreads[0]?.id ?? null;

    if (nextThreadId && nextThreadId !== employeeChatSelectedThreadId) {
      setEmployeeChatSelectedThreadId(nextThreadId);
      void loadEmployeeChatThread(nextThreadId);
    }
  }, [employeeChatSelectedThreadId, employeeChatThreads]);

  useEffect(() => {
    if (!isAuthenticated || !selectedMeetingId || !showMeetingGraph) {
      return;
    }

    void loadMeetingActionGraph(selectedMeetingId);
  }, [isAuthenticated, selectedMeetingId, showMeetingGraph]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    if (activeView !== "meetings" && activeView !== "uploadMeeting") {
      return;
    }

    const interval = window.setInterval(() => {
      void loadMeetings();
      if (selectedMeetingId) {
        void loadMeetingDetail(selectedMeetingId);
        void loadMeetingInsights(selectedMeetingId);
        if (showMeetingGraph) {
          void loadMeetingActionGraph(selectedMeetingId);
        }
      }
    }, 8000);

    return () => window.clearInterval(interval);
  }, [isAuthenticated, activeView, selectedMeetingId, showMeetingGraph]);

  async function apiRequest<T>(path: string, options?: RequestInit) {
    const isFormData = typeof FormData !== "undefined" && options?.body instanceof FormData;
    const headers = new Headers(options?.headers ?? {});
    if (sessionRole === "admin" && adminSessionToken) {
      headers.set("x-admin-session-token", adminSessionToken);
    }
    if (sessionRole === "employee" && employeeToken) {
      headers.set("x-employee-token", employeeToken);
    }

    if (!isFormData && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers
    });
    const payload = (await response.json()) as T & { error?: string };

    if (!response.ok) {
      throw new Error(payload.error ?? "Request failed");
    }

    return payload;
  }

  async function validateAdminSession(token: string) {
    try {
      const response = await fetch(`${API_BASE_URL}/admin/session`, {
        headers: {
          "x-admin-session-token": token
        }
      });
      const payload = (await response.json()) as { admin?: Employee; error?: string };

      if (!response.ok || !payload.admin) {
        throw new Error(payload.error ?? "Invalid admin session");
      }

      localStorage.setItem("admin-session-token", token);
      localStorage.setItem("session-role", "admin");
      localStorage.setItem("admin-email", payload.admin.email);
      startTransition(() => {
        setSessionRole("admin");
        setIsAuthenticated(true);
        setSessionError("");
        setEmployeeSession(null);
        setEmployeeWorkspace(null);
      });
      await Promise.all([loadEmployees(token), loadDepartments(token), loadMeetings(token)]);
    } catch (error) {
      setIsAuthenticated(false);
      setSessionError(error instanceof Error ? error.message : "Could not authenticate");
    }
  }

  async function validateEmployeeSession(token: string) {
    try {
      const response = await fetch(`${API_BASE_URL}/employee/session`, {
        headers: {
          "x-employee-token": token
        }
      });
      const payload = (await response.json()) as { employee?: Employee; error?: string };

      if (!response.ok || !payload.employee) {
        throw new Error(payload.error ?? "Invalid employee session");
      }

      localStorage.setItem("employee-token", token);
      localStorage.setItem("employee-email", payload.employee.email);
      localStorage.setItem("session-role", "employee");
      startTransition(() => {
        setSessionRole("employee");
        setIsAuthenticated(true);
        setSessionError("");
        setEmployeeSession(payload.employee ?? null);
      });
      await loadEmployeeWorkspace(token);
    } catch (error) {
      setIsAuthenticated(false);
      setSessionError(error instanceof Error ? error.message : "Could not authenticate");
    }
  }

  async function loadEmployees(tokenOverride?: string) {
    const token = tokenOverride ?? adminSessionToken;

    if (!token) {
      return;
    }

    setEmployeesLoading(true);

    try {
      const response = await fetch(`${API_BASE_URL}/employees`, {
        headers: {
          "x-admin-session-token": token
        }
      });
      const payload = (await response.json()) as { employees: Employee[]; error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Could not load employees");
      }

      startTransition(() => {
        setEmployees(payload.employees);
        const nextSelectedEmployee =
          payload.employees.find((employee) => employee.id === selectedEmployeeId) ??
          payload.employees[0] ??
          null;
        setSelectedEmployeeId(nextSelectedEmployee?.id ?? null);
      });
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not load employees");
    } finally {
      setEmployeesLoading(false);
    }
  }

  async function loadDepartments(tokenOverride?: string) {
    const token = tokenOverride ?? adminSessionToken;

    if (!token) {
      return;
    }

    setDepartmentsLoading(true);

    try {
      const response = await fetch(`${API_BASE_URL}/departments`, {
        headers: {
          "x-admin-session-token": token
        }
      });
      const payload = (await response.json()) as { departments: Department[]; error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Could not load departments");
      }

      startTransition(() => {
        setDepartments(payload.departments);
      });
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not load departments");
    } finally {
      setDepartmentsLoading(false);
    }
  }

  async function loadMeetings(tokenOverride?: string) {
    const token = tokenOverride ?? adminSessionToken;

    if (!token) {
      return;
    }

    setMeetingsLoading(true);

    try {
      const response = await fetch(`${API_BASE_URL}/meetings`, {
        headers: {
          "x-admin-session-token": token
        }
      });
      const payload = (await response.json()) as { meetings: Meeting[]; error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Could not load meetings");
      }

      startTransition(() => {
        setMeetings(payload.meetings);
        const nextSelectedMeeting =
          payload.meetings.find((meeting) => meeting.id === selectedMeetingId) ??
          payload.meetings[0] ??
          null;
        setSelectedMeetingId(nextSelectedMeeting?.id ?? null);
      });
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not load meetings");
    } finally {
      setMeetingsLoading(false);
    }
  }

  async function loadMeetingDetail(meetingId: string) {
    setMeetingDetailLoading(true);

    try {
      const payload = await apiRequest<{
        meeting: Meeting;
        utterances: MeetingUtterance[];
        speakerIdentities: SpeakerIdentity[];
      }>(`/meetings/${meetingId}`);
      startTransition(() => {
        setSelectedMeeting(payload.meeting);
        setSelectedMeetingUtterances(payload.utterances);
        setSelectedMeetingSpeakerIdentities(payload.speakerIdentities);
      });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not load meeting detail");
    } finally {
      setMeetingDetailLoading(false);
    }
  }

  async function loadMeetingInsights(meetingId: string) {
    setMeetingInsightsLoading(true);

    try {
      const payload = await apiRequest<MeetingInsights>(`/meetings/${meetingId}/insights`);
      startTransition(() => {
        setSelectedMeetingInsights(payload);
      });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not load meeting insights");
    } finally {
      setMeetingInsightsLoading(false);
    }
  }

  async function loadMeetingActionGraph(meetingId: string) {
    setMeetingGraphLoading(true);

    try {
      const payload = await apiRequest<ActionGraphPayload>(`/meetings/${meetingId}/action-graph`);
      startTransition(() => {
        setSelectedMeetingActionGraph(payload);
      });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not load the meeting action graph");
    } finally {
      setMeetingGraphLoading(false);
    }
  }

  async function loadGlobalActionItems() {
    setGlobalActionItemsLoading(true);

    try {
      const payload = await apiRequest<EmployeeActionItemsPayload>("/action-items");
      startTransition(() => {
        setGlobalActionItems(payload);
      });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not load employee action items");
    } finally {
      setGlobalActionItemsLoading(false);
    }
  }

  async function loadGlobalActionGraph() {
    setGlobalActionGraphLoading(true);

    try {
      const payload = await apiRequest<ActionGraphPayload>("/action-items/graph");
      startTransition(() => {
        setGlobalActionGraph(payload);
      });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not load the action items graph");
    } finally {
      setGlobalActionGraphLoading(false);
    }
  }

  async function loadAdminChatThreads() {
    setAdminChatLoading(true);

    try {
      const payload = await apiRequest<ChatThreadListPayload>("/admin/chat/threads");
      startTransition(() => {
        setAdminChatThreads(payload.threads);
      });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not load admin chat threads");
    } finally {
      setAdminChatLoading(false);
    }
  }

  async function loadAdminChatThread(threadId: string) {
    setAdminChatLoading(true);

    try {
      const payload = await apiRequest<ChatThreadPayload>(`/admin/chat/threads/${threadId}`);
      startTransition(() => {
        setAdminChatThread(payload);
        setAdminChatSelectedThreadId(threadId);
        setAdminChatSelectedMessageId(payload.messages.at(-1)?.id ?? null);
      });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not load the admin chat thread");
    } finally {
      setAdminChatLoading(false);
    }
  }

  async function createAdminChatThread() {
    setSaveError("");

    try {
      const payload = await apiRequest<ChatThreadPayload>("/admin/chat/threads", {
        method: "POST",
        body: JSON.stringify({})
      });
      startTransition(() => {
        setAdminChatThread(payload);
        setAdminChatSelectedThreadId(payload.thread.id);
        setAdminChatSelectedMessageId(null);
        setAdminChatDraft("");
      });
      await loadAdminChatThreads();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not create a new admin chat thread");
    }
  }

  async function sendAdminChatMessage() {
    if (!adminChatSelectedThreadId || !adminChatDraft.trim()) {
      return;
    }

    setAdminChatSendPending(true);
    setSaveError("");

    try {
      const payload = await apiRequest<ChatThreadPayload>(`/admin/chat/threads/${adminChatSelectedThreadId}/messages`, {
        method: "POST",
        body: JSON.stringify({
          content: adminChatDraft.trim()
        })
      });
      startTransition(() => {
        setAdminChatThread(payload);
        setAdminChatSelectedMessageId(payload.messages.at(-1)?.id ?? null);
        setAdminChatDraft("");
      });
      await Promise.all([loadAdminChatThreads(), loadAdminNotifications()]);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not send the admin chat message");
    } finally {
      setAdminChatSendPending(false);
    }
  }

  async function confirmAdminChatPendingAction(actionId: string) {
    setAdminChatPendingActionId(actionId);
    setSaveError("");

    try {
      const payload = await apiRequest<ChatThreadPayload>(`/admin/chat/pending-actions/${actionId}/confirm`, {
        method: "POST"
      });
      startTransition(() => {
        setAdminChatThread(payload);
        setAdminChatSelectedMessageId(payload.messages.at(-1)?.id ?? null);
      });
      await Promise.all([
        loadAdminChatThreads(),
        loadAdminNotifications(),
        loadGlobalActionItems(),
        loadGlobalActionGraph(),
        loadMeetings(),
        selectedMeetingId ? loadMeetingInsights(selectedMeetingId) : Promise.resolve(),
        selectedMeetingId && showMeetingGraph ? loadMeetingActionGraph(selectedMeetingId) : Promise.resolve()
      ]);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not apply the admin chat action");
    } finally {
      setAdminChatPendingActionId(null);
    }
  }

  async function cancelAdminChatPendingAction(actionId: string) {
    setAdminChatPendingActionId(actionId);
    setSaveError("");

    try {
      const payload = await apiRequest<ChatThreadPayload>(`/admin/chat/pending-actions/${actionId}/cancel`, {
        method: "POST"
      });
      startTransition(() => {
        setAdminChatThread(payload);
        setAdminChatSelectedMessageId(payload.messages.at(-1)?.id ?? null);
      });
      await loadAdminChatThreads();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not cancel the admin chat action");
    } finally {
      setAdminChatPendingActionId(null);
    }
  }

  async function loadAdminNotifications() {
    setAdminNotificationsLoading(true);

    try {
      const payload = await apiRequest<WorkspaceNotificationsPayload>("/admin/notifications");
      startTransition(() => {
        setAdminNotifications(payload.notifications);
        setAdminNotificationUnreadCount(payload.unreadCount);
      });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not load admin notifications");
    } finally {
      setAdminNotificationsLoading(false);
    }
  }

  async function dismissAdminNotificationFromUi(notificationId: string) {
    setAdminNotificationPendingId(notificationId);
    setSaveError("");

    try {
      await apiRequest<{ notification: WorkspaceNotification }>(`/admin/notifications/${notificationId}/dismiss`, {
        method: "POST"
      });
      await loadAdminNotifications();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not dismiss the notification");
    } finally {
      setAdminNotificationPendingId(null);
    }
  }

  async function loadEmployeeNotifications() {
    setEmployeeNotificationsLoading(true);

    try {
      const payload = await apiRequest<WorkspaceNotificationsPayload>("/employee/notifications");
      startTransition(() => {
        setEmployeeNotifications(payload.notifications);
        setEmployeeNotificationUnreadCount(payload.unreadCount);
      });
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not load employee notifications");
    } finally {
      setEmployeeNotificationsLoading(false);
    }
  }

  async function dismissEmployeeNotificationFromUi(notificationId: string) {
    setEmployeeNotificationPendingId(notificationId);
    setSessionError("");

    try {
      await apiRequest<{ notification: WorkspaceNotification }>(`/employee/notifications/${notificationId}/dismiss`, {
        method: "POST"
      });
      await loadEmployeeNotifications();
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not dismiss the notification");
    } finally {
      setEmployeeNotificationPendingId(null);
    }
  }

  async function loadEmployeeChatThreads() {
    setEmployeeChatLoading(true);

    try {
      const payload = await apiRequest<ChatThreadListPayload>("/employee/chat/threads");
      startTransition(() => {
        setEmployeeChatThreads(payload.threads);
      });
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not load employee chat threads");
    } finally {
      setEmployeeChatLoading(false);
    }
  }

  async function loadEmployeeChatThread(threadId: string) {
    setEmployeeChatLoading(true);

    try {
      const payload = await apiRequest<ChatThreadPayload>(`/employee/chat/threads/${threadId}`);
      startTransition(() => {
        setEmployeeChatThread(payload);
        setEmployeeChatSelectedThreadId(threadId);
        setEmployeeChatSelectedMessageId(payload.messages.at(-1)?.id ?? null);
      });
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not load the employee chat thread");
    } finally {
      setEmployeeChatLoading(false);
    }
  }

  async function createEmployeeChatThread() {
    setSessionError("");

    try {
      const payload = await apiRequest<ChatThreadPayload>("/employee/chat/threads", {
        method: "POST",
        body: JSON.stringify({})
      });
      startTransition(() => {
        setEmployeeChatThread(payload);
        setEmployeeChatSelectedThreadId(payload.thread.id);
        setEmployeeChatSelectedMessageId(null);
        setEmployeeChatDraft("");
      });
      await loadEmployeeChatThreads();
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not create a new employee chat thread");
    }
  }

  async function sendEmployeeChatMessage() {
    if (!employeeChatSelectedThreadId || !employeeChatDraft.trim()) {
      return;
    }

    setEmployeeChatSendPending(true);
    setSessionError("");

    try {
      const payload = await apiRequest<ChatThreadPayload>(`/employee/chat/threads/${employeeChatSelectedThreadId}/messages`, {
        method: "POST",
        body: JSON.stringify({
          content: employeeChatDraft.trim()
        })
      });
      startTransition(() => {
        setEmployeeChatThread(payload);
        setEmployeeChatSelectedMessageId(payload.messages.at(-1)?.id ?? null);
        setEmployeeChatDraft("");
      });
      await Promise.all([loadEmployeeChatThreads(), loadEmployeeWorkspace()]);
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not send the employee chat message");
    } finally {
      setEmployeeChatSendPending(false);
    }
  }

  async function confirmEmployeeChatPendingAction(actionId: string) {
    setEmployeeChatPendingActionId(actionId);
    setSessionError("");

    try {
      const payload = await apiRequest<ChatThreadPayload>(`/employee/chat/pending-actions/${actionId}/confirm`, {
        method: "POST"
      });
      startTransition(() => {
        setEmployeeChatThread(payload);
        setEmployeeChatSelectedMessageId(payload.messages.at(-1)?.id ?? null);
      });
      await Promise.all([loadEmployeeChatThreads(), loadEmployeeWorkspace(), loadEmployeeNotifications()]);
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not apply the employee chat action");
    } finally {
      setEmployeeChatPendingActionId(null);
    }
  }

  async function cancelEmployeeChatPendingAction(actionId: string) {
    setEmployeeChatPendingActionId(actionId);
    setSessionError("");

    try {
      const payload = await apiRequest<ChatThreadPayload>(`/employee/chat/pending-actions/${actionId}/cancel`, {
        method: "POST"
      });
      startTransition(() => {
        setEmployeeChatThread(payload);
        setEmployeeChatSelectedMessageId(payload.messages.at(-1)?.id ?? null);
      });
      await loadEmployeeChatThreads();
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not cancel the employee chat action");
    } finally {
      setEmployeeChatPendingActionId(null);
    }
  }

  async function loadEmployeeWorkspace(tokenOverride?: string) {
    const token = tokenOverride ?? employeeToken;

    if (!token) {
      return;
    }

    setEmployeeWorkspaceLoading(true);

    try {
      const response = await fetch(`${API_BASE_URL}/employee/workspace`, {
        headers: {
          "x-employee-token": token
        }
      });
      const payload = (await response.json()) as EmployeeWorkspacePayload & { error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Could not load employee workspace");
      }

      startTransition(() => {
        setEmployeeWorkspace(payload);
        setEmployeeSession(payload.employee);
      });
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not load employee workspace");
    } finally {
      setEmployeeWorkspaceLoading(false);
    }
  }

  async function refreshActionItemDerivedViews(meetingId: string) {
    await Promise.all([
      loadGlobalActionItems(),
      loadGlobalActionGraph(),
      selectedMeetingId === meetingId ? loadMeetingInsights(meetingId) : Promise.resolve(),
      selectedMeetingId === meetingId && showMeetingGraph ? loadMeetingActionGraph(meetingId) : Promise.resolve()
    ]);
  }

  function findOwnerKeyForActionItem(payload: EmployeeActionItemsPayload | null, actionItemId: string) {
    if (!payload) {
      return null;
    }

    const employeeGroup = payload.employees.find((group) => group.actionItems.some((item) => item.id === actionItemId));
    if (employeeGroup) {
      return `emp:${employeeGroup.employee.id}`;
    }

    const unresolvedGroup = payload.unresolvedDoers.find((group) => group.actionItems.some((item) => item.id === actionItemId));
    return unresolvedGroup ? `unresolved:${unresolvedGroup.label}` : null;
  }

  async function openAdminNotificationActionItem(actionItemId: string) {
    setActiveView("employeeActionItems");
    let payload = globalActionItems;

    if (!payload) {
      setGlobalActionItemsLoading(true);
      try {
        payload = await apiRequest<EmployeeActionItemsPayload>("/action-items");
        startTransition(() => {
          setGlobalActionItems(payload);
        });
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : "Could not open the action item");
        return;
      } finally {
        setGlobalActionItemsLoading(false);
      }
    }

    const ownerKey = findOwnerKeyForActionItem(payload, actionItemId);
    if (ownerKey) {
      setSelectedActionOwnerKey(ownerKey);
    }
  }

  async function openAdminNotificationMeeting(meetingId: string) {
    setActiveView("meetings");
    setSelectedMeetingId(meetingId);
    setShowMeetingGraph(false);
    await Promise.all([loadMeetingDetail(meetingId), loadMeetingInsights(meetingId)]);
  }

  async function openAdminNotificationChatThread(threadId: string) {
    setActiveView("adminChat");
    setAdminChatSelectedThreadId(threadId);
    await loadAdminChatThread(threadId);
  }

  function findEmployeeWorkspaceLocation(actionItemId: string) {
    const inMyProjects = employeeWorkspace?.myProjects.some((bundle) => bundle.actionItems.some((item) => item.id === actionItemId));
    if (inMyProjects) {
      return "myProjects" as const;
    }

    const inTeamProjects = employeeWorkspace?.teamProjects.some((bundle) => bundle.actionItems.some((item) => item.id === actionItemId));
    if (inTeamProjects) {
      return "teamProjects" as const;
    }

    return null;
  }

  async function openEmployeeNotificationActionItem(actionItemId: string) {
    const location = findEmployeeWorkspaceLocation(actionItemId);
    if (location) {
      setEmployeeView(location);
      return;
    }

    await loadEmployeeWorkspace();
    const refreshedLocation = findEmployeeWorkspaceLocation(actionItemId);
    if (refreshedLocation) {
      setEmployeeView(refreshedLocation);
    }
  }

  async function openEmployeeNotificationChatThread(threadId: string) {
    setEmployeeView("chat");
    setEmployeeChatSelectedThreadId(threadId);
    await loadEmployeeChatThread(threadId);
  }

  async function handleAdminLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSessionError("");

    try {
      const response = await fetch(`${API_BASE_URL}/admin/session`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email: adminEmailInput.trim()
        })
      });
      const payload = (await response.json()) as {
        admin?: Employee;
        token?: string;
        error?: string;
      };

      if (!response.ok || !payload.token || !payload.admin) {
        throw new Error(payload.error ?? "Could not start the admin session");
      }

      setAdminSessionToken(payload.token);
      await validateAdminSession(payload.token);
    } catch (error) {
      setIsAuthenticated(false);
      setSessionError(error instanceof Error ? error.message : "Could not start the admin session");
    }
  }

  async function handleEmployeeLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSessionError("");

    try {
      const response = await fetch(`${API_BASE_URL}/employee/session`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email: employeeEmailInput.trim()
        })
      });
      const payload = (await response.json()) as {
        employee?: Employee;
        token?: string;
        error?: string;
      };

      if (!response.ok || !payload.token || !payload.employee) {
        throw new Error(payload.error ?? "Could not start the employee session");
      }

      setEmployeeToken(payload.token);
      setEmployeeSession(payload.employee);
      await validateEmployeeSession(payload.token);
    } catch (error) {
      setIsAuthenticated(false);
      setSessionError(error instanceof Error ? error.message : "Could not start the employee session");
    }
  }

  async function toggleEmployeeActionItemCompletion(actionItem: ActionItem) {
    setEmployeeCompletionPendingId(actionItem.id);
    setSessionError("");

    const isOwnItem = actionItem.doerEmployeeId === (employeeWorkspace?.employee.id ?? employeeSession?.id ?? null);
    const prompt =
      actionItem.completionStatus === "completed"
        ? isOwnItem
          ? `I need to reopen action item "${actionItem.title}" (ID: ${actionItem.id}) because it is not fully done.`
          : `I need to review subordinate action item "${actionItem.title}" (ID: ${actionItem.id}) because it may need to be reopened.`
        : isOwnItem
          ? `I completed action item "${actionItem.title}" (ID: ${actionItem.id}). Please verify it with me and then mark it complete if it was done correctly.`
          : `I need to review subordinate action item "${actionItem.title}" (ID: ${actionItem.id}). Please help me check whether it is complete and what still needs follow-up.`;

    try {
      setEmployeeView("chat");

      let threadId = employeeChatSelectedThreadId ?? employeeChatThreads[0]?.id ?? null;
      if (!threadId) {
        const payload = await apiRequest<ChatThreadPayload>("/employee/chat/threads", {
          method: "POST",
          body: JSON.stringify({})
        });
        startTransition(() => {
          setEmployeeChatThread(payload);
          setEmployeeChatThreads((current) => {
            const next = [payload.thread, ...current.filter((thread) => thread.id !== payload.thread.id)];
            return next;
          });
          setEmployeeChatSelectedThreadId(payload.thread.id);
          setEmployeeChatSelectedMessageId(payload.messages.at(-1)?.id ?? null);
        });
        threadId = payload.thread.id;
      }

      startTransition(() => {
        setEmployeeChatDraft(prompt);
      });

      if (threadId && (!employeeChatThread || employeeChatThread.thread.id !== threadId)) {
        await loadEmployeeChatThread(threadId);
      }
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not open the employee chat");
    } finally {
      setEmployeeCompletionPendingId(null);
    }
  }

  async function handleAddEmployee(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError("");
    setSaveMessage("");

    try {
      await apiRequest<{ employee: Employee }>("/employees", {
        method: "POST",
        body: JSON.stringify({
          name: employeeFormState.name,
          email: employeeFormState.email,
          departmentId: employeeFormState.departmentId,
          position: employeeFormState.position,
          location: employeeFormState.location,
          timezone: employeeFormState.timezone,
          expertiseTags: parseTagList(employeeFormState.expertiseTagsText),
          projectKeywords: parseTagList(employeeFormState.projectKeywordsText),
          profileSummary: employeeFormState.profileSummary,
          managerId: employeeFormState.managerId || adminEmployee?.id || null
        })
      });

      setEmployeeFormState({
        name: "",
        email: "",
        departmentId: "",
        position: "",
        location: "",
        timezone: "",
        expertiseTagsText: "",
        projectKeywordsText: "",
        profileSummary: "",
        managerId: adminEmployee?.id ?? ""
      });
      setSaveMessage("Employee added successfully.");
      await Promise.all([loadEmployees(), loadDepartments()]);
      setActiveView("employees");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not add employee");
    }
  }

  async function handleAddDepartment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError("");
    setSaveMessage("");

    try {
      await apiRequest<{ department: Department }>("/departments", {
        method: "POST",
        body: JSON.stringify({
          name: departmentFormName
        })
      });

      setDepartmentFormName("");
      setSaveMessage("Department added.");
      await loadDepartments();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not add department");
    }
  }

  async function handleMeetingUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!meetingFile) {
      setSaveError("Choose an MP4 file before uploading.");
      return;
    }

    setSaveError("");
    setSaveMessage("");

    try {
      const formData = new FormData();
      formData.append("title", meetingFormState.title);
      formData.append("organizer", meetingFormState.organizer);
      formData.append("meetingAt", meetingFormState.meetingAt);
      formData.append("file", meetingFile);

      const payload = await apiRequest<{ meeting: Meeting; message: string }>("/meetings/upload", {
        method: "POST",
        body: formData
      });

      setMeetingFormState({
        title: "",
        organizer: "",
        meetingAt: ""
      });
      setMeetingFile(null);
      setSaveMessage(payload.message);
      await loadMeetings();
      setSelectedMeetingId(payload.meeting.id);
      setActiveView("meetings");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not upload meeting");
    }
  }

  async function retryMeeting(meetingId: string) {
    setSaveError("");
    setSaveMessage("");

    try {
      const payload = await apiRequest<{ meeting: Meeting; message: string }>(`/meetings/${meetingId}/retry`, {
        method: "POST"
      });
      setSaveMessage(payload.message);
      await loadMeetings();
      setSelectedMeetingId(payload.meeting.id);
      await loadMeetingDetail(payload.meeting.id);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not retry meeting");
    }
  }

  async function retrySpeakerResolution(meetingId: string) {
    setSaveError("");
    setSaveMessage("");
    setSpeakerRetryPending(true);

    startTransition(() => {
      setSelectedMeeting((current) =>
        current && current.id === meetingId
          ? {
              ...current,
              speakerNamingStatus: "processing",
              speakerNamingError: null
            }
          : current
      );
    });

    try {
      const payload = await apiRequest<{ meeting: Meeting; message: string }>(`/meetings/${meetingId}/retry-speakers`, {
        method: "POST"
      });
      setSaveMessage(payload.message);
      await loadMeetings();
      setSelectedMeetingId(payload.meeting.id);
      await loadMeetingDetail(payload.meeting.id);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not retry speaker resolution");
    } finally {
      setSpeakerRetryPending(false);
    }
  }

  async function deleteMeeting(meeting: Meeting) {
    const confirmed = window.confirm(`Remove meeting "${meeting.title}" and all stored transcript data?`);

    if (!confirmed) {
      return;
    }

    setSaveError("");
    setSaveMessage("");

    try {
      await apiRequest<{ deletedMeetingId: string }>(`/meetings/${meeting.id}`, {
        method: "DELETE"
      });

      setSaveMessage("Meeting removed.");
      if (selectedMeetingId === meeting.id) {
        setSelectedMeetingId(null);
        setSelectedMeeting(null);
        setSelectedMeetingUtterances([]);
        setSelectedMeetingSpeakerIdentities([]);
      }
      await loadMeetings();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not remove meeting");
    }
  }

  function toggleVerifierWarning(identity: SpeakerIdentity) {
    setOpenVerifierId((current) => (current === identity.id ? null : identity.id));
    setVerifierChangeId(null);
    setVerifierDraftEmployeeId(identity.employeeId ?? employees[0]?.id ?? "");
  }

  async function acceptVerifierWarning(identity: SpeakerIdentity) {
    if (!selectedMeeting) {
      return;
    }

    setVerifierPendingId(identity.id);
    setSaveError("");
    setSaveMessage("");

    try {
      const payload = await apiRequest<{ message: string }>(
        `/meetings/${selectedMeeting.id}/speakers/${identity.speaker}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            action: "accept_review"
          })
        }
      );
      setSaveMessage(payload.message);
      setOpenVerifierId(null);
      await loadMeetingDetail(selectedMeeting.id);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not accept verifier warning");
    } finally {
      setVerifierPendingId(null);
    }
  }

  async function changeSpeakerFromVerifier(identity: SpeakerIdentity) {
    if (!selectedMeeting) {
      return;
    }

    if (!verifierDraftEmployeeId) {
      setSaveError("Choose an employee before changing the speaker.");
      return;
    }

    setVerifierPendingId(identity.id);
    setSaveError("");
    setSaveMessage("");

    try {
      const payload = await apiRequest<{ message: string }>(
        `/meetings/${selectedMeeting.id}/speakers/${identity.speaker}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            action: "change_speaker",
            employeeId: verifierDraftEmployeeId
          })
        }
      );
      setSaveMessage(payload.message);
      setOpenVerifierId(null);
      setVerifierChangeId(null);
      await Promise.all([
        loadMeetingDetail(selectedMeeting.id),
        loadMeetingInsights(selectedMeeting.id),
        showMeetingGraph ? loadMeetingActionGraph(selectedMeeting.id) : Promise.resolve(),
        loadGlobalActionItems(),
        loadGlobalActionGraph()
      ]);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not change speaker");
    } finally {
      setVerifierPendingId(null);
    }
  }

  function openActionItemReview(actionItem: ActionItem) {
    setOpenActionItemReviewId((current) => (current === actionItem.id ? null : actionItem.id));
    setActionItemDraft(createActionItemReviewDraft(actionItem));
  }

  async function acceptActionItemFlag(actionItem: ActionItem) {
    setActionItemPendingId(actionItem.id);
    setSaveError("");
    setSaveMessage("");

    try {
      const payload = await apiRequest<{ message: string }>(`/action-items/${actionItem.id}/accept`, {
        method: "POST"
      });
      setSaveMessage(payload.message);
      setOpenActionItemReviewId(null);
      setActionItemDraft(null);
      await refreshActionItemDerivedViews(actionItem.meetingId);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not accept the action item review");
    } finally {
      setActionItemPendingId(null);
    }
  }

  async function saveActionItemReview(actionItem: ActionItem) {
    if (!actionItemDraft) {
      return;
    }

    setActionItemPendingId(actionItem.id);
    setSaveError("");
    setSaveMessage("");

    try {
      const payload = await apiRequest<{ message: string }>(`/action-items/${actionItem.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: actionItemDraft.title,
          description: actionItemDraft.description,
          doerEmployeeId: actionItemDraft.doerEmployeeId || null,
          doerName: actionItemDraft.doerEmployeeId ? null : (actionItemDraft.doerName.trim() || null),
          reportTo: actionItemDraft.reportTo.map((person) => ({
            employeeId: person.employeeId || null,
            name: person.employeeId
              ? employees.find((employee) => employee.id === person.employeeId)?.name ?? person.name
              : person.name.trim(),
            kind: person.kind
          })),
          deadlineText: actionItemDraft.deadlineText.trim() || null,
          deadlineAt: actionItemDraft.deadlineAt ? new Date(actionItemDraft.deadlineAt).toISOString() : null,
          howTo: actionItemDraft.howToText
            .split("\n")
            .map((item) => item.trim())
            .filter(Boolean),
          howNotTo: actionItemDraft.howNotToText
            .split("\n")
            .map((item) => item.trim())
            .filter(Boolean),
          reviewNote: actionItemDraft.reviewNote.trim() || null
        })
      });
      setSaveMessage(payload.message);
      setOpenActionItemReviewId(null);
      setActionItemDraft(null);
      await refreshActionItemDerivedViews(actionItem.meetingId);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not update the action item");
    } finally {
      setActionItemPendingId(null);
    }
  }

  function startAddEmployeeFromSuggestion(identity: SpeakerIdentity) {
    const suggestedDepartment = departments.find(
      (department) => department.id === identity.departmentId || department.name === identity.resolvedDepartment
    );

    setEmployeeFormState({
      name: identity.missingEmployeeName ?? identity.assignedName ?? "",
      email: "",
      departmentId: suggestedDepartment?.id ?? "",
      position: "",
      location: "",
      timezone: "",
      expertiseTagsText: "",
      projectKeywordsText: "",
      profileSummary: "",
      managerId: adminEmployee?.id ?? ""
    });
    setOpenReasonId(null);
    setActiveView("addEmployee");
    setSaveMessage("Employee form prefilled from meeting speaker suggestion.");
    setSaveError("");
  }

  async function saveEmployeeChanges() {
    if (!selectedEmployee || !editDraft) {
      return;
    }

    setSaveError("");
    setSaveMessage("");

    try {
      await apiRequest<{ employee: Employee }>(`/employees/${selectedEmployee.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editDraft.name,
          email: editDraft.email,
          departmentId: editDraft.departmentId,
          position: editDraft.position,
          location: editDraft.location,
          timezone: editDraft.timezone,
          expertiseTags: parseTagList(editDraft.expertiseTagsText),
          projectKeywords: parseTagList(editDraft.projectKeywordsText),
          profileSummary: editDraft.profileSummary,
          managerId: editDraft.managerId || null
        })
      });

      setSaveMessage("Employee updated.");
      await loadEmployees();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save changes");
    }
  }

  async function handleConnect(connection: Connection) {
    if (!connection.source || !connection.target) {
      return;
    }

    const targetEmployee = employees.find((employee) => employee.id === connection.target);

    if (!targetEmployee || targetEmployee.isSeedAdmin) {
      setSaveError("The admin must remain the top node in the hierarchy.");
      return;
    }

    try {
      setSaveError("");
      await apiRequest<{ employee: Employee }>(`/employees/${connection.target}`, {
        method: "PATCH",
        body: JSON.stringify({
          managerId: connection.source
        })
      });

      setSaveMessage("Hierarchy updated.");
      await loadEmployees();
      setSelectedEmployeeId(connection.target);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not update hierarchy");
    }
  }

  async function deleteEmployee(employee: Employee) {
    if (employee.isSeedAdmin) {
      setSaveError("The admin cannot be removed.");
      return;
    }

    const confirmed = window.confirm(
      `Remove ${employee.name} from the roster? Direct reports will move to ${employees.find((candidate) => candidate.id === employee.managerId)?.name ?? "the top level"}.`
    );

    if (!confirmed) {
      return;
    }

    setSaveError("");
    setSaveMessage("");

    try {
      await apiRequest<{ deletedEmployeeId: string }>(`/employees/${employee.id}`, {
        method: "DELETE"
      });

      setSaveMessage("Employee removed.");
      if (selectedEmployeeId === employee.id) {
        setSelectedEmployeeId(null);
      }
      await loadEmployees();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not remove employee");
    }
  }

  function logout() {
    localStorage.removeItem("admin-session-token");
    localStorage.removeItem("admin-email");
    localStorage.removeItem("employee-token");
    localStorage.removeItem("employee-email");
    localStorage.removeItem("session-role");
    setAdminSessionToken("");
    setAdminEmailInput("");
    setEmployeeToken("");
    setEmployeeEmailInput("");
    setEmployeeSession(null);
    setEmployeeWorkspace(null);
    setSessionRole(null);
    setIsAuthenticated(false);
    setDepartments([]);
    setEmployees([]);
    setMeetings([]);
    setSelectedEmployeeId(null);
    setSelectedMeetingId(null);
    setSelectedMeeting(null);
    setSelectedMeetingUtterances([]);
    setSelectedMeetingSpeakerIdentities([]);
    setEmployeeWorkspace(null);
    setAdminChatThreads([]);
    setAdminChatThread(null);
    setAdminChatSelectedThreadId(null);
    setAdminChatSelectedMessageId(null);
    setAdminChatDraft("");
    setAdminNotifications([]);
    setAdminNotificationUnreadCount(0);
    setEmployeeNotifications([]);
    setEmployeeNotificationUnreadCount(0);
    setEmployeeChatThreads([]);
    setEmployeeChatThread(null);
    setEmployeeChatSelectedThreadId(null);
    setEmployeeChatSelectedMessageId(null);
    setEmployeeChatDraft("");
    setSessionError("");
  }

  if (!isAuthenticated) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <p className="eyebrow">{authInputMode === "admin" ? "Admin Access" : "Employee Access"}</p>
          <h1>Employee hierarchy workspace</h1>
          <p className="lead">
            Admins can manage the full meeting intelligence workspace and chat with company-wide context. Employees can sign in with email to see their projects, team work, and their scoped assistant.
          </p>
          <div className="auth-mode-toggle">
            <button
              type="button"
              className={authInputMode === "admin" ? "nav-button nav-button-active auth-mode-button" : "nav-button auth-mode-button"}
              onClick={() => setAuthInputMode("admin")}
            >
              Admin
            </button>
            <button
              type="button"
              className={authInputMode === "employee" ? "nav-button nav-button-active auth-mode-button" : "nav-button auth-mode-button"}
              onClick={() => setAuthInputMode("employee")}
            >
              Employee
            </button>
          </div>
          {authInputMode === "admin" ? (
            <form className="auth-form" onSubmit={handleAdminLogin}>
              <label>
                Admin email
                <input
                  type="email"
                  value={adminEmailInput}
                  onChange={(event) => setAdminEmailInput(event.target.value)}
                  placeholder="admin@company.com"
                />
              </label>
              <button type="submit">Enter admin workspace</button>
            </form>
          ) : (
            <form className="auth-form" onSubmit={handleEmployeeLogin}>
              <label>
                Work email
                <input
                  value={employeeEmailInput}
                  onChange={(event) => setEmployeeEmailInput(event.target.value)}
                  placeholder="name@company.com"
                />
              </label>
              <button type="submit">Enter employee workspace</button>
            </form>
          )}
          {sessionError ? <p className="error-message">{sessionError}</p> : null}
        </section>
      </main>
    );
  }

  if (sessionRole === "employee") {
    const employeeBundles =
      employeeView === "myProjects"
        ? employeeWorkspace?.myProjects ?? []
        : employeeView === "teamProjects"
          ? employeeWorkspace?.teamProjects ?? []
          : [];

    return (
      <main className="app-shell">
        <header className="app-header employee-header">
          <div className="header-hero">
            <div>
              <p className="eyebrow">Employee Workspace</p>
              <h1>{employeeSession?.name ?? employeeWorkspace?.employee.name ?? "Employee"}</h1>
              <p className="sidebar-copy">
                Track projects, see subordinate work, review notifications, and use chat-first completion for action items.
              </p>
            </div>
            <div className="header-admin-row">
              <div className="sidebar-card header-admin-card">
                <p className="sidebar-label">Signed in as</p>
                <strong>{employeeWorkspace?.employee.name ?? employeeSession?.name ?? "Employee"}</strong>
                <span>{employeeWorkspace?.employee.position ?? employeeSession?.position ?? ""}</span>
                <span>{employeeWorkspace?.employee.department ?? employeeSession?.department ?? ""}</span>
              </div>
              <button className="ghost-button header-logout" onClick={logout}>
                Log out
              </button>
            </div>
          </div>
          <nav className="header-nav">
            <button
              className={employeeView === "myProjects" ? "nav-button nav-button-active" : "nav-button"}
              onClick={() => setEmployeeView("myProjects")}
            >
              My projects
            </button>
            <button
              className={employeeView === "teamProjects" ? "nav-button nav-button-active" : "nav-button"}
              onClick={() => setEmployeeView("teamProjects")}
            >
              Team projects
            </button>
            <button
              className={employeeView === "chat" ? "nav-button nav-button-active" : "nav-button"}
              onClick={() => setEmployeeView("chat")}
            >
              Chat
              {employeeNotificationUnreadCount > 0 ? ` (${employeeNotificationUnreadCount})` : ""}
            </button>
          </nav>
        </header>

        <section className="content">
          <header className="topbar">
            <div>
              <p className="eyebrow">
                {employeeView === "myProjects"
                  ? "My Work"
                  : employeeView === "teamProjects"
                    ? "Team Work"
                    : "Assistant"}
              </p>
              <h2>
                {employeeView === "myProjects"
                  ? "Projects assigned to you"
                  : employeeView === "teamProjects"
                    ? "Subordinate and speaker-linked projects"
                    : "Employee chatbot"}
              </h2>
            </div>
            <div className="status-cluster">
              {employeeView !== "chat" ? (
                <span className="status-pill">
                  {employeeView === "myProjects"
                    ? `${employeeWorkspace?.myProjects.length ?? 0} project groups`
                    : `${employeeWorkspace?.teamProjects.length ?? 0} project groups`}
                </span>
              ) : (
                <span className="status-pill">{employeeChatThreads.length} threads</span>
              )}
              <span className="status-pill">{employeeWorkspace?.subordinates.length ?? 0} subordinates</span>
              {employeeWorkspaceLoading || employeeChatLoading ? <span className="status-pill">Syncing</span> : null}
            </div>
          </header>

          {employeeView !== "chat" ? (
            <section className="workspace-overview employee-workspace-overview">
              <article className="workspace-card workspace-card-primary">
                <span className="workspace-card-label">Open items</span>
                <strong>
                  {employeeBundles.reduce(
                    (total, bundle) => total + bundle.actionItems.filter((item) => item.completionStatus === "incomplete").length,
                    0
                  )}
                </strong>
                <p>Incomplete action items due across the current view.</p>
              </article>
              <article className="workspace-card">
                <span className="workspace-card-label">Completed</span>
                <strong>
                  {employeeBundles.reduce(
                    (total, bundle) => total + bundle.actionItems.filter((item) => item.completionStatus === "completed").length,
                    0
                  )}
                </strong>
                <p>Finished action items in this view.</p>
              </article>
              <article className="workspace-card">
                <span className="workspace-card-label">Nearest deadline</span>
                <strong>
                  {employeeBundles.find((bundle) => bundle.sortDeadlineAt)?.sortDeadlineAt
                    ? formatDate(employeeBundles.find((bundle) => bundle.sortDeadlineAt)!.sortDeadlineAt!)
                    : "No deadline"}
                </strong>
                <p>Projects are ordered so the nearest due work stays at the top.</p>
              </article>
              <article className="workspace-card">
                <span className="workspace-card-label">Scope</span>
                <strong>{employeeView === "myProjects" ? "Own work" : "Subordinates + speaker-assigned work"}</strong>
                <p>
                  {employeeView === "myProjects"
                    ? "Projects made up of your assigned action items."
                    : "Projects containing your direct and indirect reports plus action items you assigned as a speaker."}
                </p>
              </article>
            </section>
          ) : (
            <section className="workspace-overview employee-workspace-overview">
              <article className="workspace-card workspace-card-primary">
                <span className="workspace-card-label">Accessible scope</span>
                <strong>{employeeWorkspace?.employee.name ?? "Employee"} + team</strong>
                <p>Ask about your work and the projects and action items of your direct and indirect reports.</p>
              </article>
              <article className="workspace-card">
                <span className="workspace-card-label">Stored threads</span>
                <strong>{employeeChatThreads.length}</strong>
                <p>Each thread keeps its own history so you can return to earlier conversations.</p>
              </article>
              <article className="workspace-card">
                <span className="workspace-card-label">Verification flow</span>
                <strong>Preview then confirm</strong>
                <p>The bot asks follow-up questions before it offers to mark an action item complete.</p>
              </article>
              <article className="workspace-card">
                <span className="workspace-card-label">Subordinates</span>
                <strong>{employeeWorkspace?.subordinates.length ?? 0}</strong>
                <p>Your accessible team context includes direct and indirect reports.</p>
              </article>
            </section>
          )}

          {sessionError ? <div className="error-banner">{sessionError}</div> : null}

          {employeeView === "chat" ? (
          <ChatWorkspace
              title="Employee chat"
              description="Ask about your action items, your projects, and the work of your direct and indirect reports."
              threads={employeeChatThreads}
              threadLoading={employeeChatLoading}
              selectedThreadId={employeeChatSelectedThreadId}
              threadPayload={employeeChatThread}
              messageDraft={employeeChatDraft}
              onMessageDraftChange={setEmployeeChatDraft}
              onSelectThread={(threadId) => {
                setEmployeeChatSelectedThreadId(threadId);
                void loadEmployeeChatThread(threadId);
              }}
              onCreateThread={() => void createEmployeeChatThread()}
              onSendMessage={() => void sendEmployeeChatMessage()}
              sendPending={employeeChatSendPending}
              selectedMessageId={employeeChatSelectedMessageId}
              onSelectMessage={setEmployeeChatSelectedMessageId}
              onConfirmPendingAction={(actionId) => void confirmEmployeeChatPendingAction(actionId)}
              onCancelPendingAction={(actionId) => void cancelEmployeeChatPendingAction(actionId)}
              pendingActionId={employeeChatPendingActionId}
              notifications={employeeNotifications.filter((notification) => !notification.dismissedAt)}
              unreadNotifications={employeeNotificationUnreadCount}
              onDismissNotification={(notificationId) => void dismissEmployeeNotificationFromUi(notificationId)}
              dismissPendingId={employeeNotificationPendingId}
              onOpenNotificationActionItem={(actionItemId) => void openEmployeeNotificationActionItem(actionItemId)}
              onOpenNotificationChatThread={(threadId) => void openEmployeeNotificationChatThread(threadId)}
            />
          ) : (
            <section className="panel">
              <div className="employee-project-list">
                {employeeBundles.length > 0 ? (
                  employeeBundles.map((bundle) => (
                    <EmployeeProjectBundleCard
                      key={bundle.project?.id ?? `standalone-${bundle.actionItems[0]?.id ?? Math.random()}`}
                      bundle={bundle}
                      employees={employees}
                      onOpenCompletionChat={(actionItem) => void toggleEmployeeActionItemCompletion(actionItem)}
                      completionPendingId={employeeCompletionPendingId}
                      currentEmployeeId={employeeWorkspace?.employee.id ?? employeeSession?.id ?? ""}
                    />
                  ))
                ) : (
                  <div className="empty-state">
                    {employeeWorkspaceLoading
                      ? "Loading projects..."
                      : employeeView === "myProjects"
                        ? "No projects are assigned to you yet."
                        : "No subordinate or speaker-linked projects were found yet."}
                  </div>
                )}
              </div>
            </section>
          )}
        </section>
      </main>
    );
  }

  return (
    <ReactFlowProvider>
      <main className="app-shell">
        <header className="app-header">
          <div className="header-hero">
            <div>
              <p className="eyebrow">Admin Only</p>
              <h1>People Ops Console</h1>
              <p className="sidebar-copy">
                Manage the hierarchy, upload MP4 meetings, and inspect diarized utterances as Deepgram processes them.
              </p>
            </div>
            <div className="header-admin-row">
              <div className="sidebar-card header-admin-card">
                <p className="sidebar-label">Current admin</p>
                <strong>{adminEmployee?.name ?? "Admin"}</strong>
                <span>{adminEmployee?.position ?? "Administrator"}</span>
                <span>{adminEmployee?.department ?? "Leadership"}</span>
              </div>
              <button className="ghost-button header-logout" onClick={logout}>
                Log out
              </button>
            </div>
          </div>

          <nav className="header-nav">
            <button
              className={activeView === "employees" ? "nav-button nav-button-active" : "nav-button"}
              onClick={() => setActiveView("employees")}
            >
              Current Employees
            </button>
            <button
              className={activeView === "addEmployee" ? "nav-button nav-button-active" : "nav-button"}
              onClick={() => setActiveView("addEmployee")}
            >
              Add Employee
            </button>
            <button
              className={activeView === "departments" ? "nav-button nav-button-active" : "nav-button"}
              onClick={() => setActiveView("departments")}
            >
              Departments
            </button>
            <button
              className={activeView === "uploadMeeting" ? "nav-button nav-button-active" : "nav-button"}
              onClick={() => setActiveView("uploadMeeting")}
            >
              Upload Meeting
            </button>
            <button
              className={activeView === "meetings" ? "nav-button nav-button-active" : "nav-button"}
              onClick={() => setActiveView("meetings")}
            >
              Past Meetings
            </button>
            <button
              className={activeView === "employeeActionItems" ? "nav-button nav-button-active" : "nav-button"}
              onClick={() => setActiveView("employeeActionItems")}
            >
              Employee Action Items
            </button>
            <button
              className={activeView === "actionItemGraph" ? "nav-button nav-button-active" : "nav-button"}
              onClick={() => setActiveView("actionItemGraph")}
            >
              Action Items Graph
            </button>
            <button
              className={activeView === "adminChat" ? "nav-button nav-button-active" : "nav-button"}
              onClick={() => setActiveView("adminChat")}
            >
              Admin Chat
              {adminNotificationUnreadCount > 0 ? ` (${adminNotificationUnreadCount})` : ""}
            </button>
          </nav>
        </header>

        <section className="content">
          <header className="topbar">
            <div>
              <p className="eyebrow">Workspace</p>
              <h2>{titleForView(activeView)}</h2>
            </div>
            <div className="status-cluster">
              <span className="status-pill">{departments.length} departments</span>
              <span className="status-pill">{employees.length} employees</span>
              <span className="status-pill">{meetings.length} meetings</span>
              <span className="status-pill">{adminNotificationUnreadCount} notifications</span>
              {departmentsLoading ||
              employeesLoading ||
              meetingsLoading ||
              meetingDetailLoading ||
              meetingInsightsLoading ||
              meetingGraphLoading ||
              globalActionItemsLoading ||
              globalActionGraphLoading ||
              adminChatLoading ||
              adminNotificationsLoading ? (
                <span className="status-pill">Syncing</span>
              ) : null}
            </div>
          </header>

          <section className="workspace-overview">
            <article className="workspace-card workspace-card-primary">
              <span className="workspace-card-label">Meetings</span>
              <strong>{workspaceStats.meetings}</strong>
              <p>{workspaceStats.completedMeetings} completed and ready for review.</p>
            </article>
            <article className="workspace-card">
              <span className="workspace-card-label">Action items</span>
              <strong>{workspaceStats.actionItems}</strong>
              <p>Explicit asks and commitments extracted across all meetings.</p>
            </article>
            <article className="workspace-card">
              <span className="workspace-card-label">Projects</span>
              <strong>{workspaceStats.projects}</strong>
              <p>Cross-meeting clusters grouped by owner and topic.</p>
            </article>
            <article className="workspace-card">
              <span className="workspace-card-label">People system</span>
              <strong>
                {workspaceStats.employees} people / {workspaceStats.departments} departments
              </strong>
              <p>The org chart, meeting intelligence, and action graph now share the same roster.</p>
            </article>
          </section>

          {saveMessage ? <div className="success-banner">{saveMessage}</div> : null}
          {saveError ? <div className="error-banner">{saveError}</div> : null}

          {activeView === "addEmployee" ? (
            <section className="panel panel-form">
              <h3>Add a new employee</h3>
              <p className="panel-copy">
                Every new employee can be placed directly into the reporting structure during creation.
              </p>
              <form className="employee-form" onSubmit={handleAddEmployee}>
                <label>
                  Full name
                  <input
                    required
                    value={employeeFormState.name}
                    onChange={(event) =>
                      setEmployeeFormState((current) => ({ ...current, name: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Email
                  <input
                    required
                    type="email"
                    value={employeeFormState.email}
                    onChange={(event) =>
                      setEmployeeFormState((current) => ({ ...current, email: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Department
                  <select
                    required
                    value={employeeFormState.departmentId}
                    onChange={(event) =>
                      setEmployeeFormState((current) => ({ ...current, departmentId: event.target.value }))
                    }
                  >
                    <option value="">Select department</option>
                    {departments.map((department) => (
                      <option key={department.id} value={department.id}>
                        {department.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Position
                  <input
                    required
                    value={employeeFormState.position}
                    onChange={(event) =>
                      setEmployeeFormState((current) => ({ ...current, position: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Location
                  <input
                    required
                    value={employeeFormState.location}
                    onChange={(event) =>
                      setEmployeeFormState((current) => ({ ...current, location: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Timezone
                  <input
                    value={employeeFormState.timezone}
                    onChange={(event) =>
                      setEmployeeFormState((current) => ({ ...current, timezone: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Expertise tags
                  <input
                    placeholder="security, mlops, compliance"
                    value={employeeFormState.expertiseTagsText}
                    onChange={(event) =>
                      setEmployeeFormState((current) => ({
                        ...current,
                        expertiseTagsText: event.target.value
                      }))
                    }
                  />
                </label>
                <label>
                  Project keywords
                  <input
                    placeholder="fedramp, onboarding, modelops"
                    value={employeeFormState.projectKeywordsText}
                    onChange={(event) =>
                      setEmployeeFormState((current) => ({
                        ...current,
                        projectKeywordsText: event.target.value
                      }))
                    }
                  />
                </label>
                <label className="wide-field">
                  Profile summary
                  <textarea
                    rows={4}
                    value={employeeFormState.profileSummary}
                    onChange={(event) =>
                      setEmployeeFormState((current) => ({
                        ...current,
                        profileSummary: event.target.value
                      }))
                    }
                  />
                </label>
                <label>
                  Manager
                  <select
                    value={employeeFormState.managerId}
                    onChange={(event) =>
                      setEmployeeFormState((current) => ({ ...current, managerId: event.target.value }))
                    }
                  >
                    <option value="">Default to admin</option>
                    {employees.map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.name} - {employee.position}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit">Create employee</button>
              </form>
            </section>
          ) : null}

          {activeView === "uploadMeeting" ? (
            <section className="panel panel-form">
              <h3>Upload a meeting recording</h3>
              <p className="panel-copy">
                Upload an MP4 file and the backend will immediately start Deepgram diarization with utterance segmentation.
              </p>
              <form className="meeting-form" onSubmit={handleMeetingUpload}>
                <label>
                  Meeting title
                  <input
                    required
                    value={meetingFormState.title}
                    onChange={(event) =>
                      setMeetingFormState((current) => ({ ...current, title: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Organizer
                  <input
                    value={meetingFormState.organizer}
                    onChange={(event) =>
                      setMeetingFormState((current) => ({ ...current, organizer: event.target.value }))
                    }
                  />
                </label>
                <label>
                  Meeting time
                  <input
                    required
                    type="datetime-local"
                    value={meetingFormState.meetingAt}
                    onChange={(event) =>
                      setMeetingFormState((current) => ({ ...current, meetingAt: event.target.value }))
                    }
                  />
                </label>
                <label>
                  MP4 recording
                  <input
                    required
                    type="file"
                    accept=".mp4,video/mp4"
                    onChange={(event) => setMeetingFile(event.target.files?.[0] ?? null)}
                  />
                </label>
                <button type="submit">Upload and transcribe</button>
              </form>
            </section>
          ) : null}

          {activeView === "departments" ? (
            <section className="departments-layout">
              <section className="panel panel-form">
                <h3>Add a department</h3>
                <p className="panel-copy">
                  Departments added here become selectable everywhere in the employee workflow.
                </p>
                <form className="department-form" onSubmit={handleAddDepartment}>
                  <label>
                    Department name
                    <input
                      required
                      value={departmentFormName}
                      onChange={(event) => setDepartmentFormName(event.target.value)}
                    />
                  </label>
                  <button type="submit">Create department</button>
                </form>
              </section>

              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h3>Current departments</h3>
                    <p className="panel-copy">These are the options shown in the employee department dropdown.</p>
                  </div>
                </div>
                <div className="department-list">
                  {departments.map((department) => (
                    <article key={department.id} className="department-card">
                      <strong>{department.name}</strong>
                      <span>Created {formatDate(department.createdAt)}</span>
                    </article>
                  ))}
                  {departments.length === 0 ? (
                    <div className="empty-state">No departments added yet.</div>
                  ) : null}
                </div>
              </section>
            </section>
          ) : null}

          {activeView === "employees" ? (
            <section className="employees-layout">
              <div className="panel graph-panel">
                <div className="panel-header">
                  <div>
                    <h3>Editable hierarchy graph</h3>
                    <p className="panel-copy">
                      Connect a manager node to an employee node to update reporting lines.
                    </p>
                  </div>
                </div>
                <div className="graph-shell">
                  <ReactFlow<EmployeeFlowNode, Edge>
                    nodes={nodes}
                    edges={edges}
                    nodeTypes={nodeTypes}
                    onNodesChange={onNodesChange}
                    onEdgesChange={onEdgesChange}
                    onConnect={handleConnect}
                    fitView
                    onNodeClick={(_event, node) => setSelectedEmployeeId(node.id)}
                  >
                    <Background gap={20} size={1} color="#d9d9ce" />
                    <Controls />
                  </ReactFlow>
                </div>
              </div>

              <aside className="panel details-panel">
                <h3>Employee details</h3>
                {selectedEmployee ? (
                  <>
                    <p className="panel-copy">
                      {selectedEmployee.isSeedAdmin
                        ? "The admin record is locked to the top of the chart."
                        : "Update employee details and manager assignments here."}
                    </p>
                    <div className="detail-grid">
                      <label>
                        Name
                        <input
                          disabled={selectedEmployee.isSeedAdmin}
                          value={editDraft?.name ?? ""}
                          onChange={(event) =>
                            setEditDraft((current) => (current ? { ...current, name: event.target.value } : current))
                          }
                        />
                      </label>
                      <label>
                        Email
                        <input
                          disabled={selectedEmployee.isSeedAdmin}
                          type="email"
                          value={editDraft?.email ?? ""}
                          onChange={(event) =>
                            setEditDraft((current) => (current ? { ...current, email: event.target.value } : current))
                          }
                        />
                      </label>
                      <label>
                        Department
                        <select
                          disabled={selectedEmployee.isSeedAdmin}
                          value={editDraft?.departmentId ?? ""}
                          onChange={(event) =>
                            setEditDraft((current) =>
                              current ? { ...current, departmentId: event.target.value } : current
                            )
                          }
                        >
                          <option value="">Select department</option>
                          {departments.map((department) => (
                            <option key={department.id} value={department.id}>
                              {department.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Position
                        <input
                          disabled={selectedEmployee.isSeedAdmin}
                          value={editDraft?.position ?? ""}
                          onChange={(event) =>
                            setEditDraft((current) =>
                              current ? { ...current, position: event.target.value } : current
                            )
                          }
                        />
                      </label>
                      <label>
                        Location
                        <input
                          disabled={selectedEmployee.isSeedAdmin}
                          value={editDraft?.location ?? ""}
                          onChange={(event) =>
                            setEditDraft((current) => (current ? { ...current, location: event.target.value } : current))
                          }
                        />
                      </label>
                      <label>
                        Timezone
                        <input
                          disabled={selectedEmployee.isSeedAdmin}
                          value={editDraft?.timezone ?? ""}
                          onChange={(event) =>
                            setEditDraft((current) => (current ? { ...current, timezone: event.target.value } : current))
                          }
                        />
                      </label>
                      <label>
                        Expertise tags
                        <input
                          disabled={selectedEmployee.isSeedAdmin}
                          value={editDraft?.expertiseTagsText ?? ""}
                          onChange={(event) =>
                            setEditDraft((current) =>
                              current ? { ...current, expertiseTagsText: event.target.value } : current
                            )
                          }
                        />
                      </label>
                      <label>
                        Project keywords
                        <input
                          disabled={selectedEmployee.isSeedAdmin}
                          value={editDraft?.projectKeywordsText ?? ""}
                          onChange={(event) =>
                            setEditDraft((current) =>
                              current ? { ...current, projectKeywordsText: event.target.value } : current
                            )
                          }
                        />
                      </label>
                      <label className="wide-field">
                        Profile summary
                        <textarea
                          disabled={selectedEmployee.isSeedAdmin}
                          rows={4}
                          value={editDraft?.profileSummary ?? ""}
                          onChange={(event) =>
                            setEditDraft((current) =>
                              current ? { ...current, profileSummary: event.target.value } : current
                            )
                          }
                        />
                      </label>
                      <label>
                        Reports to
                        <select
                          disabled={selectedEmployee.isSeedAdmin}
                          value={editDraft?.managerId ?? ""}
                          onChange={(event) =>
                            setEditDraft((current) =>
                              current ? { ...current, managerId: event.target.value } : current
                            )
                          }
                        >
                          <option value="">No manager</option>
                          {employees
                            .filter((employee) => employee.id !== selectedEmployee.id)
                            .map((employee) => (
                              <option key={employee.id} value={employee.id}>
                                {employee.name} - {employee.position}
                              </option>
                            ))}
                        </select>
                      </label>
                    </div>
                    <button
                      className="save-button"
                      disabled={selectedEmployee.isSeedAdmin}
                      onClick={saveEmployeeChanges}
                    >
                      Save changes
                    </button>
                    <div className="meta-block">
                      <span>Created {formatDate(selectedEmployee.createdAt)}</span>
                      <span>Updated {formatDate(selectedEmployee.updatedAt)}</span>
                    </div>
                  </>
                ) : (
                  <p className="panel-copy">Select a node to edit that employee.</p>
                )}
              </aside>

              <div className="panel roster-panel">
                <div className="panel-header">
                  <div>
                    <h3>Current roster</h3>
                    <p className="panel-copy">
                      Scan every employee and the reporting chain currently stored in Postgres.
                    </p>
                  </div>
                </div>
                <div className="table-shell">
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Department</th>
                        <th>Position</th>
                        <th>Manager</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {employees.map((employee) => {
                        const managerName =
                          employees.find((candidate) => candidate.id === employee.managerId)?.name ?? "Top level";

                        return (
                          <tr key={employee.id} onClick={() => setSelectedEmployeeId(employee.id)}>
                            <td>
                              <strong>{employee.name}</strong>
                              <span>{employee.email}</span>
                            </td>
                            <td>{employee.department}</td>
                            <td>{employee.position}</td>
                            <td>{managerName}</td>
                            <td className="row-actions">
                              <button
                                type="button"
                                className="danger-button"
                                disabled={employee.isSeedAdmin}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void deleteEmployee(employee);
                                }}
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          ) : null}

          {activeView === "employeeActionItems" ? (
            <section className="meetings-layout">
              <div className="panel meetings-list-panel">
                <div className="panel-header">
                  <div>
                    <h3>Employee action items</h3>
                    <p className="panel-copy">
                      Explicit asks and commitments are grouped by resolved doer, with proof attached to every item.
                    </p>
                  </div>
                  <button type="button" className="secondary-button" onClick={() => void loadGlobalActionItems()}>
                    Refresh
                  </button>
                </div>

                {globalActionItems ? (
                  <div className="meeting-list">
                    {globalActionItems.employees.map((group) => (
                      <article
                        key={group.employee.id}
                        className={
                          selectedActionOwnerKey === `emp:${group.employee.id}` ? "meeting-card meeting-card-selected" : "meeting-card"
                        }
                        onClick={() => setSelectedActionOwnerKey(`emp:${group.employee.id}`)}
                      >
                        <div className="meeting-card-top">
                          <strong>{group.employee.name}</strong>
                          <span>{group.actionItems.length} items</span>
                        </div>
                        <span>
                          {group.employee.position} | {group.employee.department}
                        </span>
                        <span>{group.projects.length} related projects</span>
                      </article>
                    ))}
                    {globalActionItems.unresolvedDoers.map((group) => (
                      <article
                        key={group.label}
                        className={
                          selectedActionOwnerKey === `unresolved:${group.label}` ? "meeting-card meeting-card-selected" : "meeting-card"
                        }
                        onClick={() => setSelectedActionOwnerKey(`unresolved:${group.label}`)}
                      >
                        <div className="meeting-card-top">
                          <strong>{group.label}</strong>
                          <span>{group.actionItems.length} items</span>
                        </div>
                        <span>Unresolved doer</span>
                        <span>{group.projects.length} related projects</span>
                      </article>
                    ))}
                    {globalActionItems.employees.length === 0 && globalActionItems.unresolvedDoers.length === 0 ? (
                      <div className="empty-state">No action items have been extracted yet.</div>
                    ) : null}
                  </div>
                ) : (
                  <div className="empty-state">Load a completed meeting to populate action items.</div>
                )}
              </div>

              <div className="panel meeting-detail-panel">
                <div className="panel-header">
                  <div>
                    <h3>Details</h3>
                    <p className="panel-copy">
                      Projects combine similar action items for the same doer across meetings.
                    </p>
                  </div>
                </div>

                {globalActionItems ? (
                  <div className="meeting-detail-content">
                    {selectedActionGroup ? (
                      <div className="speaker-identities-shell">
                        {"employee" in selectedActionGroup ? (
                          <>
                            <div className="utterance-header">
                              <span>{selectedActionGroup.employee.name}</span>
                              <span>{selectedActionGroup.actionItems.length} action items</span>
                            </div>
                            <div className="identity-fields">
                              <span>{selectedActionGroup.employee.position}</span>
                              <span>{selectedActionGroup.employee.department}</span>
                              <span>{selectedActionGroup.projects.length} projects</span>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="utterance-header">
                              <span>{selectedActionGroup.label}</span>
                              <span>{selectedActionGroup.actionItems.length} action items</span>
                            </div>
                            <div className="identity-fields">
                              <span>Unresolved doer</span>
                              <span>{selectedActionGroup.projects.length} projects</span>
                            </div>
                          </>
                        )}
                        {selectedActionGroup.actionItems.map((actionItem) => (
                          <ActionItemCardBlock
                            key={actionItem.id}
                            actionItem={actionItem}
                            employees={employees}
                            reviewOpen={openActionItemReviewId === actionItem.id}
                            reviewDraft={openActionItemReviewId === actionItem.id ? actionItemDraft : null}
                            pendingId={actionItemPendingId}
                            onToggleReview={() => openActionItemReview(actionItem)}
                            onAcceptReview={() => void acceptActionItemFlag(actionItem)}
                            onSaveReview={() => void saveActionItemReview(actionItem)}
                            onDraftChange={setActionItemDraft}
                          />
                        ))}
                        {selectedActionGroup.projects.length > 0 ? (
                          <div className="project-list">
                            {selectedActionGroup.projects.map((project) => (
                              <article key={project.id} className="project-card">
                                <strong>{project.title}</strong>
                                <p>{project.summary}</p>
                                <div className="identity-fields">
                                  <span>Start: {project.startAt ? formatDate(project.startAt) : "Unknown"}</span>
                                  <span>Latest: {project.latestAt ? formatDate(project.latestAt) : "Unknown"}</span>
                                </div>
                              </article>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <div className="empty-state">Select an employee or unresolved doer to see their action items.</div>
                    )}
                  </div>
                ) : (
                  <div className="empty-state">No action items are available yet.</div>
                )}
              </div>
            </section>
          ) : null}

          {activeView === "actionItemGraph" ? (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3>Global action graph</h3>
                  <p className="panel-copy">
                    Speakers connect to action items, doers, and aggregated projects across all meetings.
                  </p>
                </div>
                <button type="button" className="secondary-button" onClick={() => void loadGlobalActionGraph()}>
                  Refresh
                </button>
              </div>
              <ActionGraphPanel
                graph={globalActionGraph}
                emptyMessage="No global action graph is available yet."
              />
            </section>
          ) : null}

          {activeView === "adminChat" ? (
          <ChatWorkspace
              title="Admin chat"
              description="Ask about any meeting, employee, action item, or project, then confirm changes from preview cards before they apply."
              threads={adminChatThreads}
              threadLoading={adminChatLoading}
              selectedThreadId={adminChatSelectedThreadId}
              threadPayload={adminChatThread}
              messageDraft={adminChatDraft}
              onMessageDraftChange={setAdminChatDraft}
              onSelectThread={(threadId) => {
                setAdminChatSelectedThreadId(threadId);
                void loadAdminChatThread(threadId);
              }}
              onCreateThread={() => void createAdminChatThread()}
              onSendMessage={() => void sendAdminChatMessage()}
              sendPending={adminChatSendPending}
              selectedMessageId={adminChatSelectedMessageId}
              onSelectMessage={setAdminChatSelectedMessageId}
              onConfirmPendingAction={(actionId) => void confirmAdminChatPendingAction(actionId)}
              onCancelPendingAction={(actionId) => void cancelAdminChatPendingAction(actionId)}
              pendingActionId={adminChatPendingActionId}
              notifications={adminNotifications.filter((notification) => !notification.dismissedAt)}
              unreadNotifications={adminNotificationUnreadCount}
              onDismissNotification={(notificationId) => void dismissAdminNotificationFromUi(notificationId)}
              dismissPendingId={adminNotificationPendingId}
              onOpenNotificationActionItem={(actionItemId) => void openAdminNotificationActionItem(actionItemId)}
              onOpenNotificationMeeting={(meetingId) => void openAdminNotificationMeeting(meetingId)}
              onOpenNotificationChatThread={(threadId) => void openAdminNotificationChatThread(threadId)}
            />
          ) : null}

          {activeView === "meetings" ? (
            <section className="meetings-layout">
              <div className="panel meetings-list-panel">
                <div className="panel-header">
                  <div>
                    <h3>Uploaded meetings</h3>
                    <p className="panel-copy">
                      Meetings are ordered by meeting time, newest first, and update as Deepgram finishes processing.
                    </p>
                  </div>
                  <button type="button" className="secondary-button" onClick={() => void loadMeetings()}>
                    Refresh
                  </button>
                </div>
                <div className="meeting-list">
                  {meetings.map((meeting) => (
                    <article
                      key={meeting.id}
                      className={selectedMeetingId === meeting.id ? "meeting-card meeting-card-active" : "meeting-card"}
                    >
                      <div className="meeting-card-top">
                        <strong>{meeting.title}</strong>
                        <span className={`status-badge status-${meeting.status}`}>{meeting.status}</span>
                      </div>
                      <button
                        type="button"
                        className="meeting-select-button"
                        onClick={() => {
                          setSelectedMeetingId(meeting.id);
                          setShowMeetingGraph(false);
                        }}
                      >
                        <span>{formatDate(meeting.meetingAt)}</span>
                        <span>{meeting.organizer || "No organizer set"}</span>
                        <span>{meeting.sourceFilename}</span>
                        <span>
                          {meeting.utteranceCount} utterances | {meeting.actionItemCount} action items | {meeting.projectCount} projects
                        </span>
                        {meeting.summary ? <span>{meeting.summary}</span> : null}
                      </button>
                      <div className="meeting-card-actions">
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => {
                            setSelectedMeetingId(meeting.id);
                            setShowMeetingGraph(true);
                            void loadMeetingActionGraph(meeting.id);
                          }}
                        >
                          Open graph
                        </button>
                      </div>
                    </article>
                  ))}
                  {meetings.length === 0 ? (
                    <div className="empty-state">No meetings uploaded yet. Use the Upload Meeting tab to add one.</div>
                  ) : null}
                </div>
              </div>

              <div className="panel meeting-detail-panel">
                <div className="panel-header">
                  <div>
                    <h3>Meeting detail</h3>
                    <p className="panel-copy">
                      Once Deepgram completes, the transcript and diarized utterances appear here automatically.
                    </p>
                  </div>
                  {selectedMeeting ? (
                    <div className="action-row">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => void retryMeeting(selectedMeeting.id)}
                      >
                        Retry transcription
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={speakerRetryPending || selectedMeeting.speakerNamingStatus === "processing"}
                        onClick={() => void retrySpeakerResolution(selectedMeeting.id)}
                      >
                        {speakerRetryPending || selectedMeeting.speakerNamingStatus === "processing"
                          ? "Retrying speaker resolution..."
                          : "Retry speaker resolution"}
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => {
                          setShowMeetingGraph((current) => !current);
                          if (!showMeetingGraph) {
                            void loadMeetingActionGraph(selectedMeeting.id);
                          }
                        }}
                      >
                        {showMeetingGraph ? "Hide meeting graph" : "Open meeting graph"}
                      </button>
                      <button
                        type="button"
                        className="danger-button"
                        onClick={() => void deleteMeeting(selectedMeeting)}
                      >
                        Remove meeting
                      </button>
                    </div>
                  ) : null}
                </div>

                {selectedMeeting ? (
                  <div className="meeting-detail-content">
                    <div className="meeting-meta-grid">
                      <div>
                        <span className="meta-label">Title</span>
                        <strong>{selectedMeeting.title}</strong>
                      </div>
                      <div>
                        <span className="meta-label">Meeting time</span>
                        <strong>{formatDate(selectedMeeting.meetingAt)}</strong>
                      </div>
                      <div>
                        <span className="meta-label">Uploaded</span>
                        <strong>{formatDate(selectedMeeting.uploadedAt)}</strong>
                      </div>
                      <div>
                        <span className="meta-label">File size</span>
                        <strong>{formatBytes(selectedMeeting.fileSize)}</strong>
                      </div>
                      <div>
                        <span className="meta-label">Status</span>
                        <strong>{selectedMeeting.status}</strong>
                      </div>
                      <div>
                        <span className="meta-label">Utterances</span>
                        <strong>{selectedMeeting.utteranceCount}</strong>
                      </div>
                      <div>
                        <span className="meta-label">Speaker naming</span>
                        <strong>{selectedMeeting.speakerNamingStatus}</strong>
                      </div>
                      <div>
                        <span className="meta-label">Meeting insights</span>
                        <strong>{selectedMeeting.insightsStatus}</strong>
                      </div>
                    </div>

                    {selectedMeeting.processingError ? (
                      <div className="error-banner">{selectedMeeting.processingError}</div>
                    ) : null}
                    {selectedMeeting.speakerNamingError ? (
                      <div className="error-banner">{selectedMeeting.speakerNamingError}</div>
                    ) : null}
                    {selectedMeeting.insightsError ? (
                      <div className="error-banner">{selectedMeeting.insightsError}</div>
                    ) : null}

                    {selectedMeetingInsights?.summary ? (
                      <CollapsibleSection
                        title="Meeting summary"
                        meta={`${selectedMeetingInsights.summary.highlights.length} highlights`}
                      >
                        <div className="meeting-transcript">
                          <p>{selectedMeetingInsights.summary.summary}</p>
                          {selectedMeetingInsights.summary.highlights.length > 0 ? (
                            <div className="proof-section">
                              <strong>Highlights</strong>
                              <ul>
                                {selectedMeetingInsights.summary.highlights.map((item) => (
                                  <li key={item}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                        </div>
                      </CollapsibleSection>
                    ) : null}

                    <CollapsibleSection title="Transcript" meta={`${selectedMeeting.utteranceCount} utterances`} defaultOpen={false}>
                      <div className="meeting-transcript">
                        <p>
                          {selectedMeeting.transcript
                            ? selectedMeeting.transcript
                            : selectedMeeting.status === "failed"
                              ? "Transcription failed."
                              : "Deepgram is still processing this meeting."}
                        </p>
                      </div>
                    </CollapsibleSection>

                    <CollapsibleSection
                      title="Grouped speaker blocks"
                      meta={`${selectedMeetingInsights?.groupedSpeakers?.length ?? 0} speakers`}
                    >
                      {selectedMeetingInsights?.groupedSpeakers?.length ? (
                        <div className="speaker-identity-list">
                          {selectedMeetingInsights.groupedSpeakers.map((group) => (
                            <CollapsibleCard
                              key={`group-${group.speaker}`}
                              title={group.label ? `Speaker ${group.speaker}: ${group.label}` : `Speaker ${group.speaker}`}
                              meta={`${group.utteranceCount} utterances`}
                              defaultOpen={false}
                            >
                              <div className="identity-fields">
                                <span>Indexes: {group.utteranceIndexes.join(", ")}</span>
                                <span>
                                  {formatDuration(group.startSeconds)} - {formatDuration(group.endSeconds)}
                                </span>
                              </div>
                              <p>{group.transcript}</p>
                            </CollapsibleCard>
                          ))}
                        </div>
                      ) : (
                        <div className="empty-state">
                          {meetingInsightsLoading
                            ? "Meeting insights are still loading."
                            : "Grouped speaker blocks will appear after insights finish processing."}
                        </div>
                      )}
                    </CollapsibleSection>

                    <CollapsibleSection
                      title="Meeting action items"
                      meta={`${selectedMeetingInsights?.actionItems?.length ?? 0} items`}
                    >
                      {selectedMeetingInsights?.actionItems?.length ? (
                        <div className="speaker-identity-list">
                          {selectedMeetingInsights.actionItems.map((actionItem) => (
                            <ActionItemCardBlock
                              key={actionItem.id}
                              actionItem={actionItem}
                              employees={employees}
                              reviewOpen={openActionItemReviewId === actionItem.id}
                              reviewDraft={openActionItemReviewId === actionItem.id ? actionItemDraft : null}
                              pendingId={actionItemPendingId}
                              onToggleReview={() => openActionItemReview(actionItem)}
                              onAcceptReview={() => void acceptActionItemFlag(actionItem)}
                              onSaveReview={() => void saveActionItemReview(actionItem)}
                              onDraftChange={setActionItemDraft}
                            />
                          ))}
                        </div>
                      ) : (
                        <div className="empty-state">
                          {meetingInsightsLoading
                            ? "Action items are still loading."
                            : "No explicit action items were extracted for this meeting."}
                        </div>
                      )}
                    </CollapsibleSection>

                    <CollapsibleSection
                      title="Projects"
                      meta={`${selectedMeetingInsights?.projects?.length ?? 0} projects`}
                    >
                      {selectedMeetingInsights?.projects?.length ? (
                        <div className="speaker-identity-list">
                          {selectedMeetingInsights.projects.map((project) => (
                            <CollapsibleCard
                              key={project.id}
                              title={project.title}
                              meta={`${project.timeline.length} milestones`}
                              defaultOpen={false}
                            >
                              <p>{project.summary}</p>
                              <div className="identity-fields">
                                <span>Owner: {project.doerName ?? "Unknown"}</span>
                                <span>Start: {project.startAt ? formatDate(project.startAt) : "Unknown"}</span>
                                <span>Latest: {project.latestAt ? formatDate(project.latestAt) : "Unknown"}</span>
                              </div>
                            </CollapsibleCard>
                          ))}
                        </div>
                      ) : (
                        <div className="empty-state">
                          {meetingInsightsLoading
                            ? "Projects are still loading."
                            : "No projects have been assembled from this meeting yet."}
                        </div>
                      )}
                    </CollapsibleSection>

                    {showMeetingGraph ? (
                      <CollapsibleSection title="Meeting action graph" meta="speaker -> action item -> doer -> project">
                        <ActionGraphPanel
                          graph={selectedMeetingActionGraph}
                          emptyMessage="No meeting-specific graph is available yet."
                        />
                      </CollapsibleSection>
                    ) : null}

                    <CollapsibleSection title="Names identified" meta={`${identifiedNames.length} names`} defaultOpen={false}>
                      {identifiedNames.length > 0 ? (
                        <div className="identified-name-list">
                          {identifiedNames.map((name) => (
                            <CollapsibleCard
                              key={name.transcriptForm}
                              title={name.transcriptForm}
                              meta={`${name.utteranceIndexes.length} mention${name.utteranceIndexes.length === 1 ? "" : "s"}`}
                              defaultOpen={false}
                            >
                              <p>{name.reason}</p>
                              <div className="identity-fields">
                                <span>Utterances: {name.utteranceIndexes.join(", ")}</span>
                              </div>
                              {name.evidenceQuotes.length > 0 ? (
                                <div className="identity-fields">
                                  <span>Examples: {name.evidenceQuotes.slice(0, 2).join(" | ")}</span>
                                </div>
                              ) : null}
                            </CollapsibleCard>
                          ))}
                        </div>
                      ) : (
                        <div className="empty-state">
                          {selectedMeeting.speakerNamingStatus === "completed"
                            ? "No explicit names were extracted from the transcript."
                            : "Names will appear here after speaker resolution runs."}
                        </div>
                      )}
                    </CollapsibleSection>

                    <CollapsibleSection
                      title="Speaker naming agent"
                      meta={`${selectedMeetingSpeakerIdentities.length} speakers`}
                      defaultOpen={false}
                    >
                      {selectedMeetingSpeakerIdentities.length > 0 ? (
                        <div className="speaker-identity-list">
                          {selectedMeetingSpeakerIdentities.map((identity) => (
                            <CollapsibleCard
                              key={identity.id}
                              title={`Speaker ${identity.speaker}: ${identity.assignedName ?? "Unresolved"} (${identity.assignmentType})`}
                              meta={identity.confidence !== null ? `${Math.round(identity.confidence * 100)}%` : ""}
                              defaultOpen={false}
                            >
                              {(() => {
                                const reasonId = `identity-${identity.id}`;

                                return (
                                  <>
                              <div className="utterance-header">
                                <div className="choice-meta">
                                  <div className="info-wrap">
                                    <button
                                      type="button"
                                      className="info-button"
                                      onClick={() => setOpenReasonId((current) => (current === reasonId ? null : reasonId))}
                                    >
                                      Why?
                                    </button>
                                    {openReasonId === reasonId ? (
                                      <div className="reason-popover">{speakerReason(identity)}</div>
                                    ) : null}
                                  </div>
                                </div>
                              </div>
                              <p>{identity.reasoning ?? "No reasoning captured."}</p>
                              <div className="identity-fields">
                                <span>Name: {identity.assignmentType === "department" ? "NA" : (identity.assignedName ?? "NA")}</span>
                                <span>Position: {identity.assignmentType === "employee" ? identity.resolvedPosition : "NA"}</span>
                                <span>Department: {identity.resolvedDepartment}</span>
                              </div>
                              {identity.needsEmployeeAdd ? (
                                <button
                                  type="button"
                                  className="warning-chip warning-button"
                                  onClick={() => startAddEmployeeFromSuggestion(identity)}
                                >
                                  Add employee: {identity.missingEmployeeName ?? identity.assignedName}
                                </button>
                              ) : identity.assignmentType === "unresolved" ? (
                                <span className="warning-chip">Unknown current employee</span>
                              ) : null}
                              {identity.needsReview ? (
                                <button
                                  type="button"
                                  className="warning-chip warning-button"
                                  onClick={() => toggleVerifierWarning(identity)}
                                >
                                  Review flag
                                </button>
                              ) : null}
                              {openVerifierId === identity.id && identity.needsReview ? (
                                <div className="verifier-panel">
                                  <strong>Review reasons</strong>
                                  <p>{identity.reviewReasons.length > 0 ? identity.reviewReasons.join(" | ") : "No review reasons recorded."}</p>
                                  {identity.debug?.verification?.status === "warn" ? (
                                    <p>
                                      <strong>Verifier:</strong> {identity.debug.verification.summary}
                                    </p>
                                  ) : null}
                                  <div className="verifier-actions">
                                    <button
                                      type="button"
                                      className="secondary-button"
                                      disabled={verifierPendingId === identity.id}
                                      onClick={() => void acceptVerifierWarning(identity)}
                                    >
                                      {verifierPendingId === identity.id ? "Saving..." : "Accept"}
                                    </button>
                                    <button
                                      type="button"
                                      className="ghost-button"
                                      disabled={verifierPendingId === identity.id}
                                      onClick={() => {
                                        setVerifierChangeId((current) =>
                                          current === identity.id ? null : identity.id
                                        );
                                        setVerifierDraftEmployeeId(identity.employeeId ?? employees[0]?.id ?? "");
                                      }}
                                    >
                                      Change speaker
                                    </button>
                                  </div>
                                  {verifierChangeId === identity.id ? (
                                    <div className="verifier-change-row">
                                      <select
                                        value={verifierDraftEmployeeId}
                                        onChange={(event) => setVerifierDraftEmployeeId(event.target.value)}
                                      >
                                        <option value="">Select employee</option>
                                        {employees.map((employee) => (
                                          <option key={employee.id} value={employee.id}>
                                            {employee.name} | {employee.position}
                                          </option>
                                        ))}
                                      </select>
                                      <button
                                        type="button"
                                        className="secondary-button"
                                        disabled={verifierPendingId === identity.id || !verifierDraftEmployeeId}
                                        onClick={() => void changeSpeakerFromVerifier(identity)}
                                      >
                                        Apply change
                                      </button>
                                    </div>
                                  ) : null}
                                </div>
                              ) : null}
                                  </>
                                );
                              })()}
                            </CollapsibleCard>
                          ))}
                        </div>
                      ) : (
                        <div className="empty-state">
                          {selectedMeeting.speakerNamingStatus === "completed"
                            ? "The naming agent did not find enough evidence to assign names."
                            : "The naming agent is still analyzing the transcript."}
                        </div>
                      )}
                    </CollapsibleSection>

                    <CollapsibleSection
                      title="Diarized utterances"
                      meta={`${selectedMeetingUtterances.length} utterances`}
                      defaultOpen={false}
                    >
                      {selectedMeetingUtterances.length > 0 ? (
                        <div className="utterance-list">
                          {selectedMeetingUtterances.map((utterance) => (
                            <CollapsibleCard
                              key={utterance.id}
                              title={`${labelSpeaker(utterance.speaker, selectedMeetingSpeakerIdentities)} | ${formatDuration(utterance.startSeconds)} - ${formatDuration(utterance.endSeconds)}`}
                              meta={utterance.confidence !== null ? `${Math.round(utterance.confidence * 100)}% confidence` : ""}
                              defaultOpen={false}
                            >
                              {(() => {
                                const identity = selectedMeetingSpeakerIdentities.find(
                                  (item) => item.speaker === utterance.speaker
                                );
                                const display = speakerDisplay(identity);
                                const fallbackIdentity =
                                  identity ?? {
                                    id: "missing",
                                    meetingId: selectedMeeting.id,
                                    speaker: utterance.speaker ?? -1,
                                    assignmentType: "unresolved" as const,
                                    employeeId: null,
                                    departmentId: null,
                                    assignedName: null,
                                    resolvedPosition: "NA",
                                    resolvedDepartment: "NA",
                                    needsEmployeeAdd: false,
                                    missingEmployeeName: null,
                                    confidence: null,
                                    source: "llm",
                                    basis: null,
                                    reasoning: "No speaker reasoning recorded for this utterance.",
                                    evidence: [],
                                    needsReview: false,
                                    reviewStatus: "accepted" as const,
                                    reviewReasons: [],
                                    debug: {
                                      extractedNames: []
                                    },
                                    createdAt: selectedMeeting.createdAt,
                                    updatedAt: selectedMeeting.updatedAt
                                  };
                                const reasonId = `utterance-${utterance.id}`;

                                return (
                                  <>
                              <div className="utterance-header">
                                <div className="choice-meta">
                                  {utterance.speaker !== null ? (
                                    <div className="info-wrap">
                                      <button
                                        type="button"
                                        className="info-button"
                                        onClick={() => setOpenReasonId((current) => (current === reasonId ? null : reasonId))}
                                      >
                                        Why?
                                      </button>
                                      {openReasonId === reasonId ? (
                                        <div className="reason-popover">{speakerReason(fallbackIdentity)}</div>
                                      ) : null}
                                    </div>
                                  ) : null}
                                </div>
                              </div>
                              <div className="identity-fields">
                                <span>Name: {display.name}</span>
                                <span>Position: {display.position}</span>
                                <span>Department: {display.department}</span>
                              </div>
                              {identity?.needsEmployeeAdd ? (
                                <button
                                  type="button"
                                  className="warning-chip warning-button"
                                  onClick={() => startAddEmployeeFromSuggestion(identity)}
                                >
                                  Add employee: {identity.missingEmployeeName ?? identity.assignedName}
                                </button>
                              ) : identity?.needsReview ? (
                                <span className="warning-chip">Speaker review flag</span>
                              ) : identity?.assignmentType === "unresolved" ? (
                                <span className="warning-chip">Unknown current employee</span>
                              ) : null}
                              <p>{utterance.transcript}</p>
                                  </>
                                );
                              })()}
                            </CollapsibleCard>
                          ))}
                        </div>
                      ) : (
                        <div className="empty-state">
                          {selectedMeeting.status === "completed"
                            ? "No utterances were returned for this recording."
                            : "Utterances will appear here after processing completes."}
                        </div>
                      )}
                    </CollapsibleSection>
                  </div>
                ) : (
                  <div className="empty-state">Select a meeting to inspect its metadata and utterances.</div>
                )}
              </div>
            </section>
          ) : null}
        </section>
      </main>
    </ReactFlowProvider>
  );
}

export default App;
