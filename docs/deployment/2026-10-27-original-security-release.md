# 原创恢复与安全修复发布

北京时间2026-10-27 **01:23:07开始切换、01:23:37发布检查通过**，当前生产以本记录为准。01:25发布后只读核验`ready`，既有Codex原生连接对同一账号的认证只读检查也通过。参考和原创内部通道均已恢复，普通客户两模式价格仍未开通；该发布检查阶段未生成图像或视频，真实成片与WorkBuddy宿主验收未完成。随后两次真实图片/API下载及拒收结果另见[01:51验收记录](../../tasks/reports/functional-recovery-20261026/两次真实图片验收记录.md)。前批[参考发布记录](2026-10-27-reference-recovery-release.md)保留历史含义。

## 已核构建与现行发布

|项目|实际值|
|---|---|
|固定镜像|`sha256:8f8c047d0b9e570e98082f98a1418010d8a3eebc87ae6ae78a6f0c7e177607ad`|
|tag|`lampstage-formal-release:functional-recovery-security-20261027-01`|
|输入manifest|`d08ca50d0ce6a6a9869522ce2c3850ddc04fa62d121bade2c83179ac07638055`|
|源码|精确359项基线上仅5项变更，不打整个工作树；360payload逐项installed校验通过|
|Linux构建|exit0、45/45页；执行资源已释放，同一原worker已恢复稳定30秒|
|直接上批project|`lampstage-recovery-20261026`，web/worker均已停止保留|
|当前project|`lampstage-full-recovery-20261027`|
|当前运行定义|`/srv/lampstage/releases/20261027-functional-recovery-01/release.json`|
|当前web|`79f575e87ee1ea07cb65dffb408941594c8261df16a85c8fb73b277fe317fb3d`|
|当前worker|`8d489973fb441da19ecc3237a56ad081ed878c09d28239fb422fe7840b224fb7`|

五项源码为`production-config.ts`、`package.json`、`package-lock.json`、`next.config.mjs`、`mcp-download.ts`。原创技术就绪与普通客户售价解耦；根sharp0.35.5、undici7.30.1，下载入口显式使用该npm fetch，Next图片优化器关闭。Next/React/Prisma版本与其锁条目未升级。

## 发布前真实候选探测（历史）

北京时间01:02后的实际候选容器探测为ready：参考/原创factory真实认证、schema、账号及存储检查通过；双能力账号沿用既有引用、并发1，无新账户/余额变更。参考内部可接单；原创仅缺拟发布worker，不能伪造心跳当作已上线。两个普通模式quote均null且明确拒绝。

Linux实际加载sharp0.35.5及其版本化native binary，libvips8.18.7，undici7.30.1；本地微型PNG创建、解码和裁剪通过，不是AI生图。NEXT_SHARP_PATH未配置；Server Actions node/edge条目均0。首页、help、health200；匿名usage401/no-store；图片优化器404。临时容器已确认清理，原服务身份不变。

本轮相关第一方隔离回归108通过/2数据库场景跳过；下载新增2项及独立严格类型检查通过。候选真实probe不能代替生成、内容审核、费用对账、原生WorkBuddy和用户接受。新构建npm仍报告14项告警（1低/1中/11高/1严重）；特定风险的有效缓解不使registry版本范围告警自动清零。

## 入口门禁与未决状态

最新实际结果：P1信号边界修正已独立复查关闭，并通过3个真实Linux子进程信号场景。01:21:34开始生效，后台程序已终止且最终ok=true：两个域名各4种Upgrade用例均400且固定正文匹配，4组普通访问检查与原基线相同，Caddy容器未重启、无恢复或unknown。后续web/worker切换完成，两种内部availability均true/reasons空/quote0；两种普通账户仍价格未配。01:25后只读postflight再次验证两域共8请求的400及固定正文。下文失败与审查过程保留为历史，不代表当前P1尚未关闭。

历史执行计划：在当时现行Caddy单文件bind保留inode的前提下，备份原公共模板、加载固定候选并对apex/www各四类安全Upgrade请求核400及固定响应正文；普通HTTP、健康与连接页须保持。此计划已按上述实际回执执行，检查仅走固定公共路径，未向内部或云元数据发请求。

Caddy候选先因隔离容器cap-drop ALL导致程序不能执行；诊断与独立复查后，仅为独立validator增加NET_BIND_SERVICE，同镜像真实validate通过，容器已移除。当时生产配置尚未变更。生效脚本独立发现“成功记录链接后被信号打断，回退配置却保留成功记录”的P1；修正、复查与真实信号验证完成后才实际生效。目录备份、inode、信号与提交记录未被单独文件哈希替代为runtime证据。

## 01:25发布后只读证据与限制

`full-recovery-postflight-01.result.json`为`ready`：发布回执终态一致；新web/worker完整身份、镜像、项目及运行定义相符，运行且无重启；旧web/worker停止保留，DB/Edge完整身份与既有启动时间未变。两模式生产配置有效且匹配各自新鲜worker指纹，内部`available=true`、quote0；普通两模式quote为null并因`single_call_price_unconfigured`拒绝。

公共首页、连接、账户、帮助、health均200，匿名私有usage401/no-store，`/_next/image`404；首页6张站内静态图片GET200。两域8个固定Upgrade请求均400且正文逐字节匹配。全局DB只读分类有review7、processing0、活租约0，旧7未自动关闭；现有账号的实际认证只读usage为active0/50、draft0/10、review7但占额0。证据：`.codex-tmp/release-onboarding-account-20261026/full-recovery-postflight-01.result.json`、[最终上线认证只读回执](../../tasks/reports/functional-recovery-20261026/最终上线认证只读回执.json)。后者核的是既有Codex原生连接，不能代替WorkBuddy 0.12.4宿主。

工作仍在继续：WorkBuddy界面目前0.12.2，0.12.4实际更新、三连接、真实视频/画面/听音、费用对账和宿主及用户接受均待验。用户确认视频预算3000 **Lampstage平台Token**、生图30张；主线另设新视频调用24次上限。内部0Token不证明供应商免费，当前只读回执也不构成成片验收。

## 发布和回退边界

本轮依据[获批长任务](../../tasks/2026-10-26-long-task-functional-recovery.md)，不需要重新申请已批准的安全修复发布；代码、配置、空闲/unknown及回退仍须逐项核。最终执行只允许已审脚本的IMAGE唯一占位绑定为上方实际镜像；主线已按原字节验证三脚本绑定与执行副本，首次校验的顺序错误另[如实记录](../../tasks/reports/functional-recovery-20261026/主线绑定门禁顺序记录.md)。

实际发布定义引用原`.env.prod`、上批`repeat-copy.env`及`reference-recovery.env`，另增0600非密`original-recovery.env`启用原创后端/704×1280/已核下载主机。发布脚本未读取或改写原凭据文件，未填写客户报价或改数据库schema；DB/Edge未重建，旧web/worker固定ID停止保留供安全回退。

若切换失败，沿已审控制流确认新启动终态、停止成功、新容器全停后才恢复直接上批旧服务；未知状态不能叠加启动。回退旧镜像会撤销本批应用/依赖缓解，不将其说成安全等价版本；Caddy防护是否保留须按实际runtime另记。本批已实际切换并完成上述门禁，未触发回退，也没有新图片或视频生成。为复刻目的触碰受限Hypit源码：否。
