# C07-R2：费用单位Token被当凭据字段的误报

2026-10-26，01正式派原生customer_builder_token_fix。独占`workbuddy-expert/build_vrd_customer.py`、`workbuddy-expert/validation/test_vrd_customer_build.py`，必要时仅更新integration/README-vrd-customer-build.md对应说明。不得修改E/S/staging/客户manifest/旧构建器证据或生成实际客户ZIP。

## 实证与最小目标

当前已验构建器SHA `5c479f695d47d7b3dc8300bf3d55752d5d98ff372a241d7c84a9f6a7f67d54b8`。专家阶段1的53文件静态检查仅凭据扫描拒绝固定v2客户calls（SHA `7be4e3d545bf3ddf8acab8b00c527a6e28ce406c1daf043d973870c10d517cb1`）。证据`.codex-tmp/customer-expert-assembly/v1/stage1-static-validation.json`。

01已读scan_code_credential_literals：assignment正则将敏感词后面的逗号也作字段/赋值分隔，因而在billing_unit为Token后跨行接private_library字段、或unit为Token后跨行接current字段时，把值Token和后续字段名组成假凭据表达式。第57–58、170–171行附近是合法客户输出，不是密钥。先用最小合成字节实证，勿输出任何真实秘密或扫描个人配置。

仅修正“字符串值”和真实凭据字段/赋值/Header参数的词法上下文区分；不是给Token或整个文件加白名单，不改客户源码排版迎合扫描，不删扫描、不放宽JSON、路径、源/目标哈希、来源、ZIP、原子发布门禁。合法源码变量模板/拼接的既有范围保持，未知模板/短硬编码/长不透明凭据/私钥/URL查询凭据继续拒绝。

## 必要回归

先新最小红后修补，保留已有全部断言。至少覆盖合法费用单位作为Python/JS单行与跨行对象值、后继private_library/current字段、不相关普通字符串；以及真实token/password/Authorization赋值、引号key/下标/Header调用（同一行及跨行）里的短硬编码必须继续拒绝，已允许的运行时表达式与原生JSON模板不变。不能只修单种换行而漏掉同语法空白，不能粗暴禁止合法函数参数检测。测试只用清楚标记的synthetic值。

读取最终固定v2客户闭包的扫描可只给文件名/安全原因；不导入或执行客户模块。跑构建器现有42项及新增的有意义边界一次，记录权限skip和真实退出，不重复与此无关媒体链。允许构建最小合成包验证扫描+机械门禁集成，严禁实际53项候选ZIP。

新证据根`.codex-tmp/c07-token-value-fix`，报告`tasks/reports/coordination-20261025/C07-R2-token-value.md`。保留before/after、精确diff、红/绿、最终3文件或2文件SHA；静态核除本次识别范围外关键函数AST未变化。完成后停止写构建器，交01/独立复验接受；不能自己宣称来源通过或实际客户候选完成。
