# 精确本地媒体与观察

本地上传只读取用户选定或任务已授权的精确绝对路径。保留 `upload_local_asset {file_path,kind}` 的 Windows 路径校验，拒绝相对路径、点段、设备命名空间和路径别名；实际IO仍使用原输入，不搜索替代文件。JPEG/PNG/WebP不超过5 MiB，MP4/MOV/WebM不超过150 MiB，必须匹配真实格式和魔数。读取失败不输出私人路径或凭据。

远程 `upload_asset` 接受实际可访问的公开 HTTP(S) URL，不能读取本机路径；不私设临时公开站点。上传后只用真实返回的 asset_id，output_id、显示编号、URL都不能冒充资产ID。客户 `vrd_upload_media` 也必须精确指定 `file_path` 与 `kind`，并以它实际返回的字节核验结果为准。

使用宿主实际播放能力完整观察源片，按需求听音，记录动作、时间范围、人物与商品结构。ffprobe/FFmpeg可提供时长、抽帧与解码证据，不能独立作语义结论。缺少播放/声音/观察能力就记录待审；合成素材和合成观察始终标为 synthetic。

需要从授权源片抽图或裁剪时，先固定源片、时间点/窗口与用途，使用已安装工具，保留来源摘要和新字节。图片当前声明方形1_1；目标竖屏须另核构图与真实裁切能力，不能发送未支持比例或裁掉关键动作/商品。

新视频的动作guide、前后态、候选接续和交付统一遵循[客户工作流](../../video-generation/references/customer-workflow.md)与[审核规则](../../video-generation/references/customer-review.md)，不使用历史六参考端点制作SOP。
