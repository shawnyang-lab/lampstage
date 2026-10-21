# 账户与充值：生产只读预检

核查时间：2026-10-16 14:28:52（Asia/Shanghai）。当前生产保持 `20261016-image-multi-reference-01`。本次仅核查运行配置、发布基线、任务汇总、资源和充值记录；未发布账户或充值修复。

## 支付配置

取值来源为正在运行的 web 容器 `Config.Env`。只保留非空配置布尔结果，未输出、复制或落盘凭据值。

| 检查项 | 结果 |
| --- | --- |
| `XUNHUPAY_APPID` 已配置 | false |
| `XUNHUPAY_APPSECRET` 已配置 | false |
| `PUBLIC_BASE_URL` 已配置 | true |
| `PUBLIC_BASE_URL` 严格等于 `https://lampstage.com` | true |
| `XUNHUPAY_GATEWAY` 已配置 | false |
| 自定义网关的官方允许列表检查 | 不适用，未配置 |
| 凭据通过认证验证 | 未测试 |

当前运行版本使用固定网关 `api.xunhupay.com`，没有读取 `XUNHUPAY_GATEWAY` 的逻辑。固定的付款地址与[虎皮椒官方发起付款文档](https://www.xunhupay.com/doc/api/pay.html)一致。该文档亦列出 `api.dpweixin.com` 备用地址；本次只读取文档，没有向任何支付网关发请求。

运行容器缺少支付凭据，因此当前不能认定真实充值已准备就绪。公共健康响应仅证明应用 readiness，不证明支付凭据有效。后续凭据应在聊天之外的受支持凭据或 secrets 配置入口填写；本次未更改配置。

## 发布与运行状态

- web 镜像：`sha256:b005929dfad6bcadb70421f192016d82738de800e9949f7993f52f349bd45824`。
- worker 镜像：`sha256:b0a8df43e710109f2f52ec63057a1cf41d48c0853948c8a4c0fd4501ce561643`。
- web、worker、db、edge 容器 ID、镜像、运行状态及重启计数与上次验收一致，均 running、重启计数 0。
- 服务器源码清单 333 项、运行 web 应用文件 331 项，哈希差异均为 0。
- 环境文件、compose、Caddy 与 runtime 配置哈希均与上次发布一致。报告仅保存匹配结果。
- `/api/v1/health` 返回 200、ready。worker 心跳距数据库快照约 1 秒，image/video/sixref readiness 均为 true。

## 数据库汇总

数据库查询在 `BEGIN READ ONLY` 事务内执行，仅返回聚合结果。

| 项目 | 结果 |
| --- | --- |
| 图片任务 | completed 5 |
| 视频任务 | attention 3、cancelled 6、completed 2、review 6 |
| 在途图片 / 活动或排队视频 | 0 / 0 |
| 视频 lease / 未释放 permit | 0 / 0 |
| 已释放 permit | 9 |
| 充值订单总数 | 0，所有状态均无记录 |
| 充值入账流水笔数 | 0 |

充值流水口径为 `CreditTransaction.type='grant' AND note LIKE 'recharge:%'`，与现有充值回调的写入约定一致；不会将其他 grant 赠送额度算入充值。未读取订单、用户或交易明细。

## 资源与边界

磁盘使用率 85%，可用 9,553,043,456 字节（约 8.90 GiB）；可用内存 2,306,502,656 字节（约 2.15 GiB），无 swap。达到 80% 提醒线，未达到既定 90% 或剩余不足 5 GiB 的停止线。本次未清理资源。

未构建或发布、未重启服务、未修改生产源码或配置、未执行数据库写命令、未创建订单、未调用支付网关或付费生成接口。上述任务汇总是核查时的当前状态，不声称与上一发布时的业务计数相同。

下一步等待账户和充值修复的冻结候选包。本报告不构成生产发布或启用支付的批准。

## 证据

- [完整脱敏 JSON](./2026-10-16-account-recharge-readonly-preflight.json)
- 本地原始快照：`.codex-tmp/account-recharge-preflight-20261016/readonly-result.json`。
- 只读执行脚本：`.codex-tmp/account-recharge-preflight-20261016/preflight.py`。
- 独立源码口径审查使用实际 `collaboration.spawn_agent` 参数：任务 `audit_recharge_preflight_contract`、模型 `gpt-6-sol`、推理 `medium`，无文件修改。
