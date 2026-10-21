import { AgentError, type LeaseToken, type ModelReply, type Plan, type RunSnapshot, type StoredCall, type ToolOutcome } from "./contracts";
import { validatePrivateJson } from "./policy";

export interface ModelHistoryTurn {
  modelTurnId: string;
  assistantText: string;
  calls: StoredCall[];
  results: { toolCallId: string; stepKey: string; attemptId: string; outcome: ToolOutcome }[];
}
export interface ModelRequest { turnId: string; plan: Plan; history: ModelHistoryTurn[] }
export interface ModelClient { complete(request: ModelRequest): Promise<unknown> }
/** 显式选择的持久路径；reply只代表已持久化模型事实，core保存仍须自己的lease/plan检查。 */
export type PersistentModelBlockReason = "authorization_required" | "authorization_expired" | "authorization_revoked"
  | "limit_exceeded" | "usage_unresolved" | "usage_overage" | "request_conflict" | "request_aborted"
  | "lease_lost" | "plan_changed" | "run_closed" | "invalid_turn" | "model_not_submitted" | "model_failed"
  | "invalid_model_request" | "model_request_too_large" | "invalid_model_configuration" | "model_execution_forbidden";
export type PersistentModelResult = { kind: "reply"; reply: ModelReply }
  | { kind: "blocked"; reason: PersistentModelBlockReason };
export interface PersistentModelExecutor {
  execute(token: LeaseToken, turnId: string, request: ModelRequest, options?: Readonly<{ signal?: AbortSignal }>): Promise<PersistentModelResult>;
}
/** 工作停止不能掩盖已开始的模型事实持久化失败。 */
export function isModelPersistenceFailure(error: unknown): error is AgentError {
  return error instanceof AgentError && ["model_receipt_persistence_failed", "model_repository_failure", "repository_failure"].includes(error.code);
}

export function buildModelRequest(snapshot: RunSnapshot, turnId: string): ModelRequest {
  return structuredClone({ turnId, plan: snapshot.run.plan,
    history: snapshot.turns.filter(t => t.status === "saved").map(turn => ({
      modelTurnId: turn.id, assistantText: turn.assistantText, calls: turn.calls,
      results: turn.calls.map(call => {
        const step = snapshot.steps.find(s => s.stepKey === call.stepKey)!;
        if (!step?.outcome || !["succeeded", "failed"].includes(step.status)) throw new AgentError("unfinished_turn");
        return { toolCallId: call.toolCallId, stepKey: call.stepKey, attemptId: step.attemptId, outcome: step.outcome };
      }),
    })),
  });
}

/** 从可信core快照生成持久执行参数，调用方不能在等待期间替换计划或历史。 */
export function buildFrozenModelRequest(snapshot: RunSnapshot, turnId: string): ModelRequest {
  const request = buildModelRequest(snapshot, turnId);
  const freeze = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  };
  freeze(request);
  return request;
}

export function parseModelReply(value: unknown): ModelReply {
  let candidate: unknown = value;
  if (typeof candidate === "string") {
    if (candidate.length > 256000) throw new AgentError("invalid_model_reply");
    try { candidate = JSON.parse(candidate); } catch { throw new AgentError("invalid_model_reply"); }
  }
  validatePrivateJson(candidate);
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) throw new AgentError("invalid_model_reply");
  const reply = candidate as Record<string, unknown>;
  if (Object.keys(reply).some(k => !["assistantText", "toolCalls", "finish"].includes(k))
    || typeof reply.assistantText !== "string" || !Array.isArray(reply.toolCalls) || reply.toolCalls.length > 40
    || (reply.finish !== undefined && !["completed", "waiting_review"].includes(reply.finish as string))
    || (reply.toolCalls.length && reply.finish !== undefined)) throw new AgentError("invalid_model_reply");
  for (const call of reply.toolCalls) {
    if (!call || typeof call !== "object" || Array.isArray(call)
      || Object.keys(call).some(k => !["toolCallId", "actionKey", "toolName", "input"].includes(k))
      || typeof call.toolCallId !== "string" || typeof call.actionKey !== "string" || typeof call.toolName !== "string"
      || !call.input || typeof call.input !== "object" || Array.isArray(call.input)) throw new AgentError("invalid_tool_call");
  }
  return structuredClone(candidate) as unknown as ModelReply;
}

/** 离线脚本模型，不连接环境变量、网络或真实供应商。 */
export class FakeModel implements ModelClient {
  readonly requests: ModelRequest[] = [];
  private cursor = 0;
  constructor(private readonly replies: readonly (ModelReply | string | Error | ((request: ModelRequest) => unknown | Promise<unknown>))[]) {}
  async complete(request: ModelRequest): Promise<unknown> {
    this.requests.push(structuredClone(request));
    if (this.cursor >= this.replies.length) throw new AgentError("fake_model_exhausted");
    const reply = this.replies[this.cursor++];
    if (reply instanceof Error) throw reply;
    return typeof reply === "function" ? reply(structuredClone(request)) : structuredClone(reply);
  }
}
