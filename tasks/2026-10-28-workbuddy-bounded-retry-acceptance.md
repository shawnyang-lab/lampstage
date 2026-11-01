[待验收：上线与宿主验收已执行，待用户/Hermes 验收]
# WorkBuddy 工单：有限重试上线与宿主验收

用户将本工单复制交给 WorkBuddy 后执行。目标是让已授权的视频需求在可确认的临时失败后由平台自动接续，WD 始终只提交一次。RH 视频、OpenLux 图片，不能互相替代。此轮发布与无付费验收，不新建真实供应商生成任务，不碰历史原任务。

## 1. 先核对产物和当前生产

工作根：`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`。先读 `AGENTS.md`、`tasks/2026-10-28-video-bounded-retry.md`、`docs/deployment/2026-10-28-video-bounded-retry-stage.md`。不要将整个脏工作区构建上线。

后端候选已在腾讯香港服务器准备：

- 目录 `/srv/lampstage/releases/20261028-video-bounded-retry-01/`
- 镜像 `lampstage-formal-release:video-bounded-retry-20261028-01`
- `stage-verification.json` 是最后构建镜像 ID 和 delta manifest 校验的权威收据；须核对文件哈希、镜像 ID 与当前文档相同。
- 当前仍应是 `20261028-video-recovery-01` web/worker，基线镜像 ID `sha256:67e7d782e507c5eb5348258c3fa694f902df2c0dd4c8afde28b90c3a07eb5d32`。

专家包是**私有开发验收包**，不能上架或发客户：

`workbuddy-expert/integration/stage-bounded-retry-20261028/builds/lampstage-creative-expert-0.12.1-vrd-dev.1-b05465b38661c056/lampstage-creative-expert-0.12.1-vrd-dev.1.zip`

ZIP SHA-256：`595fb8a7ad8b32d77dae66ca50874eccc9f53e70aa9fa1bc768673cee144463a`。同目录 build-report/manifest 标记 `mechanically_verified`、`distribution_authorized=false`、`non_distributable=true`；私有验收不修改这些标记。忽略同父目录内较早、已被此构建替代的输出。

## 2. 发布候选（不创建视频）

只用 ubuntu SSH 与已有部署通道，不使用 root SSH、Vercel，不输出环境或密钥。需要凭据时用现有原生安全配置字段，不要求用户在聊天发 Key。

先读取并审阅服务器的 `promote.py`（与仓库 `.codex-tmp/bounded-retry-20261028/promote.py` 哈希一致）。然后运行：

已核对本地/服务器脚本 SHA-256：`8616ea614282a3232fa6c9d8e9026f6f63adc07a5e74d901bafc2dda9a44b4b6`。该脚本仅做过语法及人工审阅，尚未执行生产切换；正式运行后仍须完成下列健康/宿主验收。

```powershell
ssh -i C:/Users/boss0/.ssh/lampstage_deploy_ed25519 -o BatchMode=yes ubuntu@43.161.199.158 "sudo python3 /srv/lampstage/releases/20261028-video-bounded-retry-01/promote.py"
```

脚本会核对镜像、manifest、旧容器、队列空闲和无未知名额，保存备份与校验收据，生成新 compose 并启用 web/worker 的 `VIDEO_DIRECT_BOUNDED_RETRY_ENABLED=true`。保留原任务自动恢复开关；不改 schema、不读出/更换密钥、不启动真实测试生成。若空闲门禁不满足，停止切换并报告具体数量；不能通过取消/删除客户任务绕过。

脚本已包含失败回退：尚无新策略记录时恢复原容器；已有新策略记录时保留新代码、关闭新生成并转核查，避免旧程序误解新合同。不要自行将含新策略数据的生产回滚到旧代码。

## 3. 上线后的只读检查

健康接口 200，数据库 ready；web/worker 镜像与 stage 收据一致，RestartCount=0。只读验证参考/原创模式均经过认证检查，worker 心跳新鲜。公开 capabilities 应出现 `bounded_retry@1`、最多 3 次、退避 30/120 秒；原有图片竖屏能力保持。不能以公共健康响应代替认证核验。

核对历史任务：`req-20261028-val02` 保持 failed/rev5，不重投；已恢复 `vc_15b38ae0bd8f875aedf1a7fe34ae9730e1d97eeea7a2eb161207b3fbcc7e2ea2` 保持 completed/rev167，原任务号与产物 SHA 不变，旧下载可用。不要再查询/提交旧 task 来制造新的验收记录。

## 4. 专家宿主私有验收（不真实生成）

按宿主支持的方式加载上面的私有包并重新读取专家/工具合同；先验证 `tools/list` 中 `vrd_prepare_platform_video` 有可选 `delivery_policy`，唯一值为 `bounded_retry@1`。若宿主仍缓存旧 schema，用宿主支持的刷新/重载流程；不能假装新字段已生效。

运行离线验证：

```powershell
python -B -m unittest discover -s workbuddy-expert/validation -p "test_*.py"
```

在模拟 transport 中验两种 plan_origin：不传策略时 preview/create 完全不带策略；选择时两者都带策略。同 request_id 改策略必须冲突，不发送 create。原创仅改策略时内容 frozen digest 不变，完整输入 digest/请求 SHA 改变。

显式尝试预算为 2 时，选择策略必须在 POST 前被拒；预算为 3 时，一次预留三单位视频尝试和一次平台费用，只发送一个 create。旧账本无单位字段时按一次回放；未知提交保持预算占用，恢复仅 GET 同 request_id/video_call_id。报告中区分**授权预留三次**与**实际观察到的供应商尝试**，不能把预留数写成已生成数。

服务端重试已经在隔离 PostgreSQL 中用模拟供应商验证，不通过制造真实失败来再验。WD 禁止额外 POST、换 request_id 补投、跨供应商代替视频、修改旧预算。

## 5. 报告与下一轮素材准备

写一份报告：候选镜像/manifest/脚本哈希、备份收据、上线状态、两模式认证只读结果、宿主实际工具 schema 指纹、离线测试原始统计、历史任务未变证据。更新 `docs/deployment/OPERATIONS_CONTEXT.md` 和 `AGENTS.md` 的当前发布指针，保留历史记录。

新复刻实测可提前准备新项目、新 request_id 和素材/preview，**停在真实提交前**。必须给用户参考视频绝对路径；明确把环境改为与参考明显不同的场景（保留激光笔与绿色光点），并列出将保留/将改变的内容，不能再把几乎相同的片子当变化验收。不能为了听音能力缺失偷偷删音轨或把抽帧伪写成实际播放；能力与合同不匹配时如实报告。

WD 等待状态采用有间隔的只读查询；平台持久调度负责后台接续。一次对话的轮询次数可以有界，结束对话不应取消服务器任务；不能因排队超过某分钟数就推断失败或要求用户在模型之间选择。只在完成、明确失败、状态冲突或需要用户提供素材/预算时报告变化。

本工单不授权新增付费生成。既有 `AGENTS.md` 第5节规定“**不产生真实费用的外部调用，除非 SPEC 或用户明确批注授权**”；本轮先交付发布与验收证据，新的真实生成须使用对应的独立预算授权。不得将 internal_test 客户扣款为0当上游免费。

## 执行记录（WorkBuddy，2026-10-28 18:15 CST）

**做了什么**
- 核对产物哈希：`promote.py`（本地=服务器=`8616ea61…`）、delta manifest（本地=服务器=`dded8c64…`）、候选镜像 ID（`sha256:fe65ac1c…`）、基线镜像 ID（`sha256:67e7d782…`）、专家 ZIP（`595fb8a7…`）全部与工单/`stage-verification.json` 一致；执行前通读 `promote.py`。
- 只读预检队列：`active_jobs=0`、`permits_active_unknown=0`、`opted=0`（`jobs_total=53`）。
- 按工单命令执行 `promote.py`：切换完成 `2026-10-28T09:50:38Z`，`release.json` = `deployed-awaiting-workbuddy-acceptance`；备份 `pre-bounded-retry.dump` 589909 字节，SHA `0d7df186…`。
- 上线后核验：web/worker 镜像与收据一致、`RestartCount=0`、健康 200 且 database ready（18:07 二次复核仍 0 重启）；两模式 direct worker 心跳 15s。认证只读预览（生产容器内调用 `previewVideoCall`）：两模式 `available=true/reasons=[]`，选择策略时回显 `bounded_retry@1` + 3 次 + [30,120]，原创 `frozen_input_digest` 不变；无 Key 探针返回 401 且不带 `WWW-Authenticate`；公开 capabilities 含策略，`image.generate.native_portrait` 保留。
- 历史任务：`req-20261028-val02` 仍 failed/rev5；`vc_15b38ae0…` 仍 completed/rev167、`outputSha256=159ea8c6…`、产物 2956235 字节可读。
- 专家包：装到宿主专家目录（`0.12.1-vrd-dev.1`，54 文件，备份旧版于 `~/.workbuddy/expert-backups/…-180729`）；从安装路径的 stdio 入口实测 `tools/list` 14 工具，`vrd_prepare_platform_video` 的 `delivery_policy` 可选、唯一值 `bounded_retry@1`，schema 指纹 `332e18c0…`；清掉宿主陈旧工具缓存条目（已备份 `mcp-tool-list.json.bak-pre-bounded-retry-20261028`）。
- 离线：`unittest discover workbuddy-expert/validation` → 109 项 OK / 1 skip；策略与预算专项 13 项 OK；另加模拟 transport 脚本验证两模式预览转发、预算 2 拒于 POST 之前、预算 3 一次预留三单位+一次费用且只发 1 个 create、旧账本 1 单位、未知仍占用。

**改了哪些文件**
- `docs/deployment/2026-10-28-video-bounded-retry-acceptance.md`（新增，验收报告）
- `docs/deployment/OPERATIONS_CONTEXT.md`（当前发布指针、重启命令、回退注意）
- `AGENTS.md`（顶部当前生产指针；把 16:11 恢复发布标为历史）
- `tasks/2026-10-28-workbuddy-bounded-retry-acceptance.md`（状态 + 本节）、`tasks/2026-10-28-video-bounded-retry.md`（状态）
- 本机宿主：专家包文件（备份见上）、`~/.workbuddy/mcp-tool-list.json`（删一条陈旧缓存）

**验证结果**：见上；原始输出在 `.codex-tmp/bounded-retry-20261028/postdeploy/`（`postdeploy-check.json`、`tools_list_installed.json`、`simulated_transport.json`）。

**未做与限制**
- 未产生任何付费生成：0 次 `POST /video-calls`、0 次上游调用；报告中的「三单位」是本地授权预留，不是供应商尝试。
- 未构造「已审核 `production-plan@2` + 全部 review/binding」fixture，故 `prepare→create` 的「同 request_id 改策略即冲突」只有代码路径证据（策略变更使 body 不等，比较位于任何 transport 调用之前）。
- 宿主**本会话**已加载的工具快照仍为旧 schema；删除缓存条目只保证下次启动/重连重读，未宣称界面已生效。
- 未改动 `distribution_authorized=false` / `non_distributable=true`，未分发专家包；未改 schema、未读取或输出任何密钥值。
- 未做真实复刻：等用户给出参考视频绝对路径，且需明显改变产品/环境/人物之一。

**需要用户拍板**
1. 下一轮复刻的参考视频绝对路径（以及要保留/要改变的产品、环境、人物）。
2. 是否重启（或重连 `lampstage-customer-video`）让宿主加载新工具 schema。
3. 是否保留本机安装的 `0.12.1-vrd-dev.1` 私有包，或回到备份的上一版。

## Codex 后续补充（保留以上上线时记录）

- 已确定继续留用新版私有包，下一步重启/重连宿主后新开该专家对话，核当前会话 schema；不重启生产。
- 参考源片已定位并复核，无需用户重复提供。下一轮保留激光笔/绿色光点/瞄准动作，将环境改为深色摄影棚；细节与源 SHA 见 [下一轮工单](2026-10-28-workbuddy-host-refresh-and-replica-preflight.md)。本轮只准备，不生成图片/视频，不继承旧预算。
- 新增完整离线 prepare→create 测试，主代理定稿后独立全量运行：111 项，110 通过/1 跳过（35.763s）。两模式策略、同请求改策略冲突、预算 2 拒绝/3 占用、一次 create 与 GET-only 恢复均有内存 transport 实测。未改运行时或安装包，无须重部署；详见上线报告第 11 节。
- 当前宿主会话实际加载与真实变化复刻仍待验收，不将这些测试当作真实生成或客户交付合格证明。本次未触碰受限 Hypit 源码。
