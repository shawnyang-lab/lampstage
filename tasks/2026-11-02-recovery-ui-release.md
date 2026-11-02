[待验收]
# 旧视频恢复、连续5–15秒及诊断UI发布

用户2026-11-02直接授权：连续整数5–15秒上线、恢复r1/r2/r3、诊断页面美化上线。此前授权输出±1秒和竖屏已于24ff8da上线。本任务基于58eefdc，禁止生成新任务、供应商重投、追扣款、泄露密钥或签名URL；不覆盖专家报告。主执行者负责隔离提交、可追溯构建及发布。

## 执行记录

- 原RH ID只读查询三条SUCCESS，下载原片核对历史SHA/大小/6.583333秒/832×1440/完整解码。保留原件并补边至720×1280，immutable保存后完整回读。
- 新恢复脚本只对固定3组任务/RH/SHA/size白名单，要求原零收费、released permit、完整身份、原revision/data CAS；不变更账本/permit，保留原拒收，新审计同事务写入，重复复用。隔离PG12/12、严格TS/实际runner纯转译和独立审查通过后执行。
- 已恢复r1 completed/rev58、r2 completed/rev92、r3 completed/rev61；交付键/公开投影/对象HEAD均验证有效。三原片与三派生片本地白名单下载核SHA，专家只读交接另存证据目录，不调用vrd_recover_video/vrd_download_video。
- 连续5–15实现为最小增量，077bd8e不直接合入；历史4秒parseStored保留，不通过新入口。preview/create、公开capabilities/MCP分段、冻结计划、预算、worker/provider参数同范围。原固定报价/预算算法不变。
- UI仅一页重做，未合旧e3ad496混合重试链；acba字段不依赖，故不移植。仅明确3历史ID解释旧±0.5，其余不推断。当前页计数不冒充全站，复制反馈/搜索分页/移动端/未知证据本地Chromium通过。
- 集成36/36专项通过；修正capabilities参考input_contract@1错误宣称后追加3/3通过；formal typecheck通过。输出±1竖屏、max3与退避不变，独立astra/high复核无剩余阻断。
- 旧回归仍有失败，基线74项46过17失败11跳过；候选71项45过15失败11跳过，4秒新建夹具被新下限正确拒绝导致文件折叠和1项新fixture冲突。未改旧测试制造通过。全量lint既有3错误；video:test脚本缺失，均未声称全通过。
- Hypit受限第三方源码触碰：否；只调整我方禁用旧runner类型，不发布旧执行路线。无新增依赖、迁移、专家部署或桌面hardness改动。
- 生产切换/备份/镜像/回滚及最终验收将在发布记录追加。证据主工作区.codex-tmp/recovery-duration-ui-20261102。
