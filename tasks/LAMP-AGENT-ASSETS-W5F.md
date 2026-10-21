[已授权执行]

# ASSETS-W5F — 素材上传装配与真实浏览器贯通

本批将已验收的上传服务、读取接口与上传工作台组合到一次性隔离宿主。W5D/W5E已由统筹联合验收通过（CONTROL43），规格独立审查及清理澄清完成；现正式授权原图片实施，并释放其独占隔离PG与浏览器验证时段。

## 1. 唯一负责人与准确范围

- 由原图片聊天 `01a144e5-aa97-7cd0-aa6a-fdf67533f32c` 唯一实施。仅允许修改 `apps/web/lib/agent-app/http-dispatcher.ts`、`node-http.ts`；可在同目录新增一个小型上传流桥接辅助文件。不修改 W5D 的 factory、core/runtime/model 或另一套运行器。
- 新增 `apps/web/scripts/agent-local-upload-ui.ts`、`scripts/agent-local-upload-ui/**` 与 `scripts/tests/agent-upload-app-*.test.ts`。新 CLI 只在明确 `--offline-upload-ui` 参数下运行一次并退出；无参数不启动宿主/PG。新报告、bundle、截图与冻结证据全部在 `.codex-tmp/commerce-agent/image/w5f/**`，不能覆盖 W4A/W4B/W4C/W5E 历史产物。
- 原 `withOfflineHost`、原 UI runner/server/build/preview 及所有旧测试只读；可导入其公开函数/类型，不能为此扩大既有生产授权。若复用 withOfflineHost，其既有临时 store 按原机制创建/清除是允许的，不得更改该目录既有报告。
- 上传 W5C 服务/store/handler、W5E 工作台/client、session/read/compiler、schema/client/migration/helper、providers/jobs/视频/Expert/生产 routes/网页/认证、package/lock 全部冻结。旧测试不得删改断言；必要的名单外接缝先报告统筹。
- 不接真实模型/供应商、凭据、既有/生产库，不generate，不启动真实任务worker，不提交/推送/部署。所有生成依赖继续由原 offline host 提供明确 fake。

## 2. 默认关闭的装配与有界 HTTP 桥

1. dispatcher 新增明确可选的上传 handler 注入；缺省时 `/api/agent/assets` 仍仅 GET、POST 405，原 Allow 与现有路径行为兼容。提供 handler 后该固定路径才支持 GET/POST，各自调用原 read/upload handler；其他方法、编码/尾斜线/外部 origin 不新增匹配。构造校验可选 handler 类型，不能用请求字段选择能力。
2. node-http 的既有普通请求默认及最大上限仍为32KiB。仅允许宿主显式开启一个固定上传能力，且只对准确 `POST /api/agent/assets` 使用5MiB+64KiB边界；query/别名路径不能借此放宽其他接口。不能用任意 URL 回调或全局大 bodyLimit 代替精准分支。
3. 上传必须以有界、取消可传播的 Request body 流交给 handler，不能在调用上传 handler/认证之前先把整个5MiB缓冲下来。只有实际读取时才消费输入；保持 Host/Origin/raw target 结构检查在前，之后由冻结 handler 完成身份、权限、精确 Origin 和 multipart 校验。不得信任 Content-Length 代替实际字节计数，也不能允许 Node 桥与 handler 各自无界缓存。
4. 流桥须处理正常结束、客户端断开、读取超限、handler提前拒绝、deadline与server.close。没有 reader 时也能终止未消费请求；取消实际释放监听器/reader/底层等待，停止继续读取，允许固定错误响应安全写完后关闭连接。不能只做 Promise.race 后留着实际 handler/存储事务。若取消来自 handler 的 reader.cancel，不要无条件提前毁掉尚待返回的错误响应。
5. 保留原服务器严格 Host/Origin、重复头、path、SSE和输出取消行为。close 先停止入口/abort/释放socket，再等待实际 handler/输入输出清理；错误分支继续关闭其他资源。当前原实现默认行为的测试必须保持通过。

## 3. 上传服务与同源隔离宿主

1. 复用 withOfflineHost 的同一个隔离 Prisma client 和绝对临时 root，显式创建冻结 `createLocalAgentUploadStore` 与 `createAgentAssetUploadService`。原 app 的读取 store 与新上传 store 指向同一受控 root，使真实注册资产能被原 GET list/content 及 compiler 读取。不修改旧位置/元数据，不新增默认生产存储或环境读取。
2. 新 UI server 在绑定随机127.0.0.1端口后，从实际 server.origin 创建上传 handler 与 dispatcher；不能从请求 Host/Origin 推测可信 origin。宿主仅接收新的独占浏览器 context 内固定 owner/other 测试cookie，复用已验证cookie解析；删除浏览器原有 x-offline-account，再由测试身份映射 h.owner/h.other，构建 session actor 并显式授予 `agent.assets.upload`。匿名/未知/重复cookie不能获得身份。标清这是离线测试身份，非生产登录。
3. 新预览显式传 `uploadsEnabled=true`；旧预览和生产仍默认关闭。直接组合真实 handler，不将浏览器 POST 改成假资产回执，不在代理里重新实现 multipart。图片源文件是独立的固定测试数据，公开可重复，不含用户文件。
4. server 自己追踪每个真实上传 handler，包括取消后的晚回事务/存储；原 app.waitForIdle 本身不覆盖独立上传，不能据其单独宣称上传已清理。退出顺序为内层先abort自身请求、释放所有故障gate、关闭browser/context/server、等待上传及app真实工作结束，再返回 withOfflineHost 断DB/停PG/删store。不得等外层onCleanup才释放阻塞内层的gate。**真实上传/输入输出工作尚未settle时，内层不得返回或抛错穿透到外层**，因为冻结host不知道新tracker；清理错误先收集，继续等待实际收尾后才报错。注入的故障gate和store须遵守取消后最终settle契约，不能宣称对永不结束的任意Promise同时保证硬退出和安全清库。
5. 控制一次“真实上传已成功提交但HTTP回503”故障，仅在冻结handler返回合法200后丢弃该回执。前端明确原bytes重试应恢复同一资产。故障控制只在本地进程内，不新增外部控制路由，不日志原bytes、multipart、cookie或原异常。取消后完整孤儿文件可由最终临时root清理；不能在并发上传尚未结束时删除可能复用的正式对象。

## 4. 必须覆盖的真实路径

- 1440桌面：上传一个真实有效且大于32KiB、明显小于5MiB的新PNG，目录出现后由用户操作手选；上传前后brief/既有选择保持。读取返回content的原bytes SHA匹配，DB真实ImageContent/UploadedAsset关系有效；复用既有seed图不能替代新资产创建场景。
- 重复同bytes返回同asset/reused，已提交回503后明确原文件重试仍同id，DB数量不重复。取消/放弃或epoch切换后迟到结果不能污染当前工作台；其他账户同bytes应得到独立归属，不能读/看到owner素材，匿名与伪造身份失败。
- 390手机使用新的context读取同一owner已上传资产并可手选；界面无横向溢出。桌面/手机截图保存在新目录。
- 通过真实HTTP验证缺/错误Origin、无权限/未登录、重复/多字段、多文件、坏MIME/坏图、超5MiB图片或超multipart总字节拒绝。至少一个未认证慢上传用例证明handler能在完整body到来前返回，零store/DB注册；至少一个精确非上传路径大body仍被32KiB边界拦截。检查真实连接/实际stream计数，不能只调用handler模拟整个桥。
- 正常路径再从新上传的素材创建一个run，独立明确工具审批，然后由可信测试宿主显式 wake 原离线模型/provider。验证compiler/图片reference loader实际读取该上传素材，产出可原生下载的正式作品，字节SHA一致。新上传/读列表本身不触发model/provider/job；除这个明确测试流程外不唤醒任务。复用请求/重复wake不额外创建job/扣费，记录预期次数。
- 测试与报告把“真实浏览器/HTTP/PG/store上传贯通”和“模型/图片provider fake”分别写清。不能据此声称生产POST或真实模型可用。

## 5. 验证、停止与交付

- 新增dispatcher opt-in/默认兼容、真实流桥边界与取消测试；隔离PG全量迁移使用原helper和现有client。正常/受控失败/外部abort三条都证明实际上传任务、browser/context、HTTP端口、DB/PG和store关闭。任何关停失败不能只设boolean成功；新报告如实记录失败。root是否保留沿用冻结host原有安全条件，不把内层callback抛错当作保留证明；只有相关实际工作全部结束后才允许外层继续清理。
- 只运行新增用例及受影响旧agent-app-dispatcher、node-http测试；一次性新CLI真实执行完整浏览器流程，旧W4C不默认重复。如实际变更引出具体旧链风险，再说明并补所需代表性回归。全局typecheck由统筹安排。
- 输出通过/失败/跳过/退出码、场景断言、真实计数、console/page错误、外部请求0、资源清理与准确命令。允许把故意HTTP错误单独分类，但不能静默忽略其它console错误。新bundle必须证明无server/Prisma/credential代码。
- 冻结所有新及有意修改文件的SHA、注明两项旧接口的新增可选配置，交回数据库时段后等待统筹验收。不要自行开启下一批。
