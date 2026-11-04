# 网站候选发布准备（R3）

状态：`ready_for_review`，未发布。

## 候选指纹

七文件最终 SHA 位于：`.codex-tmp/opencode-rework-20261104/logs/website-seven-file-manifest.json`。

来源提交闭包：

- `089f597`：网站失败观测实现与五项原所有者保护测试
- `13d3b50`：QA/evidence 依赖闭包及本轮时长入口修复
- 当前工作树另含 retry@2 候选增量，尚未提交前不得将其误算作网站发布 commit

## 安全构建尝试

在 `apps/web` 运行：

1. `NEXT_TELEMETRY_DISABLED=1 npm.cmd run build`：失败，缺少 `VIDEO_EXECUTION_MODE=formal`。
2. 加 `VIDEO_EXECUTION_MODE=formal`：失败，缺少 `LAMP_FORMAL_STAGE=1`。
3. 加 `LAMP_FORMAL_STAGE=1`：失败，正式输入缺少 `formal-input/policy.json`。

这些是正式构建输入环境缺失的真实错误；本轮没有复制真实 env、伪造 policy、启动 worker 或连接生产。formal typecheck 和隔离网站专项仍已独立通过。

## 回滚定位

现有冻结回滚对象：

- 发布记录：`docs/deployment/2026-11-02-duration-diagnostics-release.json`
- 生产 runtime：`142f7280aaf0ff7984d27c70727e327cdcf9a061`
- 生产镜像：`sha256:48b9f4c6105d44726890571a0355a827f2bcdb5e202413036b97b4f917239911`
- 兼容性：本轮未修改 Prisma schema/迁移；retry@2 未发布，生产仍保持 @1

不能仅凭本地候选通过宣称可直接发布；正式构建需要由网站维护负责人在同一白名单输入和发布 runbook 下重新执行。
