# 三条旧视频技术审计

日期：2026-11-03（Asia/Shanghai）

## 结论

六个恢复文件都能被 FFprobe 解析，并通过 FFmpeg 完整解码。三条平台派生片为 720×1280，三条原片为 832×1440；全部为 24fps、H.264 + AAC、6.583333 秒。它们是同一 `seg-1` 的三条候选，不是连续的三个镜头。

## 文件证据

| 文件 | 尺寸 | 时长 | SHA256 | 解码 |
|---|---:|---:|---|---|
| `lampstage-restored-r1.mp4` | 720×1280 | 6.583333s | `8f80a6fd13299fa0cc2ae1983c85652fa03a3f44e1302d90d93cf796b1cc866f` | PASS |
| `lampstage-restored-r2.mp4` | 720×1280 | 6.583333s | `5998b74168e12e7cc40c6d571ca8c15c0d0c68ffd8c549175f95b443124062b1` | PASS |
| `lampstage-restored-r3.mp4` | 720×1280 | 6.583333s | `cef2132dff451959a6b116bf952780afd9fea8664534a1424ba79a3647499095` | PASS |
| `lampstage-source-r1.mp4` | 832×1440 | 6.583333s | `503846d0081c5b7a5a2b91cb436cd706e01e80b8fd5d73fa3214e7da9dae642d` | PASS |
| `lampstage-source-r2.mp4` | 832×1440 | 6.583333s | `10b641741cffc33cc19ee13f5308b9a2aa1f295841b38ce8fc68a73ab413c35f` | PASS |
| `lampstage-source-r3.mp4` | 832×1440 | 6.583333s | `e93ba2c4885eb4a370b05f9b04e02a943f3b518222268972ad07d513dd7a1c3e` | PASS |

原片与派生片 SHA 不同是补边/派生关系的正常结果，不能要求二者字节相同。平台原拒收记录、恢复记录、平台任务 ID 和第三方任务 ID应继续与这些 SHA 绑定。

## 尚未判定

本审计只覆盖文件存在、媒体属性和完整解码，没有判定人物动作、商品状态、画面语义、声音内容或整片交付质量。下一步应在 WorkBuddy 或人工审片界面逐条标记这些维度；不能把本报告的 PASS 写成内容合格。

实际检查命令：

```powershell
ffprobe -v error -show_entries stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames -show_entries format=duration -of json <file>
ffmpeg -v error -xerror -i <file> -f null -
```
