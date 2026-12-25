import {
  isAgentMessage,
  type AgentMessage,
  type ChatMessage,
  type HandoffMessage,
  type RecordedStreamEvent,
  type StreamEvent,
  type TokenUsage,
  type TraceEdge,
  type TraceNode,
} from "../types.ts";

export const SIBLING_ABORT_ERROR_MESSAGE = "Aborted after sibling agent error";

export interface TimelineItem {
  readonly event: StreamEvent;
}

export interface ScheduledPlaybackItem {
  delayMs: number;
  elapsedMs: number;
  event: StreamEvent;
}

export interface StreamState {
  messages: ChatMessage[];
  traceNodes: TraceNode[];
  traceEdges: TraceEdge[];
  recordedEvents: RecordedStreamEvent[];
  timelineEvents: RecordedStreamEvent[];
  baseMessages: ChatMessage[];
  completedStepCount: number;
  isStreaming: boolean;
  error: string | null;
  totalUsage: TokenUsage | null;
  runDurationMs: number | null;
  activeAgents: string[];
  demoNotice: string | null;
  lastInput: string | null;
  activeTraceId: string | null;
  activeTraceLabel: string | null;
  scrubStep: number | null;
  endedWithUnexpectedEof?: boolean;
  unexpectedEofError?: string | null;
}

export function createInitialState(): StreamState {
  return {
    messages: [],
    traceNodes: [],
    traceEdges: [],
    recordedEvents: [],
    timelineEvents: [],
    baseMessages: [],
    completedStepCount: 0,
    isStreaming: false,
    error: null,
    totalUsage: null,
    runDurationMs: null,
    activeAgents: [],
    demoNotice: null,
    lastInput: null,
    activeTraceId: null,
    activeTraceLabel: null,
    scrubStep: null,
    endedWithUnexpectedEof: false,
    unexpectedEofError: null,
  };
}

export const EMPTY_STATE: StreamState = createInitialState();

export function computeStepEndOffset(
  elapsedMs: number,
  startOffsetMs: number,
  durationMs = 0,
): number {
  return Math.max(elapsedMs, startOffsetMs + durationMs);
}

export function normalizeStepCount(stepCount: number): number {
  return Number.isFinite(stepCount) ? Math.trunc(stepCount) : 0;
}

let messageIdCounter = 0;

export function nextMessageId(): string {
  messageIdCounter += 1;
  return `msg-${messageIdCounter}`;
}

function deriveActiveAgents(traceNodes: readonly TraceNode[]): string[] {
  const seen = new Set<string>();
  const active: string[] = [];
  for (const node of traceNodes) {
    if (node.status === "running" && !seen.has(node.agent)) {
      seen.add(node.agent);
      active.push(node.agent);
    }
  }
  return active;
}

function findLastIndex<T>(
  items: readonly T[],
  predicate: (item: T) => boolean,
): number {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    if (item !== undefined && predicate(item)) {
      return i;
    }
  }
  return -1;
}

function hasUnsettledRunState(state: StreamState): boolean {
  return (
    state.isStreaming ||
    state.activeAgents.length > 0 ||
    state.messages.some((msg) => isAgentMessage(msg) && msg.isStreaming) ||
    state.traceNodes.some((node) => node.status === "running")
  );
}

function closeRunningNodes(
  traceNodes: readonly TraceNode[],
  status: "done" | "error",
  elapsedMs: number,
): TraceNode[] {
  return traceNodes.map((node) => {
    if (node.status !== "running") return node;
    const endOffsetMs = computeStepEndOffset(elapsedMs, node.startOffsetMs, 0);
    return {
      ...node,
      status,
      endOffsetMs,
      durationMs: Math.max(0, endOffsetMs - node.startOffsetMs),
    };
  });
}

export function reduceEvent(
  state: StreamState,
  event: StreamEvent,
  elapsedMs?: number,
): StreamState {
  const effectiveElapsed = elapsedMs ?? 0;
  const recordedEntry: RecordedStreamEvent = {
    index: state.recordedEvents.length,
    elapsedMs: effectiveElapsed,
    event,
  };
  const recordedEvents = [...state.recordedEvents, recordedEntry];

  switch (event.type) {
    case "agent_start": {
      const stepIndex = state.traceNodes.length;
      const agentMsg: AgentMessage = {
        id: nextMessageId(),
        stepIndex,
        agent: event.agent,
        role: event.role,
        content: "",
        isStreaming: true,
        ...(event.meta ? { meta: event.meta } : {}),
      };
      const traceNode: TraceNode = {
        stepIndex,
        agent: event.agent,
        role: event.role,
        status: "running",
        startOffsetMs: effectiveElapsed,
        ...(event.meta ? { meta: event.meta } : {}),
      };

      let resolvedEdge = false;
      const traceEdges = state.traceEdges.map((edge) => {
        if (
          !resolvedEdge &&
          edge.toStepIndex === undefined &&
          edge.to === event.agent
        ) {
          resolvedEdge = true;
          return { ...edge, toStepIndex: stepIndex };
        }
        return edge;
      });

      const traceNodes = [...state.traceNodes, traceNode];
      return {
        ...state,
        messages: [...state.messages, agentMsg],
        traceNodes,
        traceEdges,
        recordedEvents,
        activeAgents: deriveActiveAgents(traceNodes),
      };
    }

    case "chunk": {
      const targetIdx = findLastIndex(
        state.messages,
        (msg) =>
          isAgentMessage(msg) &&
          msg.agent === event.agent &&
          msg.isStreaming,
      );
      if (targetIdx === -1) {
        return { ...state, recordedEvents };
      }

      const messages = state.messages.map((msg, idx) => {
        if (idx === targetIdx && isAgentMessage(msg)) {
          return { ...msg, content: msg.content + event.content };
        }
        return msg;
      });
      return { ...state, messages, recordedEvents };
    }

    case "handoff": {
      const handoffMsg: HandoffMessage = {
        id: nextMessageId(),
        from: event.from,
        to: event.to,
        reason: event.reason,
        ...(event.meta ? { meta: event.meta } : {}),
        isHandoff: true,
      };
      const fromNodeIdx = findLastIndex(
        state.traceNodes,
        (node) => node.agent === event.from,
      );
      const fromStepIndex =
        fromNodeIdx >= 0 ? state.traceNodes[fromNodeIdx]?.stepIndex : undefined;

      const traceEdge: TraceEdge = {
        index: state.traceEdges.length,
        from: event.from,
        to: event.to,
        reason: event.reason,
        ...(fromStepIndex !== undefined ? { fromStepIndex } : {}),
        ...(event.meta ? { meta: event.meta } : {}),
      };
      return {
        ...state,
        messages: [...state.messages, handoffMsg],
        traceEdges: [...state.traceEdges, traceEdge],
        recordedEvents,
      };
    }

    case "agent_end": {
      const msgIdx = findLastIndex(
        state.messages,
        (msg) =>
          isAgentMessage(msg) &&
          msg.agent === event.agent &&
          msg.isStreaming,
      );
      const messages =
        msgIdx === -1
          ? state.messages
          : state.messages.map((msg, idx) => {
              if (idx === msgIdx && isAgentMessage(msg)) {
                return {
                  ...msg,
                  isStreaming: false,
                  usage: event.usage,
                  durationMs: event.durationMs,
                  ...(event.meta ? { meta: event.meta } : {}),
                };
              }
              return msg;
            });

      const nodeIdx = findLastIndex(
        state.traceNodes,
        (node) => node.agent === event.agent && node.status === "running",
      );
      const traceNodes =
        nodeIdx === -1
          ? state.traceNodes
          : state.traceNodes.map((node, idx) => {
              if (idx !== nodeIdx) return node;
              const endOffsetMs =
                elapsedMs !== undefined
                  ? computeStepEndOffset(
                      elapsedMs,
                      node.startOffsetMs,
                      event.durationMs,
                    )
                  : node.startOffsetMs + event.durationMs;
              const nextNode: TraceNode = {
                ...node,
                status: "done",
                usage: event.usage,
                durationMs: event.durationMs,
                endOffsetMs,
                ...(event.meta ? { meta: event.meta } : {}),
              };
              return nextNode;
            });

      return {
        ...state,
        messages,
        traceNodes,
        recordedEvents,
        completedStepCount: state.completedStepCount + 1,
        activeAgents: deriveActiveAgents(traceNodes),
      };
    }

    case "error": {
      const traceNodes = closeRunningNodes(
        state.traceNodes,
        "error",
        effectiveElapsed,
      );

      const hasMatchingStreamingMsg = state.messages.some(
        (msg) =>
          isAgentMessage(msg) &&
          msg.agent === event.agent &&
          msg.isStreaming,
      );
      const messages = state.messages.map((msg) => {
        if (!isAgentMessage(msg) || !msg.isStreaming) {
          return msg;
        }
        const isPrimary = !hasMatchingStreamingMsg || msg.agent === event.agent;
        return {
          ...msg,
          isStreaming: false,
          hasError: true,
          errorMessage: isPrimary
            ? event.message
            : SIBLING_ABORT_ERROR_MESSAGE,
        };
      });

      return {
        ...state,
        messages,
        traceNodes,
        recordedEvents,
        completedStepCount: state.completedStepCount + 1,
        isStreaming: false,
        error: event.message,
        activeAgents: [],
      };
    }

    case "done": {
      const messages = state.messages.map((msg) =>
        isAgentMessage(msg) && msg.isStreaming
          ? { ...msg, isStreaming: false }
          : msg,
      );
      const traceNodes: TraceNode[] = state.traceNodes.map((node) => {
        if (node.status !== "running") return node;
        const endOffsetMs =
          node.endOffsetMs ??
          computeStepEndOffset(effectiveElapsed, node.startOffsetMs, 0);
        return {
          ...node,
          status: "done",
          endOffsetMs,
          durationMs:
            node.durationMs ?? Math.max(0, endOffsetMs - node.startOffsetMs),
        };
      });

      let maxEnd = effectiveElapsed;
      for (const node of traceNodes) {
        const candidate =
          node.endOffsetMs ?? node.startOffsetMs + (node.durationMs ?? 0);
        if (candidate > maxEnd) {
          maxEnd = candidate;
        }
      }

      return {
        ...state,
        messages,
        traceNodes,
        recordedEvents,
        isStreaming: false,
        totalUsage: event.totalUsage,
        runDurationMs: maxEnd,
        activeAgents: [],
      };
    }
  }
}

export function finalizeUnexpectedEOF(state: StreamState): StreamState {
  if (!hasUnsettledRunState(state)) {
    return state;
  }
  const eofError =
    state.error ??
    state.unexpectedEofError ??
    "Stream ended unexpectedly before completion";
  const lastElapsedMs =
    state.recordedEvents[state.recordedEvents.length - 1]?.elapsedMs ?? 0;
  const messages = state.messages.map((msg) =>
    isAgentMessage(msg) && msg.isStreaming
      ? {
          ...msg,
          isStreaming: false,
          hasError: true,
          errorMessage: eofError,
        }
      : msg,
  );
  const traceNodes = closeRunningNodes(
    state.traceNodes,
    "error",
    lastElapsedMs,
  );
  return {
    ...state,
    messages,
    traceNodes,
    isStreaming: false,
    error: eofError,
    activeAgents: [],
    endedWithUnexpectedEof: true,
    unexpectedEofError: eofError,
  };
}

export function finalizeCanceledRun(state: StreamState): StreamState {
  if (!hasUnsettledRunState(state)) {
    return state;
  }
  const lastElapsedMs =
    state.recordedEvents[state.recordedEvents.length - 1]?.elapsedMs ?? 0;
  const messages = state.messages.map((msg) =>
    isAgentMessage(msg) && msg.isStreaming
      ? { ...msg, isStreaming: false }
      : msg,
  );
  const traceNodes = closeRunningNodes(state.traceNodes, "done", lastElapsedMs);
  return {
    ...state,
    messages,
    traceNodes,
    isStreaming: false,
    activeAgents: [],
    scrubStep: null,
  };
}

export function finalizeRunOutcome(state: StreamState): StreamState {
  if (!state.isStreaming && state.activeAgents.length === 0) {
    return state;
  }
  return state.endedWithUnexpectedEof
    ? finalizeUnexpectedEOF(state)
    : finalizeCanceledRun(state);
}

export function getStepMilestoneIndices(
  timelineEvents: readonly TimelineItem[],
): number[] {
  const milestones: number[] = [];
  for (let i = 0; i < timelineEvents.length; i += 1) {
    const entry = timelineEvents[i];
    if (!entry) continue;
    if (entry.event.type === "agent_end" || entry.event.type === "error") {
      milestones.push(i);
    }
  }
  return milestones;
}

export function reduceTimelineToStep(params: {
  baseMessages: readonly ChatMessage[];
  timelineEvents: readonly RecordedStreamEvent[];
  stepCount: number;
  demoNotice: string | null;
  lastInput: string | null;
  activeTraceId?: string | null;
  activeTraceLabel?: string | null;
  endedWithUnexpectedEof?: boolean;
  unexpectedEofError?: string | null;
}): StreamState {
  const {
    baseMessages,
    timelineEvents,
    stepCount,
    demoNotice,
    lastInput,
    activeTraceId = null,
    activeTraceLabel = null,
    endedWithUnexpectedEof = false,
    unexpectedEofError = null,
  } = params;
  const milestones = getStepMilestoneIndices(timelineEvents);
  const totalSteps = milestones.length;
  const normalizedStep = normalizeStepCount(stepCount);
  const clamped = Math.max(0, Math.min(normalizedStep, totalSteps));

  let next: StreamState = {
    ...createInitialState(),
    messages: [...baseMessages],
    baseMessages: [...baseMessages],
    timelineEvents: [...timelineEvents],
    demoNotice,
    lastInput,
    activeTraceId,
    activeTraceLabel,
    scrubStep: clamped === totalSteps ? null : clamped,
    endedWithUnexpectedEof,
    unexpectedEofError,
  };

  if (clamped === 0 && (totalSteps > 0 || timelineEvents.length === 0)) {
    return next;
  }

  const endEventIndex =
    clamped === totalSteps
      ? timelineEvents.length - 1
      : (milestones[clamped - 1] ?? timelineEvents.length - 1);

  for (let i = 0; i <= endEventIndex; i += 1) {
    const entry = timelineEvents[i];
    if (!entry) continue;
    next = reduceEvent(next, entry.event, entry.elapsedMs);
  }

  if (clamped === totalSteps) {
    if (endedWithUnexpectedEof) {
      next = finalizeUnexpectedEOF({
        ...next,
        isStreaming: true,
        endedWithUnexpectedEof: true,
        unexpectedEofError,
      });
    } else if (next.activeAgents.length > 0) {
      next = finalizeCanceledRun({ ...next, isStreaming: true });
    }
  }

  return {
    ...next,
    completedStepCount: clamped,
    isStreaming: false,
    timelineEvents: [...timelineEvents],
    baseMessages: [...baseMessages],
    demoNotice,
    lastInput,
    activeTraceId,
    activeTraceLabel,
    scrubStep: clamped === totalSteps ? null : clamped,
    endedWithUnexpectedEof,
    unexpectedEofError,
  };
}

export function reduceStateToStep(
  prev: StreamState,
  stepCount: number,
): StreamState {
  return reduceTimelineToStep({
    baseMessages: prev.baseMessages,
    timelineEvents: prev.timelineEvents,
    stepCount,
    demoNotice: prev.demoNotice,
    lastInput: prev.lastInput,
    activeTraceId: prev.activeTraceId,
    activeTraceLabel: prev.activeTraceLabel,
    endedWithUnexpectedEof: prev.endedWithUnexpectedEof,
    unexpectedEofError: prev.unexpectedEofError,
  });
}

export function archiveMessagesForNextTurn(prev: StreamState): ChatMessage[] {
  const sourceMessages =
    prev.scrubStep !== null && prev.timelineEvents.length > 0
      ? reduceStateToStep(
          prev,
          getStepMilestoneIndices(prev.timelineEvents).length,
        ).messages
      : prev.messages;

  return sourceMessages.map((msg) =>
    isAgentMessage(msg)
      ? { ...msg, isStreaming: false, isHistorical: true }
      : msg,
  );
}

export function buildReplaySchedule(
  timelineEvents: readonly RecordedStreamEvent[],
): ScheduledPlaybackItem[] {
  const items: ScheduledPlaybackItem[] = [];
  for (let i = 0; i < timelineEvents.length; i += 1) {
    const entry = timelineEvents[i];
    if (!entry) continue;

    let delayMs: number;
    if (
      typeof entry.delayMs === "number" &&
      Number.isFinite(entry.delayMs) &&
      entry.delayMs >= 0
    ) {
      delayMs = entry.delayMs;
    } else {
      const prevElapsed = i > 0 ? (timelineEvents[i - 1]?.elapsedMs ?? 0) : 0;
      const delta = Math.max(0, entry.elapsedMs - prevElapsed);

      switch (entry.event.type) {
        case "chunk":
          delayMs = Math.min(
            135,
            Math.max(70, delta > 0 ? Math.round(delta * 0.6) : 90),
          );
          break;
        case "handoff":
          delayMs = 520;
          break;
        case "agent_start":
          delayMs = i === 0 ? 220 : 320;
          break;
        case "agent_end":
          delayMs = 180;
          break;
        case "done":
        case "error":
          delayMs = 220;
          break;
      }
    }

    items.push({
      delayMs,
      elapsedMs: entry.elapsedMs,
      event: entry.event,
    });
  }
  return items;
}
