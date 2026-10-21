# 图片多参考修复：只读预检与候选草案

**本文件保留12:56只读预检阶段的事实与当时待办。** 后续已完成[固定候选核验](2026-10-16-image-multi-reference-release-candidate.md)，并获准于13:11:26完成[web发布](2026-10-16-image-multi-reference.md)。该预检阶段未执行任何生产变更。

## 生产实测（2026-10-16 12:56:58 CST）

- 当前web仍为 `sha256:3c53d4a76e31cc4e1fbd6ce41568db67de18365ff670dc86284d4fa2aaf96cfe`，worker仍为 `sha256:b0a8df43e710109f2f52ec63057a1cf41d48c0853948c8a4c0fd4501ce561643`。web/worker/DB/edge均running、重启0，身份与顶栏发布后相同。
- 顶栏发布后的331项生产源码基线全部匹配；顶栏/session的7路径、角色库和静态Logo保持。Logo SHA256为 `09258dbb86c662c45eeb9a1ea43c852784f94de696588df81369e0c17bc0c067`。
- 视频15项：attention 3、cancelled 6、completed 2、review 4；图片2项均completed；租约0；7个许可均released。该快照无排队或生成中任务。
- worker心跳12:56:50，年龄8秒；image/video/sixref均ready。
- 磁盘83%，可用10,593,632,256字节（约9.87 GiB）；MemAvailable 2,636,836,864字节（约2.46 GiB），无swap。已处提醒区间，未到90%或可用低于5 GiB停止线。后续构建仍须重新检查和采样；本轮未清理资源。

[生产只读证据](2026-10-16-image-multi-reference-preflight.json)。数据库仅在READ ONLY事务中执行SELECT。

## 候选清单草案

主协调提出13路径，当前为11更新、2新增、0删除；全部已有路径的生产before哈希已获取。按此范围预计保留320项，更新后共333项源码断言。顶栏/session的7路径和Logo均在保留范围。此处本地哈希只是12:58审查快照，不是冻结manifest，不应据此执行发布。

| 分组 | 路径（仓库相对） |
| --- | --- |
| 业务与契约 | `apps/web/lib/generation.ts`、`image-models.ts`、`mcp-tools.ts`，以及新增 `image-reference-contract.ts`、`image-references.ts`（均位于同一lib目录） |
| provider | `apps/web/lib/providers/types.ts`、`image-io.ts`、`image-requests.ts` |
| 路由 | `apps/web/app/api/v1/image-jobs/route.ts`、`generation/jobs/route.ts`、`v1/jobs/[id]/route.ts`、`generation/jobs/[id]/route.ts`、`v1/capabilities/route.ts`（后四项同以apps/web/app/api为前缀） |

草案与每项前后快照哈希保存在 `.codex-tmp/image-multi-reference-preflight-20261016/candidate-draft.json`。范围不包含schema、依赖、环境配置或worker代码；没有制作发布包。后续须以主协调完成隔离假上游E2E后给出的精确清单和放行为准。

## web与旧worker兼容性

**当前未发现必须同步升级worker的确定性问题，保持worker不动的方案可行。** 独立只读审查的实际spawn参数为 `gpt-6-astra / high`；未执行测试、访问生产或修改文件。

- `scripts/video-worker.ts:69` 和 `lib/video/repository.ts:49` 只领取/处理VideoJob。新图片请求把有序参考写入原有GenerationJob.metadata（`lib/generation.ts:753`），随后由web等待pipeline完成（`:826`）；旧worker不解析这些新图片payload。
- 原有 `metadata Json?` 足以存储新增信息；必填uploaded_asset_id仍保留第一张素材作为兼容锚点。schema、worker、视频repository/processor等受保护文件的本地SHA与当前发布基线一致。
- GenInput仅增加可选referenceImages。未提供时仍走旧输入，保留构图图在前、产品图在后的顺序；视频旧字节字段、取消信号和beforeSend未变。单图image 2.5仍发送image字段，多图才发送image[]。历史任务无新metadata时GET返回空增量。
- compose的默认web/worker共享latest标签，后续必须固定两个镜像，并且仅操作web；不能使用全服务up或顺带滚动worker。

## 待验收边界与潜在风险

1. **web切换前必须重新确认并排空GenerationJob在途请求。** 图片pipeline由web同步等待；仅检查视频租约不足。不得取消任务或让重建打断生成。当前快照为空闲，但不是后续切换许可。
2. **旧图片MIME有条件风险。** `providers/image-io.ts:46` 的新校验也影响旧输入：若存量对象虽可被sharp解码，却标记为application/octet-stream或带参数的ContentType，新版会拒绝。当前上传链路使用规范MIME，尚无此类存量证据，不认定为已发生故障；留待主协调在隔离回归中确认预期兼容范围。
3. **真实上游多图能力未验证。** 假上游E2E可证明参数和顺序，不能证明OpenLux别名实际接受image[]或6张参考。候选注释明确其未验证；本轮不以付费生成补测，不把应用上限表述为已验证的上游上限。
4. 仍待主协调的最终测试结果、精确文件冻结和正式放行；不因本预检通过而构建或切换。当前没有生产基线漂移或worker兼容性硬阻塞。
