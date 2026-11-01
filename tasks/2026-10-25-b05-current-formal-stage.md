# B05：最新业务正式构建输入及离线核验

03在B04/D09-R01各自报告与固定增量落盘后接续本卡。01已接受D10工具修补；B04独立复验正读取独立固定版本，不妨碍本卡不同产物。正式Linux基础镜像准备因Docker Hub HEAD EOF/宿主TLS握手失败中止，本卡不重试网络、不安装、不运行Docker或现有部署脚本。目标先完成最新已开发业务的可追溯正式stage，真实镜像构建仍准确标未验。

独占修改infra/tencent/formal-input-policy.json及新增docs/deployment/2026-10-25-formal-staged-build.md。工具本体scripts/stage-formal-build.mjs、apps/web/scripts/check-{formal-stage,video-execution-mode}.mjs、Dockerfile.formal及package/lock仅用已接受字节；真实缺陷需报告01再定修补范围，不为了满足图检查放宽禁用项或自动全仓纳入。现有Dockerfile/docker-compose/bootstrap/.env.prod/生产配置保持原样，不执行它们。

按当前第一方入口实际依赖增加明确的新业务路径（B03结算/关联、B04原创合同/profile及C06 helper等），每项记录进入理由，先对照旧policy做有限差异。不能glob所有源或把测试、旧执行器、vendor/受限包、环境、个人资料、运行输出放入正式输入。公用资源沿既有显式登记；来源未核清仍candidate-not-release，不凭机械构建通过给商业资格。

使用已接受工具在新.codex-tmp/round08-B05/context-<序号>创建上下文，绝不复写旧context-04或其他候选。实际plan/stage/verify、Windows受控typecheck既有依赖入口，完整记录工具/policy/源/派生文件SHA与退出码；缺第一方依赖只能按真实图补明示policy再创建新context，不让编译器回落主工作树。核实际生成manifest已含新schema/original及账户helper，旧执行器与包不在图/输入、package/scripts最小投影与既有lock一致。工具测试已验通过不机械重跑全19/299；本卡验证新的业务输入。

部署说明必须明确旧docker-compose仍指向根上下文/Dockerfile且带历史runtime挂载，不能当新正式候选入口；本卡不把未改生产配置伪称切换完成。给WorkBuddy日后单独获准部署时可审查的准确“生成stage→校验→用stage内Dockerfile构建唯一tag→验证镜像/层/启动→再按发布卡接入”顺序和不含秘密的命令。文档不得让它现在部署/运行迁移或自动拉依赖；记录网络阻塞和仍未执行Next/Linux完整构建/镜像层/Web-worker启动。

交B05-current-formal-stage.md及.codex-tmp/round08-B05全部基线/差异/固定产物/日志。只接受最新输入及局部离线编译证据，不宣称实际Linux镜像或整体正式运行完成。若B04/D09后续独立复验又改业务，保留本批版本，最后做精确差异重建，不覆盖历史或宽重跑无关测试。Hypit受限源码触碰声明为否。
