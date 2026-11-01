"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ArrowUpRight, Check, Copy, Play, X } from "@phosphor-icons/react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { Dialog } from "@/components/ui/Dialog";
import { useLang } from "@/components/i18n/LangProvider";
import styles from "./home.module.css";

type StudyId = "bottle" | "motion" | "set" | "hands";
type Study = {
  id: StudyId; index: string; kind: string; title: string; desc: string; meta: string; tags: string[];
  src: string; width: number; height: number; video?: string; poster?: string; alt: string;
};

const studyCopy: Record<"zh" | "en", Study[]> = {
  zh: [
    {
      id: "bottle", index: "01", kind: "图片", title: "琥珀香氛 · 午后硬光",
      desc: "以硬光、砂岩与亚麻建立品牌质感，一张图即可延展成首屏、详情页与社交素材。",
      meta: "4:5 · 2K · 场景合成", tags: ["商品主视觉", "硬光", "材质叙事"],
      src: "/brand-gallery/study-bottle.webp", width: 1200, height: 1607,
      alt: "琥珀色香氛瓶置于砂岩上，硬光投下长阴影",
    },
    {
      id: "motion", index: "02", kind: "视频", title: "陶灯 · 五秒推近",
      desc: "从一张产品静帧生成连续镜头：光线呼吸、尘埃漂浮、镜头缓慢推近，保留原图的色彩与质感。",
      meta: "3:4 · 5s · 首帧参考", tags: ["图生视频", "产品短片", "首帧控制"],
      src: "/brand-gallery/study-lamp-poster.webp", poster: "/brand-gallery/study-lamp-poster.webp",
      video: "/brand-gallery/study-lamp.mp4", width: 900, height: 1205,
      alt: "陶土台灯在窗边发出暖光，画面缓慢推近",
    },
    {
      id: "set", index: "03", kind: "图片", title: "护理套装 · 三段陈列",
      desc: "同一视觉语言下的多品类陈列，适合电商详情页、投放切图与季节性活动。",
      meta: "3:2 · 2K · 色块布景", tags: ["电商套图", "多品类", "投放切图"],
      src: "/brand-gallery/study-set.webp", width: 1500, height: 1006,
      alt: "三件护理产品陈列在砂岩台阶上，橙色与米色背景",
    },
    {
      id: "hands", index: "04", kind: "图片", title: "手感 · 晨光与亚麻",
      desc: "以手部与材质特写补足品牌叙事，可作为详情页第二屏、开箱内容与社交素材。",
      meta: "4:5 · 2K · 生活场景", tags: ["细节特写", "人物局部", "社交素材"],
      src: "/brand-gallery/study-hands.webp", width: 1000, height: 1339,
      alt: "双手捧着斑点陶瓷杯，晨光落在亚麻衣袖上",
    },
  ],
  en: [
    {
      id: "bottle", index: "01", kind: "Image", title: "Amber fragrance · afternoon light",
      desc: "Hard sunlight, travertine and linen establish the brand texture. One still extends to the hero, PDP and social cuts.",
      meta: "4:5 · 2K · scene composite", tags: ["Key visual", "Hard light", "Material story"],
      src: "/brand-gallery/study-bottle.webp", width: 1200, height: 1607,
      alt: "Amber fragrance bottle on travertine with a long hard shadow",
    },
    {
      id: "motion", index: "02", kind: "Video", title: "Ceramic lamp · five-second push-in",
      desc: "A single product still becomes a continuous shot: breathing light, drifting dust and a slow camera push-in, keeping the original color and texture.",
      meta: "3:4 · 5s · first-frame reference", tags: ["Image to video", "Product film", "First-frame control"],
      src: "/brand-gallery/study-lamp-poster.webp", poster: "/brand-gallery/study-lamp-poster.webp",
      video: "/brand-gallery/study-lamp.mp4", width: 900, height: 1205,
      alt: "Ceramic lamp glowing by a window as the camera slowly pushes in",
    },
    {
      id: "set", index: "03", kind: "Image", title: "Care set · three-step staging",
      desc: "A multi-product arrangement in the same visual language, ready for PDP modules, paid cutdowns and seasonal campaigns.",
      meta: "3:2 · 2K · color-block set", tags: ["Commerce set", "Multi-product", "Cutdowns"],
      src: "/brand-gallery/study-set.webp", width: 1500, height: 1006,
      alt: "Three care products staged on travertine steps against orange and cream",
    },
    {
      id: "hands", index: "04", kind: "Image", title: "Touch · morning light and linen",
      desc: "Hands and material details complete the brand story, useful for the second PDP screen, unboxing content and social.",
      meta: "4:5 · 2K · lifestyle", tags: ["Detail", "Hands", "Social"],
      src: "/brand-gallery/study-hands.webp", width: 1000, height: 1339,
      alt: "Hands holding a speckled ceramic cup in morning light on linen sleeves",
    },
  ],
};

const copy = {
  zh: {
    studio: "01 / STUDIO",
    stage: "舞台已就绪 · 由你定义内容",
    console: "接入信息",
    mcp: "MCP",
    auth: "AUTH",
    surface: "SURFACE",
    bearer: "Bearer API Key",
    surfaces: "素材 · 图片 · 参考视频复刻",
    gallery: "创作实例",
    galleryNote: "同一套品牌素材，覆盖主视觉、场景图、产品短片与投放物料。",
    pipelineLabel: "从一张图到一组素材",
    pipelineText: "上传参考图 → 图片任务 → 视频任务 → 取回结果。每一步都可以在 WorkBuddy Expert 中通过 API 触发。",
    pipelineCta: "查看生成工作流",
    flowLabel: "如何接入",
    flowTitle: "三步，把网站 API 接入 WorkBuddy Expert。",
    steps: [
      ["创建并保存 API Key", "在账户页生成个人密钥，只在创建时显示一次。"],
      ["在 WorkBuddy 配置连接器", "使用 API 地址和 Bearer 密钥，让 Expert 发现能力目录。"],
      ["从 Expert 发起并跟踪任务", "上传素材、提交异步任务、查询状态并安全返回结果。"],
    ],
    client: "调用方",
    platform: "平台",
    output: "产出",
    outputValue: "素材 · 图片 · 视频",
    diagramNote: "供应商密钥保留在服务端，Expert 只持有个人 Bearer 密钥。",
    closingKicker: "开始接入",
    closingTitle: "把创作，接入你的日常。",
    closingBody: "创建 API 密钥，连接 WorkBuddy，将图片、视频与商品内容能力融入你的产品与业务流程。",
    create: "生成 API 密钥",
    docs: "查看接入文档",
  },
  en: {
    studio: "01 / STUDIO",
    stage: "The stage is ready · you define the content",
    console: "Connection",
    mcp: "MCP",
    auth: "AUTH",
    surface: "SURFACE",
    bearer: "Bearer API Key",
    surfaces: "Assets · images · reference video",
    gallery: "Selected studies",
    galleryNote: "One visual system across key visuals, sets, a product film and social cutdowns.",
    pipelineLabel: "From one still to a full set",
    pipelineText: "Upload references → image jobs → video jobs → retrieve results. Every step can be triggered from WorkBuddy Expert through the API.",
    pipelineCta: "See the generation workflow",
    flowLabel: "How to connect",
    flowTitle: "Three steps to bring the API into WorkBuddy Expert.",
    steps: [
      ["Create and save an API key", "Generate a personal key on the account page; it is shown once."],
      ["Configure the WorkBuddy connector", "Use the API URL and Bearer key so the Expert can discover capabilities."],
      ["Run and track jobs from the Expert", "Upload assets, submit async jobs, poll status and return results safely."],
    ],
    client: "Client",
    platform: "Platform",
    output: "Output",
    outputValue: "Assets · images · video",
    diagramNote: "Provider credentials stay server-side; the Expert only holds a personal Bearer key.",
    closingKicker: "Start integrating",
    closingTitle: "Make creativity part of your everyday.",
    closingBody: "Create an API key, connect WorkBuddy, and bring image, video and product content into your products and workflows.",
    create: "Create API key",
    docs: "Read the integration guide",
  },
};

export default function HomePage() {
  const { t, lang } = useLang();
  const c = copy[lang];
  const [study, setStudy] = useState<StudyId | null>(null);
  const [copied, setCopied] = useState(false);
  const studies = lang === "zh" ? studyCopy.zh : studyCopy.en;
  const activeStudy = study ? studies.find(item => item.id === study) ?? null : null;

  async function copyMcp() {
    try {
      await navigator.clipboard.writeText("https://lampstage.com/api/mcp");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return <>
    <SiteHeader />
    <main id="main-content" className={styles.home}>
      <section className={styles.hero} aria-labelledby="home-title">
        <div className={styles.shell}>
          <div className={styles.heroGrid}>
            <div className={styles.heroCopy}>
              <span className={`${styles.mono} ${styles.eyebrow}`}>{c.studio}</span>
              <h1 id="home-title" className={lang === "en" ? styles.englishTitle : undefined}>
                <span>{t("gallery_headline_first")}</span>
                <span>{t("gallery_headline_second")}</span>
              </h1>
              <div className={styles.heroRule}><span aria-hidden="true" /><span className={styles.mono}>{c.stage}</span></div>
            </div>

            <div className={styles.heroSide}>
              <p className={styles.lead}>{t("gallery_intro")}</p>
              <div className={styles.actions}>
                <Link href="/developers" className={styles.primary}>{t("gallery_connect")}<ArrowUpRight size={17} aria-hidden /></Link>
                <Link href="/developers#quickstart" className={styles.ghost}>{t("gallery_read_guide")}<ArrowRight size={16} aria-hidden /></Link>
              </div>

              <div className={styles.console} aria-label={c.console}>
                <div className={styles.consoleHead}><span>{c.console}</span><span className={styles.state}><i aria-hidden="true" />{c.mcp}</span></div>
                <div className={styles.consoleRow}><span className={styles.mono}>{c.mcp}</span><code>lampstage.com/api/mcp</code>
                  <button type="button" className={styles.copyBtn} onClick={() => void copyMcp()} aria-label={lang === "zh" ? "复制 MCP 地址" : "Copy MCP URL"}>{copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}</button>
                </div>
                <div className={styles.consoleRow}><span className={styles.mono}>{c.auth}</span><span>{c.bearer}</span></div>
                <div className={styles.consoleRow}><span className={styles.mono}>{c.surface}</span><span>{c.surfaces}</span></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className={`${styles.section} ${styles.gallerySection}`} aria-label={c.gallery}>
        <div className={styles.shell}>
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>{c.gallery}</h2>
            <span className={styles.note}>{c.galleryNote}</span>
          </div>
          <div className={styles.studies}>
            {studies.map((item, index) => (
              <article key={item.id} className={styles.study}>
                <button type="button" className={styles.studyMedia} onClick={() => setStudy(item.id)} aria-label={`${item.kind} · ${item.title}`}>
                  <Image src={item.src} alt={item.alt} fill priority={index === 0} sizes="(max-width: 960px) 92vw, 58vw" />
                  <span className={`${styles.mono} ${styles.studyIndex}`}>{item.index}</span>
                  <span className={`${styles.mono} ${styles.studyMeta}`}>{item.meta}</span>
                  {item.video && <><span className={styles.play}><Play size={18} weight="fill" aria-hidden /></span><span className={styles.duration}>00:05</span></>}
                </button>
                <div className={styles.studyBody}>
                  <div className={styles.studyHead}><h3>{item.title}</h3><span className={styles.mono}>{item.kind}</span></div>
                  <p>{item.desc}</p>
                  <ul className={styles.tags}>{item.tags.map(tag => <li key={tag}>{tag}</li>)}</ul>
                </div>
              </article>
            ))}
          </div>
          <div className={styles.pipeline}>
            <div className={styles.pipelineCopy}>
              <span className={`${styles.mono} ${styles.label}`}>{c.pipelineLabel}</span>
              <p>{c.pipelineText}</p>
            </div>
            <Link href="/developers#endpoints" className={styles.pipelineLink}>{c.pipelineCta}<ArrowRight size={15} aria-hidden /></Link>
          </div>
        </div>
      </section>

      <section className={`${styles.section} ${styles.flowSection}`}>
        <div className={styles.shell}>
          <div className={styles.sectionHead}>
            <div><span className={styles.label}>{c.flowLabel}</span><h2 className={styles.h2}>{c.flowTitle}</h2></div>
          </div>
          <ol className={styles.steps}>
            {c.steps.map(([title, body], index) => <li key={title}><span className={`${styles.mono} ${styles.stepNum}`}>0{index + 1}</span><div><h3>{title}</h3><p>{body}</p></div></li>)}
          </ol>
          <div className={styles.diagram} role="img" aria-label={c.flowTitle}>
            <div className={styles.node}><span>{c.client}</span><strong>WorkBuddy Expert</strong></div>
            <div className={styles.link}><span className={styles.mono}>/api/mcp</span></div>
            <div className={`${styles.node} ${styles.nodeAccent}`}><span>{c.platform}</span><strong>Lampstage API</strong></div>
            <div className={styles.link}><span className={styles.mono}>/api/v1</span></div>
            <div className={styles.node}><span>{c.output}</span><strong>{c.outputValue}</strong></div>
          </div>
          <p className={styles.diagramNote}>{c.diagramNote}</p>
        </div>
      </section>

      <section className={`${styles.section} ${styles.closingSection}`}>
        <div className={styles.shell}>
          <span className={styles.label}>{c.closingKicker}</span>
          <h2 className={styles.display2}>{c.closingTitle}</h2>
          <p className={styles.lead}>{c.closingBody}</p>
          <div className={styles.actions}>
            <Link href="/account" className={styles.primary}>{c.create}<ArrowRight size={16} aria-hidden /></Link>
            <Link href="/developers" className={styles.ghost}>{c.docs}</Link>
          </div>
        </div>
      </section>
    </main>
    <SiteFooter />

    <Dialog open={activeStudy !== null} onClose={() => setStudy(null)} titleId="study-title" className={styles.studyDialog}>
      {activeStudy && <>
        <div className={styles.studyHeading}>
          <div>
            <span className={styles.dialogKicker}>{activeStudy.kind} · {activeStudy.index}</span>
            <h2 id="study-title">{activeStudy.title}</h2>
            <p className={styles.dialogMeta}>{activeStudy.meta}</p>
          </div>
          <button type="button" className="icon-button" onClick={() => setStudy(null)} aria-label={t("gallery_close")}><X size={23} aria-hidden /></button>
        </div>
        {activeStudy.video ? <video className={styles.studyVideo} src={activeStudy.video} poster={activeStudy.poster} controls autoPlay muted loop playsInline tabIndex={0} aria-label={activeStudy.title} aria-describedby="study-note" /> :
          <Image src={activeStudy.src} alt={activeStudy.alt} width={activeStudy.width} height={activeStudy.height} className={styles.studyImage} />}
        <div className={styles.studyFooter}>
          <p id="study-note" className={styles.studyNote}>{activeStudy.desc}</p>
          <ul className={styles.tags}>{activeStudy.tags.map(tag => <li key={tag}>{tag}</li>)}</ul>
        </div>
      </>}
    </Dialog>
  </>;
}
