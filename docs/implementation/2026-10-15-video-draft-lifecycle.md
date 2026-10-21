# 视频草稿生命周期调整验收

日期：2026-10-15。用户已批准执行草稿容量、取消和过期调整。本报告记录实际实现与验收；生产切换状态以本文的发布记录为准。

## 本轮行为

| 项目 | 实现 |
| --- | --- |
| 草稿容量 | 每账号最多同时 10 个 draft，独立计数 |
| 进行中容量 | 每账号最多同时 10 个非草稿、非终态任务；未知状态保守计入 |
| 历史记录 | completed、failed、cancelled 不占上述两类名额；没有每日 10 条的限制 |
| 自动到期 | 从创建时刻计算 24 小时；只软取消能够证明从未开始处理的草稿 |
| 主动放弃 | 登录用户可取消本人符合条件的草稿；确认弹窗显示具体任务 |
| 保护 | 有租约、准备/生成痕迹、历史许可、异常或未知原始数据的草稿不自动取消 |
| 审计 | 保留原参数、素材引用和取消时间/原因；不删除媒体或付费记录 |
| Expert 工作流 | 本地保存编辑，明确提交后创建一次，保存并复用任务 ID；结果不明时查询恢复 |

准备、创建、取消和过期共用用户行锁；状态变更另有归属、状态、版本与租约条件。拒绝准入通过事务结果返回，避免把同一事务中已经完成的到期处理一并回滚。

worker 每 60 秒执行有界到期扫描，游标可越过受保护的旧草稿；与付费生成开关分开运行，维护暂停仍受尊重。创建和准备还会尝试回收当前账号的过期草稿；只读列表本身不改变状态。

## 可使用的入口

- 账户页 `/account`：分别显示草稿和进行中用量，支持任务筛选、分页、复制任务 ID、到期时间与安全放弃。
- Bearer API：`GET /api/v1/account/usage`、`GET /api/v1/video-jobs`、`POST /api/v1/video-jobs/:id/cancel`。
- 登录会话 API：`GET /api/account/video-jobs`、`POST /api/account/video-jobs/:id/cancel`；管理本人任务不需要视频内测资格。
- HTTP MCP 与本地桥接：`get_account_usage`、`list_video_jobs`、`cancel_video_job`；保留安全的结构化配额及取消错误。
- 发现协议：`video.replicate.lifecycle.version = 1`，独立公布两个容量上限及草稿期限。

取消草稿只释放草稿名额。进行中容量用满时，应处理已有任务；完成后相应名额自然释放。系统不会自动取消最早的一条任务，也不会因重试创建而绕过容量。

## 本地验收证据

完整视频测试使用 `RUN_VIDEO_DATABASE_TESTS=1` 和 `RUN_VIDEO_MEDIA_TESTS=1` 执行 `npm.cmd run video:test`：**185 项通过、0 项失败、1 项现有 Windows 平台差异跳过**。新增三组隔离 PostgreSQL 测试均实际执行，覆盖：

- 11 个并发创建只允许 10 个；两个准备请求争抢最后一个进行中名额只有一个成功。
- 超过 10 条已完成历史仍可继续创建和准备；草稿与进行中容量互不借用。
- prepare/cancel 与 prepare/expiry 竞争、恰好 24 小时边界、重复取消保持原审计时间。
- 到期处理在配额拒绝后仍提交；扫描可越过受保护旧记录。
- 同创建时间的稳定游标分页、跨账号隔离、active/history 筛选和全账号总量。

前端使用真实组件和内存接口夹具验证：**24 项任务 UI 用例、14 项原有密钥回归通过**。中文桌面、390px/320px 英文手机、确认弹窗焦点和取消后历史可见性均已检查。模拟取消只降低草稿用量，进行中用量不变；读取失败、401、409、429、网络结果不明和晚到响应均有对应回归。详细记录：`.codex-tmp/video-job-ui/report.md`。

Expert 独立测试 **31 项通过**（已包含在上述完整视频测试中，不重复累加）。源码与 ZIP 的 17 个文件逐字节一致；解压运行确认版本和工具列表。精确记录见 `workbuddy-expert/releases/lampstage-creative-expert-0.5.0.validation.json`。

最终 `npm.cmd run build` 成功，统筹独立执行的 `npm.cmd run typecheck` 也通过。构建保留一项关于请求计数 ref 在 effect 清理中变化的 ESLint 提示；这里是用递增计数使旧请求失效，相关晚到响应和语言切换回归通过。没有关闭整包 lint 检查。已上线的 API-key DELETE 文件 SHA256 仍为 `FE031BEF3868A8E3BD1CAACCE27648C4E347D042536DDB5FCCB1C36A3014AE5D`。

独立审查发现并修复两项具体问题：取消成功但刷新失败时，已取消记录仍留在草稿筛选；原始参考图角色被字符串转换误判为合法。修复均补充了回归。原生审查实际运行参数为生命周期安全 `gpt-6-astra/high`、前端及 Expert `gpt-6-sol/medium`；原有三个执行对话保留各自配置。

## 发布记录

**17:59:28（Asia/Shanghai）已切换 web 与 worker**，共同运行新镜像 `sha256:36cc8da8b0c9652bfe6dec2f87e36a01a9acaad7bba56d8e214ac1fec32e911f`。切换安全边界的视频在途、图片在途、未结许可均为 0，环境文件不变，现有维护与付费开关保持原值。

统筹 18:02 独立外网确认账户页、健康与能力接口 200；三个新增管理 GET 匿名访问均为 401 且 no-store。公开能力返回生命周期版本 1、两个上限 10 和 86,400 秒期限。账户页使用 `page-94565a017970488e.js`，SHA256 `5bc3606a50df98d64e2629d3709eb50b8ba51a342c9b0a77917280c883d021ec`，包含新任务管理与既有撤销状态逻辑。证据位于 `.codex-tmp/coordinator-lifecycle/public-verification.json`。

没有识别到可复用的现有 Bearer 凭据，因此没有执行生产用户的鉴权 HTTP usage/list 测试，也未创建测试密钥或会话来代替。认证及归属通过本地接口回归验证。18:03 在运行中的新容器直接调用已部署服务的只读 usage/list：草稿 6/10（剩 4）、进行中 4/10（剩 6），列表 11 条，其中 6 个草稿均允许安全取消；前后任务状态、数量和 permit 保持一致。

worker 已观察 252 秒，持续运行、重启 0 次，心跳更新，expiry/heartbeat/queue 错误均为 0。当前没有到期草稿，因此没有真实取消，也没有非空扫描日志；自动到期的状态转移由隔离 PostgreSQL 测试验证。发布后系统盘可用 14,737,805,312 字节，约 13.73 GiB。公开账户脚本哈希与新镜像内产物一致。详细版本、操作与回滚见 [发布记录](../deployment/2026-10-15-video-draft-lifecycle.md)。

17:47:47（Asia/Shanghai）生产只读预检：6 个 draft、3 个 attention、1 个 review、1 个 completed；没有 queued/running/leased 任务及 permit，worker 心跳正常。6 个草稿均未满 24 小时，到期 dry-run 合格数为 0。新计数口径下为草稿 6/10、进行中 4/10；解除原来草稿对进行中名额的占用不需要取消这些近期草稿。

核准发布清单包含 29 个文件（27 后端及测试、2 UI），压缩包 SHA256 为 `0e6676bc056353a8207a7e217e39316d440011297fbbcbf4c8c39af23e1c2009`。现有源码基线核对无内容差异。发布目录 `/srv/lampstage/releases/20261015-video-draft-lifecycle-01` 已记录 12 份旧文件和 17 个新增路径，旧 web/worker 镜像均已留存，回滚 Compose 解析通过。

UI 验收文件 SHA256：

- `apps/web/app/account/page.tsx`：`B146849408AA9E63C4F2E98333CBE08FAF56ECF6AFD444BF56A73D791100B679`
- `apps/web/components/account/VideoJobManager.tsx`：`69C627F602AE1752973E0C5661AABF7AA65C4C83A24B6D7322DB67290F5BFDA9`

## Expert 更新包

版本 **0.5.0**，文件 `workbuddy-expert/releases/lampstage-creative-expert-0.5.0.zip`，49,320 字节。SHA256：

`178727F6761DF6D3B98431EE9EC53FC903075CCDB2ADD531FB8980D00435D0AA`

用户需在 WorkBuddy 重新导入此 ZIP 才更新已安装的 Expert 指引和本地桥接。本轮没有直接修改宿主缓存或凭据配置。默认 HTTP MCP 的新工具由网站服务端发布提供；宿主实际更新后的连接行为仍须由导入后的运行确认。

## 明确边界

本轮实现的是草稿生命周期，**未启用媒体删除、COS 生命周期覆盖、按字节存储额度、72 小时待审核清理或新的磁盘准入阈值**。这些仍属于容量方案的后续工作。没有通过真实新建任务、真实取消、付费生成或撤销用户密钥来测试。

现有创建接口没有新增请求幂等键，也没有远程草稿编辑接口。创建响应不确定时先查询任务列表和已有 ID，不能自动重复 POST。输入字符契约及 Windows 本地路径问题未混入本次发布。
