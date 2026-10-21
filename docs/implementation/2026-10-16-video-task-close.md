# 关闭已停止的视频任务

旧任务在 `review/attention` 停留时持续占用活动名额；原取消入口只支持从未启动的草稿。本次增加显式关闭入口，使用户可以结束不再需要且已确认停止的旧任务，并保留历史结果和用量。

`closeVideoJob` 仅接受所属用户、任务 ID 与所见 revision。事务按 User → VideoJob 锁定，再检查双租约均为空、所有 permit 已释放、当前及历史提交有保存候选/明确终态/对应已释放 permit、旧首尾帧图片意图均有保存结果。未知状态或坏数据拒绝。只有 review/attention 可关闭；进行中的任务与结果未明请求仍保留占位。

关闭追加 `cancellation.reason=user_closed`、原状态、原 revision 和时间，设置 cancelled 并递增 revision。原 JSON、素材、接受状态、错误、历史、回执、permit、账本与用量不清除；相同原 revision 重试不重复写入。页面增加“关闭任务”和确认提示；`/api/account/video-jobs/:id/close` 校验登录与同源，`/api/v1/video-jobs/:id/close` 校验 API 身份，两者逐块读取请求体并限制为 2 KB。

许可获取与旧回执登记按 ProviderAccount → VideoJob 加锁，保证不会在关闭检查后插入许可。新许可还需有效生成租约与匹配片段 attempt。必须同时升级 web/worker，先退出旧 worker 再暴露关闭入口。已关闭后不得自动恢复旧 worker 或旧业务数据库。

MCP 与 Expert 0.9.0 增加 `close_video_job`，要求显式 `expected_revision`；仅在用户明确放弃且 `can_close=true` 时使用。容量不足不能成为自动批量关闭的授权。原草稿取消语义保持。终态任务不再给出可生成片段索引。

验证：TypeScript 与 Next 生产构建通过；关闭/许可专项 22 项通过，含真实 PostgreSQL Job 锁等待、关闭与 acquire/adopt/render CAS 双向竞争、owner/revision/CSRF/请求大小、数据保留和关闭后拒绝写入。专家 8 脚本 74/74 通过。广泛视频回归初跑 219 通过、21 跳过、1 失败；唯一失败是模板工具测试假定固定目录索引，改为按名字验证后该脚本 10/10 通过。未发起付费生成。

独立测试审计实际使用既有子代理 `gpt-6-astra` / `high` / `fork_turns=none`；UI 与协议实现的实际 spawn 参数均为 `gpt-6-sol` / `medium` / `fork_turns=none`；专家归档验证为 `gpt-6-luna` / `low` / `fork_turns=none`。主线程负责核心并发设计、实现审阅、打包范围和发布验收。

冻结包仅包含 19 个本次文件；现网 340 个保护路径保留原哈希。先前本地图片规划等无关修改与四个既有测试差异排除，不随本次上线。

2026-10-16 19:10（北京时间）线上验收通过：web 与 worker 同时运行镜像 `683c54eab94f7ae4ae9764b1f1d5e42cb19878a9d96f9d1a2cc338450cbfbb0d`，359 项源文件及两份镜像内各 357 项文件均无差异。固定 10 条旧任务经 `closeVideoJob` 关闭，0 条跳过；活动占用 10→0，总任务 19、草稿 1、历史 18。7 个候选、原接受状态、草稿、媒体、计费与用量保护指纹均保持，测试账户仍为无限额度且余额未变。没有付费生成、数据库迁移或任务直接 SQL 修改。

主线程于 19:11 独立验证首页、健康和能力目录均返回 200，新关闭能力已公开，两个关闭接口对未登录请求均返回 401/no-store。浏览器视觉验收未完成；已有运行代码校验、服务读验收及 HTTP 验收。执行证据保存在 `.codex-tmp/video-close-release-20261016/remote-collect.json` 与 `.codex-tmp/video-close-final-public-probe.json`。

发布期间清理了经逐项审定的 2 个早期无引用历史镜像及 12 条独占构建缓存，实测释放约 8.20 GB；当前和紧邻回滚版本、其他镜像、备份及业务数据全部保留。发布后磁盘占用 77%，剩余约 13.54 GiB。
