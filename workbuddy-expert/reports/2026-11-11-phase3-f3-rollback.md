# 阶段 3 F3 失败与回滚回执（2026-11-11）

## 回归与换包

- 完整 validation：`Ran 142 tests in 59.940s`，`OK (skipped=1)`。
- active 15 工具与候选逐项比较：缺失 0、增加 0、参数变化 0，schema SHA 均为 `5dbb2dbabe92d4beebac1b939c3a06b53adb5b3c09d350585c822e5541b2ee3d`。
- 备份路径：`C:\Users\boss0\.workbuddy\backups\lampstage-creative-expert-phase3-20261111-173554`。
- 候选 archive SHA：`ceb26f07b4cd1e6b282f29c3b3c7171088cd6d56f5fcd8c92f28b9a9a8c93c7d`。
- 安装开始：`2026-11-11T17:36:26.6116126+08:00`。
- 安装结束：`2026-11-11T17:36:27.4784883+08:00`。
- 安装耗时：`0.8668757` 秒。

## F3 结果

使用备份目录临时 current 投影执行：

```text
python -B scripts/check_baseline.py --mode development --current <backup>\current-phase3.json
```

结果为 `FAIL`。失败项如下：

- `connection_budget` 发现 4 个 stdio 进程，高于允许的 1 个。
- `active_package` 发现 manifest 内部 `manifest.sha256` 与 archive 实际指纹不一致。
- `customer_bridge` 通过。
- development 模式跳过宿主回执 24 小时有效性，返回 warning。

## 回滚

F3 失败后立即停止并恢复备份。回滚开始于 `2026-11-11T17:37:33.8012585+08:00`，结束于 `2026-11-11T17:37:34.0742813+08:00`，耗时 `0.2730228` 秒。恢复后的 active 为 86 文件，MCP SHA 为 `464356f5f59fe6494d42729fb67cb4f449d05b4ef3b8838faf4aa78f6e2bb5a0`。

未执行 submit、generation、download、retry 或供应商调用。未修改生产、数据库、seg-2 prepared 或历史 unknown。用于复刻目的触碰 Hypit 受限源码：否。
