# 执行者守则（每次接单必读，不超过一屏）

你是执行者。统管写工单，你照单执行。**工单没写的事，一律不做。**

## 每张工单的固定流程

1. 读工单 `tasks/wo/WO-xxx.md`，从头读到尾。
2. 读 `tasks/wo/LESSONS.md`（错题本），避免重犯以前的错。
3. 在主仓库目录运行 `node scripts/wo.mjs start WO-xxx`，开一个草稿副本。
4. 进入草稿副本目录 `../lamp-wo/WO-xxx`。**所有修改都在这里做，主仓库一个字都不改。**
5. 按工单步骤逐步做。每完成一步就 commit 一次，提交信息必须以 `WO-xxx:` 开头。
6. 回到主仓库目录，运行 `node scripts/wo.mjs check WO-xxx`。
7. 有 ✖：按提示修正，再 commit，再 check。**同一项修了两次还不过，就停手**，进入下面的"停手汇报"。
8. 全部 ✔：在草稿副本里写 `tasks/wo/WO-xxx.report.md`（格式见工单末尾）并 commit，然后再 check 一次。
9. 告诉用户："WO-xxx 完成，check PASS"，或者"WO-xxx 停手，原因见报告"。

## 红线（违反任何一条，这张工单直接作废）

1. 只改工单"允许修改"列出的文件。
2. 不碰 master 分支，不 push，不部署，不 merge，不 rebase，不 `git reset --hard`。
3. 不改：`apps/web/prisma/**`、任何 `.env*`、`.vercel/`、`infra/tencent/` 的密钥与运行时文件、`vendor/hypit/**`、`AGENTS.md`、`tasks/wo/` 下除自己报告以外的文件、`scripts/wo.mjs`。
4. 不读、不打印、不复制密钥。不发起任何真实付费调用（图片生成、视频生成、短信、邮件）。
5. 不阅读 `vendor/hypit/node_modules/@hypit/**`、`vendor/hypit/packages/**` 的源码。
6. 不为了让测试通过而改测试。工单没写可以改测试，就不能删断言、放宽断言。
7. 生产环境在腾讯云香港，**不是 Vercel**。不用任何 vercel 命令或脚本。
8. 客户能看到的文字里，不写供应商名（Hypit、RunningHub、MiniMax、H3、OpenLux、nano banana、Gemini、GPT-image）。

## 什么时候必须停手汇报（不要硬做）

- 工单步骤和实际代码对不上，比如找不到工单说的那段代码，或者行号、内容不一致。
- 要做完必须改"允许修改"以外的文件。
- 测试失败了，而原因你看不懂。
- 你想做的事工单里没写。
- 任何命令要求输入密码、密钥，或者要联网下载。

停手的做法：在报告里写清楚卡在第几步、看到了什么、你推测的原因。**不要猜着往下做。**

## 报告怎么写

照工单末尾的表格逐项填写，测试结果要贴命令的**实际输出**。不要写"应该通过""看起来没问题"。
