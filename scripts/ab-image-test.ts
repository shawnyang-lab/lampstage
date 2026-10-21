/**
 * LAMP-C28-v2 — A/B 生图对比：单图法 vs 双图法
 *
 * 运行方式（必须从 apps/web 目录执行，tsx 才能解析 @/* 路径别名）：
 *   cd apps/web
 *   npx tsx ../scripts/ab-image-test.ts
 *
 * 工作根：lamp-saas-mvp
 */
import { readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------------------
// 同步加载 .env.local 并设置代理 fetch（必须在 import prisma 相关模块前执行）
// ---------------------------------------------------------------------------
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");
const ENV_PATH = path.join(PROJECT_ROOT, "apps", "web", ".env.local");

function loadEnvLocalSync() {
  try {
    const raw = readFileSync(ENV_PATH, "utf-8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx === -1) continue;
      const key = trimmed.slice(0, idx).trim();
      let value = trimmed.slice(idx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
    console.log("[env] loaded " + ENV_PATH);
  } catch (e) {
    console.warn("[env] failed to load " + ENV_PATH + ": " + String(e));
  }
}
loadEnvLocalSync();

const HTTPS_PROXY =
  process.env.HTTPS_PROXY || process.env.https_proxy || "http://127.0.0.1:7897";

function _fetchWithProxyOnce(input, init) {
  return new Promise((resolve, reject) => {
    const url = new URL(typeof input === "string" ? input : input.toString());
    const method = (init?.method || "GET").toUpperCase();
    const headers = {};
    if (init?.headers && typeof init.headers === "object") {
      for (const [k, v] of Object.entries(init.headers)) {
        if (v !== undefined) headers[k] = String(v);
      }
    }
    const body = init?.body ? Buffer.from(init.body) : undefined;
    if (body && !headers["content-length"] && !headers["Content-Length"]) {
      headers["content-length"] = String(body.length);
    }
    const proxy = new URL(HTTPS_PROXY);
    const connectReq = http.request({
      hostname: proxy.hostname,
      port: proxy.port || 80,
      method: "CONNECT",
      path: url.hostname + ":" + (url.port || 443),
      headers: { Host: url.hostname + ":" + (url.port || 443) },
    });
    connectReq.on("connect", (res, socket) => {
      if (res.statusCode !== 200) {
        const msg = "CONNECT " + res.statusCode + " via " + HTTPS_PROXY + " to " + url.hostname;
        console.warn("[proxy]", msg);
        reject(new Error(msg));
        return;
      }
      const secureSocket = tls.connect({
        socket,
        servername: url.hostname,
        ALPNProtocols: ["http/1.1"],
      });
      const req = https.request(
        {
          method,
          hostname: url.hostname,
          port: url.port || 443,
          path: url.pathname + url.search,
          headers,
          socket: secureSocket,
        },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const buf = Buffer.concat(chunks);
            resolve({
              ok: res.statusCode >= 200 && res.statusCode < 300,
              status: res.statusCode,
              statusText: res.statusMessage || "",
              headers: res.headers,
              text: async () => buf.toString("utf-8"),
              json: async () => JSON.parse(buf.toString("utf-8")),
              arrayBuffer: async () =>
                buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
              blob: async () => new Blob([buf]),
              body: null,
              bodyUsed: true,
              redirected: false,
              type: "basic",
              url: url.toString(),
            });
          });
        },
      );
      req.on("error", reject);
      if (body) req.write(body);
      req.end();
    });
    connectReq.on("error", (err) => { console.warn("[proxy] CONNECT error:", err.message, err.code); reject(err); });
    connectReq.end();
  });
}


async function fetchWithProxy(input, init) {
  const maxRetries = 3;
  let lastErr;
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await _fetchWithProxyOnce(input, init);
    } catch (err) {
      lastErr = err;
      console.warn("[fetch] attempt " + (i + 1) + " failed: " + err.message);
      if (i < maxRetries - 1) {
        await new Promise((r) => setTimeout(r, 2000 + i * 2000));
      }
    }
  }
  throw lastErr;
}

if (HTTPS_PROXY && HTTPS_PROXY.toLowerCase() !== "false") {
  globalThis.fetch = fetchWithProxy;
  console.log("[proxy] using " + HTTPS_PROXY);
}

import {
  decideThreeShots,
  type LampProfileInput,
} from "@/lib/generation";
import { selectSceneSeed } from "@/lib/scene-seed";
import { nanoBananaProvider } from "@/lib/providers/nano-banana";
import type { AspectRatio, PlatformStyle } from "@/lib/providers/types";

// ---------------------------------------------------------------------------
// 常量
// ---------------------------------------------------------------------------
const OUT_DIR = path.join(PROJECT_ROOT, "tasks", "LAMP-C28-ab-v2");
const REPORT_PATH = path.join(PROJECT_ROOT, "tasks", "LAMP-C28-report-v2.md");

type SceneType =
  | "dining_room"
  | "living_room"
  | "entryway"
  | "bedroom";

type TimeOfDay = "daylight" | "dusk";

const SHOTS: { scene_type: SceneType; time_of_day: TimeOfDay; lit: boolean }[] = [
  { scene_type: "dining_room", time_of_day: "daylight", lit: false },
  { scene_type: "living_room", time_of_day: "dusk", lit: true },
  { scene_type: "entryway", time_of_day: "daylight", lit: false },
  { scene_type: "bedroom", time_of_day: "dusk", lit: true },
];

const FALLBACK_SCENE_REFS: Record<string, string> = {
  dining_room: "/scene-refs-v2/dining_offcenter_no_lamp.jpg",
  kitchen_island: "/scene-refs-v2/dining_offcenter_no_lamp.jpg",
  breakfast_nook: "/scene-refs-v2/corner_offcenter_no_lamp.jpg",
  living_room: "/scene-refs-v2/living_offcenter_no_lamp.jpg",
  living_side_table: "/scene-refs-v2/living_offcenter_no_lamp.jpg",
  entryway: "/scene-refs-v2/entryway_offcenter_no_lamp.jpg",
  hallway: "/scene-refs-v2/entryway_offcenter_no_lamp.jpg",
  bedroom: "/scene-refs-v2/bedroom_offcenter_no_lamp.jpg",
  bedside: "/scene-refs-v2/bedroom_offcenter_no_lamp.jpg",
  study: "/scene-refs-v2/study_offcenter_no_lamp.jpg",
  reading_nook: "/scene-refs-v2/corner_offcenter_no_lamp.jpg",
};

const PRODUCTS: {
  name: string;
  displayName: string;
  imagePath: string;
  profile: LampProfileInput;
}[] = [
  {
    name: "large_90cm",
    displayName: "90cm 藤编大吊灯",
    imagePath: "C:\\tmp\\lamp-c5-correct-source-three-white-pendants.png",
    profile: {
      lamp_type: "pendant",
      size_class: "large",
      size_hint_cm: 90,
      color_temp: "warm_3000k",
      target_audience: "nordic",
      material_keywords: ["woven rattan", "natural cane", "brass accent"],
      space_fit: [],
    },
  },
  {
    name: "small_45cm",
    displayName: "45cm 小吊灯",
    imagePath: "C:\\tmp\\lamp-c5-source-three-head-white-pendant.png",
    profile: {
      lamp_type: "pendant",
      size_class: "small",
      size_hint_cm: 45,
      color_temp: "warm_3000k",
      target_audience: "modern_luxury",
      material_keywords: ["white glass", "chrome"],
      space_fit: [],
    },
  },
];

const PLATFORM_STYLE: PlatformStyle = "domestic_ecommerce";
const ASPECT_RATIO: AspectRatio = "4_5";
const VISION_MODEL = process.env.VISION_MODEL || "gpt-4o-mini";
const VISION_ENDPOINT =
  process.env.VISION_ENDPOINT || "https://yunwu.ai/v1/chat/completions";

// ---------------------------------------------------------------------------
// buildRoomFirstPrompt 在生产代码 generation.ts 中是内部函数，未 export。
// 下面内联等价实现，保证 dual 法的 prompt 与生产代码一致。
// ---------------------------------------------------------------------------
const PLATFORM_STYLE_RULES: Record<PlatformStyle, string> = {
  domestic_ecommerce:
    "Clean Chinese e-commerce lifestyle image: bright, tidy, realistic home scene, clear enough to understand the lamp, but the room atmosphere is the main selling point.",
  brand_site:
    "Premium DTC/Shopify lifestyle image: natural light, calm editorial mood, realistic home styling, subtle composition.",
};

const ASPECT_LABEL: Record<AspectRatio, string> = {
  "1_1": "1:1 square aspect ratio",
  "4_5": "4:5 portrait aspect ratio",
  "16_9": "16:9 wide aspect ratio",
};

const STRICT_QUALITY = `Photoreal interior photography. Lamp appearance (material, color, shade shape) matches the reference image. The lamp and room share one coherent lighting system: correct ceiling perspective, contact shadows, ambient tint, depth of field and grain. No text or watermark.`.trim();

const PLACEMENT_BY_TYPE: Record<string, string> = {
  pendant: "hanging high on a cord, centered above the main table or seating area",
  ceiling: "mounted flush/high on the ceiling above the main seating or table",
  wall: "mounted on the wall beside the main seating or above a console",
  table: "placed on a side table, console or nightstand within the scene",
  floor: "standing on the floor beside the sofa or a reading corner",
  unknown: "placed naturally as a secondary fixture within the scene",
};

const SCALE_BY_SIZE: Record<string, string> = {
  small:
    "about the size of a dinner plate, at most one-quarter the width of the furniture below it",
  medium:
    "about the size of a serving tray, at most one-third the width of the furniture below it",
  large:
    "a statement piece but still clearly smaller than the furniture below it, at most half its width",
};

function buildDualPrompt(
  profile: LampProfileInput,
  lit: boolean,
  platformStyle: PlatformStyle,
  aspect: AspectRatio,
): string {
  const material =
    profile.material_keywords.length > 0
      ? profile.material_keywords.join(", ")
      : "the same";
  const lightLine = lit
    ? "The lamp is switched ON with a soft, realistic warm glow; let the glow spill subtly onto nearby ceiling, wall and surfaces while the rest of the room stays calm and natural, keeping the daylight already in the reference."
    : "The lamp is switched OFF — dark, unlit bulb with no glow; the room stays lit only by the natural daylight already in the reference image.";
  const body = [
    "Image 1 is the locked room reference. Keep its exact room layout, furniture, wall colour, flooring, window daylight, camera angle, ceiling geometry and overall atmosphere unchanged, while allowing and requiring new local shadows and subtle relighting caused by the added lamp.",
    `Image 2 is only the lamp's appearance reference. Add the ${material} ${profile.lamp_type} lamp exactly as shown in Image 2, keeping the same number of heads/shades/pendants and their arrangement, ${PLACEMENT_BY_TYPE[profile.lamp_type] ?? PLACEMENT_BY_TYPE.unknown}.`,
    "Preserve the lamp's exact silhouette, number of pendants/heads, shade shape, material and proportions from Image 2; do not redesign, simplify, or reduce it to a single head.",
    "Relight the lamp to match the room's light direction, color temperature and ambient tint; add realistic shadows on nearby ceiling/canopy surfaces, the table or floor below, and any wall behind it, with soft contact shadows at the mounting point. Let the lamp shades and materials softly pick up and reflect surrounding room colors. Blend edges with the image grain, depth of field and lens softness so it must not look like a cutout pasted on top.",
    `Match the room's perspective, daylight and shadow direction so the lamp looks truly photographed in the room. Keep the lamp ${SCALE_BY_SIZE[profile.size_class] ?? SCALE_BY_SIZE.medium}; it reads as one small installed fixture, secondary to the room.`,
    lightLine,
  ].join(" ");
  return `${body}

${PLATFORM_STYLE_RULES[platformStyle]}

Render at ${ASPECT_LABEL[aspect]}.

${STRICT_QUALITY}`;
}

type Method = "single" | "dual";

type Scores = {
  size_reasonableness: number;
  placement_naturalness: number;
  room_quality: number;
  product_fidelity: number;
  overall_usability: number;
};

type ShotResult = {
  index: number;
  scene_type: SceneType;
  time_of_day: TimeOfDay;
  lit: boolean;
  singlePrompt: string;
  dualPrompt: string;
  seedUrl: string;
  single: {
    ok: boolean;
    fileName: string;
    filePath: string;
    error?: string;
    scores?: Scores;
  };
  dual: {
    ok: boolean;
    fileName: string;
    filePath: string;
    error?: string;
    scores?: Scores;
  };
};

type ProductResult = {
  name: string;
  displayName: string;
  imagePath: string;
  profile: LampProfileInput;
  shots: ShotResult[];
};

// ---------------------------------------------------------------------------
// 获取房间参考图（优先用 selectSceneSeed，失败则回退本地场景图）
// ---------------------------------------------------------------------------
async function resolveSeedUrl(
  sceneType: string,
  targetAudience: string,
  timeOfDay: TimeOfDay,
): Promise<string> {
  try {
    const seed = await selectSceneSeed({
      sceneType,
      targetAudience,
      timeOfDay,
    });
    if (seed) return seed;
  } catch (e) {
    console.warn(
      `[selectSceneSeed] failed for ${sceneType}/${timeOfDay}: ${String(e)}`,
    );
  }
  return FALLBACK_SCENE_REFS[sceneType] || "";
}

// ---------------------------------------------------------------------------
// 用 vision 模型对单张图片打分
// ---------------------------------------------------------------------------
async function scoreImage(filePath: string): Promise<Scores | null> {
  const apiKey = process.env.YUNWU_API_KEY || process.env.YUNWU_IMAGE_KEY;
  if (!apiKey) {
    console.warn("[score] missing YUNWU_API_KEY / YUNWU_IMAGE_KEY");
    return null;
  }

  let b64: string;
  try {
    const bytes = await readFile(filePath);
    b64 = bytes.toString("base64");
  } catch (e) {
    console.warn(`[score] read failed ${filePath}: ${String(e)}`);
    return null;
  }

  const mime = filePath.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";

  const systemPrompt = `You are an image-quality judge for interior product photography.
Rate the image on 5 dimensions from 1 (worst) to 5 (best). Be critical and consistent.

Dimensions:
1. size_reasonableness: Does the lamp size look believable relative to the room and furniture? 1=oversized/dwarfing, 5=perfectly natural.
2. placement_naturalness: Does the lamp placement feel physically correct and not forced/centered like a catalog cutout? 1=awkward/forced, 5=naturally integrated.
3. room_quality: Are architecture, furniture, lighting and perspective photoreal and free of distortion? 1=distorted/fake, 5=real photograph.
4. product_fidelity: Does the rendered lamp match the reference product's material, shape and color? 1=unrecognizable, 5=identical.
5. overall_usability: Could this image be used directly in an e-commerce listing? 1=unusable, 5=ready to publish.

Return ONLY a JSON object with these exact keys and no markdown fence:
{
  "size_reasonableness": number,
  "placement_naturalness": number,
  "room_quality": number,
  "product_fidelity": number,
  "overall_usability": number,
  "reasoning": "one sentence"
}`;

  try {
    const res = await fetch(VISION_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: VISION_MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: [
              {
                type: "image_url",
                image_url: { url: `data:${mime};base64,${b64}` },
              },
              {
                type: "text",
                text: "Rate this AI-generated interior image containing a lamp. Return JSON only.",
              },
            ],
          },
        ],
        response_format: { type: "json_object" },
        temperature: 0.2,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.warn(`[score] HTTP ${res.status}: ${text.slice(0, 200)}`);
      return null;
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content || "";
    if (!content) {
      console.warn("[score] empty content");
      return null;
    }

    const parsed = JSON.parse(
      content.replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim(),
    ) as Partial<Scores & { reasoning?: string }>;

    const scores: Scores = {
      size_reasonableness: clampScore(parsed.size_reasonableness),
      placement_naturalness: clampScore(parsed.placement_naturalness),
      room_quality: clampScore(parsed.room_quality),
      product_fidelity: clampScore(parsed.product_fidelity),
      overall_usability: clampScore(parsed.overall_usability),
    };
    return scores;
  } catch (e) {
    console.warn(`[score] exception: ${String(e)}`);
    return null;
  }
}

function clampScore(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(1, Math.min(5, Math.round(n)));
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------
async function main() {
  if (!process.env.YUNWU_API_KEY && !process.env.YUNWU_IMAGE_KEY) {
    console.error("Error: YUNWU_API_KEY or YUNWU_IMAGE_KEY must be set.");
    process.exit(1);
  }

  await mkdir(OUT_DIR, { recursive: true });
  const results: ProductResult[] = [];

  for (const product of PRODUCTS) {
    const productDir = path.join(OUT_DIR, product.name);
    await mkdir(productDir, { recursive: true });
    const productResult: ProductResult = {
      ...product,
      shots: [],
    };

    console.log(`\n[product] ${product.displayName}`);

    for (let i = 0; i < SHOTS.length; i++) {
      const shot = SHOTS[i];
      const profile: LampProfileInput = {
        ...product.profile,
        space_fit: [shot.scene_type],
      };

      // single 法的 prompt：用 decideThreeShots 取第一个 shot（对应 space_fit[0]）
      const planned = decideThreeShots(profile, PLATFORM_STYLE, ASPECT_RATIO);
      const singlePrompt = planned[0]?.prompt || "";

      // dual 法的 prompt：用 buildDualPrompt（生产代码 buildRoomFirstPrompt 的等价实现）
      const dualPrompt = buildDualPrompt(
        profile,
        shot.lit,
        PLATFORM_STYLE,
        ASPECT_RATIO,
      );

      const seedUrl = await resolveSeedUrl(
        shot.scene_type,
        profile.target_audience,
        shot.time_of_day,
      );

      const baseName = `${i}_${shot.scene_type}_${shot.time_of_day}`;
      const singleFileName = `${baseName}_single.png`;
      const dualFileName = `${baseName}_dual.png`;
      const singleFilePath = path.join(productDir, singleFileName);
      const dualFilePath = path.join(productDir, dualFileName);

      console.log(
        `  [shot ${i}] ${shot.scene_type} / ${shot.time_of_day} (seed=${seedUrl || "none"})`,
      );

      // single
      const singleRes = await nanoBananaProvider.generate({
        prompt: singlePrompt,
        referenceImageUrl: product.imagePath,
        aspectRatio: ASPECT_RATIO,
        platformStyle: PLATFORM_STYLE,
        outputCount: 1,
        jobId: `ab-v2-single-${product.name}-${i}`,
      });

      const shotResult: ShotResult = {
        index: i,
        scene_type: shot.scene_type,
        time_of_day: shot.time_of_day,
        lit: shot.lit,
        singlePrompt,
        dualPrompt,
        seedUrl,
        single: {
          ok: singleRes.ok,
          fileName: singleFileName,
          filePath: singleFilePath,
        },
        dual: {
          ok: false,
          fileName: dualFileName,
          filePath: dualFilePath,
        },
      };

      if (singleRes.ok && singleRes.bytes) {
        await writeFile(singleFilePath, singleRes.bytes);
        console.log(`    single -> ${singleFileName}`);
        shotResult.single.scores = await scoreImage(singleFilePath);
      } else {
        shotResult.single.error = singleRes.error || "unknown error";
        console.warn(`    single FAILED: ${shotResult.single.error}`);
      }

      // dual
      const dualRes = await nanoBananaProvider.generate({
        prompt: dualPrompt,
        referenceImageUrl: product.imagePath,
        compositionReferenceUrl: seedUrl,
        aspectRatio: ASPECT_RATIO,
        platformStyle: PLATFORM_STYLE,
        outputCount: 1,
        jobId: `ab-v2-dual-${product.name}-${i}`,
      });

      shotResult.dual.ok = dualRes.ok;
      if (dualRes.ok && dualRes.bytes) {
        await writeFile(dualFilePath, dualRes.bytes);
        console.log(`    dual   -> ${dualFileName}`);
        shotResult.dual.scores = await scoreImage(dualFilePath);
      } else {
        shotResult.dual.error = dualRes.error || "unknown error";
        console.warn(`    dual   FAILED: ${shotResult.dual.error}`);
      }

      productResult.shots.push(shotResult);
    }

    await writeFile(
      path.join(productDir, "meta.json"),
      JSON.stringify(productResult, null, 2),
    );
    results.push(productResult);
  }

  await writeFile(REPORT_PATH, buildReport(results));
  console.log(`\n[done] report -> ${REPORT_PATH}`);
}

// ---------------------------------------------------------------------------
// 报告
// ---------------------------------------------------------------------------
function buildReport(results: ProductResult[]): string {
  const lines: string[] = [];
  lines.push("# LAMP-C28-v2 A/B 生图对比报告：单图法 vs 双图法");
  lines.push("");
  lines.push(`生成时间：${new Date().toLocaleString("zh-CN")}`);
  lines.push(`测试维度：2 产品 × 4 shot × 2 方法 = 16 张图`);
  lines.push(`模型：${process.env.NANO_BANANA_MODEL || "gemini-3.1-flash-image"}`);
  lines.push(`vision 评分模型：${VISION_MODEL}`);
  lines.push("");

  for (const product of results) {
    lines.push(`## ${product.displayName}`);
    lines.push("");
    lines.push(`产品图：${product.imagePath}`);
    lines.push("");

    lines.push("### 评分表");
    lines.push("");
    lines.push(
      "| shot | 方法 | 大小合理 | 位置自然 | 房间质量 | 产品保真 | 整体可用 | 平均分 | 文件 |",
    );
    lines.push(
      "|------|------|----------|----------|----------|----------|----------|--------|------|",
    );

    for (const shot of product.shots) {
      for (const method of ["single", "dual"] as Method[]) {
        const m = shot[method];
        const scores = m.scores;
        const avg = scores
          ? (
              (scores.size_reasonableness +
                scores.placement_naturalness +
                scores.room_quality +
                scores.product_fidelity +
                scores.overall_usability) /
              5
            ).toFixed(2)
          : "-";
        lines.push(
          [
            `${shot.index}_${shot.scene_type}_${shot.time_of_day}`,
            method,
            scores?.size_reasonableness ?? "-",
            scores?.placement_naturalness ?? "-",
            scores?.room_quality ?? "-",
            scores?.product_fidelity ?? "-",
            scores?.overall_usability ?? "-",
            avg,
            m.ok ? m.fileName : `ERROR: ${m.error || "failed"}`,
          ].join(" | "),
        );
      }
    }
    lines.push("");

    lines.push("### 平均分对比");
    lines.push("");
    const singleScores: Scores[] = [];
    const dualScores: Scores[] = [];
    for (const shot of product.shots) {
      if (shot.single.scores) singleScores.push(shot.single.scores);
      if (shot.dual.scores) dualScores.push(shot.dual.scores);
    }
    lines.push(buildAvgTable(product.displayName, singleScores, dualScores));
    lines.push("");
  }

  lines.push("## 全局汇总");
  lines.push("");
  const allSingle: Scores[] = [];
  const allDual: Scores[] = [];
  for (const product of results) {
    for (const shot of product.shots) {
      if (shot.single.scores) allSingle.push(shot.single.scores);
      if (shot.dual.scores) allDual.push(shot.dual.scores);
    }
  }
  lines.push(buildAvgTable("全部产品", allSingle, allDual));
  lines.push("");

  lines.push("## 结论");
  lines.push("");
  const singleAvg = averageScores(allSingle);
  const dualAvg = averageScores(allDual);
  if (!singleAvg || !dualAvg) {
    lines.push(
      "评分数据不完整，无法给出明确结论。请检查 vision 评分是否成功以及图片是否全部生成。",
    );
  } else {
    const diff = dualAvg.overall_usability - singleAvg.overall_usability;
    lines.push(`- 单图法整体可用平均分：${singleAvg.overall_usability.toFixed(2)}`);
    lines.push(`- 双图法整体可用平均分：${dualAvg.overall_usability.toFixed(2)}`);
    lines.push(`- 分差：${diff >= 0 ? "+" : ""}${diff.toFixed(2)}`);
    lines.push("");
    if (diff > 0.3) {
      lines.push(
        "**建议：双图法在整体可用性上明显优于单图法，建议在小范围验证后逐步全面切换。** 切换前需确认：房间参考图库存覆盖主要空间、生成成本与单图法一致、产品保真度未下降。",
      );
    } else if (diff < -0.3) {
      lines.push(
        "**建议：当前测试结果显示单图法整体可用性更高，暂不切换。** 可针对失败场景补充更精准的 room reference 后再评估。",
      );
    } else {
      lines.push(
        "**建议：两种方法整体可用性接近。** 建议按产品尺寸/空间类型做更细粒度拆分：大吊灯优先用双图法锁定尺度，小吊灯或简单空间可继续用单图法以节约成本。",
      );
    }
  }
  lines.push("");

  const errors: string[] = [];
  for (const product of results) {
    for (const shot of product.shots) {
      if (!shot.single.ok)
        errors.push(
          `${product.displayName} ${shot.index}_${shot.scene_type} single: ${shot.single.error}`,
        );
      if (!shot.dual.ok)
        errors.push(
          `${product.displayName} ${shot.index}_${shot.scene_type} dual: ${shot.dual.error}`,
        );
    }
  }
  if (errors.length > 0) {
    lines.push("## 失败记录");
    lines.push("");
    for (const err of errors) lines.push(`- ${err}`);
    lines.push("");
  }

  return lines.join("\n");
}

function buildAvgTable(
  label: string,
  singleScores: Scores[],
  dualScores: Scores[],
): string {
  const singleAvg = averageScores(singleScores);
  const dualAvg = averageScores(dualScores);
  const rows = [
    "| 方法 | 大小合理 | 位置自然 | 房间质量 | 产品保真 | 整体可用 |",
    "|------|----------|----------|----------|----------|----------|",
  ];
  rows.push(
    `| 单图法 | ${fmt(singleAvg?.size_reasonableness)} | ${fmt(singleAvg?.placement_naturalness)} | ${fmt(singleAvg?.room_quality)} | ${fmt(singleAvg?.product_fidelity)} | ${fmt(singleAvg?.overall_usability)} |`,
  );
  rows.push(
    `| 双图法 | ${fmt(dualAvg?.size_reasonableness)} | ${fmt(dualAvg?.placement_naturalness)} | ${fmt(dualAvg?.room_quality)} | ${fmt(dualAvg?.product_fidelity)} | ${fmt(dualAvg?.overall_usability)} |`,
  );
  return rows.join("\n");
}

function fmt(n: number | undefined): string {
  return n === undefined ? "-" : n.toFixed(2);
}

function averageScores(scores: Scores[]): (Scores & { count: number }) | null {
  if (scores.length === 0) return null;
  const sum = scores.reduce(
    (acc, s) => ({
      size_reasonableness: acc.size_reasonableness + s.size_reasonableness,
      placement_naturalness: acc.placement_naturalness + s.placement_naturalness,
      room_quality: acc.room_quality + s.room_quality,
      product_fidelity: acc.product_fidelity + s.product_fidelity,
      overall_usability: acc.overall_usability + s.overall_usability,
    }),
    {
      size_reasonableness: 0,
      placement_naturalness: 0,
      room_quality: 0,
      product_fidelity: 0,
      overall_usability: 0,
    },
  );
  return {
    count: scores.length,
    size_reasonableness: sum.size_reasonableness / scores.length,
    placement_naturalness: sum.placement_naturalness / scores.length,
    room_quality: sum.room_quality / scores.length,
    product_fidelity: sum.product_fidelity / scores.length,
    overall_usability: sum.overall_usability / scores.length,
  };
}

main().catch((e) => {
  console.error("[fatal]", e);
  process.exit(1);
});
