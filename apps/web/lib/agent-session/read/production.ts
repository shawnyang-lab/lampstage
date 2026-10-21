import { createAgentReadHandlers } from "./http";

/** 只接现有浏览器 session；服务未装配时认证后固定返回 503。 */
export const productionAgentReadHandlers = createAgentReadHandlers({
  authenticate: async () => {
    const { getCurrentUser } = await import("../../auth");
    const user = await getCurrentUser();
    return user ? { id: user.id } : null;
  },
});
