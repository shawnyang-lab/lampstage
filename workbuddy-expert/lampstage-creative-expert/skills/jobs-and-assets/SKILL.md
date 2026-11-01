---
name: jobs-and-assets
description: Use for precise local uploads, independently authenticated connections and safe recovery of existing Lampstage jobs.
---

# 素材、任务与连接

先读[连接配置](../../references/connector-setup.md)。只上传用户选定或任务已授权的精确绝对路径，不扫描目录寻找替代素材。`upload_local_asset` 与 `check_local_upload_connection` 通过保留的专用本地连接执行；新视频也可使用客户 `vrd_upload_media {file_path,kind}`。每条连接独立认证，不能借另一连接成功推定有效。

本地路径、格式与观察规则见[本地媒体](references/local-media-and-endpoints.md)。图片走[图片工作流](../image-generation/references/multi-reference-images.md)，人物走[人物库](../character-library/references/character-workflow.md)，新视频走[客户工作流](../video-generation/references/customer-workflow.md)。

已有图片 job_id 用 `get_job` 读取，不编造 list_image_jobs，也不能用 list_video_jobs 推断图片未创建。已有历史视频ID仅使用实际服务支持的读取/回收合同；不得创建、prepare、render 或 assemble 新作品。新客户请求按[恢复流程](../video-generation/references/customer-recovery.md)保留原 request_id，不以超时、缺回执或退款为由新建付费请求。

记录稳定ID、用户选择、请求参数和已核费用；不保存密钥、签名URL或私有账户归属信息。completed 不等于内容通过；对结果不明的写入先核原记录，不能盲目重复。
