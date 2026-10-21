import { AgentError, type ModelToolCall, type Plan, type ToolDefinition } from "../contracts";
import { digest, validatePrivateJson } from "../policy";

/** 显式注入；不自动注册业务工具，不读取环境或加载有副作用的 provider。 */
export class ToolRegistry {
  private readonly definitions = new Map<string, ToolDefinition>();
  constructor(definitions: readonly ToolDefinition[]) {
    for (const definition of definitions) {
      if (!/^[a-zA-Z0-9_.-]{1,80}$/.test(definition.name) || this.definitions.has(definition.name)) throw new AgentError("invalid_tool_registry");
      this.definitions.set(definition.name, { ...definition });
    }
  }
  get(name: string): ToolDefinition {
    const definition = this.definitions.get(name);
    if (!definition) throw new AgentError("unknown_tool");
    return { ...definition };
  }
  validate(call: ModelToolCall, plan: Plan): void {
    validatePrivateJson(call.input);
    const tool = this.get(call.toolName);
    const action = plan.actions.find(a => a.actionKey === call.actionKey);
    if (!action || action.toolName !== call.toolName || digest(call.input) !== digest(action.input)) throw new AgentError("plan_changed");
    if (tool.requiresApproval !== action.requiresApproval) throw new AgentError("tool_policy_changed");
    if (!tool.validateInput(structuredClone(call.input))) throw new AgentError("invalid_tool_input");
  }
}
