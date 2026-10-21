# Lampstage Creative Expert 0.9.0

本版加入 `close_video_job`，只用于用户明确放弃且当前任务摘要 `can_close=true` 的停止/待处理任务，并要求提交所见 `expected_revision`。关闭保留历史结果与用量记录；不得通过自动批量关闭来绕过配额。

## 发布文件

- `lampstage-creative-expert-0.9.0.zip`：22个文件。
- SHA-256：`65899B95A10C4A601478200D530E5FE84E32D33DD2D4978E174333ADF60A7E47`
- `lampstage-creative-expert-0.9.0.validation.json`：完整文件清单、逐文件哈希及检查结果。

归档 CRC、22文件集合及逐字节源码比对通过；`.mcp.json` 与0.8.0原生凭据声明逐字节一致。解包后MCP `initialize` 和 `tools/list` 返回版本0.9.0、28个工具；新工具要求 `job_id` 与 `expected_revision`。敏感模式及私人本地路径扫描通过，未输出匹配值。

专项 `video-lifecycle-expert.test.mjs`：17/17通过。全部8个expert测试脚本最终合跑：74/74通过（`node --test scripts/tests/*.test.mjs`）。此前首次合跑出现的2项失败来自字符与模板测试的过时工具数断言27，更新为28后复跑通过。

仅完成本地归档验证；未声称线上部署或WorkBuddy实际导入，也未修改安装缓存或发起付费工作。


