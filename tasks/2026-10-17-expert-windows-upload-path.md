[待验收] Expert 0.11.2 · Windows 本地上传路径预检修复

## 授权与范围

项目统筹转达用户已授权的 Expert 适配/重新打包工作：原生 0.11.1 已激活，远程及本地认证通过，但 Windows 正斜杠路径在上传桥预检失败。修复后发布 0.11.2，保留 0.11.1 及全部旧归档字节。统筹负责后续原生验收和费用记录。

本轮仅修改 Expert、相关回归、离线验证器及新发布材料。不实际上传、不付费、不创建或修改真实任务，不改后端/DB/部署/宿主缓存/凭据；不移动、扫描或换通道访问用户素材。用于复刻目的触碰 Hypit 源码：否。

## 最小实现与验收

- 先用合成临时文件和本机回环服务复现正斜杠路径被 strict normalize 等式拒绝，再最小修复。
- Windows 接受明确盘符/UNC 绝对路径的正、反及混合斜杠；检查仅用比较副本，实际文件 IO 保留原输入。拒绝相对、drive-relative、root-relative、原始 dot/dotdot 和歧义路径。
- 跨平台路径矩阵必须显式跑 win32/posix 规则，不能仅靠宿主平台的 path.join。预检返回固定安全原因，不暴露路径；EACCES/EPERM 仍停止，无自动重试/回退。
- 指引纠正“相同泛化错误两次即确定根因”以及“文件格式合规即排除预检”的推断；费用记录与实际 attempt 数一致，次数和已结算金额分别记录。
- 完整 Expert 回归、版本验证器、相关视频检查和当前类型检查；实际 ZIP/manifest/源文件与旧归档保护校验。

## 执行记录

已完成 Windows 路径纯检查模块及桥接预检错误分类，两个桥接模式统一权限拒绝停止规则；补齐错误证据、准确 attempt/费用记录和原生新会话版本核对指引。产出 0.11.2 独立新 ZIP、SHA、逐文件 manifest、验证 JSON 与发布说明。未改动旧发布材料；49 个原有发布文件摘要保持一致。

修改范围：包内新增 `scripts/local-upload-path.mjs`；更新 manifest、桥接脚本、包 README、Agent、连接说明、MCP 契约和素材 Skill（共 7 文件）；仓库新增路径回归，扩展上传回归及离线验证器，更新外层 README/校验说明并新增发布与审查材料。实际逐文件差异见[发布说明](../workbuddy-expert/releases/lampstage-creative-expert-0.11.2.release.md)。

验证：修复前 2 项新增测试均失败；修复后完整 Expert 96/96、验证器 40/40、视频主套件 251 通过/22 跳过、provider mock 13/13。实际 ZIP 的 CRC/成员/源码/manifest 字节、两模式握手（28+2）、6 技能、60 个相对链接和敏感模式扫描通过。当前 `npm run typecheck` 退出 2，8 个 desktop-auth 相关错误（`.ts` import、BodyInit、header 类型）；本轮未改对应文件，不沿用上轮 transaction/transact 旧错误。

新 ZIP SHA-256：`613AA68445BA5514C45BC110E66DB9EDBFAF4DAD455169FEE72EB38F52293655`。详细证据及限制见[适配审查](../workbuddy-expert/validation/2026-10-17-windows-upload-path.md)。

未做：真实上传、业务创建/生成、宿主安装或凭据检查、缓存改写、后端/DB/部署修改，以上业务调用为 0；未取得实际账单。原生 0.11.2 上传由统筹后续独立验收。用于复刻目的触碰 Hypit 源码：否。需要用户拍板的问题：无。
