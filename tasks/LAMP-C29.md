[待执行]

# LAMP-C29 — 排查 Nano Banana AggregateError 网络根因

工作根: `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景

C28-v2 A/B 生图对比脚本跑通，但 16 张图全部失败。`nanoBananaProvider.generate()` 抛出 `AggregateError`，没有进入 HTTP 返回阶段，没有图片。

数据库也不可达（Supabase pooler 连接失败），但 C28 脚本已 fallback 到本地 `/scene-refs-v2/*.jpg`，所以不是 16 张图失败的主因。

## 任务

### 1. 写一个最小复现脚本

创建 `scripts/probe-nano-banana.ts`：

```ts
import { nanoBananaProvider } from "@/lib/providers/nano-banana";

async function main() {
  console.log("env NANO_BANANA_ENDPOINT:", process.env.NANO_BANANA_ENDPOINT);
  console.log("env NANO_BANANA_MODEL:", process.env.NANO_BANANA_MODEL);
  console.log("env YUNWU_IMAGE_KEY exists:", !!process.env.YUNWU_IMAGE_KEY);
  console.log("env YUNWU_API_KEY exists:", !!process.env.YUNWU_API_KEY);

  const result = await nanoBananaProvider.generate({
    prompt: "A modern living room with a small pendant lamp.",
    referenceImageUrl: "C:\\tmp\\lamp-c5-correct-source-three-white-pendants.png",
    aspectRatio: "4_5",
    jobId: "probe-1",
  });

  console.log("result.ok:", result.ok);
  if (!result.ok) {
    console.log("result.error:", result.error);
    // 如果是 AggregateError，展开所有 cause
    try {
      const err = JSON.parse(result.error.replace(/^nano-banana exception: /, ""));
      if (err.name === "AggregateError" && Array.isArray(err.errors)) {
        console.log("AggregateError.errors:");
        err.errors.forEach((e: any, i: number) => console.log(`  [${i}]`, e));
      }
    } catch {}
  }
}

main().catch(console.error);
```

### 2. 展开 AggregateError

如果 `AggregateError` 无法通过 `JSON.parse` 展开，改用更底层的方式：

```ts
try {
  await nanoBananaProvider.generate({...});
} catch (e) {
  if (e instanceof AggregateError) {
    console.log("AggregateError message:", e.message);
    console.log("errors count:", e.errors.length);
    e.errors.forEach((err, i) => {
      console.log(`[${i}]`, err);
      if (err.cause) console.log(`    cause:`, err.cause);
    });
  } else {
    console.error("Other error:", e);
  }
}
```

### 3. 分层排查

根据展开的错误，定位到具体层：

| 错误特征 | 可能根因 | 验证动作 |
|----------|---------|---------|
| `ECONNREFUSED` / `ETIMEDOUT` | 代理/DNS/网络 | `curl -v https://yunwu.ai/health` 或 `nslookup yunwu.ai` |
| `UNABLE_TO_VERIFY_LEAF_SIGNATURE` | TLS/证书 | `curl -v` 看证书链；Node `--use-openssl-ca` 测试 |
| `fetch failed` + DNS 相关 | DNS 解析失败 | 换 8.8.8.8 / 114.114.114.114 |
| `401 Unauthorized` / `403` | key 权限 | 换 `YUNWU_API_KEY` vs `YUNWU_IMAGE_KEY` |
| `404` / `400` | endpoint/model | 直接 curl yunwu 接口看返回 |

### 4. 直接 curl 验证

用同样的 key 和 endpoint，直接 curl：

```bash
curl -v https://yunwu.ai/v1beta/models/gemini-3.1-flash-image:generateContent \
  -H "Authorization: Bearer $YUNWU_IMAGE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"contents":[{"role":"user","parts":[{"text":"test"}]}],"generationConfig":{"responseModalities":["TEXT","IMAGE"],"imageConfig":{"aspectRatio":"1:1"}}}'
```

记录 HTTP 状态码、响应体、是否连通。

### 5. 修复并复测

根据根因修复：
- 如果是代理问题：检查系统代理/Clash/V2Ray 是否影响 Node fetch
- 如果是 TLS 问题：尝试 `NODE_TLS_REJECT_UNAUTHORIZED=0` 测试（仅测试，不生产）
- 如果是 DNS 问题：换 DNS 或改 hosts
- 如果是 key 问题：换 key 或确认 yunwu 权限
- 如果是 endpoint/model 问题：确认 `NANO_BANANA_ENDPOINT` 和 `NANO_BANANA_MODEL`

修复后，重新跑 `scripts/probe-nano-banana.ts`，确认能返回图片或正常 HTTP 错误（非 AggregateError）。

### 6. 修复 C28-v2 脚本

如果根因是环境配置（代理/key），修好后重跑 `scripts/ab-image-test.ts`：
- 生成 16 张图
- 再写 `scripts/ab-image-score.ts` 用 vision 评分
- 输出 `tasks/LAMP-C28-report-v2.md`

如果根因是代码问题（如 fetch 配置），修复 `nano-banana.ts` 或 `ab-image-test.ts`。

## 红线

- 只排查网络/环境/配置问题，不改动生产 prompt 逻辑
- 不泄露真实 key 到日志/报告
- 测试脚本不 commit/push
- 如果是代码 bug，修复后必须跑 typecheck + build

## 完成后回报

- AggregateError 展开内容
- 根因定位（代理/TLS/DNS/key/endpoint/代码）
- 修复方式
- 修复后 probe 是否成功
- 如果成功，C28-v2 重跑结果
- 本 SPEC 写执行记录，状态改 [待验收]
