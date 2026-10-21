import { createAgentSessionHandlers } from "./http";

/** 仅接现有浏览器 session；W3A 生产依赖未装配，通过认证/Origin 后固定返回503。 */
export const productionAgentHandlers = createAgentSessionHandlers({
  authenticate: async () => {
    const { getCurrentUser } = await import("../auth");
    const user = await getCurrentUser();
    return user ? { id: user.id } : null;
  },
  permissions: () => [],
});
