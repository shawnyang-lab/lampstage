# 视频准备队列停滞调查：文件句柄关闭死锁与素材时长限制

调查日期：2026-10-14。生产证据采集约北京时间 10:02–10:07。

## 结论与范围

本次故障发生在 Lampstage worker 下载源视频后的文件关闭步骤，尚未进入视频模型调用。生产 `privateDownloadTo()` 中 `autoClose: false` 的 FileHandle 写入流保留引用，随后 `await handle.close()` 一直等待，阻塞串行工作循环。独立心跳仍在续租，因此表现为 preparing 长时间不变、后续任务 queued。

另有确定的后续阻碍：这次实际源视频为 16.300 秒，而当前服务端接受 4–15 秒。仅修复下载并重启，不会得到分镜；任务接着会被时长校验拒绝。

调查没有修改应用代码、生产配置或数据库记录，没有重启或部署，没有提交图片或视频生成，没有消耗生成模型积分。独立诊断进程只做数据库查询、日志读取、COS GET、FFmpeg 解码和临时文件对照，临时目录已清理。本报告是本轮新增文件。

## 生产环境核实

- 当前香港服务器：<PROD_SERVER_IP>；已通过现有 SSH 凭据连接，sudo 可用，无须新增权限或在聊天提供密钥。
- 服务器仓库 HEAD：`d3df837`。
- web / worker 镜像：`sha256:33cbf609f3d0d6fa96e0026afa392808d5fc428844bd350876691de98faa7cab`。
- worker 容器启动于 `2026-10-13T13:12:37Z`（北京时间 21:12:37），诊断时连续运行约 13 小时，restart=0、OOMKilled=false。
- 生产 Node：`v22.23.3`。
- worker CPU 约 0.09%，内存约 139 MiB；没有执行中的 FFmpeg 子进程。不能将容器 Up 等同于任务正常推进。
- `/api/v1/health` 返回 ready，只包含 database、api_keys 检查。

## 三个任务的实际状态

下表使用生产数据库中的完整 ID，UTC 时间另行标注。

| 任务 | ID | 当前状态 | 关键证据 |
|---|---|---|---|
| v1 | `cmv6pa2qj000lpg0jfqgq74pk` | attention | 租约过期；imageCalls=0、segments=0；工作目录已有完整 source.mp4 |
| v2 | `cmv6rajjm001gn70j295ldhfv` | preparing | 2026-10-13 14:08 UTC 创建，调查时接近 12 小时；revision=2，imageCalls=0、segments=0，租约仍更新 |
| v3 | `cmv6upax0002sn70jxu0ovl93` | queued | 无 lease_owner；新上传源素材与原素材字节一致 |

用户转述巡检文本中的 v3 为 `cmv6upax0002sn70jvu0ovl93`，与实际 ID 有一处 `v` / `x` 差异。需核对 WorkBuddy 巡检配置是否使用了正确 ID；本次没有读取或修改该巡检配置。

v1 在旧 worker 心跳停止、新 worker 启动后进入 attention，时间与部署重启一致；没有旧进程完整现场，不能仅凭租约错误断定当时进程退出原因。

## 根因的直接复现

运行容器内仍是以下旧代码（`apps/web/lib/video/storage.ts` 的 `privateDownloadTo`）：

```ts
const handle = await fs.open(target, "w");
try {
  await pipeline(obj.Body as Readable, handle.createWriteStream({ autoClose: false }));
} finally {
  await handle.close();
}
```

在同一生产容器的独立 Node 进程中，对相同 COS 源对象读取到独立临时目录，观察到：

```json
{
  "outcome": "handle_close_still_pending",
  "expectedBytes": 5873730,
  "actualBytes": 5873730,
  "events": ["source_end", "source_close", "destination_finish", "pipeline_resolved"]
}
```

`pipeline` 已完成，真正不返回的是后面的 `handle.close()`。销毁对应写入流后，该关闭 Promise 可以完成。

本地用纯 `Readable.from()` 替代 AWS 也能复现，说明无需 COS 或网络异常即可触发。原因是 FileHandle-backed 写入流仍持有句柄引用，关闭句柄在等待该引用释放；关闭自动行为被 `autoClose: false` 禁用了。

生产 worker 日志另有 `Closing file descriptor 43 on garbage collection` / DEP0137 警告，符合句柄生命周期存在问题；该警告仅为辅助证据，不作为单独根因依据。

### 修复方向的隔离对照

正常自动关闭的路径写入流不发生上述互等：

```ts
await pipeline(obj.Body as Readable, createWriteStream(target));
```

独立诊断进程使用这一模式读取 v3 对应 COS 素材，360 ms 内完成，实际大小与 ContentLength 均为 5,873,730 字节，SHA-256 比较与 v2 已落盘源视频相同。没有调用生成接口。

该对照验证了修复方向；它没有替换生产代码，也没有使生产队列恢复。

## 为什么心跳与队列状态会误导

- `apps/web/lib/video/processor.ts:76` 先下载原视频。
- `processor.ts:82` 才检查媒体；`:86–87` 才生成并保存 segment 列表。
- `processor.ts:95–97` 才记录图片调用意图并调用参考帧生成。
- `processor.ts:58–62` 独立每 20 秒续租；`repository.ts:60–65` 每次延长 90 秒。
- `apps/web/scripts/video-worker.ts:35` 串行等待整个任务结束，再领取下一任务。

因此下载关闭步骤一直等待时，segments/imageCalls 保持 0；心跳照常，任务不会因业务无进展自动过期；唯一 worker 不再领取 v3。继续轮询或再次换链接创建任务不能消除这个根因。

## 源链接过期不是此次卡点

`apps/web/lib/mcp-tools.ts` 的 upload_asset 先下载外部源为字节，再交给平台上传接口。`apps/web/app/api/v1/video-assets/route.ts:37–39` 在 privateWrite 成功后才创建 ready 资产。worker 使用资产的内部 storage_key，不再请求原来的 uguu URL。

两份已导入视频均为 ready，大小 5,873,730 字节。v2 工作目录在 2026-10-13 14:08:31 UTC 已有完整 source.mp4；当前从 COS 再读取 v3 素材与其字节相同。

临时外链只需在最初导入时可下载。已成功内部保存后，不必为了 prepare/render 临近执行而反复重传外链。没有实测 catbox/litterbox，本报告不对这些站点是否一定超时或被拦截作结论。

## 下载修好后的下一处拒绝：16.3 秒

生产 ffprobe 实测：H.264、1080×1920、视频时长 16.300 秒，AAC 音轨约 16.299 秒；完整解码检查退出码 0。

运行中的 `apps/web/lib/video/media.ts:42–46` 明确拒绝小于 4 秒或大于 15 秒的视频；`segmentTimeline()` 同样限制到 15 秒。源视频本身有效，但超出当前平台产品限制。

后续必须明确选择：由用户同意制作合规时长的测试副本，或扩展平台整条链路对更长视频的支持。不能偷偷裁掉结尾，也不能只删掉一处时长判断而不检查分段、预算、接口能力声明与测试。当前报告没有修改素材或放宽限制。

上传入口只检查大小、MIME 和文件头，没有提前校验时长，所以此前 ready/建任务成功不代表它能进入生成。

## 本地已有补丁的状态

本轮开始时 `apps/web/lib/video/storage.ts` 已有未提交修改，改成 `transformToByteArray()` 后 `fs.writeFile()`。不是本轮创建的修改；本轮保持原样。

该方式绕开旧句柄关闭问题，但一次缓冲整个对象。其注释称“AWS SDK 流没有 end/finish、pipeline 永不返回”，与直接实验不符，应纠正。流式自动关闭更适合避免整个视频占用额外缓冲。

生产工作树该文件无未提交差异，运行容器也仍是旧实现；本地有补丁不代表已部署。

## 建议交给 WorkBuddy 的处理顺序

1. 保留上述证据和现有任务；核对巡检 ID。停止用“health ready”推断模型可用，也不要继续通过重建任务测试。
2. 修正 privateDownloadTo 的流生命周期，添加覆盖“全部字节写完后函数仍必须返回”的回归测试。后续补请求/下载总超时、字节数上限及失败残留文件清理。
3. 给下载、媒体检查、参考帧生成区分阶段记录；将业务进展与心跳分开。无进展超时应安全取消并进入可解释的失败/待核对状态，不自动重投可能已付费的请求。
4. 明确本次 16.3 秒素材的处理方案，并将超长拒绝提前到准备阶段的明确校验，避免排队后才发现。
5. 在部署/恢复 worker 前审查队列与调用记录，遵守当前“不花积分”的要求。prepare 本身会生成付费参考图；不能因没有调用 render 就认为恢复队列一定免费。不要自动重新排队 attention 任务。
6. 经允许部署后，用不调用模型的存储/解码/时长拒绝检查验收基础修复；真正参考帧和 H3 端到端测试另按用户授权执行。

本次确认的是 Lampstage 内部卡点及下一处限制；没有实际提交 H3，因此不宣称上游视频模型已验证可用。生产尚未恢复。
