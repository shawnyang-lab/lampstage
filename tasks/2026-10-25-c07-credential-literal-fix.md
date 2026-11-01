[实施卡：01发送后04接续；保持原C07报告/快照]
# C07-R：凭据扫描误拒运行时表达式和说明文字

01全文读C07报告与474行构建器，实际执行`.codex-tmp/c07-coordinator-review/check_credential_literals.py`。`headers.set("Authorization", `后接JS模板Bearer ${key}被suspected_credentials拒绝；普通说明“The key is sent only as a Bearer credential.”也拒绝。当前E/scripts/lampstage-http.mjs只读扫描同样拒绝；没有执行连接器或读取真实Key。`.mcp`原生结构中的说明文字也可能触发同类误判，不能靠改正常文案/运行时表达式掩盖工具问题。

04只可修workbuddy-expert/build_vrd_customer.py和validation/test_vrd_customer_build.py，以及README中识别范围说明必要部分；不改E源码/凭据声明、旧发布、平台/Skill。保存新基线与最小diff，报告C07-R-credential-literals.md。原C07结果和错误见证保留。

将“真实凭据字面值”检查与一般源码/说明文字区分。JSON凭据字段和env仍严格允许既有LAMPSTAGE_API_KEY占位，不因代码变量可合法出现就放行JSON中的未知占位/硬编码值。可明确识别的代码变量拼接/模板表达式以及自然说明应通过；确切硬编码Authorization、URL查询秘密、私钥/已知token形态继续固定错误且不回显。不要用全文件跳过、任意Bearer都放行或替换/删除源码换取绿色。工具不能保证识别所有秘密的原限制保留。

新增纯合成端到端合法原生tokenSchema（含正常Bearer描述）+stdlib/node入口含运行时Header表达式正例，保持明文字面凭据负例。只读原E本地上传源可作兼容扫描证据，不将其打包成实际客户候选、不执行。运行受影响扫描/构建相关有限测试与必要37项工具套件，不重跑全平台tsc（C07的跨批tsc错误已由03处理中）。本批来源审批或分发资格不改变。交最终文件SHA后由01/05固定复验。
