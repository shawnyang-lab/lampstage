# WorkBuddy 宿主 readiness

宿主验收分为离线包核对、原生导入、连接器发现、认证只读检查和真实业务验收五层。上一层通过不能替代下一层。

当前候选只声明：

- `execution_mode=offline`；
- Python 与脚本入口待宿主核对，FFmpeg/ffprobe 只按实际环境记录；
- `credentialStatus=unconfigured`、`network=disabled`、`secretsSerialized=false`；
- `workbuddyOnlineVerified=false`、`liveProviderVerified=false`、`commercialAcceptance=false`。

WorkBuddy 后续更新指令必须先校验 ZIP、manifest 和 SHA-256，再导入专家并确认头像/版本。随后分别检查连接器声明、工具发现、原生凭据表单和只读认证；不把离线 `tools/list`、机械构建门禁或历史回放当成在线验收。真实复刻必须单独记录素材、输入、Pilot 指标、下载/解码、逐段和完整审核、用户接受、失败和停止原因。
