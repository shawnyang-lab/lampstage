# 客户专家Node→Python标准IO桥接器

01将此独立低风险子任务从后续A02d提前，唯一允许新增S/scripts/lampstage-customer-stdio.mjs与S/tests/test_customer_stdio.py；S=C:/Users/boss0/.codex/skills/video-replica-director。02当前A02b/A03不写这两项。其余S、E、平台只读；新报告与证据在R/.codex-tmp/customer-stdio-bridge，01接受后转交02未来整合。只做进程桥，不实现或假称十个客户MCP工具已完成。

桥接器以自身目录的lampstage_customer_mcp.py为唯一固定入口（该业务模块后续A02d新增），不接受客户端传入其他脚本/命令，不搜索个人配置或.env，不自动安装/探测全盘解释器。可从明确LAMPSTAGE_PYTHON读取解释器命令/路径；缺省Windows用python、其他系统python3，spawn shell=false/windowsHide=true。仅一次启动，错误固定且无环境/秘密/原始异常输出，不自动换解释器或重启重放。Node标准库，无第三方依赖。

Python用隔离用户site/环境查找选项，同时保留本脚本目录第一方imports可用（不能误用-I导致脚本目录消失）。建议-E -s -B，实际测试证明。子进程环境仅必要OS字段+明确LAMPSTAGE_API_KEY/LAMPSTAGE_API_BASE_URL；不把整份process.env或个人PYTHONPATH注入。解释器覆盖值不进日志/命令回显。真实凭据只来自原生表单注入，不接受聊天/工具参数值、不写盘。

stdin/stdout原字节双向流式传递，保留背压，不解析/重放JSON-RPC，不把自身日志写stdout。子进程stderr不原样透出；退出/缺解释器/缺模块等仅固定安全诊断，退出码准确，不打印源码/路径/环境。真实子服务应另保证MCP正文安全，本桥不承诺过滤任意JSON秘密。处理stdin关闭、进程退出及SIGINT/SIGTERM，明确终止仅本次所拥有child，不扫描/杀其他Python；不自动重启。

测试用已有Node/Python，临时合成MCP模块与复制的桥接器相邻，实际spawn而非只mock：tools/list样式请求及大块往返保序/不混日志；服务退出和不存在解释器/模块的固定诊断；stderr含明确synthetic标记仍不被桥接器原样写出；退出无重启；环境只传批准字段及Python可导入同目录辅助模块。可检查真实终止能力但不得启动真实平台/外网/付费模块。测试只输出计数/布尔，不回显凭据值。输出目录归本任务；不递归删除其他目录、不安装/读.env、不导入现有研究adapter或受限vendor。

实现前先确认目标不存在，保留开工不存在记录；如果已存在则报01不要覆盖。保持函数边界小，未知宿主行为在报告注明。交新文件SHA、实际命令/输出、日志、未验证限制（WorkBuddy发现/原生表单/实际客户工具尚未验证）。本卡不是客户专家候选打包。
