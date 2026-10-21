# Lampstage Desktop D2C3B 本地验收报告

2026-10-18。准确任务为[LAMP-AGENT-DESKTOP-D2C3B](../../../tasks/LAMP-AGENT-DESKTOP-D2C3B.md)。本批完成显式Host Loader模型插件、耐久请求journal、原生HTTP传输和单次请求adapter。C3C Electron与C2 PG组合尚未实施，普通桌面仍离线；D2C、D2和商家产品仍未完成。

## 实现和边界

新增`apps/desktop-harness/packages/lampstage/model-client/`十五个准确源码/测试/包文件；共享只改两个tsconfig、新包对应两个lock importer、Lampstage bundle内部dependency及product-package-policy。另修四份已明确释放README的格式。五个既有Lampstage包的optional角色欠项经窄检查发现后，先在任务规格补充准确范围，再只改policy理由，未修改默认mount或检查器。

Node原生SQLite使用STRICT表、BEGIN IMMEDIATE、同步FULL、有限锁等待与页数上限。初始化和版本核对也在同一写事务内。容量上限写入metadata，后续不同配置不能静默改变同一库的上限。唯一(session,boundary)绑定authOrigin/modelOrigin/account/digest；operationId和requestKey提交成功后才授予一次POST权。同边界重入、进程重开、POST丢响应、预发送失败或GET not_found均不能补发。容量满、坏库或版本错误固定失败，无清空、自动重试或prune。

GenerateOptions在第一次await前固定规范请求和SHA256，只接受持久会话最后真实user/tool-result边界。保留Harness已投影文本、reasoning、工具参数及当前工具schema；拒绝原始媒体、辅助请求、动态工具更新及未支持的采样控制。没有伪造run/turn、旧业务actor或另一套AgentLoop。相同持久边界再次调用只读取原操作；测试覆盖重复adapter调用，未声称已运行Electron中的第三方retry listener。

原生node:http仅访问显式可信高端口127.0.0.1 origin，发送既有Host attribution，不携带浏览器Origin/Cookie/Fetch-Metadata或跟随重定向。每次使用私有model.execute lease，发送、持久化和发布前检查，网络等待期间周期串行核对。每帧耐久提交后才输出；finish要等EOF及最终GET回执核对后发布。恢复先补齐并核对完整流，再回放；unknown/not_sent不伪造usage或释放云端预算。return/dispose先abort，等producer、iterator及socket真实结束。

插件通过真实cordis.yml、Loader/Include生命周期与LlmRuntime组合验证。测试使用源模块映射和临时resolver manifest；外部/me、模型HTTP及物理凭据provider为明确fake。构建生成真实包产物，但本批没有运行Electron模型链或C2隔离PG网关组合。固定provider/model为lampstage-fixture/fixture-stream-v1，maxRetries=0；没有选择默认模型。普通浏览器仍只申请account.read，Remote及renderer身份边界未改。

## 主线程实际验证

证据目录`.codex-tmp/commerce-agent/desktop/d2c3b/`，最终SHA清单为`acceptance-manifest.json`。

| 验证 | 实际结果 | 日志 |
| --- | --- | --- |
| 五个新测试文件，串行worker | 39通过，0失败/跳过，4.45秒，退出0 | model-client-tests-final-2.log |
| Build-Lampstage artifacts | 7通过，0失败/跳过，102.38秒 | build-final.log |
| 修正测试类型后的build:check | 2通过，0失败/跳过，108.89秒，退出0 | build-check-final.log |
| 网站npm run typecheck | 退出0，tsc --noEmit | website-typecheck-final.log |
| README limitations | 348包，all conform，退出0 | readme-limitations-final.log |
| README model experience | 348包，all conform，退出0 | readme-model-experience-final.log |
| product-use角色检查 | 274 default、33 optional、2098 source modules，退出0 | product-use-final.log |

39项包含codec11、journal11、transport8、adapter8、Loader1。早期分组和第一轮综合结果与最终结果重叠，不累加。真实SQLite验证包含双独立进程竞争、重开、绑定/内容冲突、容量/坏库/版本及提交后丢确认。adapter测试使用真实auth broker与临时journal；Loader组合证明一次POST、同边界GET恢复、新root重开、正常文本/usage/finish及卸载撤销路由。原生HTTP测试覆盖合法头、拒重定向、UTF8/帧边界、有界输出、周期lease失效、超时及实际关闭。

初次artifacts通过后的check退出1，错误均在三份新测试：不完整image fixture、可选operationId/HTTP观察字段及未核对索引。主线程改成有效合成image ref和显式guard，保留所有行为断言，无as unknown掩盖。最终五文件重跑39/39，再单独check通过；生产实现未再变，未重复artifacts。`build-final.log`保留初次check失败，不能将它当整次构建全绿。policy后续仅增加五个字面量角色声明，窄检查重跑通过，未扩大重复验证。

## 实际失败、修复和独立复核

codec四个红灯先实跑后修：错误采用historical tools、C2 unknown/not_sent合法空finishKind及usage上限。`codec-boundaries-red.log`为4失败/7通过，随后11/11通过。adapter初次8项中1项因不合法的空retryableCodes配置失败，省略该字段后仍明确maxRetries=0，最终回归通过。

独立复核找到transport producer交接P2：第二帧已经通过身份检查、尚未登记pending时发生return，会漏掉取消并永久等待。主线程独立子进程探针控制十一种微任务相位，修前相位1..4在界限内不结束，修后十一种均结束；永久transport回归保留该窗口。修复在登记前核对alive，并让pending监听内部abort，正常释放移除监听。正常HTTP完成销毁socket而不制造取消；真正失败/return仍abort并排空。最终独立局部静态复核确认闭合，无剩余可证实P1/P2。

实际父线程spawn参数是：独立盘点、codec、transport、journal/adapter测试及Loader测试均`gpt-6-sol / medium / fork_turns=none`；四README格式和末轮文档一致性审计`gpt-6-luna / low / fork_turns=none`；复核复用原实际`gpt-6-astra / high / fork_turns=none`代理。模型证据来自实际spawn参数，未采信子代理自报。主线程拥有架构、journal/adapter、共享文件、后续修正与串行数据库/全局验证。详见`review-summary.json`。

## 依赖、资源和冻结审计

新包只依赖仓库现有内部包和Node内置模块。离线pnpm链接先被NO_TTY防清理保护阻止；指定已有store后又因离线供应链元数据不足失败。没有强制模块清理、禁用供应链策略或联网安装。主线程核对绝对路径后，仅创建九个缺失内部workspace junction，第三方安装0、已有modules删除0。最终测试/构建使用固定本地pnpm并以进程配置跳过自动安装前检；不宣称干净安装通过。两份失败日志与junction目标清单保留。

`frozen-files-audit.json`确认C1七项、C2十一项、C3A七项共25项SHA全部未变。B2原59项累计只有七个先前/本批明确释放路径改变，其余52项未变；不能继续声称旧59项只改两个。四README纯格式修正和新包加入后，两项文档窄检查均通过。

`resource-audit.json`记录22个红绿探针端口全部拒绝连接，两轮最终日志记录的六个测试PID均结束，journal/adapter测试case及Loader临时目录0，postgres进程0。本批未启动PG、Electron或系统浏览器；其他用户进程未结束，两个历史保留目录未动。测试自身对绝对清理目标做限定，transport teardown失败会成为测试失败，不吞掉关闭错误。

没有真实凭据读取/输入、真实模型/供应商费用、生产迁移、Prisma generate、部署、commit/push、真实worker或Hypit访问。SQLite本体受限，rollback临时文件另占空间；Windows目录继承可信用户ACL，不以chmod宣称系统隔离。取消在POST到合法events订阅之间仅保证本地排空，不能宣称已撤销远端执行，原operation只读保留。

## 下一步

先写C3C精确规格与共享文件/唯一负责人，再成组释放实际model.execute浏览器与Electron intent、可信双origin启动传递、显式本地模型开关及新隔离PG组合fixture。需实际Electron/唯一AgentLoop的文本、工具新边界、取消窗口及同journal重启恢复验收；不能把本批Host Loader验证称为桌面后端贯通。确定性图片业务命令层另立准确规格。
