# [待验收] guide归属与正式preview安全边界只读核查

日期：2026-11-03。唯一执行所有者：网站对话01a187f7-cf98-7b61-a0d1-23e1fa2f9514；来源：统筹派工。工作区lamp-saas-mvp-next，分支codex/next-phase-20261103，基线6b4c2f4；本轮仅写本回执及网站临时证据，未修改候选代码/测试或其他所有者目录。

## 实际资产核查结果

使用既有SSH原生身份、现有生产web内Prisma，在事务首条执行SET TRANSACTION READ ONLY。SQL仅返回布尔值，不返回ownerID、邮箱、存储地址、凭据或完整记录。

| 检查 | 结果 |
|---|---|
| guide cmw08u2v800s7o015twlc4wcz存在 | true |
| 参考图cmvpapdnq02tino0jhjcais2h存在 | true |
| 参考图cmvpaphuz02tpno0jb3xhm5g8存在 | true |
| guide数据库SHA等于c183f27b994db4b9f75a42050a8574004dd339ff47f038910375fdc0dcc30631 | true |
| 三资产同owner | true |

SHA_match只证明数据库保存的摘要匹配本次给定值；本轮没有下载guide重新计算实际对象SHA。三资产同owner不能证明WorkBuddy当前连接也是此owner。最终仍由当前连接携带认证向服务器请求、通过服务端资产校验后才能确认，不要求用户猜账号。

## 当前生产路径证据

本轮实际docker inspect确认web运行镜像sha256:48b9f4c6105d44726890571a0355a827f2bcdb5e202413036b97b4f917239911，容器20261102-duration-diagnostics-01-web-1 running；对应已保存release源码142f728。实际读取以下7个容器内源码文件计算SHA，7/7与本地被审查文件逐字节相同：preview route、public-api、api-key、video-calls/service、assets、http、assets/image-content。不是仅依赖旧部署记录或公开健康接口。安全投影见[本轮证据](../.codex-tmp/guide-ownership-20261103/safe-readonly-result.json)。

## 服务端校验及失败行为

以下行号均相对于apps/web/：

| 位置 | 已核事实 |
|---|---|
| app/api/v1/video-calls/preview/route.ts:8 | requireApiUser认证；失败即返回，不执行素材预检 |
| app/api/v1/video-calls/preview/route.ts:10 | 将认证用户auth.auth.user.id传给previewVideoCall，客户端不能自行指定userId |
| lib/public-api.ts:25 | requireApiUser调用API Key认证，取认证所得user |
| lib/video-calls/service.ts:79 | previewVideoCall只执行用户/配置/worker可用性读取与素材检查，无create/扣款/permit代码 |
| lib/video-calls/service.ts:99 | 原创模式无freezeForJob调用inspectOriginalCallAssets，仅验证参考图 |
| lib/video-calls/service.ts:105 | 参考模式无freezeForJob调用inspectCallAssets，验证guide及参考图 |
| lib/video-calls/assets.ts:43 | guide必须id匹配、user_id等于当前认证用户且status=ready，否则motion_asset_not_found |
| lib/video-calls/assets.ts:50 | 下载私有原对象到本地临时目录；随后计算实际SHA并与source.sha256核对，完整解码/音轨及媒体规格校验 |
| lib/video-calls/assets.ts:62 | 参考图按id与认证用户查询；关联image_content如存在也须同owner |
| lib/video-calls/assets.ts:64 | ownedOriginalPath限制当前用户所属上传路径，读取对象、解码并校验关联内容SHA |
| lib/assets/image-content.ts:29 | ownedOriginalPath校验上传路径owner前缀及允许对象路径，拒绝任意URL |
| lib/video-calls/assets.ts:20 | 原创模式参考图同样按当前认证用户及关联内容owner校验 |
| lib/video-calls/assets.ts:29 | 原创快照写入只有freezeForJob存在时发生；preview不传此参数 |
| lib/video-calls/assets.ts:59 | 参考guide上传快照只有freezeForJob存在时发生；preview不传此参数 |
| lib/video-calls/assets.ts:68 | 参考图快照写入只有freezeForJob存在时发生；preview不传此参数 |
| lib/video-calls/service.ts:110 | 素材VideoCallError返回available=false与安全原因；其他异常由HTTP包装处理 |
| lib/video-calls/http.ts:6 | 预检异常映射安全错误响应，不执行生成/退款或创建任务 |
| lib/video-calls/service.ts:147 | 真正创建VideoJob及消耗Token在受理代码，不属于preview调用链 |

preview可能因无权限、素材损坏、SHA变化、存储不可读、音轨或媒体不合格、配置/worker不可用而失败。不能把所有预检失败解释为归属失败；只有包含对应素材记录/摘要的有效响应才构成本次素材已校验依据。HTTP200或基础available字段不能单独代替逐项素材校验。

## 不能称preview为完全零副作用

- lib/api-key.ts:135认证成功会计一次API调用；无限次key在158异步update，有次数上限key在166条件updateMany原子累计usage_count并更新last_used_at。发生在业务素材校验之前，所以后续归属校验失败也可能已消耗一次API调用次数。此为API使用次数，不是平台Token扣款或供应商生成费用。
- lib/video-calls/assets.ts:45创建临时目录，下载guide并解码，最终finally删除此临时目录。还会读取私有媒体存储，有网络/存储读取与计算开销，未核其账单，不宣称绝对零基础设施费用。
- 不创建视频任务、不预留供应商permit、不扣平台Token、不生成/上传冻结副本、不调用供应商生成。该结论只涵盖已核正式preview链路，不自动推广到专家本地prepare包装或其他工具；专家prepare是否另写prepared/预留预算应由专家所有者按实际版本核查。

## 剩余未知与建议

1. WorkBuddy当前连接认证主体与这组三资产owner是否相同：UNKNOWN；本轮没有读取或输出主体，也没有代当前连接发preview。
2. guide现存对象实际内容与记录SHA一致、完整解码通过：本轮UNKNOWN；正式preview会实际检查。
3. 当前任务明确禁止prepare，本轮遵守。若统筹后续单独授权一次现有preview/经审查的无生成prepare，应明确允许API次数计数、临时下载/解码和本地prepared写入（如有），不再要求先用不存在的asset查询工具验证。预检与submit仍分开授权。

本轮未调用prepare、preview、上传、生成、预算预留、任务重投、迁移或发布；生产只读SQL和文件哈希核验退出0。未读凭据值、未输出账户主体/URL。未更改网站原候选、根治理或Skill/专家内容；不重跑账号删除。Hypit受限源码触碰：否。

主动回报统筹：待发送，发送成功后另记。

发送记录：已通过send_message_to_thread向统筹01a18812-e080-7762-af86-076dbd40a3ff实际发送成功，含真实结果、限制和报告路径，标明仅供登记无需回信。
