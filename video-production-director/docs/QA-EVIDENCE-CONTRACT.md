# QA 证据契约 v2（离线候选）

本契约由 `scripts/review/qa.py`、`scripts/review/evidence.py` 与两个 delivery 入口共同执行；CLI promote 已直接复用 media.delivery，无需改 CLI。软件验证记录格式与产物绑定，不证明审阅者身份真实、证据内容真实或视频动作已经合格。

## 规范记录

`run_qa(path, expected=report, version="revision-id")` 输出：`schemaVersion=2`、`artifact`、`sha256`、`version`、`layers` 对象及 `overall`。六层固定为 technical、visual、action、audio、playback、userAcceptance。状态保留 pass/fail/rejected/unknown/pending/skipped，overall 为 pass/fail/unknown。只有六层全部 pass 才可能晋升。

每层 pass 需要：

- `artifact`：当前产物路径，按调用进程工作目录解析并与待验文件解析后路径相等；建议使用绝对路径。
- `sha256`：当前产物的小写64位十六进制SHA256；晋升独立流式读取文件验证，不接受缺省SHA。
- `version`：非空版本ID，与候选 clip.version（或候选顶层 version）一致。不同修订或不同输出不得复用审阅证据。
- `reviewer`：非空审阅者/自动工具标识；`reviewedAt`：ISO8601且含时区。
- `evidenceRefs`：至少一个实际存在的非空本地文件路径；路径解析以调用进程工作目录为准，不自动下载远程证据。
- action另有非空 `events`：每项含非空eventId、有限数字start/end，0 <= start < end <= 当前媒体探针时长，单位秒；允许end恰等于片长。当前探针时长必须为有限正数（bool不算数字），无可用时长时动作unknown并阻断；不能只凭事件本身为正区间通过。
- audio另有 `checks.listened=pass`；playback另有 `checks.normalSpeed=pass`、`checks.completePlayback=pass`。

任何已有checks若非明确pass，不能通过；明确fail子项优先保留失败。参考完整合成例见 `tests/qa_fixtures.py`，仅用于测试，不可用于真实候选验收。Schema规定规范输出形状；文件存在/哈希/版本/时间时区及时间先后关系由运行时验证，Schema不能替代门禁。

## 技术与内容边界

技术检查重新运行本地inspect_media/ffprobe，验证文件存在、非空、SHA、探针无错误及有效视频格式/有限正时长/尺寸；有错误为fail、无有效元数据为unknown。直接run_qa可以为实际执行的元数据探针产生工具标识、时间和产物引用，仍必须传非空version才记technical pass。探针范围仅元数据，不声明全片解码或观看成功。

晋升时六层输入证据均不可缺，技术证据也不能由“其他五层pass”代替；实时技术检查只可收紧已有报告，不能覆盖拒收或失败。存在音轨不自动判听音通过，文件非空不自动判正常播放；无审阅记录时audio/playback保持unknown。身份未知不会自动填成错误或通过。

## 入口及兼容

- `media.delivery.promote_candidate`：每个clip必须有路径、有效SHA、独立version和完整qa。`required_layers`只能加严（未知新层阻断），不能缩减固定六层；`allow_unknown`保留调用签名但不再允许accepted。晋升收据写requiredLayers完整六层、allowUnknown=false及contractVersion=2。
- `review.delivery.promote`：必须显式传待验候选的 `version=`；不从报告偷偷采纳版本。SHA来自expected_sha256或完整报告sha256，均与当前文件核对；调用同一个promotion_issues。不再允许外传全pass数组代替实际证据。写出前还核复制字节SHA。非视频JSON/placeholder不会获得视频技术通过。
- 历史 `layers` 数组、`acceptance` 别名、平铺审阅项仍可读，映射到userAcceptance。重复或冲突记录全部参与判定，fail/rejected优先，unknown/pending/skipped或非法状态不被后面的pass覆盖。没有绑定证据的历史pass保守变unknown，不自动迁移为accepted。
- v2只输出规范对象结构；历史记录不原地重写，输入额外元数据仍留原归档；规范层输出只保留契约证据字段。旧qaId/provenance如需保留应置于调用方项目归档，不塞入规范输出。

JSON文件入口使用object_pairs_hook在对象键折叠前拒绝任意深度、任意名称的重复键，包括相同值和转义后相同名称；promotion_issues、promote_candidate及CLI共用入口。发现重复抛ValueError（只给固定错误，不回显键或值），不生成Result。不只检查已解析dict。

**已解析Mapping的边界**：调用者若先用其他解析器把重复键折叠成dict，再传给本接口，原重复项/拒收信息已经丢失，本程序无法恢复或识别；调用方负责使用无重复键的解析器或直接传JSON文件路径。本实现不宣称能发现解析前已丢失的信息。外部QA映射同样遵守该边界。动作时长取本次实际probe值，不信任报告自填时长；未知/NaN/Infinity/非正片长使动作unknown，越界事件同样不可pass。这是客观区间绑定，不是timeline动作语义推理。

原46项测试中两项夹具/预期需要跟随契约：旧五层无证据正例补六层绑定合成证据并明确mock探针，保留result kind/accepted断言；placeholder原overall unknown改为技术fail且其他内容unknown，仍检查完整六层，acceptance改规范名userAcceptance。没有删除测试或放宽失败门禁。

## 限制

本版本不实现视频理解、完整解码、人审身份认证、远程证据读取或数字签名；已有本地证据文件存在也不等于证据真实。SHA检查是调用时文件快照，不提供并发写文件锁或跨文件事务，调用方应冻结候选后再审阅/晋升。未改旧三候选或其拒收/技术completed记录；未改timeline因果、Provider、平台时长、运行包manifest或安装Skill。未生成、付费、部署或商业验收。
