[待执行]

# LAMP-C24 — 部署 C17+C20+C22+C23 到 production

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-26
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景

C17/C20/C22/C23 四轮迭代都在 `apps/web/lib/prompt-planner.ts` 本地修改（仅 `SYSTEM_PROMPT` 字符串 + `sanitizeShot()` 函数），均通过 typecheck + build。需要合并到 master 并部署到 Vercel production。

## 任务

### 1. 确认改动范围

```bash
cd C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp
git diff apps/web/lib/prompt-planner.ts
```

确认只改了一个文件 `prompt-planner.ts`，改动内容为：
- `SYSTEM_PROMPT` 常量（C17 场景融合优先 + C20 VALIDATION 收紧）
- `sanitizeShot()` 函数（C22 sanitizer 后处理 + C23 放宽 oversized）
- 删除 C21 的 validate+retry 逻辑

### 2. Checkout 新分支 + 提交

```bash
git checkout -b feat/planner-sanitizer-v4
git add apps/web/lib/prompt-planner.ts
git commit -m "feat(planner): scene-first fusion + sanitizer (C17/C20/C22/C23)

- C17: Replace scale-lock with scene-first fusion strategy
- C20: Tighten VALIDATION (lamp once only, 7+ sentences, 80%+ room)
- C22: Replace reject+retry with sanitizer post-processing
- C23: Move 'oversized' from hard-reject to sanitizer deletion

Sanitizer handles: mid-prompt lamp mentions → ceiling detail,
70-79 word prompts → pad with neutral room sentence,
forbidden words (cm/%/hero product) → hard reject.
Planner reliability ~67% per session (deepseek-v4-flash limitation)."
git push origin feat/planner-sanitizer-v4
```

### 3. 创建 PR

```bash
gh pr create --title "feat(planner): scene-first fusion + sanitizer v4" \
  --body "C17/C20/C22/C23 合并：场景融合优先 prompt + sanitizer 后处理。详见 tasks/LAMP-C17.md ~ LAMP-C23.md" \
  --base master
```

### 4. 合并

PR CI 通过后立即 merge：

```bash
gh pr merge --merge
```

### 5. 验证部署

```bash
# 等 Vercel deploy webhook 触发，确认 production 部署完成
curl -s -o /dev/null -w "%{http_code}" https://lampstage.com/
```

确认返回 200。

### 6. 写执行记录

在 `tasks/LAMP-C24.md` 末尾写：
- commit SHA
- PR number
- Vercel deploy 状态
- lampstage.com 200 OK 确认
- 状态改 [已完成]

## 红线

- 不改任何代码，只做 git 操作
- 不泄露密钥
- 不 force push
- merge 不用 squash，用 `--merge` 保留完整 history

## 依据

- 用户口头指令：把 C17/C20/C22/C23 一起合并部署
- `prompt-planner.ts` 当前本地状态：typecheck + build 通过
