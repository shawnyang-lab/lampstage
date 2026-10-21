# 创境视频复刻·本地试用 0.1.7

WorkBuddy 专家、Node MCP 工具和首次依赖检查助手。Hypit 媒体处理及 FFmpeg 剪辑在本机执行，模型任务和平台计费走 Lampstage。此包不含第三方运行时、个人密钥或项目素材。

0.1.7保留图片参考读取失败的固定安全码 `reference_image_unavailable`，仅该码与HTTP422同时返回时记为受理前 `rejected`。其它422、503、网络错误和冲突仍可能unknown。两种意图都不会因再次调用相同ID而重POST；升级不改旧unknown及原hash。旧版本丢失错误体的422不能倒推未受理或扣费0。图片输出比例不代表输入参考比例限制，不凭输出1:1裁方重投。已有视频免费preview可测当前单参考读取，不能作为图片生成preview或旧图片受理对账。

0.1.6修复视频参考用途未进入模型提示词的问题：有角色或标签时，按实际数组顺序编译 `<Picture N>` 起态、未来状态、身份、商品及场景用途，并明确 `<Video 1>` 的动作证据范围。免费preview提供有效出站body、prompt摘要和用途表；create使用同一编译规则，意图hash对应真实出站body。它仍是软约束，不是硬首尾锁。输入原prompt保留不截断，旧unknown不重投。成功案例复测与新品新增动作重建分别验收，不能以保原商品成功替代换商品成功。

沿用0.1.5的Node22固定地址HTTPS下载修复、公网/TLS/远端地址核验，以及0.1.4的失败停止和有界恢复规则。动作引导包含48kHz双声道AAC合成静音，manifest明确标记；它只是模型参考，不是原音，也不替代最终成片音轨。

这是开发试用包。单次视频 `/api/v1/video-calls` 必须由平台发布新版 web/worker 才可用。服务端已具免扣资格的试用账户报价和实扣为0，不需要正积分报价；标准账户仍按配置报价和授权上限执行。供应商实际费用另记，未知费用不写0。未上线时工具明确不可用，不能退回旧整片接口冒充。离线测试不代表 WorkBuddy 实测或收费链路已通过；实际结果见随发行包交付的验收报告。

## 其他 Windows 电脑首次安装

1. 安装并登录 WorkBuddy。把发行 ZIP 和 SHA256 取到本机，校验哈希后解压。不要在含私人素材的目录重新打包专家。
2. 安装 Node.js 22.15 或更新版本、FFmpeg（含 ffprobe），把其 bin 加入 PATH，重新打开终端。运行 `首次安装.cmd --check`；只检查，不下载、不收费。缺 Hypit 时运行 `首次安装.cmd --install-hypit`，把官方固定版本安装到当前用户独立运行目录；不需管理员权限。若网络/许可证不满足，保留诊断并人工处理。不要从另一台电脑复制 node_modules。
3. 在 WorkBuddy 新任务中使用自带 `expert-manager`，要求“从这个已解压目录安装现成专家，仅校验、注册并加载，不重新开发、不生成素材”，附本包目录和发行 SHA。由宿主官方流程放到 `my-experts/plugins/lampstage-local-video-trial`，运行自带 validate/register。不要改旧 `lampstage-creative-expert` 或应用安装缓存。
4. 在“我的专家”找到“本地视频复刻专家”，查看版本0.1.7，召唤/立即测试。依赖出现 `Lampstage 本地视频试用` 后，在其原生密码表单填自己的个人 API key。不要把密钥发送到聊天，不使用分享者密钥。表单没出现时先检查宿主版本与连接器声明，不能转用聊天或普通JSON填写。
5. 在新专家会话要求：“只做免费就绪检查，列出 trial 工具、检查运行依赖，再认证只读查询账户用量，不生成。”确认真实工具返回，不以卡片或 ZIP 内文件存在为验收。
6. 指定一个全新绝对项目路径和用户自己的素材。先本地探测/抽帧、做计划和状态图审阅，再在明确额度内提交一个4秒短片；审首尾及全部动作通过后再测两段并行，最后本机剪辑合成、原音与全片验收。

已安装并验证后，可通过专家卡片的“分享”走原生分享。接收方仍要完成2、4、5步；分享不包含依赖安装、许可证或账号额度。此版本未承诺免配置一键安装。

## 功能边界

本版 Hypit 仅调用官方媒体/plan/status CLI；模型编排由本专家 MCP 调 Lampstage，不是把 Hypit 服务端 Worker 拷进专家。图片接口当前输出比例1:1，这不声明输入参考必须正方形；供应商参考图不等于硬首尾锁定。付费请求本地持久意图，视频可按 request_id 查询原任务；图片旧接口回包未知必须人工核对，不能自动重发。

视频状态工具保留原 `status`，另返回 `trial_poll_action` 与 `trial_terminal`。失败或取消立即停止；`attention`/`unknown` 至多对账原任务一次；`queued`、`preparing`、`generating`、`assembling` 等活动态按技能中的45分钟/45次上限查询。查询上限或未知状态报告未决，不自动重建任务。没有视频任务ID的未知 POST 只按原 request_id 做最多3次只读恢复查询。

恢复查询明确404 JSON `not_found` 返回 `recovery_not_found`、`status:unknown`、`acceptance:unresolved`，只表示本次查询未找到；HTML404仍为 `api_unavailable`。提交收到白名单中的受理前4xx拒绝时保存 `rejected`，这不是视频任务的失败终态。503、超时或未知回包继续保留 `unknown` 与可核实的安全码。未知和拒绝记录都不会通过重复调用自动重POST。没有通用close/abandon或强制释放未知任务工具；先核对原供应商回执，明确终态后由正常状态机释放许可。

所有本地结果和日志在项目内。安装目录中严禁存入 .env、token、license私文件、日志、原片、参考人像或生成物。见 [制作技能](skills/local-video-production/SKILL.md)、[记录模板](skills/local-video-production/references/records.md)与[第三方说明](THIRD_PARTY_NOTICES.md)。
