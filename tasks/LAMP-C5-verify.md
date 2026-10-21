[待验收]

# LAMP-C5-verify — 多头灯场景生成提示词验证

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-20
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 任务
在本地/preview 环境中(不碰生产),使用多头灯样本(三头白吊灯)生成 3-4 张场景图,验证 LAMP-C5 提示词修复是否生效:
- `apps/web/lib/generation.ts` 已删除 "exactly ONE"。
- 当前提示词已加入产品保真句,要求保留灯具头数、灯罩、吊灯数量与排列。
- 验证目标:生成结果不再把三头白吊灯画成单头,头数结构尽量保住。

## 约束
- 不部署。
- 不 merge。
- 不 push master。
- 生图省额度,优先跑最小可验证样本。
- 不读取、不回显、不写入密钥值。
- 不改业务代码。

## 验收
- 给用户看 3-4 张生成图或可访问图路径。
- 给出结论:修好没、有无残留问题。
- 用户再决定是否部署。

## 依据
- 本地报告:`AI_AGENT_HUB/intake/LAMP-R3_场景生成根因诊断.md`

## 执行记录

执行时间:2026-06-20

改动文件:
- `tasks/README.md`
- `tasks/LAMP-C5-verify.md`

执行环境:
- 本地 Next dev server:`http://localhost:3001`
- 使用 preview 数据库/provider 做验证。
- 未部署、未 merge、未 push master。
- 未修改业务代码、未写入/回显密钥值。

代码核查:
- `apps/web/lib/generation.ts` 当前 `buildRoomFirstPrompt()` 已不含 `"exactly ONE"`。
- 当前提示词包含保真要求:`keeping the same number of heads/shades/pendants and their arrangement`。
- 当前提示词包含禁止单头化要求:`do not redesign, simplify, or reduce it to a single head`。

样本:
- 有效源图:三头白吊灯组
- 源图 URL:`https://pub-752b0987bd5c4fef9e3ee3087457dcb1.r2.dev/uploads/cmqjk6rdj0001ky0409snrqyp/8c5a7501-0f5f-4d8e-9e4e-0e0df03810a1.png`
- 源资产:`cmqjk6y6x0001ic042iozcz5k`
- 说明:旧探针脚本中的固定 URL 经目检是单体藤编吊灯,不是本任务的三头白吊灯样本;该预检结果不作为 LAMP-C5 验收结论。

有效验证:
- 上传资产:`cmqm99zc0000pjgwo766b23ni`
- 生成任务:`cmqm9a1ls000rjgwoifaozfhm`
- 出图数量:3
- 输出 1:`https://pub-752b0987bd5c4fef9e3ee3087457dcb1.r2.dev/generated/cmqm9a1ls000rjgwoifaozfhm/1.jpg`
- 输出 2:`https://pub-752b0987bd5c4fef9e3ee3087457dcb1.r2.dev/generated/cmqm9a1ls000rjgwoifaozfhm/2.jpg`
- 输出 3:`https://pub-752b0987bd5c4fef9e3ee3087457dcb1.r2.dev/generated/cmqm9a1ls000rjgwoifaozfhm/3.jpg`

目检结论:
- 3/3 输出均未退化为单头吊灯,都保留了三头吊灯结构。
- 修复有效:删除 `"exactly ONE"` + 强化保真句后,多头结构不再被系统性压成单头。
- 残留问题:灯罩形状、三头相对间距和垂挂高度仍有轻微漂移,还不是像素级产品保真。
- 建议:可交用户/Hermes 验收;是否部署由用户拍板。后续若要更稳,继续做识图外形字段和生成后质量门。