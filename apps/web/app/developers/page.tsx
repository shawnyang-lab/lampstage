"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Check, Copy } from "@phosphor-icons/react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { useLang } from "@/components/i18n/LangProvider";
import styles from "./developers.module.css";

const code = {
  usage: `curl https://lampstage.com/api/v1/account/usage \\
  -H "Authorization: Bearer $LAMPSTAGE_API_KEY"`,
  caps: `curl https://lampstage.com/api/v1/capabilities`,
  health: `curl https://lampstage.com/api/v1/health`,
};

const copy = {
  zh: {
    kicker: "WorkBuddy 专家接入",
    title: "把你的业务 API 接入 WorkBuddy Expert",
    lead: "网站提供个人密钥、素材与任务 API。Expert 按已确认的交接说明接入 MCP 或 REST；单次视频生成使用 /api/v1/video-calls，分析、剪辑与成片审阅由专家工作流完成。",
    nav: ["概览", "快速开始", "接口一览", "Expert 包"],
    help: "需要帮助？",
    overviewTitle: "网站负责账号、密钥与接入文档。",
    overviewBody: "网站负责账户、素材、任务结果与用量。平台本地已实现参考视频与三图原创两种单次生成合同，返回待审视频素材；完整作品仍需专家工作流制作和审阅。正式模式关闭旧视频项目的制作操作，保留历史读取。",
    create: "生成 API 密钥",
    connection: "接入信息",
    mcpAddress: "MCP 地址",
    base: "API 根地址",
    auth: "鉴权方式",
    caps: [
      ["WorkBuddy Expert", "把产品理解、任务规则和结果核对组合成可复用的专家工作流。"],
      ["版本化 API", "公开健康检查与能力目录用于查看服务状态；个人用量、任务查询及写入使用 Bearer API Key 鉴权。"],
      ["素材与任务", "上传素材、查询任务并取回输出。单次生成返回待审视频素材，供应商密钥留在服务端。"],
    ],
    quickTitle: "API 快速开始",
    quick: [
      ["创建密钥并配置连接器", "登录账户页创建个人 API Key。列表支持复制时可再次复制；不可复制时请立即保存新密钥，遗失后重置并更新连接器。将密钥填入宿主支持的原生凭据或 secret 配置字段。"],
      ["分别验证服务与凭据", "health / capabilities 是公开接口，只能检查服务与能力。再携带 Key 请求 GET /api/v1/account/usage，确认认证读取成功；该检查不生成、不付款，但会计入调用次数。"],
      ["核对模式、预检与预算", "先核对实际 capabilities、MCP 工具列表和包版本。单次视频使用 REST：按参考 v1 或原创 v2 预检素材与报价，再确认本次预算。远端 MCP 与客户本地桥分别接入；本地桥仍待合流和宿主工具发现验收，不能将旧制作工具当作新入口。"],
    ],
    tabCaps: "能力发现",
    tabHealth: "健康检查",
    tabUsage: "凭据验证",
    copy: "复制",
    codeNote: "每个用户绑定自己的 Key，只在宿主支持的原生凭据或 secret 配置字段填写，不发到聊天。若未出现输入入口，先核对连接器声明与宿主版本支持。示例中的环境变量仅作占位，公开接口不需要密钥。",
    endpoints: "接口一览",
    endpointsNote: "Bearer 鉴权 · 异步任务",
    thDesc: "说明",
    thAuth: "鉴权",
    public: "公开",
    availabilityNote: "以下合同已完成限定的本地验证，当前生产部署尚未实际验收，原创模式默认关闭。接入须分别核对实际能力、工具发现与认证账户读取；视频还须通过对应模式的认证预检。不可用时暂缓提交，不通过旧入口重试。",
    rows: [
      ["GET", "/api/v1", "API 发现入口", "公开"],
      ["GET", "/api/v1/health", "服务健康状态", "公开"],
      ["GET", "/api/v1/capabilities", "能力目录与参数边界", "公开"],
      ["GET", "/api/v1/account/usage", "认证读取个人用量（不生成）", "Bearer"],
      ["POST", "/api/v1/assets", "上传图片与参考素材", "Bearer"],
      ["POST", "/api/v1/image-jobs", "创建图片任务", "Bearer"],
      ["GET", "/api/v1/jobs/{id}", "查询任务状态与结果", "Bearer"],
      ["POST", "/api/v1/video-calls/preview", "校验素材、可用性与报价（不生成、不扣 Token）", "Bearer"],
      ["POST", "/api/v1/video-calls", "按请求身份与额度上限提交一次生成", "Bearer"],
      ["GET", "/api/v1/video-calls?request_id={request_id}", "按原请求身份找回调用", "Bearer"],
      ["GET", "/api/v1/video-calls/{id}", "读取安全执行状态、稳定账单回执与待审素材", "Bearer"],
      ["POST", "/api/v1/video-calls/{id}/reconcile", "符合恢复条件时查询原回执，不重新生成", "Bearer"],
      ["GET", "/api/v1/video-calls/{id}/output", "取回当前账户的已生成素材", "Bearer"],
      ["GET", "/api/v1/video-jobs", "读取账户视频记录（保留历史）", "Bearer"],
    ],
    callTitle: "单次生成的提交与交付约定",
    callNotes: [
      "参考 v1：输入 motion_asset_id、1–6 个有序 reference_assets（每项含 asset_id，可附 role、label）、prompt 和 duration（4、5、6 或 8 秒）。动作片段与参考图须归当前账户；v1 请求不附 input_contract 或 mode。返回的输入标识为 video-call-input@1 / reference_video。",
      "原创 v2：输入 input_contract=video-call-input@2、mode=original_images、恰好3张有序 reference_assets、prompt 和 duration（5、6 或 8 秒）。三图须归当前账户，asset_id 和实际图片内容均不能重复，每项可附 role、label；不传 motion_asset_id 或 motion，也不需要伪造动作视频。",
      "preview 只接收对应模式的素材参数，不接受 request_id、max_credits 或 review_binding。原创素材校验成功后返回各图实测 sha256、顺序及 frozen_input_digest；校验失败时这些字段可能缺失。核对 available、reasons 与 quote；预检不生成、不扣 Token，只反映当前条件，不预留容量或价格。",
      "原创创建额外需要 review_binding，精确包含 version=1、project_id、revision_id、script_digest、plan_digest、frozen_input_digest。将已审脚本/计划的SHA-256与预检冻结摘要绑定到该项目修订；摘要为64位小写十六进制。平台校验字段和绑定一致性，不代替脚本、计划及素材的语义审稿。",
      "需要复算原创冻结摘要时，按 domain、input_contract、mode、reference_assets、prompt、duration 的顺序构造对象，domain 为 video-call-frozen-input@2；各参考项按 asset_id、sha256、可选 role、可选 label 排列。保留图片顺序与原文，省略未提供的可选项，对 JSON.stringify 结果的 UTF-8 字节计算 SHA-256。该摘要不包含 request_id、max_credits、review_binding；不能按请求对象的任意属性顺序散列。",
      "正式提交保留预检素材参数，增加 request_id 与 max_credits，原创另带上述 review_binding。先保存请求身份，收到响应后保存 id；预算上限为本次明确同意的平台 Token。相同账户、request_id 和完整输入重放返回原调用，不重复扣款；模式、参考顺序、审核绑定或预算等变化会产生409冲突。新版本需新的身份与预算确认，不能用于绕过未决请求。",
      "两种输入的任务响应均使用 contract_version=video-call@2。按 execution.code、reason_code、next_action 和 poll_after_seconds 决定后续动作，不从 stage/error 文案猜权限。超时或受理不明时先按原 request_id 查询，再用 id 跟踪；unknown、manual_review 或404不证明从未受理，不自动换ID重投。仅 next_action=reconcile 时恢复原回执；call_busy 继续查原调用，不重复生成。",
      "经验证的输出位于 output：kind=generated_clip、review_state=pending_local_review，并含 url、download_url、sha256、size_bytes、mime 和 media。通过返回地址取回素材并核对字节与实测信息；fps、frame_count、has_audio 当前为null，不能推算。output 缺失时不可认定可交付；completed 也不替代整片剪辑、完整播放、听音与本地审阅。",
      "费用以 billing_receipt 为准：保存稳定 id 与 revision，核对 state、charged、refunded、net、debit_id、refund_id；unit=platform_credits 在界面显示为 Token。按同一 id 的 revision 更新事实，不将重复读取或新修订的金额再次累计。缺失或不一致时 billing_receipt_status=unavailable，unknown 金额保持null，不记为0。旧 billing、output_url 等仅兼容读取，不充当新结算依据。账户流水已能显示服务器核验的任务、调用及退款原扣款标识；缺失关联保持中性，不提供自动跳转或历史补账。",
      "旧 video-jobs 的创建、prepare、render、review、assemble、reconcile 制作操作在正式模式下关闭，对应旧 MCP 制作工具也受此限制。历史记录与已有输出可按归属读取；工具名或旧任务可见不代表可继续制作。",
    ],
    expertTitle: "Expert 包",
    expertBody: "自有专家包仍处于候选检查与合流阶段，面向本轮试用的版本和取得方式尚未冻结。请使用项目负责人提供并确认的交接材料，核对包版本、校验信息和宿主兼容性后再安装。",
    expertNote: "安装、认证、工具发现与实际视频效果分别验收。商品事实→创意脚本→整片制作、跨会话分析复用以及客户本地桥仍在集成验收，平台三图原创合同不等于这些专家流程已交付。请按已确认交接范围试用，本页暂不提供未经确认的下载链接。",
    checks: ["服务端 API Key 鉴权与任务归属", "异步任务状态与结果查询", "供应商密钥留在网站服务端"],
  },
  en: {
    kicker: "WORKBUDDY EXPERT ACCESS",
    title: "Connect your business API to a WorkBuddy Expert",
    lead: "The site provides personal keys, assets and job APIs. Experts use MCP or REST according to the confirmed handoff. Single video calls use /api/v1/video-calls; analysis, editing and final review belong to the Expert workflow.",
    nav: ["Overview", "Quickstart", "Endpoints", "Expert package"],
    help: "Need help?",
    overviewTitle: "The site owns accounts, keys and integration docs.",
    overviewBody: "The site manages accounts, assets, results and usage. The platform locally implements reference-video and three-image original single-call contracts, returning video material for review. A complete film still needs the Expert workflow's editing and review. Formal mode closes legacy production operations and retains historical reads.",
    create: "Create API key",
    connection: "Connection",
    mcpAddress: "MCP address",
    base: "API base",
    auth: "Authorization",
    caps: [
      ["WorkBuddy Expert", "Compose product understanding, task rules and result review into a reusable Expert workflow."],
      ["Versioned API", "Public health and capability endpoints report service status. Personal usage, job queries and writes require Bearer authentication."],
      ["Assets and jobs", "Upload assets, query jobs and retrieve outputs. A single call returns video material awaiting review; provider keys stay server-side."],
    ],
    quickTitle: "API quickstart",
    quick: [
      ["Create a key and configure the connector", "Create a personal key on the account page. Copy it again when the list supports copying; otherwise save the new secret immediately. If lost, reset it and update the connector. Use the host's supported native credential or secret field."],
      ["Verify service access and credentials separately", "Health and capabilities are public and only check service availability and supported features. Then call GET /api/v1/account/usage with your key to verify authenticated reading. This does not generate or pay, but counts as an API call."],
      ["Check the mode, preview and budget", "Check actual capabilities, MCP tools and the package version. Single video calls use REST: preview reference v1 or original v2 inputs and price, then approve this request's budget. Remote MCP and the customer local bridge are separate connections. The local bridge still awaits integration and host tool discovery; legacy production tools are not the new entry point."],
    ],
    tabCaps: "Capabilities",
    tabHealth: "Health",
    tabUsage: "Credentials",
    copy: "Copy",
    codeNote: "Use your own key only in a native credential or secret field supported by the host, never in chat. If the input is missing, check the connector declaration and host-version support. The environment variable in the example is a placeholder; public endpoints need no key.",
    endpoints: "Endpoints",
    endpointsNote: "Bearer auth · async jobs",
    thDesc: "Description",
    thAuth: "Auth",
    public: "Public",
    availabilityNote: "These contracts have passed limited local validation. The current production deployment has not been accepted through actual testing, and original mode is disabled by default. Check actual capabilities, tool discovery and authenticated account reads separately; video also requires authenticated preview for the selected mode. Pause unavailable submissions; do not retry through legacy endpoints.",
    rows: [
      ["GET", "/api/v1", "API discovery", "Public"],
      ["GET", "/api/v1/health", "Service health", "Public"],
      ["GET", "/api/v1/capabilities", "Capability catalog", "Public"],
      ["GET", "/api/v1/account/usage", "Authenticated personal usage read (no generation)", "Bearer"],
      ["POST", "/api/v1/assets", "Upload images and assets", "Bearer"],
      ["POST", "/api/v1/image-jobs", "Create an image job", "Bearer"],
      ["GET", "/api/v1/jobs/{id}", "Poll job status and result", "Bearer"],
      ["POST", "/api/v1/video-calls/preview", "Check assets, readiness and price (no generation or Token debit)", "Bearer"],
      ["POST", "/api/v1/video-calls", "Submit one generation with a request identity and spending cap", "Bearer"],
      ["GET", "/api/v1/video-calls?request_id={request_id}", "Find the call by its original request identity", "Bearer"],
      ["GET", "/api/v1/video-calls/{id}", "Read safe execution state, a stable billing receipt and material for review", "Bearer"],
      ["POST", "/api/v1/video-calls/{id}/reconcile", "Recover an eligible existing receipt without generating again", "Bearer"],
      ["GET", "/api/v1/video-calls/{id}/output", "Retrieve generated material owned by your account", "Bearer"],
      ["GET", "/api/v1/video-jobs", "Read account video records, including historical jobs", "Bearer"],
    ],
    callTitle: "Single-call submission and delivery",
    callNotes: [
      "Reference v1 takes motion_asset_id, 1–6 ordered reference_assets (each with asset_id and optional role and label), prompt and duration (4, 5, 6 or 8 seconds). Motion and image assets must belong to your account. Do not add input_contract or mode to v1 requests; responses identify the input as video-call-input@1 / reference_video.",
      "Original v2 takes input_contract=video-call-input@2, mode=original_images, exactly 3 ordered reference_assets, prompt and duration (5, 6 or 8 seconds). All images must belong to your account, with distinct asset IDs and distinct actual content; each item may include role and label. Send neither motion_asset_id nor motion; no fabricated motion clip is needed.",
      "Preview accepts only the selected mode's asset inputs, without request_id, max_credits or review_binding. Once original image validation succeeds, it returns measured image sha256 values, order and frozen_input_digest; these fields may be absent after validation failure. Check available, reasons and quote. Preview does not generate or debit Tokens and reflects current conditions without reserving capacity or price.",
      "Original creation also requires review_binding with exactly version=1, project_id, revision_id, script_digest, plan_digest and frozen_input_digest. Bind the reviewed script and plan SHA-256 values and the preview's frozen digest to that project revision. Digests use 64 lowercase hexadecimal characters. The platform checks fields and binding consistency; it does not perform semantic review of the script, plan or assets.",
      "To recompute the original frozen digest, construct an object in this order: domain, input_contract, mode, reference_assets, prompt, duration. Set domain to video-call-frozen-input@2. Order each reference item as asset_id, sha256, optional role, optional label. Preserve image order and original text, omit absent optional fields, then SHA-256 the UTF-8 bytes of JSON.stringify. Exclude request_id, max_credits and review_binding; do not hash arbitrary request-property order.",
      "Submission preserves preview inputs and adds request_id and max_credits, plus review_binding for original mode. Save request_id before submitting and id when returned; use the platform Token cap approved for this request. Replaying the same account, request_id and full input returns the existing call without another debit. Changes to mode, reference order, review binding or budget cause a 409 conflict. A new version needs a new identity and budget approval, never as a workaround for an unresolved request.",
      "Both input modes return contract_version=video-call@2. Follow execution.code, reason_code, next_action and poll_after_seconds, without inferring permissions from stage/error text. After a timeout or uncertain acceptance, query the original request_id and track id when found. Unknown, manual_review or 404 does not prove non-acceptance; never automatically resubmit under a new ID. Reconcile only when next_action=reconcile; on call_busy, keep querying the original call without generating again.",
      "Verified output is in output: kind=generated_clip, review_state=pending_local_review, url, download_url, sha256, size_bytes, mime and media. Retrieve the returned address and verify bytes and measured metadata. fps, frame_count and has_audio are currently null, not inferred values. Missing output is not a deliverable; completed does not replace editing, full playback, audio review and local acceptance.",
      "Use billing_receipt for charges: retain its stable id and revision, and check state, charged, refunded, net, debit_id and refund_id. unit=platform_credits is displayed as Token. Update facts by revision for the same id; do not add amounts again on repeated reads or newer revisions. Missing or inconsistent receipts have billing_receipt_status=unavailable; unknown amounts stay null, not zero. Legacy billing, output_url and related aliases are compatibility reads, not new settlement evidence. Account transactions can show server-verified job, call and original-debit identifiers. Missing associations remain neutral; they do not provide automatic navigation or historical rebilling.",
      "Legacy video-jobs creation, prepare, render, review, assemble and reconcile production operations are closed in formal mode, including the corresponding MCP tools. Owned historical records and existing outputs remain readable. A listed tool or visible old job does not mean production can continue.",
    ],
    expertTitle: "Expert package",
    expertBody: "The first-party Expert package is still undergoing candidate review and integration. The version and delivery method for this trial are not yet frozen. Use the project owner's confirmed handoff and verify the package version, checksum and host compatibility before installing.",
    expertNote: "Installation, authentication, tool discovery and video quality require separate acceptance. Product facts → creative script → complete film, cross-session analysis reuse and the customer local bridge are still undergoing integration acceptance. The platform's three-image original contract does not establish delivery of those Expert workflows. Follow the confirmed trial handoff; no unconfirmed download link is provided.",
    checks: ["Server-side API key auth and job ownership", "Async job status and result polling", "Provider credentials stay on the platform"],
  },
};

const sections = ["overview", "quickstart", "endpoints", "expert"];

export default function DevelopersPage() {
  const { lang } = useLang();
  const c = copy[lang];
  const [tab, setTab] = useState<keyof typeof code>("usage");
  const [active, setActive] = useState(0);
  const [copied, setCopied] = useState<"code" | "mcp" | null>(null);

  function go(index: number) {
    setActive(index);
    document.getElementById(`dev-${sections[index]}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function copyText(value: string, kind: "code" | "mcp") {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      setCopied(null);
    }
  }

  return <><SiteHeader active="developers" />
    <main className={styles.page}>
      <header className={styles.pageHead}>
        <span className={`${styles.mono} ${styles.kicker}`}>{c.kicker}</span>
        <h1>{c.title}</h1>
        <p>{c.lead}</p>
      </header>

      <div className={styles.layout}>
        <aside className={styles.nav} aria-label={lang === "zh" ? "本页导航" : "On this page"}>
          {c.nav.map((label, index) => <button key={label} type="button" className={active === index ? styles.navActive : undefined} onClick={() => go(index)}>{label}</button>)}
          <div className={styles.navFoot}><span>{c.help}</span><Link href="/help">{lang === "zh" ? "帮助" : "Help"}</Link></div>
        </aside>

        <div className={styles.body}>
          <section id="dev-overview" className={styles.docSection}>
            <div className={styles.overviewGrid}>
              <div><h2>{c.overviewTitle}</h2><p>{c.overviewBody}</p><Link href="/account" className={styles.textLink}>{c.create}<ArrowRight size={15} aria-hidden /></Link></div>
              <div className={styles.endpointCard}>
                <div className={styles.endpointHead}><span>{c.connection}</span><span className={styles.state}><i aria-hidden />MCP</span></div>
                <div className={styles.endpointRow}><span className={styles.mono}>{c.mcpAddress}</span><div><code>https://lampstage.com/api/mcp</code><button type="button" onClick={() => void copyText("https://lampstage.com/api/mcp", "mcp")} aria-label={lang === "zh" ? "复制 MCP 地址" : "Copy MCP URL"}>{copied === "mcp" ? <Check size={14} /> : <Copy size={14} />}</button></div></div>
                <div className={styles.endpointRow}><span className={styles.mono}>{c.base}</span><div><code>https://lampstage.com/api/v1</code></div></div>
                <div className={styles.endpointRow}><span className={styles.mono}>{c.auth}</span><div><code>Authorization: Bearer ······</code></div></div>
              </div>
            </div>
            <div className={styles.capGrid}>
              {c.caps.map(([title, body]) => <article key={title}><h3>{title}</h3><p>{body}</p></article>)}
            </div>
          </section>

          <section id="dev-quickstart" className={styles.docSection}>
            <div className={styles.quickGrid}>
              <div><h2>{c.quickTitle}</h2>
                <ol className={styles.quickSteps}>{c.quick.map(([title, body], index) => <li key={title}><span className={styles.mono}>0{index + 1}</span><div><strong>{title}</strong><p>{body}</p></div></li>)}</ol>
              </div>
              <div className={styles.codePanel}>
                <div className={styles.codeHead}>
                  <div className={styles.tabs} role="tablist" aria-label={lang === "zh" ? "代码示例" : "Code samples"}>
                    <button type="button" role="tab" aria-selected={tab === "usage"} onClick={() => setTab("usage")}>{c.tabUsage}</button>
                    <button type="button" role="tab" aria-selected={tab === "caps"} onClick={() => setTab("caps")}>{c.tabCaps}</button>
                    <button type="button" role="tab" aria-selected={tab === "health"} onClick={() => setTab("health")}>{c.tabHealth}</button>
                  </div>
                  <button type="button" className={styles.codeCopy} onClick={() => void copyText(code[tab], "code")}>{copied === "code" ? <Check size={14} /> : <Copy size={14} />}<span>{c.copy}</span></button>
                </div>
                <pre><code>{code[tab]}</code></pre>
                <div className={styles.codeFoot}><span>Authorization</span><span>{tab === "usage" ? "Bearer $LAMPSTAGE_API_KEY" : c.public}</span></div>
              </div>
            </div>
            <p className={styles.note}>{c.codeNote}</p>
          </section>

          <section id="dev-endpoints" className={styles.docSection}>
            <div className={styles.titleRow}><h2>{c.endpoints}</h2><span className={styles.mono}>{c.endpointsNote}</span></div>
            <p className={styles.note}>{c.availabilityNote}</p>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>METHOD</th><th>PATH</th><th>{c.thDesc}</th><th>{c.thAuth}</th></tr></thead>
                <tbody>{c.rows.map(([method, path, desc, auth]) => <tr key={`${method}-${path}`}>
                  <td><span className={`${styles.method} ${method === "GET" ? styles.get : styles.post}`}>{method}</span></td>
                  <td><code>{path}</code></td><td>{desc}</td><td><span className={auth === "Bearer" ? styles.bearer : styles.public}>{auth}</span></td>
                </tr>)}</tbody>
              </table>
            </div>
            <div className="mt-6">
              <h3 className="font-semibold">{c.callTitle}</h3>
              <div className="mt-3 space-y-4">{c.callNotes.map(note => <p key={note}>{note}</p>)}</div>
            </div>
          </section>

          <section id="dev-expert" className={styles.docSection}>
            <div className={styles.expertGrid}>
              <div><h2>{c.expertTitle}</h2><p>{c.expertBody}</p><p className={styles.note}>{c.expertNote}</p></div>
              <ul className={styles.checks}>{c.checks.map(check => <li key={check}><Check size={16} aria-hidden />{check}</li>)}</ul>
            </div>
          </section>
        </div>
      </div>
    </main>
    <SiteFooter />
  </>;
}
