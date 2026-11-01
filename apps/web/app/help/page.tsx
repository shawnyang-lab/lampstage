"use client";

import Link from "next/link";
import { ArrowRight, Check } from "@phosphor-icons/react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { useLang } from "@/components/i18n/LangProvider";
import styles from "./help.module.css";

const copy = {
  zh: {
    kicker: "接入帮助",
    title: "连接 WorkBuddy Expert，从这里开始",
    lead: "网站管理账户、素材、任务结果与用量。Expert 负责规划、生成、剪辑和审阅；单次视频生成返回待审素材，完整交付还需后续制作。",
    prepare: "接入前准备好这三项",
    body: "创建个人 API 密钥，按确认的候选包交接说明准备 Expert，再配置连接器。平台三图原创输入已有本地实现，原创模式默认关闭，生产部署尚未实际验收；是否可用须看实际能力与认证预检。试用包版本和取得方式尚未冻结。",
    cta: "创建 API 密钥",
    requirements: ["一个可登录的网站账号和个人 API Key", "经过确认的 Expert 包交接材料与支持原生凭据输入的宿主", "MCP 地址：https://lampstage.com/api/mcp"],
    stepsTitle: "从密钥到任务，按顺序完成。",
    steps: [
      ["创建并配置个人 Key", "在账户页创建密钥，列表支持复制时可再次复制。不可复制时立即保存新密钥；遗失后需重置，并更新连接器。只在宿主支持的原生凭据或 secret 配置字段填写，不发到聊天。"],
      ["分别检查服务与凭据", "health / capabilities 是公开接口，不能验证 Key。再携带 Key 请求 GET /api/v1/account/usage，确认认证读取成功；它不生成、不付款，但会计入调用次数。"],
      ["确认模式与预算后再生成", "按参考视频或三图原创模式准备素材，预检可用性与报价后确认本次预算。单次视频通过 REST 接入；远端 MCP 与客户本地桥是不同连接，本地桥仍待合流和宿主工具发现验收。按已确认交接范围使用，旧制作工具可见不代表可以启动。"],
    ],
    review: "任务状态是后续动作的依据",
    reviewBody: "单次视频先保存 request_id，收到响应后保存 id；其他任务保留 job_id。按返回的安全状态与下一步动作查询或恢复原回执。超时、状态未知或查不到时保留原身份核查，不自动换ID重投。相同请求和输入重放不会重复扣款，改动输入会冲突。生成素材仍需本地剪辑、播放、听音与整片审阅。",
    faq: "常见接入问题",
    questions: ["API Key 在哪里生成？", "一个密钥可以给其他人使用吗？", "哪些接口无需密钥？", "服务或视频预检不可用怎么办？", "旧视频项目还可以继续制作吗？", "单次生成完成就是成片交付吗？", "可以直接复用以前的分析，或只给产品做视频吗？", "预检和生成的费用在哪里核对？", "网站还需要直接操作素材生成吗？"],
    answers: [
      "登录账户页创建并管理密钥。支持复制的 Key 可再次复制；旧密钥或暂不可复制的 Key 如已遗失，需要重置并立即保存新值。重置会使旧值失效，能否重复复制以列表状态为准。若宿主未出现原生凭据输入入口，先核对连接器声明与宿主版本，不把密钥发到聊天。",
      "每个用户使用自己的 Key。泄露后先停用以阻断调用，重置并更新连接器后再按需启用；不再使用的 Key 可删除。Token 额度与调用次数是不同限制：查询及鉴权通过后的业务失败也可能计入次数，无次数上限时异步尽力记录，不是精确账单。",
      "API 发现入口、health 和 capabilities 是公开接口，返回成功不证明 Key 有效。个人用量、任务查询和写入需要 Bearer 鉴权；可用 GET /api/v1/account/usage 做不生成的认证检查。",
      "health 返回 503 或能力／预检提示不可用时，记录返回原因并暂缓提交，联系平台管理员核查。预检通过也不预留容量或价格；实际提交仍会再次检查。不要切换到旧制作入口绕过限制。",
      "当前正式接口关闭旧视频项目的创建、准备、渲染、片段审核、合成与恢复制作操作。已有记录和输出仍可按账户归属读取。新素材使用单次生成接口；旧工具仍在列表中不表示它还能执行。",
      "不是。单次输出是待本地审阅的视频素材；专家还要检查商品和动作、剪辑拼接、处理声音、完整播放并审阅后交付。缺少可验证输出时不能认定可交付，completed 或一次下载成功也不代表整片质量通过。",
      "参考 v1 需要动作片段和1–6张参考图，可请求4、5、6或8秒；原创 v2 使用恰好3张内容不同的有序图片，可请求5、6或8秒，无需动作视频。平台输入能力不等于专家已能仅凭产品自动交付整片。商品事实→创意脚本→整片制作及跨会话分析复用仍在集成验收，请按已确认范围试用。",
      "认证预检不生成、不扣 Token，但会计入 Key 调用次数。生成前确认报价与本次 Token 上限；生成后核对稳定账单回执中的已扣、已退和净额，按最新修订更新，不把各次读取的金额累加。缺回执时标为不可用，未知金额不记为0。账户流水已显示服务器核验的任务、调用和退款原扣款标识；确认无关联时显示“无任务关联”，未知或缺失字段显示“关联待核对”，不提供自动跳转或历史补账。0 Token 也不等于生成没有成本。",
      "当前产品以 WorkBuddy Expert 与 API 为主要入口。网站用于账户、密钥、资产、任务结果与用量；方案确认、制作和返修由 Expert 承接。",
    ],
    nextKicker: "下一步",
    next: "准备好绑定 Expert 了？",
    nextBody: "从开发者页查看接入约定，或登录账户创建个人 API 密钥。",
    docs: "查看接入文档",
    keys: "管理 API 密钥",
  },
  en: {
    kicker: "INTEGRATION HELP",
    title: "Start connecting your WorkBuddy Expert",
    lead: "The site manages accounts, assets, results and usage. Your Expert plans, generates, edits and reviews. A single video call returns material awaiting review; complete delivery requires further production.",
    prepare: "Prepare these three things",
    body: "Create a personal API key, prepare the Expert using the confirmed candidate handoff, then configure the connector. Three-image original input is implemented locally, but original mode is disabled by default and production deployment has not been accepted through actual testing. Availability depends on actual capabilities and authenticated preview. The trial version and delivery method are not yet frozen.",
    cta: "Create API key",
    requirements: ["A signed-in account and personal API key", "A confirmed Expert handoff and a host supporting native credential input", "MCP URL: https://lampstage.com/api/mcp"],
    stepsTitle: "From key to job, in order.",
    steps: [
      ["Create and configure your key", "Create a key on the account page; copy it again when the list supports copying. Otherwise save the new secret immediately. If lost, reset it and update the connector. Use only a supported native credential or secret field, never chat."],
      ["Check service access and credentials separately", "Health and capabilities are public and cannot validate a key. Then call GET /api/v1/account/usage with your key to verify authenticated reading. It does not generate or pay, but counts as an API call."],
      ["Confirm the mode and budget before generating", "Prepare reference-video or three-image original inputs, preview readiness and price, then approve this request's budget. Single calls use REST. Remote MCP and the customer local bridge are separate connections; the bridge still awaits integration and host tool discovery. Follow the confirmed handoff; visible legacy tools do not authorize production."],
    ],
    review: "Let task status guide your next action",
    reviewBody: "For a single call, save request_id before submission and id when returned; keep job_id for other jobs. Use the returned safe state and next action to query or recover the original receipt. After a timeout, unknown state or missing result, retain the original identity and investigate; do not automatically resubmit under a new ID. Replaying the same request and inputs does not debit again; changed inputs cause a conflict. Generated material still needs local editing, playback, audio review and full-film acceptance.",
    faq: "Common integration questions",
    questions: ["Where do I create an API key?", "Can I share a key with another person?", "Which endpoints do not require a key?", "What if the service or video preview is unavailable?", "Can I continue producing a legacy video project?", "Does a completed single call mean a finished film?", "Can I reuse earlier analysis or make videos from product facts alone?", "Where do I check preview and generation charges?", "Do I need to operate generation from the site?"],
    answers: [
      "Create and manage keys on the account page. Keys with copying available can be copied again. If an older or currently uncopyable key is lost, reset it and save the new secret immediately. Reset invalidates the old value; repeat-copy availability is shown in the list. If native credential input is missing, check the connector declaration and host version. Never send the secret in chat.",
      "Use your own key. Disable a leaked key first, then reset it, update the connector and enable it when needed. Delete keys you no longer use. Token allowances and call limits are separate: reads and business failures after authentication may count as calls. Unlimited-call keys record counts asynchronously on a best-effort basis, not as an exact bill.",
      "API discovery, health and capabilities are public; success does not validate your key. Personal usage, job queries and writes require Bearer authentication. GET /api/v1/account/usage provides an authentication check without generation.",
      "If health returns 503 or capabilities/preview report unavailability, keep the reported reason, pause submission and contact the platform administrator. A successful preview does not reserve capacity or price; submission checks again. Do not bypass restrictions through legacy production endpoints.",
      "The current formal API closes legacy project creation, preparation, rendering, segment review, assembly and production recovery. Owned historical records and outputs remain readable. New material uses single calls; legacy tools appearing in a list do not mean they can execute.",
      "No. A single output is video material awaiting local review. The Expert must check products and actions, edit the film, handle audio, play it in full and review it before delivery. Without verified output, delivery is unavailable; completed or a successful download does not establish final quality acceptance.",
      "Reference v1 needs a motion clip and 1–6 reference images, requesting 4, 5, 6 or 8 seconds. Original v2 uses exactly 3 ordered images with distinct content, requesting 5, 6 or 8 seconds without a motion video. Platform input support does not mean an Expert can automatically deliver a full film from product facts alone. Product facts → creative script → complete film and cross-session analysis reuse are still undergoing integration acceptance. Follow the confirmed trial scope.",
      "Authenticated preview does not generate or debit Tokens, but counts toward the key's call limit. Approve the quote and Token cap before generation. Afterwards, check charged, refunded and net amounts in the stable billing receipt. Update to its latest revision without adding amounts from successive reads. A missing receipt is unavailable, and unknown amounts are not zero. Account transactions now display server-verified job, call and original-debit identifiers for refunds. Confirmed absence shows “No task association”; unknown or missing fields show “Association pending review”. There is no automatic navigation or historical rebilling. Zero Tokens do not mean generation has no cost.",
      "WorkBuddy Experts and the API are the main entry points. The site manages accounts, keys, assets, results and usage; the Expert handles plan approval, production and revisions.",
    ],
    nextKicker: "Next",
    next: "Ready to bind your Expert?",
    nextBody: "Read the integration contract on the Developers page or sign in to create a personal API key.",
    docs: "Read integration guide",
    keys: "Manage API keys",
  },
};

export default function HelpPage() {
  const { lang } = useLang();
  const c = copy[lang];
  return <><SiteHeader active="help" />
    <main className={styles.page}>
      <header className={styles.pageHead}>
        <span className={styles.kicker}>{c.kicker}</span>
        <h1>{c.title}</h1>
        <p>{c.lead}</p>
      </header>

      <div className={styles.body}>
        <section className={styles.prep}>
          <div>
            <h2>{c.prepare}</h2>
            <p>{c.body}</p>
            <Link href="/account" className={styles.primary}>{c.cta}<ArrowRight size={15} aria-hidden /></Link>
          </div>
          <ul>{c.requirements.map(item => <li key={item}><span><Check size={13} aria-hidden /></span>{item}</li>)}</ul>
        </section>

        <section className={styles.stepsSection}>
          <h2 className={styles.serif}>{c.stepsTitle}</h2>
          <ol className={styles.steps}>{c.steps.map(([title, body], index) => <li key={title}><span className={styles.mono}>0{index + 1}</span><h3>{title}</h3><p>{body}</p></li>)}</ol>
        </section>

        <section className={styles.notice}><h2>{c.review}</h2><p>{c.reviewBody}</p></section>

        <section className={styles.faq}>
          <h2 className={styles.serif}>{c.faq}</h2>
          <div>{c.questions.map((question, index) => <details key={question}><summary><span>{question}</span><span className={styles.mark} aria-hidden /></summary><p>{c.answers[index]}</p></details>)}</div>
        </section>

        <section className={styles.contact}>
          <div><span className={styles.label}>{c.nextKicker}</span><h2>{c.next}</h2><p>{c.nextBody}</p></div>
          <div className={styles.actions}><Link href="/developers" className={styles.primary}>{c.docs}</Link><Link href="/account" className={styles.ghost}>{c.keys}</Link></div>
        </section>
      </div>
    </main>
    <SiteFooter />
  </>;
}
