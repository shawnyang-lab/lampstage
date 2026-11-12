# 阶段3 F3 失败与回滚记录（2026-11-11）

## 换包前验证

- active 与候选均为 15 个工具。
- 工具顺序一致，候选缺失工具为空，新增工具为空。
- active 与候选 schema SHA 均为 `5dbb2dbabe92d4beebac1b939c3a06b53adb5b3c09d350585c822e5541b2ee3d`。
- 完整 validation：142 tests，OK，skipped=1。
- 工具清单比较证据：[phase3-tool-compare.json](../../workbuddy-expert/reports/2026-11-11-phase3-tool-compare.json)。

## 一次换包

- 候选 ZIP SHA256 `ceb26f07b4cd1e6b282f29c3b3c7171088cd6d56f5fcd8c92f28b9a9a8c93c7d`。
- active 备份目录 `C:/Users/boss0/.workbuddy/backups/lampstage-creative-expert-phase3-20261111-173554`。
- 安装耗时 0.8668757 秒。
- 候选 active 文件数 70。

## F3 结果

- `customer_bridge` PASS。
- `connection_budget` FAIL，C3 检测到 4 个 stdio 进程，允许上限为 1。
- `active_package` FAIL，manifest archive 指纹不一致。
- 依授权没有重试 F3，也没有进入阶段4/5。

## 回滚

- 回滚耗时 0.2730228 秒。
- active 已恢复原包，MCP SHA256 `464356f5f59fe6494d42729fb67cb4f449d05b4ef3b8838faf4aa78f6e2bb5a0`，文件数 86。
- 生产网站、数据库、seg-2 prepared、历史 unknown 未触碰。
- 未执行 submit、generation、download、prepare 或 retry。

状态：阶段3停止，等待用户决定是否重新授权处理 F3 的连接预算进程和 archive 指纹问题。
