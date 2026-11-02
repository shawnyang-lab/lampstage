# Lampstage 当前状态

更新时间：2026-11-02（Asia/Shanghai）。唯一当前状态，统筹维护；目录报告/发布收据是详细证据。

## 当前阶段和优先级

**迁移优先：暂停全部新业务开发、发布和生成。** 当前代码与未提交成果正在独立迁移分支保存，资产在旧电脑外置项目目录备份；新电脑实机恢复验收尚未完成。恢复步骤见 [RECOVERY](RECOVERY.md)。此前平台基础修复已收尾，后续再转入自有 Skill / WorkBuddy 实际可用性验证；**尚未达到全产品商业交付验收**。产品目标见 [PROJECT_CARD](../PROJECT_CARD.md)，下一步见 [HANDOFF](../HANDOFF.md)。

## 近期事项

| 事项 | 状态与已确认范围 | 仍缺什么 / 证据 |
|---|---|---|
| 账号池新增/停用/软删除、管理员双ID | DONE：生产 v2 已发布，保护在途/unknown，历史ID可追溯 | 真实登录后的操作验收边界见 [11-01发布记录](deployment/2026-11-01-admin-operations-release.md)，未删除真实账号作测试 |
| 输出容差与竖屏 | DONE：`20261102-output-acceptance-01`，源码24ff8da；目标±1秒含边界，有效竖屏，保留完整解码 | 参考补边720×1280，原创保留合格原尺寸；不是内容审核通过 |
| 三条旧六秒结果恢复 | DONE：平台completed/rev58、92、61，原片/派生片保存与回读，零新生成/重投/账本写入 | DONE：专家6/6文件SHA/大小/完整音视频解码、3/3来源链与收据核对通过；动作/商品语义审片及整片仍未验收；供应商实际费用UNKNOWN |
| 连续整数5–15秒 | DONE：142f728已生产，16:22线上capabilities已列出两模式5..15 | 镜像/双模式worker/冻结哈希已核；历史4秒仅读取/恢复兼容 |
| 视频运营诊断页改版 | DONE：随142f728上线，负责人真实Chrome搜索/复制/375px验收通过，统筹复核生产截图 | 未做真实账号删除或新任务；页面展示已验不代表内容合格 |
| 自有 Skill | DONE：离线46测试及compileall有实测记录；Mock/契约与Pilot preflight已实现 | TODO：当前版本宿主加载、正式HTTP transport、真实Provider闭环、单镜头Pilot媒体QA；不是旧六秒故障阻塞 |
| 项目方向守则/历史工作区 | DONE：PROJECT_GUARDRAILS已建立；11-01按批提交/归档有记录 | 当前新增文件按所有者归属保存；不宣称所有候选与全部源码都已合入master |
| 长期上下文治理 | IN_PROGRESS：原文保全、统一STATUS/根HANDOFF/角色表、有效决定与维护协议 | 治理文档随迁移保存；15份历史原文哈希已核，后续以迁移卡记录实际复验 |

## 当前生产与回滚

生产 `20261102-duration-diagnostics-01`，源码 `142f7280aaf0ff7984d27c70727e327cdcf9a061`，镜像 `sha256:48b9f4c6105d44726890571a0355a827f2bcdb5e202413036b97b4f917239911`。北京时间16:18切换、16:22只读核验；web/worker同镜像、RestartCount=0，参考/原创两个模式心跳ready；两容器各49项规则/17个runtime哈希通过。健康200/ready，两模式公开capabilities均5..15，未登录运营API403。

[发布记录](deployment/2026-11-02-duration-diagnostics-release.md)与[冻结收据](deployment/2026-11-02-duration-diagnostics-release.json)已保全。切换中旧compose指针错误导致旧实例短暂共存，负责人已显式停旧并复验，队列无在途、账本/任务/名额不变。

回滚 `20261102-output-acceptance-01`，镜像 `sha256:b49c1883b6098de12cbce8a60d2162e379dadd0d32f5f09d9c9367a08e025dd1`；无新迁移，回滚会收窄新请求范围，保留±1规则。具体操作按[发布记录](deployment/2026-11-02-output-acceptance-release.md)及[runbook](deployment/release-runbook.md)，回退前先核新任务兼容性。

## 未上线或未整体验收的已沟通事项

- 8次重试、容量反馈、紧急通知：TODO（因迁移暂停）：已保存3次＋换账号5次的新策略@2和管理后台持久告警候选，24个文件最终集成测试未完成。当前@1仍最多3次、30/120秒退避，不声称新策略已上线。
- 诊断增强旧候选acba6f8：未独立部署，新UI不依赖其全部字段；原始供应商成功响应/历史下载证据/供应商实账仍缺，不能补造历史原始记录。
- Skill正式Provider transport与真实宿主/Pilot/各类内容验收、同片复用实际提速、自主创作传播/转化、正式价格/返修与商业来源分别待证；离线通过不代表这些完成。

## 最近验证及限制

- 集成专项36/36、capabilities补测3/3、formal类型检查通过；网站负责人报告独立时长8/8。全量lint仍有3个既有错误，旧视频回归未全绿，`video:test`脚本缺失；不声称全量通过。最终版本结果以发布卡实际日志为准。
- 专家报告 `workbuddy-expert/reports/2026-11-02-recovery-expert-local-acceptance.md`（主工作区），6/6本地文件实测通过，未联网核生产、未审画面语义；统筹另核生产恢复与发布收据。
- 三条原片6.583333秒、832×1440，完整解码，平台派生720×1280；原拒收和恢复审计保留，平台账本no_charge与released permit未改。原片SHA与派生SHA不同是正常补边来源链。
- 恢复收据主工作区 `.codex-tmp/recovery-duration-ui-20261102/apply-existing.json`、`post-recovery-readonly.json`、`source-downloads.json`、`restored-downloads.json`；受控文件交专家，不调用会写预算的vrd_recover/download。
- 11-01旧工作区治理提交/归档证据见 [治理验收卡](../tasks/2026-11-01-admin-release-governance-acceptance.md)；迁移开始master=3a4fa77；实际有2项tracked文档修改及9项未跟踪文件，其他worktree分别另存审计与快照。当前候选在独立分支，不能把主分支HEAD当生产源码。

## 阻塞与下一步

本批5–15/UI/三旧片恢复的部署和技术验收已完成，无已知外部阻塞。专家本地独立技术验收已交，语义及整片验收另做。真实Provider/宿主所缺前置属于待完成工作，先做无付费readiness和单镜头Pilot准备；涉及新生成时按明确素材/次数/预算授权，不沿用三旧片授权。

当前顺序：完成安全备份和迁移分支 → 用户安全转移资产/配置 → 新电脑恢复并完成离线验证 → 再恢复WorkBuddy无付费readiness、单镜头Pilot准备及独立@2重试/告警工作。恢复前不继续业务开发。

迁移代码基线为 b24713e（生产runtime为142f728），与旧master不同。远程master为8363348，与代码基线有39/1提交分叉；不自动合并或覆盖那1个远程成果。历史分支在本地bundle中，不把“未集成”当“丢失”。

恢复演练发现受控package-lock与已声明sharp/undici版本不一致，首次npm ci失败；迁移副本恢复了既有正式构建中的一致锁文件（SHA256 3a10671c…），不改package.json或运行代码。最终npm ci（487包）、Prisma生成、formal类型检查、9项视频专项、46项Skill测试与compileall通过。新版恢复工具已重建主/候选工作区并核对Git状态一致、本地快照4446文件大小/SHA通过，数据库未启动；详见[迁移卡](../tasks/2026-11-02-safe-migration.md)。跨设备资产/秘密转移和新电脑实机验收仍待完成。
