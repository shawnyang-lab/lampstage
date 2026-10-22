/**
 * 对外文案映射表（S6 供应商隐藏）。
 *
 * 客户能看到的任务阶段、错误信息、模型名统一从这里取。客户可见的任何地方都不得出现
 * 供应商名、上游模型名、供应商任务号或上游计费单位。内部标识符（文件名、变量名、
 * 环境变量名）不受此约束，客户看不到它们。
 *
 * 已写进数据库的历史 stage / error 文本不批量改写，读取时经 publicJobText() 再过一遍。
 */

/** 命中即视为泄露供应商信息。测试 vendor-concealment.test.ts 用同一条规则扫描对外文本。 */
export const VENDOR_TERM_PATTERN = /hypit|runninghub|minimax|\bh3\b|openlux|nano.?banana|gemini|gpt.?image|RH ?币|account ?0?1\b/i;

export const PUBLIC_BRAND = {
  imageStandard: "创境·标准画质",
  imageHifi: "创境·高保真",
  videoRender: "创境渲染",
} as const;

export const PUBLIC_TEXT = {
  renderQueued: "等待创境渲染",
  renderServiceUnavailable: "创境渲染服务暂不可用，请稍后再试。",
  renderServiceNotReady: "创境渲染服务尚未就绪。",
  renderServiceNotConfigured: "创境渲染服务待配置。",
  renderRuntimeNotReady: "创境渲染工作环境尚未就绪。",
  imageServiceNotConfigured: "图像生成服务尚未配置。",
  /** 无法安全转述的历史文本统一落到这两句。 */
  genericStage: "处理中",
  genericError: "处理未完成，请稍后核对任务或联系支持。",
  imageGenerationFailed: "图片生成未完成，请稍后重试。",
} as const;

/** 历史版本写入数据库的固定文案 → 现行对外说法。只放确切旧文本，其余走通用兜底。 */
const LEGACY_TEXT: Record<string, string> = {
  "等待 Hypit / RunningHub Minimax H3 生成": PUBLIC_TEXT.renderQueued,
  "RunningHub 01 视频服务尚未就绪。": PUBLIC_TEXT.renderServiceNotReady,
  "RunningHub 01 视频连接待配置。": PUBLIC_TEXT.renderServiceNotConfigured,
  "Minimax H3 account01 工作环境尚未就绪。": PUBLIC_TEXT.renderRuntimeNotReady,
  "六图 account01 工作环境尚未就绪。": PUBLIC_TEXT.renderRuntimeNotReady,
  "Hypit 视频处理服务尚未启动。": PUBLIC_TEXT.renderServiceUnavailable,
};

/**
 * 读取时的对外转述：确切旧文本按表替换；其他仍含供应商词的文本整句替换为通用说法；
 * 把 "RH 币" 这类上游计费单位去掉单位名。null 原样返回。
 */
export function publicJobText(value: string | null, kind: "stage" | "error" = "error"): string | null {
  if (value === null || value === undefined) return value ?? null;
  const exact = LEGACY_TEXT[value];
  if (exact) return exact;
  const unitless = value.replace(/\s*RH ?币/g, "");
  if (!VENDOR_TERM_PATTERN.test(unitless)) return unitless;
  return kind === "stage" ? PUBLIC_TEXT.genericStage : PUBLIC_TEXT.genericError;
}
