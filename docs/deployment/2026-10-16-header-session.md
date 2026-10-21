# 顶栏登录态修复发布记录

**已于2026-10-16 12:22:34.504 CST上线并通过本轮约定验收。** 顶栏使用会话状态显示账户名称，登录成功和会话过期后更新；手机菜单保留账户入口。`/api/me` 的200与401均在代码中设置 `private, no-store`。

## 实际发布

| 项目 | 实际结果 |
| --- | --- |
| 发布标识 | `20261016-header-session-01` |
| 构建 | 12:20:33.573–12:22:03.887 CST，退出0，期间现有4个服务容器身份不变 |
| web切换开始 | **12:22:30.034 CST** |
| web容器重建完成 | **12:22:31.714 CST** |
| 首轮线上验收完成 | **12:22:34.504 CST** |
| 操作至首轮验收 | **4.470秒**；不是连续测量的不可用时长 |
| 新web镜像 | `sha256:3c53d4a76e31cc4e1fbd6ce41568db67de18365ff670dc86284d4fa2aaf96cfe` |
| 原worker镜像 | `sha256:b0a8df43e710109f2f52ec63057a1cf41d48c0853948c8a4c0fd4501ce561643`，保持运行 |

只执行 `up -d --no-deps --no-build --force-recreate web`。worker容器仍为 `cc903ebe432c892b06d3d6ebecce4cbbf50aaa28d13ac9878acd49c8850fc962`；worker、DB、edge的ID、镜像、运行状态和重启次数均与切换前相同。新web重启计数0。环境文件、runtime文件、compose和Caddyfile摘要前后相同。

未执行迁移、回填、任务修改、账户/会话/API密钥写入、付费生成或历史资源清理，未执行回滚。发布过程的数据库检查均为 `BEGIN READ ONLY` 下的SELECT。

## 精确包与基线

包 `20261016-header-session-01.tar.gz` 共33,935字节，SHA256 `319b48e0bbd570136401bf2697aaf64dd9f163ccd6672837745f1fe307c8950f`；成员严格为7个应用文件加manifest，5更新、2新增、0删除。

[冻结manifest](2026-10-16-header-session.manifest.json) SHA256 `0a7409cc2e3172b2fa198c8554159762fa1cce2d922ec4faf73f9b106e23d55a`。其准备时state/pending字段保持原样，批准与实际执行证据另行记录，没有改变已批准包哈希。

7路径：

- `apps/web/components/site/SiteHeader.tsx`
- `apps/web/components/auth/LoginModal.tsx`
- `apps/web/components/auth/session-events.ts`（新增）
- `apps/web/components/auth/useSessionUser.ts`（新增）
- `apps/web/app/account/page.tsx`
- `apps/web/app/globals.css`
- `apps/web/app/api/me/route.ts`

全部目标哈希与主协调批准清单一致。原始5文件中3个与生产字节相同；SiteHeader和LoginModal本地旧副本仅有CRLF换行差异，规范化后完全一致，before哈希采用生产真实字节。2新增路径在发布前确认为不存在。

基于09:40角色库发布后的生产源码安装严格7项增量，保留324项未改路径；生产331项源码断言、候选镜像和运行中web各329项应用路径全部匹配。没有上传整个dirty工作树，Logo、schema、worker的本地其他修改均未进入本次包。

静态Logo经生产源码、镜像和公网检查，SHA256保持 `09258dbb86c662c45eeb9a1ea43c852784f94de696588df81369e0c17bc0c067`。角色库和MCP代码通过未改路径哈希核对保留。

## 验收与边界

- 主协调确认typecheck、完整build退出0，70用例通过：header 11、真实LoginModal/AccountPage 4、API key 14、人物11、账户29、真实管理组件迟到401回归1。本地截图为隔离组件预览。
- 线上首页、账户页、开发者页、帮助页和积分页均200；health为ready，capabilities为200。匿名 `/api/me` 返回401、`not_signed_in`，缓存策略为 **private, no-store**。
- 主协调12:23:12独立外部验收全部通过：账户页200、匿名/me缓存策略、10个真实线上JS包包含 `lampstage:session-change` 和 `/api/me`、静态Logo哈希一致。证据原件 `.codex-tmp/coordinator-header-live.json`，已纳入聚合验证JSON。
- 12:23:18复核worker心跳为12:23:10，年龄8秒，image/video/sixref均ready。发布前后视频15项、图片2项、角色2项、资产19项，租约0，7许可均released；这些计数与发布前一致。没有修改用户角色或素材。
- 从切换起的web/worker日志中，指定uncaughtException、unhandledRejection、PrismaClientKnownRequestError及fatal标记计数均0；仅表示本次指定标记检查结果。
- **真实生产登录UI及认证 `/api/me` 200未测。** 本轮没有使用可安全复用的受控生产session，也没有为测试创建会话。主协调接受上述本地真实组件登录回归、已上线bundle和匿名接口证据；未将公共健康检查当作认证证明。为避免认证路径更新API密钥last_used_at，未重复未改MCP的认证调用。

## 资源与回滚

构建共92个资源样本（包含起止），观察到最高磁盘83%、最低可用10,608,074,752字节（约9.88 GiB）、最低MemAvailable 1,483,083,776字节（约1.38 GiB）。未到90%或可用低于5 GiB的停止线。12:23复核仍83%，无swap；没有扩容或清理资源。

生产受限目录 `/srv/lampstage/releases/20261016-header-session-01` 保存5个旧文件的已验哈希备份、精确包、批准清单、构建记录、资源样本、切换证据与release/rollback覆盖文件。旧web回滚镜像为上述b0a8角色库版本，另保留标签 `lampstage-web:rollback-20261016-header-session-01-web`。

若需回滚，仅切web并恢复本次5旧文件/2新增路径，不触碰worker或数据库。源码采用同目录临时文件和原子替换；构建失败恢复先校验备份、保留路径和各文件before/after哈希，拒绝覆盖未知漂移。部分安装恢复与异常哈希拒绝覆盖已通过本地隔离验证。发布脚本只读审查的实际spawn参数为 `gpt-6-sol / medium`，包范围审查为 `gpt-6-luna / low`，发现项均在执行前修正。

[聚合验证JSON](2026-10-16-header-session-verification.json) · [包验证JSON](2026-10-16-header-session-package-verification.json) · [最初只读预检](2026-10-16-header-session-preflight.json)。本地执行证据位于 `.codex-tmp/header-session-release-20261016/`；报告和发布包未记录凭证、Cookie、session ID或账户身份值。
