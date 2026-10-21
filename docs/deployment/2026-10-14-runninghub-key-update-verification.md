# RunningHub Key 更新与交接结果

日期：2026-10-14（北京时间）  
执行方：Codex；用户明确授权在本会话更新 Key，再交 WorkBuddy 继续。

## 结果

**服务器 Key 已更新，web / worker 已重新创建并加载新值，账户与工作流只读验证均通过。**

原先的 RunningHub 账户接入阻塞已解决。视频仍处于维护暂停状态；没有执行图片生成、视频生成、prepare/render、H3 build 或 runtime up。

## 更新方式

- 用户在本机独立密码输入窗口填写 Key，内容不回显；通过 SSH 标准输入送到服务器。
- Key 未进入聊天、命令行参数、本地密钥文件或报告。
- 先调用 RunningHub 官方只读账户接口验证；验证成功后，备份并原子替换 `.env.prod` 中唯一一项 `RUNNINGHUB_API_KEY_01`。
- `.env.prod` 及备份均为 `root:root`、`600`。
- 更新成功回执：`/srv/lampstage/key-update-receipts/2b280f84-bffa-486e-bf1d-dcea01231ab0.json`，仅含非敏感验证结果。
- 备份：`/srv/lampstage/repo/infra/tencent/.env.prod.bak.20261014T052403Z-runninghub-2b280f84`。文件名为 UTC，备份时间为北京时间 13:24:03。

## 生效与独立复验

仅使用服务器已有镜像重建 web、worker，没有拉取代码、构建新镜像或迁移数据库。

| 项目 | 复验结果 |
| --- | --- |
| web / worker 中的 Key | 均与当前 Compose 配置一致 |
| 镜像 | 均仍为 `sha256:7b149d9838ad4fa5ef500ba5a697fc12535e113de09f8fbd5a37fcfe72b0ad32` |
| `VIDEO_WORKER_PAUSED` | 两容器均为 `true` |
| `VIDEO_PAID_GENERATION_ENABLED` | 两容器均为 `false` |
| 公网 `/api/v1/health` | HTTP 200，ready |
| 新 worker 内 `/uc/openapi/accountStatus` | HTTP 200，业务码 0 |
| 新 worker 内 `/api/openapi/getJsonApiFormat` | HTTP 200，业务码 0 |
| 工作流 | `2102537586127491074`，成功解析 45 个节点 |
| 节点 1 的 `inputs.unet_name` | `minimax_h3_ref2va_pruned_int8_convrot.safetensors` |
| 真实生成 | 未执行 |

原配置为 62 字符，本次有效 Key 为 32 字符。两者不同，替换后同一服务器、同一站点、同一接口恢复成功，说明原配置值确实不能用于该账户接入。**不能据此进一步断言之前是少了两位、过期、被禁用或特定复制操作导致。** 本次没有输出任何 Key 内容或片段。

模型字段现已直接从远端工作流取得；这是配置确认，仍不等于已完成视频生成或质量验收。

## WorkBuddy 下一步

按 `2026-10-14-video-worker-recovery-review.md` 完成剩余补修，原“等待用户更新 RunningHub Key”这一阻塞已解除，不要再索要 Key 或重复覆盖环境配置。

重点：

1. 在真正发送参考图 HTTP 请求前复核付费开关、取消、租约和 revision；直接调用参考图入口也必须受开关控制。
2. 租约丢失、终态保存失败、后置查询失败时，worker 停止领取后续任务；保留意图和回执。
3. render 分支产品图下载补上超时、取消与字节上限。
4. 修正只读验收脚本的 Bearer 请求头、`data.prompt` 解析、结构失败判定和退出码；同步完成清单中其余测试与收尾。

只提交相关文件，沿用受控部署、备份和回滚流程。**部署后仍保持暂停及付费关闭，历史任务不自动回队。** 本次 Key 更新不是生成预算授权。

交付补修验收报告后，再由用户分别确认参考帧批次和视频渲染批次的任务与预算。
