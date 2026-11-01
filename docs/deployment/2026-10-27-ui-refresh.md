# UI refresh release — 2026-10-27

发布结论：成功。仅发布连接页与账户页表现层刷新；没有修改 API、鉴权、支付账本、任务容量、数据库、环境变量或依赖。

设计源：`.codex-tmp/ui-refresh-20261027/reference/`

改动文件：

- `apps/web/app/connect/workbuddy/page.tsx`
- `apps/web/app/connect/workbuddy/workbuddy.module.css`
- `apps/web/app/account/account.module.css`
- `apps/web/app/globals.css`
- `apps/web/components/ui/Dialog.tsx`

正式源由 `.codex-tmp/functional-recovery-security-20261027/source` 冻结后按白名单覆盖，未把 dirty 工作树整体打包。正式 context manifest SHA-256 为 `40f4db738f64bdaeb252e6db893432f9711cd8d8cba42b57cdcb52e6c4c16121`；stage、verify、typecheck 均通过。

本地验收：`typecheck:formal`、lint、指定账户/连接测试及 94 项回归通过；本地 formal runtime 的 web、worker、database health 通过；连接页检查中按钮禁用、状态说明折叠块和账户未认证态已核验。登录凭据未在聊天中请求或输出，因此真实登录后的密钥、充值回跳及账户写操作未执行。

构建：正式 Linux build exit 0，45/45 静态页与安装校验通过。镜像 tag 为 `lampstage-formal-release:ui-refresh-20261027-01`，digest 为 `sha256:3df094830d0281b8feb58a8ef5189b7fd1cf08a12bda94a249a8cf9d9b8a8444`。构建期间旧 worker 已恢复并保持稳定，队列、lease、permit 均为 0。

候选探针：通过。候选未发布端口，`/`、`/connect/workbuddy`、`/account`、`/developers`、`/help` 均为 200；`/api/me` 与 `/api/account/api-keys` 均为 401 且 `no-store`；候选容器已清理，旧服务身份未变化。

生产：project `lampstage-ui-refresh-20261027`；release `/srv/lampstage/releases/20261027-ui-refresh-01/release.json`；新 web `568b25820b5f97e652ba6ba654a69e23620ca827b4af92925b5a62b083c731ca`，新 worker `3f56da96f336fa606b8e085a3318d8fff336a389bca2a4dee10e723d017bd4ec`；两者使用同一 digest，restart count 为 0。旧 project `lampstage-native-portrait-20261027` 的 web/worker 容器保留用于回退且当前停止，数据库与 edge 容器未重建。

发布后：`/api/v1/health` 返回 200、database/api_keys 为 ready；首页、连接页、账户页、开发者页、帮助页均为 200；匿名私有接口返回 401/no-store；worker 稳定；最近 10 分钟 web 日志未发现 `uncaughtException`、`unhandledRejection`、`PrismaClientKnownRequestError` 或 `fatal`。

favicon：线上 `/icon.png?2716a05d28f19534` SHA-256 `fe0dc5e134bb9536797eb06c3874b95c4c9de66584dc292617c8d3f730ccb49b`，与仓库一致；`/apple-icon.png?095a502a6ea345c1` SHA-256 `292d4e22bed847c0b85843b33f45b619dbdb321c20408eadc8ea44fd6fb91ddd`，与仓库一致。首页 HTML 已引用两者的 hash URL。

未完成：真实登录/注册、真实密钥生命周期、充值回跳、任务分页与人物/模板写操作仍待使用测试账号验收；WorkBuddy 宿主认证、真实生成与费用对账继续保持暂停。未执行回滚。
