# Lampstage · 电商视频创作专家

**给一条参考视频和一组商品图，怎样保留演示动作，同时让人物、商品和场景都能换掉？**

这个 WorkBuddy 专家把任务分成整片规划、逐镜生成与成片复核。以穿衣演示为例，既要保留手穿过袖口和拉动拉链的先后顺序，也要检查参考衣服的帽耳有没有被带到新商品上。每次调整可以回到具体镜头、动作和输入帧，合格的片段可以继续用。

**2.0.0-alpha.5 · 源码预览**　这个分支展示专家、离线测试和实验示例。安装包仍限内部审阅，未通过 WorkBuddy 原生导入和跨品类成片验收。生成视频需要用户授权的外部服务，下面的离线示例无需账号。

| 想看什么 | 从这里开始 |
| --- | --- |
| 怎样自动找动作帧、生成单镜导引并对照整片 | [整片自动初检](lampstage-creative-expert/README.md#整片自动初检) · [本地入口](lampstage-creative-expert/scripts/vrd-customer/director_pass.py) |
| 怎样先规划整条片，再挑最难的镜头试拍 | [创作流程](lampstage-creative-expert/skills/video-generation/SKILL.md) |
| 怎样发现有起点和终点却没有连续动作的试片 | [动作过程复核](lampstage-creative-expert/README.md#动作过程复核) · [核对状态图与候选](lampstage-creative-expert/scripts/vrd-customer/action_evidence.py) |
| 怎样把动作描述对应到输出帧 | [动作与帧映射](lampstage-creative-expert/scripts/vrd-customer/action_matrix.py) |
| 怎样局部改剪并保留已经通过的片段 | [本地预剪](lampstage-creative-expert/scripts/vrd-customer/film_edit.py) |
| 怎样处理结果未知的生成请求，减少重复扣费 | [任务恢复](lampstage-creative-expert/skills/video-generation/references/customer-recovery.md) |
| 怎样复现下面的输入处理 | [动作导引示例](examples/motion-guide/motion_guide.py) · [自动测试](examples/motion-guide/test_motion_guide.py) |

## 换款以后，哪些动作还能拍？

原片拍穿袖，新款只有无袖肩扣。保留这一镜解释穿脱方式的目的，改拍肩扣位置。没有拍到扣合，就只说看到了扣子。专家按[换款动作核对](lampstage-creative-expert/README.md#换款动作核对)检查每镜依赖。缺少部件的镜头要改拍，资料不明的要补证。两种情况都不会直接生成原动作导引。

## 换词之后，画面还能对上吗？

[按口播剪辑](lampstage-creative-expert/README.md#按口播剪辑)把分句录音、商品画面和需要保留的证明帧放在一起。改长一句，后面的镜头跟着移。可用素材太短或口播缩短会切掉证明帧时，先停下找替代镜头。

Alpha.4 用相同的四段画面和录音做了两次本地剪辑对照。换掉第三段特写和录音后，两端输出均从 266 帧变成 288 帧，24 fps 下收尾从第 181 帧移到第 203 帧。专家复用了其余三段的中间文件。解码核对了帧数、接缝及口播时序。两端共用选材和分段决定，该轮只验证剪辑与复用。具体差距见[对照范围](lampstage-creative-expert/skills/video-generation/references/director-contract.md#对照范围)。

## 研发基准

每轮从同一个问题开始。换成没调试过的商品，专家还能理解原片的销售逻辑、把真实卖点拍清楚，并独立交出整片吗？

新版本或换人接手时，在仓库根目录执行以下只读命令。固定定位与对标对象保存在[导演契约](lampstage-creative-expert/skills/video-generation/references/director-contract.json)的 `research` 中，[判定规则](lampstage-creative-expert/skills/video-generation/references/director-contract.md#研发基准)随专家包携带。每版只更新 `stage` 中的研究问题、方法、证据范围和下一步。单个案例的改进不自动升级为通用结论。

```bash
python workbuddy-expert/package_expert.py --direction
```

申请跨品类复核时，使用已获授权的独立原片、候选整片与对应的逐镜复核目录。示例路径需换为实际路径。先指定未参与调参的盲测商品，改过参数后不能把该商品继续作为盲测。

```bash
python workbuddy-expert/package_expert.py --direction --case apparel development a.mp4 a-edit.mp4 review-a --case kitchen holdout b.mp4 b-edit.mp4 review-b
```

相同输入复用、同品类、没有盲测、镜头未审完或需要返工时，命令返回非零。两类完整样本是进入复核的最低条件。程序能核对文件摘要与逐镜记录，品类归属、盲测独立性和实际效果仍需复核。用 `transfer_review` 范围打包时也要传入同样的 `--case` 参数。局部解决与方法试验可照常构建，不能据此承诺通用能力。声明同题实际输出对照时，另用 `--comparison-output` 指向与首组同题的独立基准成片。工具使用 ffprobe 检查视频可解码、基准输出独立、原片与预剪的实际帧数对应完整复核记录。服务来源与同题条件须单独核实。请把这些素材放在专家源码目录之外，核对参数不会把路径和视频写入安装包。

## 一件棉服，两个可检验的问题

同一件商品做了三组配对实验，共六条有效输出。每对固定图片顺序、提示词、模型和生成流程，只改动作参考视频。帽子实验分别在两种提示词下进行。每个条件只有一次有效生成，未锁随机种子。

| 问题 | 对照条件 | 观察与取舍 |
| --- | --- | --- |
| 新衣服没有帽耳，生成后却长出了帽耳 | 在 72 帧导引中，把画面上方 35% 盖成中性灰，保留下方动作 | 两组原导引都出现多余帽耳，两组遮挡版都未出现，推进镜头仍在。其中一组开头有轻微位移。 |
| 手移开后，胸标也跟着消失 | 保留全部 52 个源帧，把手挡住胸标时的 3 个重复帧移到手离开后 | 遮挡时间从 0.500 秒缩短到 0.375 秒。改后第 40 帧起胸标重新可见，但起始跳变和成人袖子消失仍在，未选进预剪。 |

这些观察只能说明该商品的这几次输出。遮挡也可能丢失重要动作。换商品时需要重新标出目标区域和时间段，再检查身份、动作和剪接连续性。原始视频、客户图像和订单不随示例提交。

## 一条需要返工的试片

一条 24 fps 的穿袖试片里，开场和结束都接近对应参考图。逐帧查看发现第 32 和 55 帧直接切换姿势。72 对相邻帧中约 92% 变化很小，两次跳变就占了全片亮度变化的约 49%。过程证据不足，这条没有进入预剪。新工具会把这些帧交给专家复看，并按整片时间标出返工理由。阈值在此案例上调整过，尚未在其他商品上独立验证。

## 复现实验中的帧分配

在仓库根目录运行，使用 Python 3.10 或以上版本。帧号从 0 开始，两个区间都包含末帧。

```bash
python workbuddy-expert/examples/motion-guide/motion_guide.py --source 52 --frames 72 --fps 24 --avoid 23 31 --recover 33 36
```

```text
52 source frames -> 72 guide frames @ 24 fps
Occlusion: 12 -> 9 frames (0.500 -> 0.375 s)
Exposure changes: 24:-1 27:-1 29:-1 33:+1 34:+1 36:+1
```

示例优先保留每个源帧，恢复区没有足够位置时会停止。可用带 libx264 的 FFmpeg 和 ffprobe 处理自己的竖屏片段。下例假设输入是已经摆正、宽高均为偶数的 72 帧视频。

```bash
python workbuddy-expert/examples/motion-guide/motion_guide.py --input reference.mp4 --output masked.mp4 --frames 72 --fps 24 --mask-top 35
```

示例生成静音动作导引，只复现视频输入处理。实际对照沿用了同一音轨。重跑示例不会调用模型，也不能复现模型的随机输出。

## 离线验证

研发接手时先读[研发基准](#研发基准)。常规离线测试和跨品类复核的结论分别记录。

完整测试还需要 Node.js，以及支持 libx264、FFV1 和 AAC 的 FFmpeg 和 ffprobe。从仓库根目录进入专家目录后运行。

```bash
cd workbuddy-expert
python -B -m unittest discover -s validation -p "test_*.py"
python -B -m unittest discover -s examples/motion-guide -p "test_*.py"
```

[专家使用说明](lampstage-creative-expert/README.md) · [连接配置](lampstage-creative-expert/references/connector-setup.md) · [离线校验](validation/offline-validator.md)

## 版本记录

[0.10.1 历史安装包](releases/lampstage-creative-expert-0.10.1.zip) · [历史校验值](releases/lampstage-creative-expert-0.10.1.sha256) · [原版说明及更早版本记录](https://github.com/shawnyang-lab/lampstage/blob/836334892752ac1eea264fd26828c42f01f4b5db/workbuddy-expert/README.md)

这个目录下的 2.0 源码与历史安装包属于不同版本。安装历史包不会获得本分支的新增能力。
