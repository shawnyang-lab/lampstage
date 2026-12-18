# 创境内容创作专家

本候选先按[整片方案](skills/video-generation/SKILL.md#每条片先做整片方案)理解和改编，优先保留可用素材。可在本地尝试[整片预剪](#整片预剪)。专家包处于 2.0 试验期，尚未通过真实宿主和跨品类生成验收。

版本 `2.0.0-alpha.5`，沿用 `lampstage-creative-expert` 身份。当前用途为 `private_review`，`non_distributable=true`，来源状态待逐项审阅，不能分发。实际候选内容以明确输入清单及旁置构建报告为准；历史资料不会自动进入候选。

## 在 WorkBuddy 中试用

在专家导入入口选择文件名以 `-flat.zip` 结尾的包。需要单一顶层目录的导入器使用不带 `-flat` 的配套包。只选其一。若已装有同名专家，先保留可回退的旧包。在原生表单配置[三个连接](references/connector-setup.md)，只在本机选择素材和输出目录。

第一句话可用「先检查三条连接的登录状态、视频可用性和余额。只检查，不提交。」准备参考视频和商品图后再说「保留参考片动作，换人物、商品和场景。先指出最难的一段，展示动作和关键帧，先报这段价格。」订单中断时说「只跟踪原项目的原请求，核对费用和下载结果，不要新建任务。」

## 整片自动初检

在解压目录运行，使用 Python 3.10 以上、含 libx264 和 AAC 的 FFmpeg 及 ffprobe。使用已获授权、可在本机读取的视频。以下命令的输出目录必须是新路径。无需登录，不产生视频订单。

```bash
python scripts/vrd-customer/director_pass.py --reference input.mp4 --out first-look
python scripts/vrd-customer/director_pass.py --reference input.mp4 --candidate edit.mp4 --pilot none --out edit-review
python scripts/vrd-customer/director_pass.py --verify-project path/to/project
```

- 第一条拆分镜头、标出动作前后帧。按全图和局部亮度变化之和选一个可试的动态镜头，短转场和近静止镜头留给人工判断。没有合适的镜头就不出导引。可用 `--pilot S03` 明确选镜。生成的导引保留参考声音或填静音，不能直接当成片或正式提交素材。
- 第二条比较同步的预剪与原片。帧数必须一致，归零后的各帧时间和结束点容差为 1 毫秒。原片切点前后 1 帧内的变化按同一剪接处理，额外突变和疑似缺失切点列入复看。至少 8 帧的镜头还会比较相邻帧的平均亮度差中位数，较大值至少为较小值的两倍且相差 4 个灰度级以上时提示回看。该经验阈值用于安排复看顺序。跳跃、快速动作和灯光都可能触发提示。手指、标识等局部失真可能没有提示。
- 第三条只读已有工程中的原计划、原分镜素材和导引绑定，在临时目录逐镜复算并核对 SHA-256。缺项、错版和结果不一致返回失败。编码环境或输入音轨不同可能改变字节，先查原输入和版本，不重投。该命令不改工程、不检查平台账户。
- 新的初检结果包含机器可读的 `director.json` 与可离线打开的 `review.html`。页面支持同步逐帧、变速、切镜和导出备注。单次最多 1800 帧。页面内含素材缩略帧，按原素材权限保管，默认仅本地使用。备注与导引均不代表成片通过。

若能确定遮挡区和恢复区，可用 `--pilot S03 --avoid 75 81 --recover 84 92`。两个区间均为从零开始的全片帧号，包含两端。只转移重复曝光，保留每个源帧，仅适用于可慢放至 3 秒的等间隔短镜。若需屏蔽错误装饰，单独改用 `--pilot S03 --mask-top 20` 试遮上方 20%，上限 35%。数值仅作参数示例，先核实真实画面，两种调整不可同轮混用。

## 换款动作核对

首次拆片用 `--pilot none`。对照实物，逐镜说明原片要证明什么、动作依靠哪些部件，以及新款怎样拍。位置特写只能证明部件存在。需要证明开合时，必须看清接触、变化与结束状态。

```bash
python scripts/vrd-customer/director_pass.py --reference input.mp4 --product target.jpg --adaptation shots.map --out adapted
```

`shots.map` 是 UTF-8 JSON。下例仅含一个 54 帧镜头。把两项摘要换成原片和目标商品资料各自的 SHA-256 小写十六进制值，按初检结果填齐所有镜头。帧号从零开始，右端不含。

```json
{
  "schema": "lampstage-adaptation@1",
  "inputs": {"source": "原片摘要", "product": "实物资料摘要"},
  "features": {"按压泵": "absent", "旋盖": "present"},
  "shots": {
    "S01": {"frames": [0, 54], "requires": ["按压泵"], "intent": "展示怎样取用", "target": "拍手指握住旋盖并拧开"}
  }
}
```

`requires` 列原动作的必要条件。全部 `present` 时可保留。有 `absent` 就改拍，其余含 `unknown` 的先核实。这两类都排除在自动和手动导引选择之外。专家负责核实商品事实、替代动作及其画面证据，脚本仅检查输入和决策条件。需要多张实物图时可用一份包含各图摘要和已核事实的商品资料作为 `--product`。

整片复核继续传入这两个参数，并把本次 `director.json` 的 `adaptation_hashes` 原样加入逐镜意见顶层。改过商品或映射后重新观察，旧意见不能直接套用。

## 动作过程复核

在解压目录运行，使用已有工程和已完成的请求。用真实路径与请求号替换命令中的示例值。输出目录需在原工程外，且不存在。

```bash
python scripts/vrd-customer/action_evidence.py --project project --request-id demo --out action-review
```

工具先按工程、修订、计划及文件摘要核对候选和三张状态图。穿袖工程优先使用已绑定的过程图。其他固定机位动作可显式指定计划内已有的过程参考，例如 `--middle references/inside.png --area 7 25 93 50`。区域参数对应左、上、宽、高的百分比。已有绑定时禁止替换过程图。缺图、图像无法区分或结果未知时停止，仍需查看真实视频。

打开 `action-review/review.html`，点击左侧状态图对应的定位按钮，右侧显示候选片最相近的一帧。最近帧不能证明动作发生。使用方向键核对变化前后，查看动作是否倒退、卡住或跳步。页面和逐镜数据只保存在本地。

初筛仅比较 64 × 112 灰度采样中状态图之间有变化的区域。连续至少两帧、保持至少 80 毫秒才计为稳定状态，连续 250 毫秒无法归类会标出证据缺口。镜内至少 80% 的相邻帧对平均亮度差低于 1.5、最大的两步合计占变化量至少 40% 且峰值达到 8 时，提示检查停顿后跳步。这些是经验值，任何提示都需复看。此工具不识别手指数量，不做自动验收。

### 把逐镜意见带回整片

由专家在实际观看后编写 UTF-8 的 `review.obs`，内容为 JSON。顶层 `schema` 填 `lampstage-shot-observations@1`，`source_hashes` 沿用本次双片初检的输入摘要，`shots` 以每个镜号为键。每镜填写 `intent`（目的）、`seen`（实际画面）、`frames`（本镜内非空全片帧号数组）和 `route`（`keep` 暂留、`recheck` 复看、`recut` 改剪、`redo` 返工）。再次执行整片初检并加 `--candidate edit.mp4 --pilot none --observations review.obs`，使用新输出目录。变更任一输入、漏镜、引用其他镜的帧或填入验收通过都会被拒绝。

## 按口播剪辑

如果一段画面对应一句已确认的录音，先给出画面能使用的范围，再由录音决定段长。沿用下方预剪命令与镜头字段，顶层改为 `"format": "lampstage-film@2", "audio": "speech"`。每段增加以下两个字段，摘要替换为实际文件的 SHA-256。

```json
{
  "proof_frame": 112,
  "speech": {
    "file": "lines/detail.wav",
    "sha256": "<sha256>",
    "text": "看这里，两侧可以分开。",
    "lead_frames": 2,
    "tail_frames": 5
  }
}
```

- `frames` 是源片帧区间，含起点、不含终点。`proof_frame` 是必须保留到的源片帧号。例如范围为 `[80,180]`，必须至少留下第 112 帧。选取看清动作结果且留足停顿的帧。程序检查帧仍在片中，动作方向和商品事实由看片确认。
- 使用工程内 8–192 kHz 单声道或双声道 16 位 PCM WAV。段长等于前留白、按帧向上取整的录音长度和后留白之和。画面太短或会剪掉证明帧就停止。录音代替素材原声。仅按整句对齐，录音头尾的空白也会计时。
- `--media-root` 可指定只读 MP4 素材目录。WAV、工程与预览留在工作目录。配合 `--reuse` 只重做有变化的片段。中间文件复用和出场时间改变可以同时发生。
- `timeline.edit` 的 `source_frames` 是实际取帧，`proof_output_frame` 是证明帧在新片的位置，`moved` 列出起点变化的段落。`speech.srt` 按所填文字和录音时长另存，需核对断句，未烧入视频。没有自动识别语音、生成素材或确认成片。

## 已有候选的本地修片
## 整片预剪

`scripts/vrd-customer/film_edit.py` 仅使用本地已有视频。它按实际帧号裁切、拼接和复用中间片段，输出始终是待审预览。它不会创建平台任务，不能替代新镜头生成、客户授权、正式组装与整片验收。依赖 Python 3.10 以上以及带 libx264、FFV1 和 AAC 的 FFmpeg、ffprobe。

在素材所在目录保存 UTF-8 的 `original.film`。内容为 JSON，顶层 `format` 填 `lampstage-film@1`，`intent` 记录整片意图，`audio` 选 `source` 保留对应分段原声（非连续拼接两侧各做最多 4 毫秒淡变）或 `silent` 无声，`shots` 是按播放顺序排列的镜头数组。每镜写唯一 `id`、叙事作用 `role`、源文件相对路径 `file`、实际文件内容 `sha256`、从零起算且不含结束帧的 `frames` 数组、起态 `before`、终态 `after`、需检查接续的前序镜号数组 `links`。仅用有权处理、相同分辨率和固定帧率、时间从零开始、无旋转的 MP4。缺原声时不得假设已有声音。镜头的说明由实际看过素材的创作者填写。

```text
python scripts/vrd-customer/film_edit.py "D:/film/original.film" --out "D:/film/take-1"
python scripts/vrd-customer/film_edit.py "D:/film/shorter.film" --reuse "D:/film/take-1"
python scripts/vrd-customer/film_edit.py "D:/film/shorter.film" --reuse "D:/film/take-1" --out "D:/film/take-2"
```

复制原工程为 `shorter.film`，保持未改的镜号和取帧。省略 `--out` 先看处理范围。输出目录必须全新且在工程内，`timeline.edit` 保存镜头来源和实际帧区间，`preview.mp4` 供核对。明确选择父版且中间文件可验证时才能复用。检查接缝、听音和商品表现后再决定是否使用。使用镜头级复用只节省前处理，最终视频仍需完整编码。不要手改中间文件或执行记录。


在解压目录运行以下命令，使用 Python 3.10 以上、含 libx264 的 FFmpeg 和 ffprobe。macOS 使用 python3。无需登录或视频费用。

```text
python -B scripts/vrd-customer/finish_clip.py --check
python -B scripts/vrd-customer/finish_clip.py --reference "原片镜头.mp4" --candidate "候选.mp4" --out "待审.mp4"
```

常规模式将同宽高比的竖片或横片对齐到参考片帧数、帧率和尺寸。仅用恒定帧率、60 秒内、单路 AAC 或无声的参考镜头。它会替换候选音轨，使用前应确认原声可用。时长对齐不能补出遗漏动作。输出文件必须为新路径。

双拉链修片另需在同一 Python 环境提供 NumPy（BSD）、OpenCV（Apache 2.0）、SciPy（BSD）。这些可选库不随包分发。检查结果中 `dual_zip` 为真且已有对应的逐帧编辑轨迹时，在第二条命令末尾追加 `--track "镜头.track.json"`。只用与轨迹绑定的两份原文件。轨迹指定衣物开口、取样区、拉头坐标及遮挡处理，换素材须重新标注。脚本仅生成独立待审副本，需按[审核流程](skills/video-generation/references/customer-review.md)复核。包中不含客户素材、轨迹、密钥或订单。


支持商品事实梳理、电商文案、有序多参考图片、固定版本人物库，以及经审核的参考片/原创视频工作流。新视频只使用客户连接的15工具；远程服务仍可能列出历史视频工具，禁止用历史 create/prepare/render/assemble 新建作品或作故障回退。

先读[连接配置](references/connector-setup.md)和[实际工具合同](references/mcp-contract.md)。视频从[参考片工作流](skills/video-generation/references/customer-workflow.md)或[原创工作流](skills/video-generation/references/customer-original.md)开始。已有任务按[恢复流程](skills/video-generation/references/customer-recovery.md)处理。0.2.6-dev 的离线生产契约、组件记录、局部编辑和 Pilot 门禁见[导演契约](skills/video-generation/references/director-contract.md)及其配套参考；这些材料不表示已连接真实 Provider 或已完成宿主验收。

运行前提：外置 Node.js 20 或符合现有声明的兼容版本、可运行所附 Python 代码的 Python 3（本地验收版本另记）、FFmpeg 和 ffprobe。未捆绑、安装解释器或二进制；Pillow 仅用于可选联系表。缺少工具时报告具体前提，不搜索个人配置或自动安装。Python 桥使用 Windows 的 python、其他平台的 python3；仅使用已明确可用的解释器。

本地标准输入输出验证不证明 WorkBuddy 已安装、原生表单已出现、远程2K已部署或真实生成已通过。分阶段人工验收顺序：核包与清单 → 原生导入及头像显示 → 三连接表单 → 各自认证只读检查 → 实际工具发现 → 非付费本地链 → 用户另行授权真实生成、费用与画面验收。包构建完成也不代表原生安装、认证或实际生成已经验收。

## 局部修复和跨商品复刻

当生成的穿着动作出现跳切、重影、第二个袖口或手指方向错误，先查看原片内可沿用的真实动作。按原片帧号跟踪手、衣边、腕口与背景，做出同帧率、同画幅的局部修片。跟踪与遮挡修边需要单独制作。下列回剪命令不会自动生成修片。使用已获授权的本地素材。若替换人物，复核每帧均无旧人物露出。

在包目录运行，需 Python、FFmpeg、ffprobe 和 NumPy。例中第 69 至 91 帧共 23 帧，帧号从 0 开始。输出路径须为新文件。

```text
python scripts/vrd-customer/repair_cut.py --base master.mp4 --patch 69 92 sleeve.mp4 --out review.mp4
python scripts/vrd-customer/product_cuts.py --reference reference.mp4 --target target.mp4 --shot 0 50 0 0 100 100 --shot 50 124 13 8 62 62 --shot 124 192 0 0 100 100 --output product.mp4
```

第二例的参考片共 192 帧，目标商品已有真实运动素材。每组参数依次是起帧、结束帧、左、上、宽、高。后四项使用目标画面的百分比，宽高取相同比例。所有区间要连续覆盖参考片。默认静音，仅在原声适用并获授权时加 `--keep-audio`。可选 `--warm-window 74 97` 只做渐暖调色。剪辑不能证明开灯、承重、变形等功能，也不能从一张图得到实拍动作。详见[复核规则](skills/video-generation/references/customer-review.md)。

## 穿脱专项与局部取景

穿袖先核对原片掌面朝向、肘腕衔接与成人托点，再看肩部入口和唯一腕端，再逐帧核对动作，最后检查下一镜是否接得上。详见 [生成前检查](skills/video-generation/references/customer-workflow.md#穿脱镜头) 和 [逐帧复核](skills/video-generation/references/customer-review.md#穿脱动作复核)。[局部商品镜头](skills/video-generation/references/customer-workflow.md#局部商品镜头)先筛选本镜的商品描述，再逐区核对是否有细节移位。固定机位可用第三图引导中间动作，不能锁帧。检查机位跳变和遮挡。浅色块提示仅辅助定位，动作结果须有可见帧和独立观察。

局部取景需要 NumPy 和 OpenCV，`finish_clip.py --check` 内 `reframe` 应为 true。示例仅用于 720×1280 的特定镜头。参考和候选指定同一个文件，输出新文件。前两个数字为起止帧，结束帧不计入。之后两组三个数是初末取景框的左、上、宽，按原宽高比计算高度。`--protect` 指定动作必须保留的左、上、宽、高，单位均为像素。调整前先逐帧确认保护区域，手部移动超出固定区域时需扩大保护框。输出仅为待审副本。

```text
python scripts/vrd-customer/finish_clip.py --reference input.mp4 --candidate input.mp4 --reframe 69 92 132 0 558 68 0 473 --protect 145 78 390 680 --out preview.mp4
```
