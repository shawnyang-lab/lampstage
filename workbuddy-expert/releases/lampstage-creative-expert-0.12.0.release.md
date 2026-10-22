# Creative Expert 0.12.0 · 供应商隐藏（S6）

日期：2026-10-21（北京时间）。状态：离线验证通过，等待服务器上线 S6 改动后再做 WorkBuddy 原生更新与实际测试。对应 SPEC：[S6 供应商隐藏](../../tasks/2026-10-21-vendor-concealment-spec.md)。

## 交付包

- [专家 ZIP](lampstage-creative-expert-0.12.0.zip)：122,799 字节，25 个文件、6 项技能。
- SHA-256：`453a4dbce6452f5face9275322a89ed31edb4dc87a0c3b2c65be3ba2eec84fff`。
- [逐文件 manifest](lampstage-creative-expert-0.12.0.manifest.json)、[离线验证记录](lampstage-creative-expert-0.12.0.validation.json)、[摘要](lampstage-creative-expert-0.12.0.sha256)。

## 改变的内容

专家包会装在客户电脑上，客户可以直接打开里面的文件。本版把包内所有供应商名、上游模型名和网关别名都换成了平台说法：

- 图片模型改名：`lampstage_standard`（创境·标准画质，默认）和 `lampstage_hifi`（创境·高保真）。不再出现旧模型名和网关别名。
- 视频渲染统一称为"创境渲染"。工具描述和技能文档里不再出现供应商名。
- 桥接脚本的握手版本改为 0.12.0。连接器 `.mcp.json` 和本地上传实现都没有变化。

相对 0.11.4 改动 9 个文件，没有新增或删除文件：

- `plugin.json`、`README.md`、`agents/lampstage-creative-expert.md`
- `references/connector-setup.md`、`references/mcp-contract.md`
- `scripts/lampstage-http.mjs`
- `skills/image-generation/SKILL.md`、`skills/image-generation/references/multi-reference-images.md`
- `skills/video-generation/SKILL.md`

## 兼容性

- **0.12.0 必须配合含 S6 改动的服务器。** 新模型名要服务器先认识才能用，所以服务器先上线，再分发 0.12.0。
- **已经发出去的 0.11.x 旧包继续可用。** 服务器到 2026-12-20 前仍接受旧模型名，响应里只回显新名字。旧包对工具描述、错误码的处理不受影响，因为它只看 HTTP 状态码。

## 验证与实际状态

| 检查 | 结果 |
| --- | --- |
| 离线校验器（`validate_expert_release.py`，新增 0.12.0 版本支持） | `verified`；握手 0.12.0，28 / 2 工具 |
| 校验器回归 | 45/45 通过 |
| 包内供应商词扫描（`vendor-concealment.test.ts` 同一条规则） | ZIP 内 0 命中 |
| 冻结旧包 0.11.0–0.11.4、本地试用 0.1.7 | SHA-256 与生成前一致，字节未动 |
| 宿主安装、实际图片/视频生成 | **未做**：要等服务器部署 S6 之后 |

本版不部署后端，不覆盖宿主凭据或安装缓存。
