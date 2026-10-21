[待验收]

# LAMP-C13 — 识图模型从 gpt-5.5 改为 gpt-5.4-nano

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-24
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景
lampstage 线上生产环境调 **识图(产品卡)** 时用 gpt-5.5,但当前 yunwu API key 无权访问 gpt-5.5(返回 403:`该令牌无权访问模型 gpt-5.5`)。全部 2 次识图均失败。

用户指定:
- 新模型: **gpt-5.4-nano**
- 新 key: `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\.yunwu_key.md` 第 3 行(`gpt-5.4-nano key：sk-...IQHv`)
- API 地址不变: `https://yunwu.ai/v1`

## 要求
替换识图(产品卡)的模型 **和** 对应 API key,两处都改,缺一不可。

## 具体改动

### 1. 模型名
**`apps/web/lib/lamp-profile.ts`** 第 17 行:
```ts
const MODEL = process.env.LAMP_PROFILE_MODEL || "gpt-5.5";
```
改为:
```ts
const MODEL = process.env.LAMP_PROFILE_MODEL || "gpt-5.4-nano";
```
或者配 Vercel env `LAMP_PROFILE_MODEL=gpt-5.4-nano`(不改代码更安全)。

### 2. API key (Vercel 环境变量)
- 读 `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\.yunwu_key.md` 第 3 行(`gpt-5.4-nano key：sk-...IQHv`),提取真实 key 值
- 在 Vercel project `lampstage` 的 production env 中,将 `YUNWU_API_KEY` 更新为这个新 key
- 注意:不是改代码里的 key,是配 Vercel 环境变量(线上环境变量)

不改其他文件,不碰 prompt-planner.ts / suggest-scenes.ts / 生图(gemini)/规划(deepseek-v4-flash)等其他模块。

## 改完后
- 本地验证:调一次识图(npm 脚本或工具调用看返回 200)
- commit → push → 确认 Vercel production deploy 成功
- 回到管理后台看识图(产品卡)状态是否从 0% 变正常

## 注意
- 不改密钥(已有 YUNWU_API_KEY)
- 不碰生图(gemini)/规划(deepseek-v4-flash)等其他模块
- 不改密钥值

## 依据
- 管理后台截图:识图(产品卡) 0%成功·2次·均1165ms·模型gpt-5.5·403
- 用户指定:模型名 gpt-5.4-nano,走 yunwu.ai/v1(现有 ENDPOINT 和 key 不变)

## 执行记录
- 2026-06-24 Codex:
  - 代码: 在干净 worktree `lamp-saas-mvp-c13` 从最新 `origin/master` 开分支 `codex/lamp-c13-profile-model`,只改 `apps/web/lib/lamp-profile.ts` 一行,默认识图模型从 `gpt-5.5` 改为 `gpt-5.4-nano`。
  - Vercel env: `YUNWU_API_KEY` 已按指定来源更新; `LAMP_PROFILE_MODEL=gpt-5.4-nano` 已配置。最终复查为 Production + Preview 均有 `YUNWU_API_KEY` 与 `LAMP_PROFILE_MODEL`; key 值未回显。
  - 本地识图验证: 直接调用 yunwu `gpt-5.4-nano` vision 返回 HTTP 200; 再用当前 `inferLampProfile` 对三头白吊灯样本跑通,返回 `lamp_type=pendant`,并写入 `toolCallLog`。
  - 验证命令: `npx npm@10.9.8 ci` 通过; `npx prisma generate` 通过; `npx tsc --noEmit` 通过; `npm run build` 通过。
  - GitHub: PR #2 `https://github.com/boss007jie-ui/lampstage/pull/2` 已创建并合并; merge commit `7d4b61334d6b01809b4163c48dce59c41da0fe28`。
  - CI/部署: master CI run `28079043033` success; Vercel Production deployment `dpl_FiEANRMpay14vBqFpiEhiRzxpHV7` Ready; `https://lampstage.com/` 与 `https://www.lampstage.com/` 均返回 200。
  - 管理后台数据层: `toolCallLog` 最近 24h 中 `lamp_profile` 已从 2 failed / 0 ok 变为 2 failed / 1 ok; 最新 `lamp_profile` 记录为 `model=gpt-5.4-nano`, `status=ok`, `http_status=200`。后台 UI 需要管理员 cookie,无 cookie 请求返回 403,所以本次用同源数据库日志汇总核验。
