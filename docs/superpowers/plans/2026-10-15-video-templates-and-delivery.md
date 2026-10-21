# 视频复刻模板、成果交付与耗时优化

用户于 2026-10-15 授权实施私人复刻模板，并要求完整视频与分段同时交付、优化耗时、关注服务器空间。不得自动把这次存在已知缺陷的作品标为满意；不得为验证新增付费生成。

## 所有权与边界

- 主协调：架构、共享契约、远程 MCP 与 capabilities 集成、跨模块审查、部署验收。
- 原腾讯云部署会话：合成故障（sixref-media.ts、sixref-processor.ts、media.ts 及直接测试），容量核对、最终部署和用既有三段补合成。
- 原网页设计会话：account/page.tsx、VideoJobManager.tsx、新 VideoTemplateManager/交付组件与 UI 测试。
- 原 Expert 会话：workbuddy-expert/** 与桥接测试、性能流程、新发行包。
- 原生后端子代理：本计划数据库、模板/反馈/交付服务和 REST 路由、create-video-job 模板复用校验及相关测试。不得改 MCP、capabilities、合成文件、账户 UI、Expert 包。

当前部署基线包含未提交代码，保留所有已有修复，按文件所有权隔离，不回退到旧 HEAD。

## 数据契约

新增独立 VideoTemplate / VideoTemplateVersion / VideoJobFeedback，不复用图片 Template 表。模板为账户私有；owner 条件覆盖每次读取和写入。模板编号按账户从 T001 递增，用户行锁下分配，名称不作唯一键。模板可重命名、分类、归档/恢复；不提供硬删除。版本不可变，保留来源任务、来源素材、源视频 SHA256、交付成片 SHA256、工作流版本和清洁复刻配方。来源任务使用 Restrict 外键保留媒体引用；模板不复制媒体、不占草稿/活动配额。归档不会删除媒体或释放容量。

VideoAsset 增 nullable sha256：新 API 上传计算 SHA256；历史文件首次保存模板时采用有界流式下载/哈希补齐（最大150MiB，超时后清理任务临时文件），不把整条视频读入内存。复用可用原 source_asset_id；同文件新上传只在账户内按 SHA256 匹配。

VideoJob 增 nullable template_version_id（独立列及关联），不可把旧 consent/review-token/receipt/permit/candidate/tail/accepted/history/attempt 复制到新任务 data。新任务仍走已有创建配额、prepare、报价、用户预算授权和逐段验收。

版本 recipe 为白名单字段重建的 create_payload：source_asset_id、product_asset_id、title、instructions、preserve_audio、generation_mode、reference_assets、segments（start/source_duration/duration/instructions/before_state/after_state/reference_assets/start_from_segment；具体名称依现行 parseSixReferencePlan）。保存时把产物运行状态剥离，attempt=0/trimStart=0 由现有解析器生成。六参考路线之外首版返回 template_mode_unsupported，不伪装支持未知历史工作流。JSON 总长 <=128KiB；常规文本遵守现有 API 限制，名称1–80、分类0–40、反馈备注0–2000字符。禁止默默截断模板输入。

结构签名绑定源身份、工作流、音频策略、每段起止/目标时长/依赖及每槽 role。产品/人物/场景素材ID和描述可替换，动作文本可修正，但时间窗、依赖、槽角色改变必须作为新结构建立新模板。新版本只能来自同源且同结构的已完成满意结果；另一个同源新结构创建另一个模板。

## REST（均 private,no-store）

Bearer 路由 /api/v1；账户会话路由 /api/account；会话写入复用现有 same-origin 验证，无视频内测门槛。

- GET `{prefix}/video-jobs/:id/delivery` → `{job_id,title,status,output_sha256,output:{url,download_url,sha256,media}|null,source:{url,sha256,duration},segments:[{index,accepted,url,download_url,sha256,media}],feedback:{decision,notes,template_id,template_version_id}|null,can_feedback,template_save_supported}`。候选可先查看；仅 completed、有效最终哈希、所有片段已接受且无租约允许最终反馈。不存在成片时明确 output=null，不以分段替代成片。JSON 可给短期签名URL；账户页面用下述会话媒体入口避免长期失效。
- GET `/api/account/video-jobs/:id/media?kind=source|output|candidate&segment=N&download=1`：校验账户归属，重签或本地 Range 流式读取；成片和每段均可下载。不暴露存储 key。此入口单纯查看，不触发渲染。
- POST `{prefix}/video-jobs/:id/feedback`，body `{decision:"satisfied_save_template"|"satisfied"|"needs_changes",output_sha256,notes?,name?,category?,template_id?}` → `{feedback,template:null|TemplateSummary,version_id:null|string}`。只有显式 satisfied_save_template 才保存。name 空缺时按分类/任务名和时长生成可读默认名。template_id 仅用于明确存为已有模板新版本。
- GET `{prefix}/video-templates?status=active|archived|all&source_asset_id?&source_sha256?&limit=20&cursor?` → `{templates:TemplateSummary[],next_cursor}`，稳定分页，limit1–50，默认active。源匹配与全部资源均账户隔离。
- GET `{prefix}/video-templates/:id?version_id?` → `{template:TemplateSummary,versions:[{id,version,created_at,source_job_id,output_sha256}],selected_version:{id,version,source_asset_id,source_sha256,output_sha256,workflow_profile,recipe_schema_version,create_payload}}`。默认最新版本；返回净化配方和素材ID，不返回供应商凭据/内部路径。
- PATCH `{prefix}/video-templates/:id` body `{name?,category?,archived?}` → `{template:TemplateSummary}`。
- TemplateSummary = `{id,code,name,category,archived,latest_version_id,version_count,source_asset_id,source_sha256,source_duration,thumbnail_url,source_url,preview_url,created_at,updated_at}`。预览来自既有媒体，无复制；可用空缩略图占位。
- 已有 POST `/api/v1/video-jobs` 接受 `template_version_id?`；先检查模板归属、未归档、版本存在、源素材身份/哈希和结构签名，之后走原创建流程，持久化关联。失败不得建单；返回含 template_version_id。不自动prepare或render。

反馈采用 User 行锁 + 来源任务行锁/状态复核，绑定当前输出哈希。`(job_id,output_sha256)` 唯一。相同成片重复保存返回同一模板版本（重试幂等）；用户更新反馈可变但不悄悄重复生成版本。已有保存关联不因备注/反馈改变丢失。未知/他人资源404，输出变化或未完成409；不返回原始异常/凭据。保存前媒体哈希失败不得写半成模板。持久化版本保留来源任务，从而保留其原片/已接受分段/输出/参考素材关系；后续任何清理必须查询模板保留关系，本次不实施媒体清理。

## MCP 与 Expert

新增 `get_video_delivery(job_id)`、`submit_video_feedback(job_id,decision,output_sha256,notes?,name?,category?,template_id?)`、`list_video_templates(status?,source_asset_id?,source_sha256?,limit?,cursor?)`、`get_video_template(template_id,version_id?)`、`update_video_template(template_id,name?,category?,archived?)`，远程和本地桥接同名同参。create_video_job 新增 template_version_id。需用户明确满意后才能调用保存反馈；不能因为 completed 自动保存。

Expert 默认先按源/编号查询，重名时给编号和预览让用户选择；读取配方替换素材并本地验证后，经用户确认创建新任务。旧审核凭证和已接受末帧绝不复用。新版本来自成功满意的新任务。

默认生成轮询30–60秒、有界次数和总时长；保留异常诊断与完整视频播放/音频检查。常规流程不重复每次6×6素材差异矩阵；有疑点才深检。禁止为提速跳过预算/逐段接受、移除依赖、自动重试付费生成。签名URL原样使用，下载文件名用本地输出参数。结束必须交付完整成片和各段，并给三个反馈选择；合成失败需明确说明并修复，不伪称成片通过。

## 合成与性能证据

服务器三段标准化已是30fps，旧FFmpeg拼接时容器时长取整造成平均帧率偏移。修复整数帧时间轴，保留帧率校验、完整动作、原声策略，不只放宽容差。既有三个已接受候选重合成无新增供应商生成。回归应覆盖真实24fps候选→30fps标准化→拼接、音轨时长/策略、全部帧与片段顺序。

本次总耗时116分钟，报告四次生成合计约35分钟；正式三段上游时间精确口径另由日志核对。第二次未实测，不承诺固定节省比例。区分减少分析/错误重试/轮询等待与上游生成不可消除的耗时；模板可省去重复动作设计，但每次新素材仍需校验/生成/验收。后续对同模板新任务记录 prepare、provider、交接等待、assemble 的实测对比。

## 存储与通知

部署前检查磁盘可用/占用、内存、COS用量和在途租约；每个模板仅新增小型元数据及引用。持久媒体不自动删除。容量通知按主机磁盘 >=80% 或可用 <8GiB 提醒，>=90% 或可用 <5GiB 明确要求扩容/运维处理；结合持续增长而非把现存Docker层全算为业务媒体。不自动扩容、不擅自清理。建立当前聊天的定期只读容量检查，未达阈值且状态不变保持安静；COS账户配额不可核实时明确未知。

## 验证与交付

- 后端定向测试：越权/输出哈希绑定/未完成拒绝/重复保存幂等/版本不可变/同源不同结构/归档/分页/无旧运行状态/复用配额；真实Postgres事务并发验证，新增数据库迁移为增量、先备份。
- UI：成果空/完整/分段、网络失败、三种反馈、重复保存、列表重名和归档、手机和桌面。
- MCP/桥接 schema 与请求一致，错误可安全传递。生产 read-only 验证使用现有已配置凭据，绝不输出秘密。
- 全部定向检查通过再 typecheck/build；精确 manifest，数据库新增表/列兼容旧代码，web+worker部署可回滚。
- 验收恢复任务 cmv9iaeou003ops0jbjlbpmgc 正式成片、各段链接/下载，不替用户标满意；新的 Expert 包提供导入说明。
