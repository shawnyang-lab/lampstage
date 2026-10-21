[待验收]
# H3失败回执与WorkBuddy等待状态修复

用户反馈：MiniMaxH3ReferenceToVideo节点265读取soundtrack时KeyError waveform，上游已报工作流运行失败，WorkBuddy仍等待。沿用已授权试用链路的开发、统筹和必要发布范围；本次仅核对原请求并修复失败识别/安全诊断传递/有界轮询，不以报错或attention作为重投授权。

原任务：SEGA-VID-1018-a1，平台vc_08eba8b44e7e005a9671b257203582f35d05a6c52b4bdeaed44498c486c39908，RunningHub task 2111833449026506753。认证只读确认attention、平台charged0/refunded0、供应商费用unknown。用户粘贴的错误尚需和原回执绑定核验，不能据此直接退款/关闭。

工作边界：只读原任务DB/官方CLI状态和原媒体属性，程序内部用现有凭据引用，不读取、打印或复制凭据值。禁止受限Hypit实现、旧WorkBuddy被拒项目、schema/migrate、commit/push、付费重试；新媒体不生成。先RED复现、最小修改、typecheck/视频测试，再冻结必要发布。记录在.codex-tmp/workbuddy-h3-failure-20261018/，最终最多待验收。

## 执行记录

已启动systematic-debugging调查。客户端200状态会原样交给专家，但Agent/Skill缺明确failed/attention/unknown停止判据；runner仅被动查本地账本，摘要working会掩盖operation明确失败，具体诊断又被固定文案替换。真实任务本地账本仍需只读核验，不先宣称全部根因已定位。用于复刻目的触碰受限Hypit实现：否；调查子代理一次宽检索意外返回受限目录两行匹配后停止，未继续读取或据其实现修改，详见status-trace.md。

最终：现场确认CLI正常exit1但明确失败JSON被父层丢弃，修复严格status解析并通过真子进程RED/GREEN；免费音轨全解码/缺轨拒绝、motion合成静音明确标记、专家限次停止规则完成。完整video:test exit0、typecheck0、客户端33/33、打包9/9。3文件热修于2026-10-18 23:55:44配对发布，镜像0c004dde…；专家0.1.3 ZIP与原生tool_contract_version实测一致。

WorkBuddy仅对原ID免费reconcile一次，23:58:39原任务failed/revision61/terminal_failuretrue，permitreleased、无lease、Workerready。实际工具返回stop_terminal/trial_terminaltrue，专家停止等待；无新生成/重POST，平台扣退款均0，供应商unknown。细节及限制见`.codex-tmp/workbuddy-h3-failure-20261018/问题定位与修复记录.md`。新静音参考的真实视频生成未重测，不把本次状态闭环当视频制作通过。用于复刻目的触碰受限Hypit实现：否，意外检索两行记录保留；无schema/migrate/commit/push/密钥读取。
