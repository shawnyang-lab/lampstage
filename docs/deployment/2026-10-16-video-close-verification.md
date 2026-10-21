2026-10-16 视频任务关闭功能发布验收

结果：完成。2026-10-16 19:10:09（北京时间）验收通过。web 与 worker 已运行同一固定镜像；白名单内 10 条旧任务全部通过真实 `closeVideoJob` 服务关闭，0 条跳过。公网已恢复。

固定镜像：`sha256:683c54eab94f7ae4ae9764b1f1d5e42cb19878a9d96f9d1a2cc338450cbfbb0d`。发布范围为冻结清单中的 19 个文件（13 更新、6 新增）；保留 340 项源约束。服务端 359 项目标约束、两个容器各 357 项源码约束均无差异。未将本地无关改动带入生产。

| 项目 | 结果 |
|---|---|
| 发布与维护窗口 | 2026-10-16 19:09:14 至 2026-10-16 19:09:57（约 44 秒） |
| 旧 worker | 2026-10-16 19:09:18 已退出，原进程全部消失；无强制 SIGKILL |
| 旧进程退出记录 | 旧 web、worker 的退出码均为 1；forced_kill=false，分别核实原 3、8 个进程全部退出 |
| 新 worker | 2026-10-16 19:09:19 后启动，image/video/sixref 心跳均 ready |
| 服务身份 | web、worker 同一镜像，restart_count 均为 0；DB、edge 的容器 ID 与镜像未变 |
| 公开访问 | 首页、账号页、health、capabilities 均 200；health ready |
| 认证与缓存 | me/billing/usage 匿名 401 且 private,no-store；两条 close 路由匿名 401 且 no-store |
| 真实账号服务 | billing/usage 在 READ ONLY 事务中验证；没有创建会话或发起付费任务 |
| 最终资源 | 磁盘 77%，可用 13.54 GiB |
| 日志扫描 | web/worker 的 uncaughtException、unhandledRejection、PrismaClientKnownRequestError、fatal 标记均为 0 |

关闭前先停止并确认旧 web、worker 退出，再启动同一新镜像的 worker 与仅绑定 loopback 的 web。内部 HTTP、同桥接网络不可达、公网 502 和只读业务校验通过后才调用关闭服务。关闭提交及保护条件验证通过后，使用同一镜像恢复正常 web 绑定。

| 业务保护项 | 结果 |
|---|---|
| 任务数量 | 总计 19；活跃 10 → 0；草稿 1 → 1；历史 8 → 18 |
| 待确认草稿 | `cmvao06jg000moa0j9advgue2` 全行指纹保持不变，revision=0 |
| 候选与采纳 | 候选 7、已采纳 1；固定任务 data 中除新增 cancellation 外全部字段保持不变 |
| 历史与其他任务 | 其余 VideoJob 全行指纹、候选历史及相关资产/模板/角色记录指纹保持不变 |
| 许可与账本 | 10 个 permit 仍全部 released；CreditTransaction、GenerationJob、OutputImage 等受保护表指纹未变 |
| 账号 | 余额仍为 5 Token；目标账号免扣开启；其他账号免扣数量为 0；角色仍为 USER |
| 支付与调用 | 充值仍关闭；本次付费生成请求 0；关闭服务 HTTP 调用计数 0 |
| 数据库与配置 | 新增迁移 0；无直接 SQL 关闭任务；环境及部署配置哈希未变 |

关闭服务使用原始白名单 revision，在真实事务内取得 User → VideoJob 行锁并核对整行指纹、租约、permit 和候选证据。每项仅允许状态、stage、revision、updated_at 与新增 cancellation 审计变化；提交前逐字段断言。10 条结果均为 `cancelled`，审计原因为 `user_closed`。

| 任务 ID | 原状态 | revision | 结果 |
|---|---|---:|---|
| `cmv6pa2qj000lpg0jfqgq74pk` | attention | 3 → 4 | cancelled / user_closed |
| `cmv6rajjm001gn70j295ldhfv` | attention | 3 → 4 | cancelled / user_closed |
| `cmv6upax0002sn70jxu0ovl93` | attention | 4 → 5 | cancelled / user_closed |
| `cmv85q4zv008drs0jn80gfx4f` | review | 11 → 12 | cancelled / user_closed |
| `cmv9hgkwe001nps0jtbh80a9m` | review | 15 → 16 | cancelled / user_closed |
| `cmv9q7on3001yrv0j8edofl4e` | review | 7 → 8 | cancelled / user_closed |
| `cmva7frba0048rv0j1b80ttii` | review | 22 → 23 | cancelled / user_closed |
| `cmvajsgw20020lq0jf9sabsgf` | review | 14 → 15 | cancelled / user_closed |
| `cmvakr21h004wlq0ji2rwgip3` | review | 14 → 15 | cancelled / user_closed |
| `cmvaluy9k007ulq0j3jq8et5c` | review | 14 → 15 | cancelled / user_closed |

构建与容量处理记录：首次构建在磁盘 90% 时主动停止；隔离上下文未保留文件权限导致依赖层失去缓存，已修正为继承已接受源的元数据。第二次依赖 COPY/npm ci 均命中缓存，应用构建完成后仍在镜像导出阶段达到 90% 停线，随后恢复源码。两次停止均未切服务或修改业务数据。

先按批准命令清理 6 条闲置 source.local 缓存，实测释放 137,793,536 字节。随后按已批准且固定哈希的清单，以无 force 的 image rm 移除下列两个历史镜像，并逐项验证后清理其 12 条精确 ID 缓存；未使用 broad prune，未修改业务卷或备份。

- `sha256:f0efe5e40c40a2c69b5b112ebee72906b9bcf586a125c824c686d456b25102f7`，原标签 `lampstage-web:rollback-f0efe5e40c40`。
- `sha256:7b149d9838ad4fa5ef500ba5a697fc12535e113de09f8fbd5a37fcfe72b0ad32`，原标签 `lampstage-web:rollback-7b149d9838ad`。

定向清理实测释放 8,204,214,272 字节（约 8.20 GB）；清理时所有其他镜像 ID、标签及当前/紧邻回滚保留集均完整。磁盘降至 76%，可用 14.06 GiB，满足 ≤85% 且 ≥9 GiB 的再构建门槛。第三次构建退出码 0，依赖缓存命中，最高磁盘占用 76%，完整镜像验收通过。三次日志、资源采样与独立构建上下文均已留存。

备份位于服务端 `/srv/lampstage/releases/20261016-video-close-01/`。数据库 custom dump 为 168,118 字节，权限 0600，目录和全量解码均验证成功；SHA256 `72908d8e57df25e58bfac673011bbf28a197432c9dd141cf57658f9cccdb174f`。13 个原文件备份哈希核验通过。数据库备份未下载。

发布标识：

- manifest SHA256：`9de0056e65528f521808e0bfedac36d6cf3c0f830db5e3bad6229962e502d44a`。
- bundle SHA256：`ca85c0537ab4da23bef427dcb478651949b1f426be7b8189485f9398ac669756`。
- 固定 10 条白名单 SHA256：`2b46b1f80f0d01328d0bd24424f854b68aa6fc12a3ba70319c7b5b2260aa0ff3`。
- 环境文件 SHA256：`23c02978ce380b15e7b1c86c82190f6905c92d90fe29fded5ab304da5248ff13`。
- 历史镜像清理清单 SHA256：`3bfcbf4f01c554f9113430eaf3040a03bc785f8dff79374888b04405d6bec3ee`。
- 本验收 JSON SHA256：`371ec08d8970d87c9f62bc2e0e42b8ac34c1a9eb59f74de510746ba1202e0cae`。

10 条关闭已经提交，未进行旧 worker 或整库回滚。旧镜像留存用于审计与另行评估，不能直接自动接管已产生关闭记录的数据库。

完整结构化证据：`2026-10-16-video-close-verification.json`。冻结范围：`2026-10-16-video-close.manifest.json`。公开恢复后的业务读数为验收时快照；受保护数据的一致性以恢复公网之前的事务和指纹验收为准。
