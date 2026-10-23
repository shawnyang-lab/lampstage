/**
 * 号池常量：只放纯字符串，不依赖 Prisma，可以安全地给客户端组件引用。
 * （`account-pool-store.ts` 依赖 Prisma，客户端组件不要从那里 import。）
 */

/** 密钥引用名的固定前缀（环境变量名，不是密钥值）。 */
export const CREDENTIAL_REF_PREFIX = "RUNNINGHUB_API_KEY_";

/** 后台表单里给运营看的示例值。 */
export const CREDENTIAL_REF_PLACEHOLDER = `${CREDENTIAL_REF_PREFIX}03`;

/** 可登记的能力标识。 */
export const POOL_CAPABILITIES = ["single_call", "sixref", "multi_reference"] as const;
export type PoolCapability = (typeof POOL_CAPABILITIES)[number];

/** 能力的界面文案（客户可见处只显示这些中性中文名）。 */
export const CAPABILITY_LABELS: Record<string, string> = {
  single_call: "单次生成",
  sixref: "六图参考",
  multi_reference: "多图参考",
};

/** 健康状态的中文标签。 */
export const HEALTH_LABELS: Record<string, string> = {
  ok: "正常",
  quarantined: "已隔离",
  insufficient_funds: "余额不足",
  cooling: "冷却中",
  auth_failed: "密钥失效",
};

/** 账号不可用原因的中文标签。 */
export const SKIP_LABELS: Record<string, string> = {
  disabled: "未启用",
  health_not_ok: "健康状态异常",
  cooling: "冷却中",
  credential_missing: "未配置密钥引用",
  capability_missing: "未配置能力",
  unresolved_permit: "有待核清名额",
  no_free_slot: "并发已满",
  excluded: "本次已排除",
};

/** 供应商分组用中性标签显示，页面上不出现供应商名。 */
export const PROVIDER_LABELS: Record<string, string> = { runninghub: "上游视频账号" };
