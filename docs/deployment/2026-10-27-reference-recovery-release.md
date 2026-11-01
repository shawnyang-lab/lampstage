# 参考视频通道恢复发布

北京时间2026-10-27 00:04:48开始切换，00:05:17发布门禁通过，00:05:53现有原生连接认证只读复核通过。依据[获批长任务](../../tasks/2026-10-26-long-task-functional-recovery.md)，主线程执行。真实图片、视频及WorkBuddy宿主验收尚未完成。

## 当前运维入口

|项目|实际值|
|---|---|
|web/worker project|`lampstage-recovery-20261026`|
|服务器运行定义|`/srv/lampstage/releases/20261026-functional-recovery-01/release.json`|
|固定镜像|`sha256:1b0aa98786f541f8b119703fd99cb32b2330897add25e7ee2e8ed874c7929222`|
|web容器|`6b9be092e3f5fc29494b091123138d1949a8795d661c9a23e7925134a91888b0`|
|worker容器|`c2b7d36af8d610b438c0d08e039df763cb70f182f272955e60870299d5862667`|
|正式输入manifest|`6bca4edf31e4a23444274a45f1c7bef72b8fb15993e5810b6a4a7490a4156896`|
|输入及实际构建|359源文件、360payload、363归档成员；Linux完整构建exit0；安装后360项校验通过|

db/edge、既有网络和视频持久卷保持。不要用旧`infra/tencent`或上批project执行`up web worker`；会启动旧执行路径并争用服务别名。原始生产环境文件和Key值均未下载、打印或写入仓库。

## 修复范围和实际证据

- 认证`GET /api/v1/account/usage`增量返回参考/原创分别就绪及安全原因；旧认证、归属合同和no-store保留。
- 新存储就绪支持明确配置的受控私有对象HEAD，核固定元数据和32字节长度；默认仍用HeadBucket。原桶级403而对象可读的权限差异已实际证实。受控probe先条件创建，随后HEAD与GET逐字节核验，运行时就绪检查不写对象。
- 复用已经只读认证通过的供应商01安全引用，已有账号池行绑定此引用、启用所需能力、并发1；变更前在持久卷保存原快照与固定操作journal，账号及审计同事务提交。没有重置Key或修改余额。
- 参考路由指向自有direct后端，输出配置704×1280，下载主机仅已核供应商原回执主机；没有重开Hypit执行器或复制其代码。
- 固定镜像、启动未知态、墙钟截止及停止后确认均经独立审查，30个纯内存门禁场景通过。发布前busy/lease/permit均0；旧服务停止后再次为0。
- 实际发布后web健康，worker稳定22秒且重启0；参考`callAvailability`可用、原因空。00:05:53通过现有原生Key的认证只读usage再次得到`reference_video.available=true`。原7条待审核均保留、占额0，处理中0/50、草稿0/10。
- 原创保持关闭，普通客户仍被明确的价格未配置门禁拒绝。内部可接单不代表供应商免费，不把3000Token验收预算当作客户报价。

针对性验证为三份TS文件14项通过，客户只读就绪5项及预算门禁7项通过；来源、测试及未覆盖项详见[主执行记录](../../tasks/reports/functional-recovery-20261026/主执行记录.md)。构建成功不替代真实生成、内容审核或用户接受。固定依赖仍有已知16项漏洞和20条lint警告，尚未宣称清零。

## 保留的回退状态

直接上批web：`949fba644cb560e20e4ecfe245b1688646c3fe902b5f19538725e7725d0e129f`；worker：`af6f12d09f87427ca0a1ad96d51f0a1c7c4e7fc0d040192d1c0a9229f4df0e93`；镜像：`sha256:99739ae8a5b48fd74cd3de5f490d4c03f32aad6364aa1ce728fc78a1a97a2b3c`。两容器停止保留，运行定义仍在上批release目录。更早`tencent`的web/worker亦保留停止，不应误选。

若需要回退，先核现有在途/unknown任务及费用，停止本次新web/worker并确认均非运行/重启状态，再按固定原ID恢复直接上批服务，核health、稳定性及无新服务迟到重启。停止或启动结果未知时不得叠加启动另一套服务。保留现有兼容schema、probe、审计及账号变更证据；需要恢复账号配置时以本轮原快照和实际新任务状态专项评审，不能删除运行记录或盲目覆盖。此次实际发布未触发回退，模拟场景不冒充生产回退演练。

发布控制器及结果：服务器`/srv/lampstage/releases/20261026-functional-recovery-01/rollout.py`、`rollout-result.json`；本地原始结果为`.codex-tmp/release-onboarding-account-20261026/recovery-rollout-status-01.result.json`。未提交Git、推送或市场上架。为复刻目的触碰受限Hypit源码：否。
