# 连接配置与独立验证

三个连接使用同账户时仍各自配置、各自核验：远程 `lampstage`、本地 `lampstage-local-upload`、客户视频 `lampstage-customer-video`。一个成功不能证明另外两个凭据有效。

沿用 `.mcp.json` 的 `x-workbuddy.auth.type=token`、`tokenSchema.fields`、password 字段和既有环境占位声明。仅在宿主实际支持的原生凭据表单或 secrets 配置中填写，绝不发到聊天。表单未出现时核对连接器声明及宿主版本支持，暂停该连接；不能虚构另一表单、增设未知配置字段或让用户粘贴密钥到聊天。

首次连接时，Token 原生表单中的“登录或注册并获取 API 密钥”帮助链接打开 `https://lampstage.com/connect/workbuddy`。网站引导用户登录/注册，再到个人账号页创建或复制 Key；用户需返回原生表单自行填写。`docUrl` 只控制表单内帮助链接，不能改变 WorkBuddy 连接项本身的点击行为，也不会把 Key 自动回填给宿主。三条连接应分别完成配置与认证检查。

远程为 `https://lampstage.com/api/mcp`；本地上传仍以 `node ./scripts/lampstage-http.mjs --local-upload-only` 启动，只注册 `upload_local_asset` 和 `check_local_upload_connection`。客户视频以 `node ./scripts/vrd-customer/lampstage-customer-stdio.mjs` 启动邻接 Python 模块，提供15工具。Node 与 Python 必须已可用；FFmpeg/ffprobe 用于媒体步骤，Pillow 联系表可选。未捆绑或自动安装运行时。

远程认证用实际可用的 `get_account_usage`（认证只读 usage）；上传用 `check_local_upload_connection {}`（认证只读 account/usage）；客户用 `vrd_check_connection {}`。客户私有分析档案还要求服务返回已验证的 `connection_context`，缺少该归属合同不能启用档案存取。401 后撤销旧会话归属，重新连接并核验。公开 health/capabilities 仅说明能力，不验证 Key。不要为验证 Key 创建图片或视频。

客户连接认证成功后，还要按视频模式单独核 `vrd_check_connection` 返回的 `video_readiness`：合同 `lampstage-video-readiness@1`，参考片用 `reference_video.available`，原创三图用 `original_images.available`。字段缺失、未知版本、旧服务、畸形或不可用均视作未就绪；每个新任务和阻塞后恢复都在首图前复核。未就绪时停止新增生成并保留已有素材；这份只读快照不代替后续preview、预算、素材检查或最终受理。认证状态不等于视频 worker 已可用。

真实远程 tools/list 可能包含历史视频工具；本包没有声称服务器删除了旧工具，也没有虚构宿主过滤机制。新视频只按[客户合同](mcp-contract.md)路由；连接不可用时报告阻塞，不调用旧制作工具回退。图片和人物走远程实际合同，本地上传脚本中的2K支持不能证明远程已部署。

当前只有离线标准输入输出及合成环境证据。WorkBuddy 导入、表单出现、头像显示、真实账户认证与远程实际能力仍需分别验收，不能称安装即可生成。
