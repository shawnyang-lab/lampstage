# 5–15秒、诊断界面与旧片恢复发布（2026-11-02）

状态：已上线；真实付费生成未执行，业务画面验收交专家。

## 发布身份

- runtime提交 `142f7280aaf0ff7984d27c70727e327cdcf9a061`；17个白名单runtime文件overlay构建。
- release `/srv/lampstage/releases/20261102-duration-diagnostics-01`，同目录compose.yml/release.json。
- 镜像 `lampstage-formal-release:duration-diagnostics-20261102-01`，digest `sha256:48b9f4c6105d44726890571a0355a827f2bcdb5e202413036b97b4f917239911`。
- web/worker实例为release名加`-web-1`/`-worker-1`；API v1。一个worker容器运行参考及原创两个模式。
- 北京时间16:18:03开始，新容器16:18:08启动；16:22:11公开只读验证完成。
- 初始切换脚本旧compose指针错误，旧实例短暂共存。发现后已显式停止旧web/worker，核验exited，重新验收新界面与接口。队列无在途生成，任务/账本/名额前后不变；记录见stop-previous.log。当前仅新版运行，双模式心跳ready、RestartCount=0、fatal计数0。
- 回滚release `20261102-output-acceptance-01`，镜像digest `sha256:b49c1883b6098de12cbce8a60d2162e379dadd0d32f5f09d9c9367a08e025dd1`。先停止新web/worker，再用旧compose恢复；本次无迁移，不回滚数据库。回滚会收窄新请求时长，但保留±1秒输出规则。

## 已完成

- 两模式新请求连续整数5–15秒，preview/create/capabilities/MCP/冻结计划/预算/worker/provider参数一致。历史4秒仅持久化读取/结算/原任务恢复兼容。
- 产物继续目标±1秒含边界；合理竖屏接受，横屏/方形拒绝。参考补边720×1280，原创保留原尺寸，完整解码/摘要/所有权/资源校验保留。
- 诊断UI已上线：中文状态、处理层级、平台与第三方ID分开复制、全站与当前页计数、搜索分页、未知证据说明和手机布局。
- 三旧片已恢复completed且可交付：r1 rev58，r2 rev92，r3 rev61。原第三方任务读取既有文件，不重新生成/重投；原片832×1440、派生720×1280、均6.583333秒。原拒收记录保留，新增recovery:quality_output审计；结算no_charge/扣款0/退款0，permit released及原释放时间不变。供应商历史费用未知。
- 六本地文件SHA/大小实际验证，白名单expert-readonly-handoff.json已发专家新对话。禁止专家recover/download写任务或预算。

## 验证与限制

- 集成专项36/36、修正capabilities后3/3；formal typecheck exit0；17变更runtime文件lint exit0；构建formal graph与Next生产构建成功；双容器各49项规则与17文件哈希通过。
- 真实认证只读schema支持5–15全整数；未用生成作验证。
- health/capabilities/首页/developers HTTP200，未登录运营API403。公开两模式durations_seconds实际均5–15。
- 线上真实Chrome已检查恢复任务搜索、第三方ID复制、375×812手机无横向溢出；本地mock补充分页/未知6秒证据场景。截图在ui-evidence/。
- npm run typecheck与npm run video:test在当前精简package不存在，不声称运行通过。既有回归基线74项46过17失败11跳过；候选71项45过15失败11跳过，旧4秒新建夹具提前拒绝导致数量变化，详见duration任务记录；全量lint仍3个既有无关错误。没有改旧断言制造通过。
- 初次发布后脚本错误地要求attempts.ts与旧版逐字节一致而失败；实际该文件按已审查提交切换parseStoredCallInput以兼容旧4秒。已核对最小diff并改为校验本次冻结哈希，processor/failure仍与旧版一致；3次策略未变化。

## 备份与归档

- 发布前数据库 `/srv/lampstage/backups/lampstage-20261102-duration-diagnostics-080702.dump` SHA256 `fc09bda629d75b948b5766cf124f5d4ac6735f27e1b97328598062781bc523d2`；无网络隔离PG实际恢复108任务/2用户/21迁移通过。
- 恢复前备份 `/srv/lampstage/backups/lampstage-20261102-recovery-ui-074354.dump` SHA256 `539e0f6022dcbd3f293f004e9c410d0b0df3fc2e4f633f97a26e0ef696ca8dac`，同样恢复验证通过。
- 构建归档build.tar.gz SHA256 `b818886ff2c791cc43d3051fcdeec9ac1d4f37a7555f5939699c34c391583a13`，已解包逐文件验证。证据根`.codex-tmp/recovery-duration-ui-20261102/`。
- 未清理root已有源码/专家plans/reports；服务器仅清可再生builder cache，保留全部生产/回滚镜像、证据及卷。未新增依赖，未触碰桌面hardness或为复刻目的读取Hypit受限源码。

## 未完成、未上线

- 同账号3次＋换账号5次、耗尽容量提示与紧急告警：用户确有授权；本release仍bounded_retry@1 max3。旧候选不能安全直并，正在独立实现不可变新策略@2，@1历史冻结预算保持3；紧急通知按用户选择用管理后台持久告警。
- 专家包/宿主未部署，仍由WorkBuddy负责。真实付费生成未执行。
- 最初指定vc_fb024001…仍failed/rev51/no_charge，未重试；本轮三旧恢复是另一组明确授权任务。
