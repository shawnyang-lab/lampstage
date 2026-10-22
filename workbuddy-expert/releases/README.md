# WorkBuddy 专家版本与安装导航

整理日期：2026-10-20。返回[项目文档索引](../../项目文档索引.md)或[专家开发说明](../README.md)。本目录有两条不同产品线，版本号不能跨线比较；以下是已保存的发行与验证事实，本次没有重新安装或制作视频。

## 先选用途

| 用途 | 归档与说明 | 已核边界 |
| --- | --- | --- |
> **2026-10-21 更新（S6 供应商隐藏）**：Creative Expert 当前候选改为 **0.12.0**，包内不再出现任何供应商或上游模型名，图片模型改用 `lampstage_standard`（创境·标准画质）/ `lampstage_hifi`（创境·高保真）。0.11.4 及更早为**旧版**，服务器对旧模型名兼容到 2026-12-20。本地视频试用 0.1.x **仅限内部和少量可信用户**，不对外分发；S3 去 Hypit 完成后由平台版替代。

| 在 WorkBuddy 本地准备素材、抽帧/编排/后期，调用 Lampstage 模型 API（**仅限内部**） | **本地视频试用 0.1.7**：[ZIP](lampstage-local-video-trial-0.1.7.zip)、[SHA256](lampstage-local-video-trial-0.1.7.sha256)、[文件清单](lampstage-local-video-trial-0.1.7.manifest.json)、[其他电脑安装步骤](其他电脑安装步骤-本地视频试用0.1.7.md) | 2026-10-19 本机实核专家与工具均 0.1.7、认证成功；52 项 Node、9 项包测试及类型检查为当次结果。目标粉花视频仍未通过，不等于内容交付完成 |
| 使用 Creative Expert 的平台工作流 | **Creative 0.12.0 候选**：[ZIP](lampstage-creative-expert-0.12.0.zip)、[发布说明](lampstage-creative-expert-0.12.0.release.md)、[验证记录](lampstage-creative-expert-0.12.0.validation.json) | 离线校验通过；需配合含 S6 改动的服务器版本使用（新模型名要服务器先上线才认）。宿主安装与实际生成未验收 |
| （旧版）Creative 0.11.4 | [ZIP](lampstage-creative-expert-0.11.4.zip)、[发布说明](lampstage-creative-expert-0.11.4.release.md) | 旧版，包内含供应商名，不再对外分发；冻结字节不变 |

## 本地试用包在其他电脑怎么用

先按[0.1.7 安装步骤](其他电脑安装步骤-本地视频试用0.1.7.md)校验和解压，再运行包内首次安装助手的检查模式，准备 Node、FFmpeg/ffprobe 和官方 Hypit 固定版本及许可；通过 WorkBuddy 原生专家导入/注册流程安装。个人 Lampstage 密钥由使用者在原生密钥表单填写，不发送到聊天或写入项目、日志和共享包。

0.1.7 只分享公开的专家文件，不携带 Hypit 运行时、第三方许可、个人密钥、素材和本机审片记录。新电脑仍须检查实际 `expert_version` / `tool_contract_version`、运行时和认证只读账户；卡片版本不能代替工具版本核对。安装助手存在不代表已在第二台电脑完成干净安装验收。

冻结 ZIP SHA256：`82eab45efd36733398b725c7ae2a3acc73e2596dc9cb4b7b4d483ca8d6aa1a56`。本次文档整理复算一致，没有改动包内文件或重打包。

## 历史本地试用版本

| 版本 | 安装说明 | 归档 |
| --- | --- | --- |
| 0.1.6 | [安装步骤](其他电脑安装步骤-本地视频试用0.1.6.md) | [ZIP](lampstage-local-video-trial-0.1.6.zip) |
| 0.1.5 | [安装步骤](其他电脑安装步骤-本地视频试用0.1.5.md) | [ZIP](lampstage-local-video-trial-0.1.5.zip) |
| 0.1.4 | [安装步骤](其他电脑安装步骤-本地视频试用0.1.4.md) | [ZIP](lampstage-local-video-trial-0.1.4.zip) |
| 0.1.3 | [安装步骤](其他电脑安装步骤-本地视频试用0.1.3.md) | [ZIP](lampstage-local-video-trial-0.1.3.zip) |
| 0.1.2 | [安装步骤](其他电脑安装步骤-本地视频试用0.1.2.md) | [ZIP](lampstage-local-video-trial-0.1.2.zip) |
| 0.1.1 | [安装步骤](其他电脑安装步骤-本地视频试用0.1.1.md) | [ZIP](lampstage-local-video-trial-0.1.1.zip) |

旧版本只供追溯，不用重新安装它们“恢复”未知任务。0.1.6 修参考语义出站，0.1.7 修明确图片 422 诊断；两个修复都不提供硬端点锁，不自动改变旧 unknown 回执。

Creative 的历史发布及分版本检查见[专家 README](../README.md)和[分类文档清单](../../docs/README.md)。0.4.0 的六图上线记录属于历史，不能据此把它当成目前推荐版本或宣称新视频内容已验收。

## 与开发交接包的区别

[桌面开发交接](../../output/handoff/交接包内容说明-2026-10-20.md)及[视频专项交接](../../output/video-handoff-2026-10-20/Lampstage-video-workflow-handoff-2026-10-20/README.md)是独立开发资料，不是这两条专家产品线的商家安装器。冻结归档、校验文件和交接快照原样保留，整理文档不更新旧安装缓存或部署生产服务。
