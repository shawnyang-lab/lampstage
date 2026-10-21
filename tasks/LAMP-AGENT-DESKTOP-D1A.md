[已完成]

# DESKTOP-D1A 固定源码基线与构建盘点

用户于2026-10-17接受商家桌面设计，授权先推进D1。准确步骤见 `docs/superpowers/plans/2026-10-17-lampstage-desktop-d1a.md`，设计见同日 desktop-harness-design。

- 唯一写入负责人：统筹；可分派独立只读盘点。
- 允许创建 `.codex-tmp/commerce-agent/desktop/d1a/**`，下载并检查固定官方commit公开归档，解压作本地只读基线，保存哈希与依赖/许可清单。
- 允许维护本任务、D1A计划、总体控制单、已接受设计的状态、第三方研究登记及跟进自动化。
- 不安装依赖或修改全局工具，不构建/运行原始Agent，不读环境/密钥/账号缓存，不启动网络模型或业务worker。
- 不改既有产品源码、package/lock、schema、旧专项文件；不碰Hypit受限源码，不付费/迁移/部署/commit/push。
- 验收要求：来源/commit/archive哈希可核对；路径检查安全、解压内容一致；许可证与Windows构建闭包记录完整；下一批有准确文件范围与单一负责人。

## 执行记录

统筹开始只读工具链与固定官方源码盘点。当前不声明源码取得或构建通过；实际结果随后追加。

- 固定归档下载完成，46,562,322 bytes，SHA-256 `828BBBEBAF507D2B1FC335A608E1C8174E2DD5C5C80EBB64D5146DDC5ECB511F`。首次检查按预期拒绝14个symlink，尚未创建解压目录；统筹列出并逐项确认均为内部文档/测试fixture链接。规格现明确白名单指针文本表示和归档内目标校验，不在Windows创建真实链接，也不将该表示声称为原生checkout。
- 调整后实际检查/解压退出0，16297文件、133200306 bytes全部哈希匹配，根MIT验证通过，没有执行上游代码。清单为 `source-inventory.json`，完整构建/许可结论为 `bootstrap-review.md`。
- 低推理license盘点错误报告vendor LICENSE缺失，已按用户要求升级一次到sol/medium，统筹实际核对9份完整MIT LICENSE均存在，纠正错误。Claude SDK为单独许可的可选依赖，D1B将从安装与构建选择中排除；不用禁用运行配置冒充未安装。
- D1A由统筹验收完成；未做产品测试或构建，不宣称D1整体完成。源码与清单冻结用于后续比较。没有读取/改写凭据或Hypit源码，没有付费/迁移/部署/commit/push。
