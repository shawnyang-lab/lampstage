# 动作参考视频的音轨

`trial_prepare_motion` 按整数帧映射输出 30 fps 的动作参考视频，同时生成 48 kHz、双声道 AAC 合成静音轨。静音轨只为需要有效音频流的模型参考输入准备；它不是原片声音，不代表音画内容同步，也不是最终交付音轨。即使输入视频自带声音，工具也不会复制或重排该声音。

目标时长由 `target_seconds * 30` 个输出帧确定。FFmpeg 从 `anullsrc` 生成同一时长的静音，不从用户媒体取样。输出校验要求视频帧数、尺寸、时长以及 AAC 音轨的采样率和声道数符合预期。清单的 `audio_alignment.strategy` 为 `synthetic_silence`，并记录采样率、声道数、用途及 `content_sync_verified: false`。

`trial_compose_video` 沿用原有行为：提供 `audio_file` 时使用用户已对齐的整条音轨；未提供时输出仍无音轨。合成静音不会替代交付视频中的原音。

本地测试用真实 FFmpeg 视频验证静音轨可以解码，样本接近零、时长与整数帧目标相符；也验证有声输入不会把原音带入动作参考视频，画面帧映射不变。
