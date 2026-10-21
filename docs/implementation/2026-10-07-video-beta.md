# 商品视频内测实现

用户授权：2026-10-07「实施吧」，视频指定 RunningHub Minimax H3、账号 01；图片指定网站原有工具。采用已批准的浅色场景画廊视觉。原 Hypit 目录保留，仅把通用商品 Provider 的代码和包清单纳入网站 vendor，不迁移个人素材、凭据或历史任务。

## 当前交付

`/video-workspace`：参考视频＋商品图 → 准备每段首尾参考图 → 人工确认参考图和费用估算 → H3 分段 → 完整视频合成／预览／下载。第一版是管理员及 `VIDEO_BETA_EMAILS` 受邀账号内测，费用由运营账号承担，不接入现有图片额度扣费。普通客户开放与正式视频定价仍待实际效果和成本验证。

- 视频：固定 `runninghub.account01`，Generic Ref2VA，AI App `2102538614549868545`，实际提交 workflow `2102537586127491074`。拒绝 02、FaceSwap 和其他绑定；不会自动切换账号。
- 图片：复用 `nanoBananaProvider`，仍是现有 yunwu.ai/Gemini 配置。新增私有字节参考和 9:16；原图片工作台的工具选择、格式与额度路径保留。
- 视频原文件、生成参考图和候选均走私有存储；商品图片复用现有图片上传／存储路径，其原有公开存储属性没有改变。H3 的商品参考进行 EXIF 纠正和等比例 PNG 编码，避免扩展名不符或超大解码图片。
- 输入：4–15 秒、9:16、150 MiB 以内；网页提供 MP4/MOV，API 支持 WebM。服务器用 FFprobe 和解码检查实际格式／时长。H3 每次 4 或 5 秒、768P，提交的参考片段不超过 30 MiB。
- 每段三图角色为商品原图、开头参考、结尾参考；首尾各自沿用实际视频时刻，不把单图复制三份。生成结果供人工判断，尚未验证商品保真成功率。
- 成片：覆盖原视频尾部，去除重叠，统一 720×1280／30fps／H.264；选择原声音时采用原音轨转 AAC，无音轨或选择静音时不添加声音。最终检查尺寸、时长、编码与完整解码。

## 持久化与异常

新增 `VideoAsset`、`VideoJob`、`VideoWorker`。Web 只做鉴权、队列状态和媒体访问；独立 `npm run video:worker` 做处理。数据库 CAS revision、所有者和 90 秒租约控制抢占；20 秒心跳，页面要求 60 秒内的服务心跳。过期任务转待核查，不自动重新排入付费生成。

每次图片调用与 H3 提交之前记录调用意图；H3 Build ID、上游 receipt/task ID、本地执行记录与候选持久化。提交结果不明时禁止新 Build。核查从独立执行账本恢复唯一 Build；只能在已持久化上游回执后恢复原 Hypit 进程，无回执保持人工核查。已生成片段复用；其余未提交片段回到参考确认，重新确认剩余费用后继续。关闭页面不影响后台任务，关闭页面也不取消上游计费。

`VIDEO_H3_SEGMENT_QUOTE_COINS` 是运营配置的保守单段估算，未设置时禁止提交视频。确认记录绑定实际片段索引和报价；提高报价需要重新确认。估算预算不是 RunningHub 服务端硬限额，也不是实际消费记录。首版没有读取账号真实费用／余额或按视频对客户收费，不能把报价当作真实成本。

## 配置与运行

运行环境 Node >=22.15、Hypit **0.2.17**、FFmpeg/FFprobe、PostgreSQL 和持久化 Worker 工作目录。Web 与 Worker 连接同一数据库及同一私有媒体存储。部署后的 Worker 使用其安装环境的 `VIDEO_HYPIT_CLI`，不依赖作者桌面绝对路径。

1. 对已核实的数据库执行新增迁移 `20261007120000_video_beta`，并确认所有先前迁移状态；本轮只生成 Prisma client，未对任何真实数据库执行迁移。
2. 从 `apps/web` 创建独立 01 配置：`npm run video:runtime -- --path .video-runtime/account01.env.json --env`。本地已创建这个只含引用的文件；未填密钥、未修改 `.env.local`。
3. 在 Worker 环境设置 `VIDEO_HYPIT_RUNTIME` 为该文件。环境凭据模式仅接受 `RUNNINGHUB_API_KEY_01`；Windows 凭据柜模式用 `--store platform --key <已确认的01引用>`，可加 `--service`。只传引用名，不把密钥作为命令参数。模板 `.env.video.example` 包含配置名。
4. 图片使用 Worker 的现有 `YUNWU_IMAGE_KEY`／`YUNWU_API_KEY` 和现有模型／endpoint 配置。设置受邀邮件与保守单段报价。
5. 本地 `npm run dev` 可使用 `.video-private`；生产 Web 默认禁止本地回退。自托管需 Web 与 Worker 共享显式 `VIDEO_STORAGE_DIR`。Vercel／远程 Worker 使用专门的 **私有** `VIDEO_R2_BUCKET`，不能复用公开图片桶；相应 S3 凭据需有此桶权限。
6. 私有桶 CORS 限定网站 origin，允许 PUT/GET/HEAD、`Content-Type` 和 `Range`。禁用 r2.dev 及公开自定义域名。上传签名 15 分钟，下载签名 5 分钟；上传完成以 ETag 条件复制到未签发上传权限的新对象，防止已确认素材被覆盖。签名同时绑定长度及 MIME。[Cloudflare 签名 URL 文档](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)、[CORS 文档](https://developers.cloudflare.com/r2/buckets/cors/)。
7. 启动 `npm run video:worker`；页面依据真实 DB、心跳和凭据状态开放按钮。不要用人为插入心跳假装服务就绪。

工作目录和私人媒体已加入 gitignore。首版没有自动清理／删除项目接口；运营需配置私有桶生命周期清理过期 pending 上传、制定项目保留时间，并在删除执行账本前确认无未完成或未知上游任务。

## 验证与未完成部分

工程构建、类型与 Lint、隔离测试、真实本地 FFmpeg 合成及浏览器匿名页面检查记于根 `design-qa.md`。单元测试不会上传或调用付费生成。`npm run video:test` 默认跳过媒体烟测；PowerShell 中临时设置 `$env:RUN_VIDEO_MEDIA_TESTS='1'` 可执行本地合成烟测。

当前数据库不可用，01 凭据位置未得到确认，因此尚未启动真实队列、上传真实客户素材或生成真实 H3 视频。需恢复数据库、确认 01 的凭据引用，再确定具体试跑素材、一次尝试范围和预算，完成实际效果验收。此实现与本地合成测试不证明任意商品替换有效；不能把历史换脸成片当作本网站商品视频案例。

没有推送、生产部署、收费、真实生成或修改原 Hypit 项目。此前未提交改版与后端改动保留。后续上线前提供实际迁移／Worker／配置的候选环境与回退检查，不重新要求用户选择视觉设计或批准已授权的本地实施。
