import { prisma } from "../db";
import { getImageModel, type ImageModelId } from "../image-models";
import { resolvePoolCredential } from "../video/pool-credentials";

export type ImageAccountConfig = { apiKey: string; endpoint: string; apiModel: string };
let rotation = 0;

/** 每次调用固定一个账号；失败后不自动换号重试，避免重复计费。 */
export async function resolveImageAccount(id: ImageModelId): Promise<ImageAccountConfig> {
  const model = getImageModel(id), nano = id === "nano_banana_21";
  const rows = await prisma.videoPermitAccount.findMany({
    where: { account_type: "image", enabled: true, health: "ok" }, orderBy: [{ weight: "desc" }, { id: "asc" }],
  });
  const candidates = rows.filter(row => (!row.cooldown_until || row.cooldown_until.getTime() <= Date.now()) &&
    row.capabilities.some(c => c === "image_edit" || c === "image_generation") &&
    (row.provider === "openlux" ? !row.model || row.model === id || row.model === model.apiModel : row.provider === "openai" && !nano));
  const configured = candidates.map(row => ({ row, key: resolvePoolCredential(row) })).filter(item => item.key);
  if (configured.length) {
    const { row, key } = configured[rotation++ % configured.length];
    const base = (row.api_base_url || (row.provider === "openai" ? "https://api.openai.com/v1" : "https://api.openlux.ai")).replace(/\/+$/, "");
    return { apiKey: key!, apiModel: row.provider === "openai" ? row.model! : model.apiModel,
      endpoint: nano ? `${base}/v1beta/models/${model.apiModel}:generateContent`
        : `${base.endsWith("/v1") ? base : `${base}/v1`}/images/edits` };
  }
  // 未登记图片接口时兼容当前部署；已有匹配配置但凭据失效则关闭调用。
  if (candidates.length) throw new Error("image_account_unavailable");
  const key = process.env.OPENLUX_API_KEY?.trim();
  if (!key) throw new Error("image_account_unavailable");
  return { apiKey: key, apiModel: model.apiModel, endpoint: nano
    ? `https://api.openlux.ai/v1beta/models/${model.apiModel}:generateContent` : "https://api.openlux.ai/v1/images/edits" };
}
