# 四对话框协作与文件归属

更新：2026-11-02。本页是当前角色表；目录内旧表仅为历史或链接入口，不能覆盖本页。

| 当前对话框 | thread ID | 唯一负责范围 |
|---|---|---|
| Lampstage｜视频生产 Skill 统筹与验收 | `01a18812-e080-7762-af86-076dbd40a3ff` | 需求、裁决、验收；根级治理文档、STATUS/HANDOFF/DECISIONS |
| Lampstage 网站｜发布与工作区治理 | `01a187f7-cf98-7b61-a0d1-23e1fa2f9514` | apps/web、网站/API/worker、已授权数据库、腾讯云发布及网站工作区 |
| 视频生产 Skill｜主研发 | `01a18f42-adff-7a71-b42e-d8a29a47ef60` | video-production-director/ 的实现、契约、测试和目录交接 |
| WorkBuddy 专家｜执行与证据（新对话） | `01a197b0-feb2-7241-9f5c-df8669ba630e` | workbuddy-expert/、专家宿主与执行证据 |

旧专家 `01a18862-a7ac-7e32-adf3-687a587a8dc8` 不可用，已被新专家对话取代，不再派任务。线程可读状态是辅助证据，不能假定各窗口共享实时记忆。

同一文件同时只有一个写入者。跨目录工作先约定契约版本、文件边界与集成人；独立分支/worktree交付准确 commit/文件清单/实际测试/限制，不能覆盖式搬运整个目录。开发者更新自己的实施卡/报告，统筹核验后唯一写入全局状态。用户既有明确授权继续有效，不反复确认；不从历史许可推导无关付费、迁移或生产操作。

相邻工作区仅限已授权路径按契约读取或调用；不擅改桌面 hardness 等外部项目。宿主、连接器、Provider 未实测时写未验，不能用接口健康或离线夹具替代。

方向与清理判断见 [PROJECT_GUARDRAILS](../PROJECT_GUARDRAILS.md)，状态/交接规范见 [维护协议](maintenance/CONTEXT_MAINTENANCE.md)。
