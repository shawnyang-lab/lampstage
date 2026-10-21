# Lampstage Creative Expert 0.5.0 发布材料

已完成 Expert 源包适配，供统筹与部署对话整合。此记录不表示已经上传生产或更新用户 WorkBuddy 安装。

- ZIP：`lampstage-creative-expert-0.5.0.zip`（49320 字节，17 个文件）
- SHA-256：`178727F6761DF6D3B98431EE9EC53FC903075CCDB2ADD531FB8980D00435D0AA`
- 校验文件：`lampstage-creative-expert-0.5.0.sha256`
- 逐文件校验与本轮变更清单：`lampstage-creative-expert-0.5.0.validation.json`
- 测试：31 通过、0 失败、0 跳过；仅 loopback mock 与当前远程 MCP 源码 schema 对照。
- ZIP CRC、完整条目集合、所有源码字节、隐藏连接器文件均校验通过；解压包的 initialize 返回 0.5.0，tools/list 包含三个新工具。

新增 get_account_usage、list_video_jobs、cancel_video_job；保留安全结构化配额/取消错误。指南要求本地编辑、明确提交后创建一次、保存并复用任务 ID，满额时查询恢复，仅取消用户选定或明确授权的安全草稿。创建结果不确定时停止自动 POST，不声称支持创建幂等或远程草稿编辑。现有 create→prepare、六图审阅与付费批准流程保留。

部署兼容条件：服务端 video.replicate.lifecycle.version=1 或远程 MCP 的 live tools/list 提供三个新工具。默认 HTTP 服务端由部署对话发布；本包不替代服务端更新。用户需重新导入新 ZIP 才更新本地 Expert/桥接，已有安装缓存本轮未改动，当前宿主实际连接未验证。

本轮只修改 workbuddy-expert 及新增 root Expert 测试；字符校验与 Windows 路径修复未混入。旧发布包保留。没有读取真实凭据、修改宿主配置或进行付费生成。
