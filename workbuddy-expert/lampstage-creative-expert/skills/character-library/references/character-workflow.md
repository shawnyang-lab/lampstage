# 独立人物库与固定版本

C001 等人物档案保存所选人物资料及固定版本；保存人物与视频制作独立。先查看真实服务 `characters.library` 是否 `available`，并核对六个工具的 live schema；本地工具列表不能证明服务器已部署。能力缺失时明确说明，不能猜接口、自动改用上传副本或生成探测任务。

## 选图与明确保存

1. 使用用户明确选定的图片。已有 `asset_id` 就沿用；需要找以前的上传图时，分页调用 `list_character_assets {limit?,cursor?}`，展示实际图片、顺序与用途供选择。`get_video_delivery.character_references` 是**原始人物参考图**，不代表生成成片中的人物截图，也不证明其最终外观。
2. 用户喜欢现有生成视频中的人物时，可下载该现有视频，用可用的本地 FFmpeg 免费抽取指定时刻画面，展示后按用户选择保存。记录来源任务、候选哈希/版本及时间点。抽帧不进行 AI 生成，不自动接受候选或整片，不发明服务端抽帧工具。
3. 抽出的新图片通过现有上传流程取得真实 `asset_id`：本地桥接用用户选定的绝对路径 `upload_local_asset`；远程 `upload_asset` 只支持可读取的公开 HTTP(S) URL，不能读取本地路径。没有相应本地上传能力时使用实际可用的账户上传入口，不秘密搭建公开临时文件站。已有图片不为保存人物反复下载上传。不要把生成图片的 `output_id` 或视频尾帧 URL 冒充 `asset_id`。
4. 明确本次保存的人物名称、选中图片、每图标签及顺序，和用户确认的描述。保存1–6张，不能重复同一素材或同字节内容；相似脸不能代替内容核对。用户已经明确要求保存这些具体图片时，沿用该授权，不重复询问。缺少人物选择或保存意图时先补齐，不从“收到”、completed、候选接受推断。
5. 在用户本地项目记录中先保留一个新生成的稳定 `idempotency_key`（例如 UUID；ASCII字母数字/下划线/连字符，1–128字符），连同本次请求及选择证据。调用 `save_character`，不提交 `submit_video_feedback`，不创建视频或动作模板。记录中不放凭据或签名URL。

```text
save_character {
  idempotency_key: 本次保存的稳定键,
  name: 用户确认的名称,
  category: 可选分类,
  description: 可选人物描述,
  reference_assets: [{asset_id: 已选图片ID, label: 图片用途}]
}
```

名称1–80、分类0–40、描述0–2000、标签1–80字符，长度按 JavaScript 字符串计算。名称/分类/标签不能有C0/DEL（含换行和Tab）；描述可含CR/LF/Tab，不得含其他控制字符。不得静默截断。图片数组有序、1–6个不同ID，仅含 `asset_id,label`。API JSON最多16KiB。图像格式/大小沿用JPEG、PNG、WebP及5MiB原图限制，归属和实际内容以服务端核对为准。

成功响应为 `{character,selected_version,reused}`：返回真实 `character.code/id`、版本号/ID、选中图片及保存/复用状态后，才称已保存。`reused:true` 可能返回已经存在的档案/版本，包括标记为archived的档案；照实说明，不虚报新C编号、不自动恢复。人物保存不需要完整视频哈希或满意反馈，不占用新视频任务配额。

## 不明结果与版本编辑

- `save_character` 网络超时、响应损坏或结果不明：先 `list_characters` / `get_character` 核对；名称不唯一，不能只凭同名判断成功。不盲目重试。核对后确需重试时，保留**同一幂等键和同一请求**；不能通过新键绕过不明结果。服务端同键同规范化请求返回原结果，同键不同请求返回409 `character_idempotency_conflict`。用户确实改变保存内容属于另一个明确保存请求，先解决前次状态。
- 新人物版本使用 `save_character_version {character_id,expected_latest_version_id,description?,reference_assets}`。先读详情，固定用户正在编辑的最新版本ID；展示改动后在授权范围内保存。相同内容可返回既有版本且 `reused:true`，不是失败，也不应强制增版。
- 409 `character_version_changed`：重新读详情和改动，不静默替换 `expected_latest_version_id` 重写。版本保存没有 `idempotency_key` 参数，不发明参数；结果不明同样先读取核对，不盲重写。
- `update_character {character_id,name?,category?,archived?}` 只改名称、分类或归档状态，至少一项；图片与描述变更必须创建新版本。无硬删除工具，归档不删图片、不改变已固定版本。

## 查找与组合

`list_characters {status?,q?,limit?,cursor?}` 默认active/20，status可选active/archived/all，q按编号或名称搜索、最多80字符，limit为1–50。游标使用服务返回的原值，最长512；不是字符ID，不自行解码改写。重名时展示实际编号和预览，让用户选定；C001是显示编号，详情/修改使用真实内部ID。

调用 `get_character {character_id,version_id?}` 取得 `{character,versions,selected_version}`。版本详情含描述、内容摘要及有序 `reference_assets`；每项有 `index,asset_id,label,image_url,sha256,size_bytes,width,height`。固定所选版本的真实ID及图片 `index`，不把最新版本替换进用户选择的旧版本，不按图片URL或名称猜身份。

图片生成的有序 reference_assets 可以使用固定版本的真实 asset_id、role:"character"、label、character_version_id、image_index。版本与索引必须成对，index为0–5且对应返回图片，不能用最新版本替换用户选定版本；普通临时图片省略绑定字段，不传null。归档人物不可作为新的普通选择，服务端拒绝时按实际合同处理，不绕过归属或状态检查。

详见[多参考图片](../../image-generation/references/multi-reference-images.md)。所有参考合计1–6张，image_count另指1–4张输出，不自动拼图或丢图。人物元数据不保证身份稳定，重要外观要求应写入本次可见提示词并审阅真实输出。

新视频按[客户工作流](../../video-generation/references/customer-workflow.md)创建本次审核和预算。客户视频reference_assets项只有asset_id、file、role、label，不能沿用图片专用绑定字段或历史视频模板配方。固定人物版本的选择证据保存在本地素材记录，实际图片和动作必须重新核验；不继承旧候选、尾帧通过标记或费用授权。历史视频create/prepare/render/assemble不能用于新制作或回退。

## 存储和隐私说明

去重依据同一账户内**完全相同文件字节的SHA256**，不是人脸识别。相同原图重复上传可共享原始媒体；正常产品上传仍可能获得独立素材记录，以保留各自产品资料。裁剪或重新编码后字节改变，不应承诺复用同一存储对象。不要为“去重”合并同名或相似人物。

人物和版本记录按账户隔离；现有原图URL沿用原来的公开媒体行为，不能宣称所有图片已变成私密存储。历史重复对象不会自动删除。每任务/每段的标准化PNG属于审核快照，仍须保留，不能当作多余人物原图清理。没有后台历史索引完成证据时，不声称所有旧图片已完成去重或回收空间。
