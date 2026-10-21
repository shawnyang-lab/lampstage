# 全站改版前端合同核对

日期：2026-10-07。范围：现有本地业务代码，只读检查。未启动服务、读取密钥、连接生产数据库或提交请求。接口事实不等于生产验收结果。

## 保留的接口

路径均相对 `apps/web/`。所列错误状态为关键分支，不是完整协议定义。

| 接口 | 请求／结果 | 改版约束及代码位置 |
|---|---|---|
| `GET /api/me` | 账户及 `credit_balance`；未登录 401 | `app/api/me/route.ts:8`。余额是总余额，不是月度余额；失败不显示为真实 0 |
| `POST /api/uploads` | multipart `file`，JPEG／PNG／WebP，最多 5MB；返回 `id`、`image_url`、`quality_warning` 等 | `app/api/uploads/route.ts:118`。上传合同保持，处理 401／400 |
| `POST /api/uploads/[id]/profile` | 自动识别商品档案 | `app/api/uploads/[id]/profile/route.ts:80`。处理无权限、素材不存在和识别失败 |
| `PATCH /api/uploads/[id]/profile` | 更新档案 | 同文件 `:213`。字段与 LampProfileCard 沿用；不添加没有后台支持的任意商品类型 |
| `POST /api/generation/precheck` | 现有旧流程上传后的预检 | `app/workspace/page.tsx:482`。保留旧流程，不将新规划入口强制代替旧模板 |
| `POST /api/generation/plan` | `uploaded_asset_id`、`platform_style`、`aspect_ratio`；返回 `ok`、`planned` | `app/api/generation/plan/route.ts:34`。前端当前忽略部分失败；改版应解释构思状态，不把失败写成已规划 |
| `POST /api/generation/jobs` | 素材、平台风格、比例、数量；旧分支另有场景及模板／prompt 字段 | `app/workspace/page.tsx:512`、`:577`；接口 `app/api/generation/jobs/route.ts:22`。额度不足 409，素材不存在 404，未登录 401 |
| `GET /api/generation/jobs/[id]` | `status`、`stage_hint`、`failure_reason`、`outputs` | `app/api/generation/jobs/[id]/route.ts:26`。用实际任务状态和产出解释结果，不能仅信提交接口的固定 completed |
| `GET /api/my/jobs` | 最近 50 个任务、原图、产出及失败原因；未登录 401 | `app/api/my/jobs/route.ts:11`。读取失败与空作品分开；不能假装分页、批量 ZIP 已存在 |
| `GET /api/my/credits` | 余额及最近 50 个额度交易；未登录 401 | `app/api/my/credits/route.ts:12`。显示读取／错误／空态，金额和笔数沿用实际数据 |
| `POST /api/output-images/[id]/download` | 标记已下载并返回 `image_url`；401／404 | `app/api/output-images/[id]/download/route.ts:11`。在页面中保留明确下载入口；未经授权不在生产点击验证 |
| `POST /api/recharge/create` | `{pack, payment?}`；返回 `order_no`、`pay_url`、`amount`、`credits` | `app/api/recharge/create/route.ts:28`。现有在线支付，打开弹窗会创建订单；不能在生产随意点击测试 |
| `GET /api/recharge/[order_no]` | `pending`／`paid`／`failed`／`expired`；401／403／404 | `app/api/recharge/[id]/route.ts:14`。支付回调到账，UI 应区分等待、过期、失败与已支付 |

## 数量、费用与结果状态

- 新规划路径允许 1–4 张；旧路径固定 3 张。生成后端数量约束为 1–4，默认 3，每张 1 次额度。依据 `app/workspace/page.tsx:559`、`lib/generation.ts:40`、`:562`。
- `POST /api/generation/jobs` 返回时同步调用已结束，但响应中 `status` 固定写 `completed`，实际失败须从任务读取接口核对。依据 `app/api/generation/jobs/route.ts:103`。
- 生成调用使用 `Promise.allSettled`。有任一成功则保存成功图片并将任务设为 `completed`；没有独立 partial 状态，未见部分失败退款。当前请求扣减按选定张数。依据 `lib/generation.ts:851` 至 `:897`。
- 全部失败进入 catch 后尝试退还 `prompts.length * CREDIT_PER_IMAGE`，退款处理也可能失败。因此不能根据前端超时、任意错误或固定提示保证退款。依据 `lib/generation.ts:898`。
- 新版工作台可在本次会话中显示实际 X／所选 N 张；作品列表接口未提供可依赖的原始请求数量时，只显示真实产出数量，不猜分母。
- `app/workspace/page.tsx:619` 的“已退回 4 次额度”须移除或改成以交易记录核实。`:796` 的客户端轮询超时不能当作后端终态。

## 充值与价格文案

`lib/xunhupay.ts:148` 定义实际套餐：basic ¥30／100，business ¥99／400，factory ¥299／1500。

`RechargeDialog` 已通过 `/api/recharge/create` 下单并获取支付链接／二维码，通过状态轮询更新支付结果。公开页面仍写“客服微信转账”，与实际按钮行为不一致。新版描述现有在线支付流程，客服用于咨询／问题处理，不用旧文案定义付款方式。

英文 `$5`／`$15`／`$45` 与人民币下单价不一致，须显示真实币种和金额；额度用尽副文的商业包 500 应改为实际 400。依据 `lib/brand.ts:389`、`:397`、`:405`、`:450`。

新用户赠送服务器常量为 20；“已激活”须由真实登录／账户状态决定，不能对未登录用户显示。有效期及到账时限在本轮没有进行运营规则确认，不从静态文案推导服务保证。

## 改版中的具体状态

- 余额：读取中、未登录、成功含真实 0、失败可重试。
- 作品：读取中、未登录、没有作品、失败可重试、任务生成中／完成／失败。
- 生成：构思失败、正式请求中、请求／轮询超时但后端状态不确定、实际失败、完成及实际产出数量。
- 充值：需登录、下单中、下单失败、等待付款、订单过期／失败、已支付。关闭与重新打开不得误沿用旧订单状态。

本轮不修后端结算、不改价格或支付供应商，不执行数据库迁移。真实出图、退款、付款及回调仍按稳定性计划单独验收。
