[实施卡：D08-01最小修补]
# 静态URL资源进入正式构建图

01已全文读D08报告并接受P2。原生formal_build_scope唯一修改apps/web/scripts/check-video-execution-mode.mjs和scripts/tests/formal-stage.test.mjs；新增报告COORD-formal-resource-fix.md及.codex-tmp/formal-resource-fix证据。旧报告/快照不覆写，不改policy/业务/schema/默认Docker。

固定D08真实见证：静态import未批准svg被拒绝；new URL('./not-listed.svg', import.meta.url)却无资源边，stage仍ready且漏复制文件。补AST识别与资源边，复用既有越界/禁止项/allowlist/缺失检查，不自动加文件。静态字符串和无插值模板可明确解析；本地动态表达式以结构化诊断拒绝，或给可验证显式声明协议，不能静默忽略。其他URL base或明确远程/data URL不误作本地资源，不因为变量叫URL就改变所有无关new表达式。

独立新合成树验证：同表达式存在未批准→拒绝、批准→复制且manifest有边、缺失→拒绝、根外→拒绝；动态相对资源表达式不能无边ready。保留原import/public/CSS/type边用例，有限定向回归即可。用D08真实见证条件而非只测试收集函数返回值；源必须是固定旧baseline+你两文件的新字节，不能读取03正在移动业务进行最终stage。

读取D08报告/evidence允许；只用已有Node/TS依赖，不安装、联网、生成、Docker/WSL/Next/DB/worker/真实.env/WorkBuddy。不必再创建完整299文件overlay/typecheck，因为修改为mjs图解析和测试；交新哈希/增量/实际结果，01复核后必要时重放见证。不得借此拓展无边界动态fs审计。
