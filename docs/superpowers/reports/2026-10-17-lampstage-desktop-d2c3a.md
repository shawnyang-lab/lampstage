# Lampstage Desktop D2C3A 本地验收报告

2026-10-17。准确任务为 [LAMP-AGENT-DESKTOP-D2C3](../../../tasks/LAMP-AGENT-DESKTOP-D2C3.md)。本批完成 Host 私有的一次操作身份能力，主线程受影响测试、artifacts/check 与网站 typecheck 均通过。C3B 请求 journal/模型 adapter、C3C Electron 模型贯通尚未实施，D2C、D2及商家产品仍未完成。

## 实现与授权范围

仅修改 desktop-auth 的 `src/broker.ts`、`src/index.ts`，新增同包 `src/identity.ts`、`tests/identity.spec.ts`、`README.md`。主线程拥有实现与最终验收，独立测试代理只写新测试文件。浏览器继续申请 account.read；没有把已有身份冒充 model.execute 授权。

Host 新增 withIdentity/streamWithIdentity。每次获取先经过现有单飞 /me 或 refresh，再绑定当前持久 origin、account、family、epoch、access有效期与所需scope。lease 没有token数据属性；authorization在核对持久记录后，仅向可信Host传输返回Bearer。业务发送和输出前须检查，其他进程改写身份在下一次检查发现，不宣称跨进程立即撤销。

登出、dispose和到期立即取消本Host操作；refresh及身份换代使已绑定lease失效，等待获取的操作可绑定同次refresh的新记录。Promise返回、流值解析后和实际输出前检查取消。每次操作拥有自己的controller、timer和done；最多16个同时存在，结束后释放容量。consumer return先abort，首次next前return也释放所有权；底层finally再次yield或没有return时，继续等到真实结束再完成dispose。不响应signal的可信业务会延迟排空，当前没有模型网络消费者或远端取消保证。

重建后的两份RPC方法表仍只有getState/start/cancel/signOut/verify。客户端生成物没有getAccess、withIdentity、streamWithIdentity、IdentityLease或凭据字段；Host自己的类型元数据保留Host方法签名，未进入Remote调用表。详见 remote-boundary-audit.json。

## 实际验证

证据目录为 `.codex-tmp/commerce-agent/desktop/d2c3a/`，最终清单为 acceptance-manifest.json。

| 验证 | 最终实际结果 | 日志 |
| --- | --- | --- |
| identity、broker、service.client 三文件 | 45通过，0失败，0跳过；3文件通过；1.47秒；退出0 | auth-tests-final-2.log |
| Build-Lampstage artifacts | 7通过，0失败，0跳过；74.11秒 | build-final.log |
| 随后的 build:check | 2通过，0失败，0跳过；30.67秒；整体退出0 | build-final.log |
| apps/web npm run typecheck | 退出0，tsc --noEmit | website-typecheck-final.log |
| 生成RPC表和客户端私有签名检查 | 两表均为原5方法；客户端检查通过 | remote-boundary-audit.json |
| 冻结文件SHA | C1清单7项、C2清单11项均未变；B2清单59项中仅明确释放的broker/index有变，其余57项未变 | frozen-model-audit.json、frozen-b2-audit.json |

45项由新identity的22项、原broker的22项和原service.client的1项组成。较早44项以及子代理定向运行与最终结果重叠，不叠加。原transport/loopback/DPAPI实现没有改动，未重复其已验收广泛测试，也没有重跑未变化的C1/C2数据库验证。

独立审查实际原spawn为 gpt-6-astra/high/fork_turns=none，本轮复用该代理，只读复核。主线程据反馈修复未启动iterator泄漏、pending next时return未先取消、finally yield导致假排空、await lease后的入口取消窗口，以及Promise流值隐式await导致迟到输出。前三项生命周期回归先实际16通过/3失败，Promise输出回归先实际1失败/21跳过；原断言保留，修复后主线程最终45项全通过。入口两种模式另有微任务回归。最后局部静态复核无剩余可证实P1/P2，审查者未运行全局或数据库检查。

首次artifacts 7项通过，但check因新测试可选return结果的TS2532失败；仅修复新测试的可选链，保留done=true断言。此后源码又因Promise输出修复发生变化，完整重建并check，最终结果见上表。首次失败日志保留为build-initial.log。

README的limitations和Model Experience检查也实际运行。新desktop-auth README的结构问题已修正，最终无该文件错误；两项全仓README检查仍因冻结的bundle/lampstage-desktop、client-workbench、offline-demo，以及Model Experience额外的credentials-windows README未达既有格式而退出1。日志为readme-limitations.log和readme-model-experience-final.log。未擅自扩大本批文件授权，不宣称全仓文档检查通过；这不影响上述代码构建及测试结果。

## 委派与后续

两项只读盘点及新测试代理实际spawn均为 gpt-6-sol/medium/fork_turns=none；架构、身份绑定和生命周期修复由主线程决定并实现。审查代理的实际原spawn为 gpt-6-astra/high/fork_turns=none。review-summary.json记录范围和闭环结论，模型与推理级别依据真实spawn参数。

下一批先发布C3B精确文件、SQLite事务/容量及耐久请求绑定规格，再实施Host journal/传输/adapter。相同持久消息边界只能只读恢复旧operation；POST结果不确定或GET not_found不能自动补发。C3C再成组释放model.execute浏览器授权、Electron可信origin、组合fake fixture与真实AgentLoop贯通。另在后续准确文件清单中处理现有README格式欠项。

本批没有新增依赖、修改持久grant格式、schema/迁移/generate、启动PG/Electron/系统浏览器、读取真实凭据、真实付费、生产部署、commit/push或真实worker。为复刻目的触碰Hypit受限源码：否。两个历史保留目录未改动或重试删除。默认模型仍离线，无新增用户操作要求。
