# Lampstage transport SAFE_CODES 候选回执

日期：2026-11-08（Asia/Shanghai）

本轮只在 `lamp-saas-mvp-next` 重做 WorkBuddy 专家 adapter 修复。`lampstage_transport.py` 现在显式允许第一方视频调用、素材、就绪、提交和供应商分类错误码；未知码仍回退到固定 HTTP 错误，不返回远端正文、URL 或自由文本。旧 workspace 的同名 diff 已只读核对为 SAFE_CODES 扩展，没有从旧目录复制文件。

离线测试：

```text
python -B -m unittest workbuddy-expert.validation.test_lampstage_transport workbuddy-expert.lampstage-creative-expert.scripts.vrd-customer.test_transport -v
Ran 12 tests in 0.035s
OK
```

新增回归覆盖：具名错误码与嵌套 `error.code` 透传、未知码脱敏、请求路径白名单在出站前拒绝，以及 seg-1 合成冻结输入。后者验证 preview/create 出站字段严格为 `motion_asset_id`、`reference_assets`、`prompt`、`duration`、`request_id`、`max_credits`，其中 `duration=6`、`max_credits=10`；扩展字段和默认缺省 `delivery_policy` 均不出站，guide/reference SHA 与冻结文件一致。

候选包：

- ZIP：[lampstage-creative-expert-0.12.2-vrd-dev.1.zip](../releases/lampstage-creative-expert-0.12.2-vrd-dev.1.zip)，68 个文件，SHA-256 `9e0fd4b36af626e73eaf8bfa61a8e4a2a314280a8b8f45b7cf0282e1d1f3327a`。
- 清单：[lampstage-creative-expert-0.12.2-vrd-dev.1.manifest.json](../releases/lampstage-creative-expert-0.12.2-vrd-dev.1.manifest.json)，清单 SHA-256 `4be5e039b626d4d6f6d0f4051e92d88927ea8facebff82b5093c4f3a801d3097`。

本轮没有宿主调用、供应商请求、prepare/upload/submit/generation/download/retry，也没有部署、commit 或 push。包仍是 private review candidate，`distribution_authorized=false`；需要更新宿主时由宿主所有者审核后安装该候选包。
