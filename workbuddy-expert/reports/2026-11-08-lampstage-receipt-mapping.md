# Lampstage prepared 回执映射候选回执

日期：2026-11-08（Asia/Shanghai）

本轮仅在 `lamp-saas-mvp-next` 修改 WorkBuddy 专家 adapter。`CustomerCalls._summarize` 现在从本地 prepared 记录的 `preview` 脱敏映射 `billing.quote`、`billing.unit` 和 `billing.billing_mode`。因此 `credits=10`、`unit=platform_credits`、`billing_mode=standard` 会原样出现在回执摘要中。缺失或结构不完整的 `preview` 返回 `billing.status=unknown`，对应字段保持 `null`，不再伪造 `Token` 或 `unavailable`。

回归测试同时确认 `request_sha256`、body 和 inputs 不被摘要映射修改，并保留上一轮 named error codes 白名单行为。

离线验证：

```text
C:/Python314/python.exe -X utf8 -B -m unittest workbuddy-expert.lampstage-creative-expert.scripts.vrd-customer.test_transport workbuddy-expert.validation.test_lampstage_transport -v
Ran 14 tests in 0.030s
OK
exit=0
```

`py_compile` 和 `git diff --check` 均为 exit 0。未调用宿主、供应商或任何 prepare、submit、generation、download、retry、reupload 链路。

候选包：

- ZIP：[lampstage-creative-expert-0.12.2-vrd-dev.1.zip](../releases/lampstage-creative-expert-0.12.2-vrd-dev.1.zip)，68 个文件，SHA-256 `d2245684cf754b7d78e47c437329a14f21f8d4d7b30d2f5fb70a90f03267fd6a`。
- 清单：[lampstage-creative-expert-0.12.2-vrd-dev.1.manifest.json](../releases/lampstage-creative-expert-0.12.2-vrd-dev.1.manifest.json)，SHA-256 `78c9d0f80fed1e6815afd7557692d5ae9221aec46649de4748838b9360e97d8d`。

候选仍为 private review candidate，`distribution_authorized=false`。未部署、未 commit、未 push。宿主所有者需要先安装并核对该候选包，之后才可按现有授权继续冻结回执复核。余额不足的 submit 闸门保持不变。
