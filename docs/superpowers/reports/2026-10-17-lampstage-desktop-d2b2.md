# D2B2 本地桌面身份贯通验收

2026-10-17。**本批本地验收通过：真实Electron、系统Chrome、临时loopback、Host私有身份、Windows DPAPI与隔离PostgreSQL已贯通。** 账号是明确标注的模拟商家；没有正式网站session适配、真实模型或商家安装器。D2与整体产品仍未完成。

准确范围见`tasks/LAMP-AGENT-DESKTOP-D2B2.md`，上一阶段见D2B1报告。全部运行证据位于`.codex-tmp/commerce-agent/desktop/d2b2/`。任务按仓库流程标为待验收，主线程负责本次本地技术验收。

## 交付内容

- 网站新增独立注入式`desktop-auth-http`：可信浏览器身份、同源Origin/CSRF/cookie/subject绑定、一次性授权intent、原生exchange/refresh/revoke/me、有限请求与响应。仅本地fixture显式绑定127.0.0.1，两个合成账号由服务端映射。
- 桌面新增`packages/lampstage/desktop-auth`：S256 verifier/state、临时端口回调、固定origin原生HTTP、持久pending/ready/refreshing/reauth/signed-out状态、单飞刷新、跨进程CAS、账号epoch、取消及登出墓碑。Host私有grant通过既有Windows DPAPI provider保存。
- Electron仅接收Host私有且独立校验的浏览器意图；renderer仅有五个安全操作及状态，不接收token/code/verifier或任意URL。登录卡明确标注“本地账号验证 / 模拟商家”。
- 共享接线包含bundle、Host/Electron、启动参数、manifest/锁和host/client配置。Typert aggregate显式引用两端face，生成安全Remote契约。未改B1身份service/仓库/schema/迁移，也未生成Prisma客户端。

Harness仍为唯一AgentLoop。原离线作品是本机演示数据；这次身份接线没有接通云端作品读取、业务工具权限或付费任务。

## 实际桌面与浏览器验证

最终服务运行于新建隔离PG，两个合成User为`fixture-merchant-a/b`。所有浏览器操作在Electron实际`openExternal`打开的系统Chrome标签页完成，没有替换浏览器打开函数或伪造callback。

1. 桌面点击连接，系统浏览器选择模拟商家A并允许授权，实际loopback返回“授权已处理”。原生exchange和me均200，Host保存经验证的A身份。
2. 正常退出Electron后，保留同一fixture与专用home，使用最终构建重开。实际发生一次refresh 200和me 200，页面显示A已验证，未重新打开授权浏览器。截图/状态为`account-a-restored.{png,json}`。
3. 点击退出，页面显示未连接；远端revoke 204。再次连接时页面正常显示等待浏览器确认及取消按钮。
4. 新系统浏览器页选择模拟商家B并允许，原生exchange/me成功，桌面显示B已验证。截图/状态为`account-b-connected.{png,json}`。随后再次退出，状态回到未连接，revoke 204。
5. 全程保留旧D1会话的1件离线作品，工具卡与作品仍为同一jobId；没有发送新的生成请求。

`browser-http-audit.json`记录最终两次authorize、两次confirm、两次exchange、三次me、一次refresh及两次revoke；授权表单Origin均为同源，原生请求无Origin/Fetch-Site。它只包含固定枚举与状态码，不含URL查询、Cookie、请求体、Authorization或令牌。另有4个非协议路径请求被400拒绝，不据此声称全部浏览器网络请求都成功。

专用home存在DPAPI保护文件，未出现明文`.credentials.yaml`；只查看文件是否存在，没有读取真实凭据。独立DPAPI测试还运行了三个实际Windows进程，分别合成grant写入、重启恢复/me并登出、再次启动确认没有旧grant。该独立测试的HTTP端口是测试替身；上面的桌面验收使用真实HTTP与隔离PG，两类证据分别报告。

## 自动验证与统计口径

| 验证 | 实际结果 | 证据 |
|---|---|---|
| 最终受影响桌面构建 | artifacts 7通过，0失败，0跳过，69.64秒；check 2通过，0失败，0跳过，22.60秒；退出0 | `product-build-seventh.log` |
| 最终网站类型检查 | `npm run typecheck`退出0 | `website-typecheck-browser-final.log` |
| 最终浏览器策略/HTTP回归 | 6通过，0失败，0跳过，584.6963ms | `browser-policy-http-final.log` |
| PG/真实HTTP/Host transport/loopback组合 | Node统计13通过，0失败，0跳过，13546.5734ms | `http-pg-final.log` |
| Host与相关回归的8个非登录UI文件 | 62通过，0失败；同次另一个UI文件有下述失败 | `host-ui-tests-initial.log` |
| 最终受影响UI/Gateway/注册生命周期 | 3文件7通过，0失败，1.88秒 | `login-api-replacement-final.log` |

PG组合的13项包含6个HTTP用例、6个PG子场景及其父项，不能把父项当额外独立场景；最终HTTP6项与之重叠。Host等62项包括broker22、transport7、loopback3、DPAPI1、Electron意图3、HostProcess21、workbench注册1、作品4。最终UI组为登录5、注册1、Gateway1；注册与前组重叠。**不把这些数字相加成独立测试总数，也不宣称一次综合运行全部通过。**

PG场景实际验证错误CSRF/Origin/subject/state拒绝、摘要持久化、A恢复/me、refresh generation轮换与旧access失效、登出撤销、B独立家族。浏览器策略修正后重跑了受影响HTTP测试，并由上述真实Electron/PG流程验证；未重复无变化的B1广泛PG测试。

## 发现与修复

- Node内置fetch自动带Sec-Fetch-Mode，与只允许原生客户端的端点约束冲突。最初HTTP3项有2项失败；改为内置node:http原生transport，保留服务器拒绝浏览器请求的边界，实际HTTP与PG随后通过。
- 首轮构建发现host空值收窄、Typert未发现aggregate传递引用及导出文件声明问题；修正新包host/client配置和显式文件导出后构建通过。末轮构建对应最终UI源码。
- 独立审查发现dispose未覆盖在途登出、打开浏览器迟迟不完成、刷新写入ready后才发生登出的返回窗口。主线程修复任务跟踪、取消收敛及提交后epoch检查；对应broker回归通过。流式响应pending read取消也补了实际回归。
- 首次真实Electron卡片报错：`remote.lampstageAuth`是独立Cordis服务。改为挂载namespace后由内层插件声明依赖，并在拥有者Context捕获namespace；真实Gateway/registry消费者测试通过。
- 系统Chrome真实表单提交时，原no-referrer策略产生Origin:null，严格检查按预期拒绝。保留脱敏红灯`browser-origin-red.json`，将表单HTML策略改为same-origin；确认303/API仍no-referrer，Origin:null仍拒绝。CSP只增加本次已验证的精确loopback origin，避免跨端口回调被表单策略阻断；未使用通配符或关闭CSP。
- 最初综合9文件为65通过1失败，失败来自新增UI测试在mount之后启用fake timer。修正计时器安装时机，保留“旧读取不能覆盖登出”的原断言，4项通过。其后真实UI发现另一个产品缺陷：API代理替换时旧操作被sequence丢弃，但busy未复位，卡片卡在处理中。新增回归先实际失败（4通过1失败），再固定父层API实例，并在新生命周期重置busy；最终登录5项及两个相关文件全部通过。截图`ui-busy-red.png`与红绿日志保留。

末轮独立只读复核未发现剩余可确定P1/P2。普通独立实现/测试任务实际spawn使用`gpt-6-sol / medium / fork_turns=none`；安全复核与真实UI诊断使用`gpt-6-astra / high / fork_turns=none`，以主线程的实际spawn记录为据。子代理没有运行数据库、全局构建或最终浏览器验收。

## 依赖、清理与后续

新增的是仓库内部包与已有内部测试依赖，没有增加外部第三方组件。使用既有D1B pnpm store离线链接且忽略安装脚本；最终输出downloaded 0/added 0。一次离线链接对既有SheetJS tarball元数据进行了HEAD重试后使用缓存；不把这次安装描述成完全无网络尝试。未运行Lefthook或修改Git配置。

最后正常退出桌面及fixture，相关进程退出0。审计19个已记录启动器/Electron/Host/fixture PID均不在运行，24个已记录端口全部拒绝连接，当前/非预期临时PG目录0、postgres进程0。证据为`runtime-cleanup-final.json`、`ports-cleanup-final.json`与`live-runtime-metadata.json`。历史停止目录`lamp-agent-pg-adG8r9`原样保留；不宣称全局历史临时文件为零。专用home保留原演示数据，本批身份记录已成为受DPAPI保护的无token登出墓碑。

源文件与证据SHA清单见`acceptance-manifest.json`。本机操作方法见`apps/desktop-harness/LAMPSTAGE-DESKTOP.md`。

没有真实账号/Key、真实付费、生产迁移、部署、commit/push、真实任务worker或Hypit受限源码访问。仍保留上游开发版Electron CSP警告。后续先明确D2C单次流式模型网关的协议、请求授权/计量与共享文件，再做明确fake模型本地贯通；图片命令层另立规格，不能伪造旧model turn/session actor或启动第二个AgentLoop。无新增用户操作要求。
