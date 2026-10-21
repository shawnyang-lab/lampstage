# 六图人物／服装未生效：输入边界核查与修正

2026-10-18，主代理验收记录。**没有新增付费生成；本报告不能作为修复后画面通过的证明。**

## 结论

用线上同一镜像、失败任务原始输入做断网回放后，未发现五图漏传、图片槽位错配、源视频替换或提示词截断。发现并修正了我方通用提示词的外观指代歧义及镜头要求优先级问题。这些是已证实的输入设计缺陷，**尚不能证明它们就是历史画面失败的全部原因**。

历史实际 POST 没有保存，现有公开记录无法恢复。不能把当前版本回放写成历史请求，也不能把单测／参数核对通过写成人物服装效果通过。旧错误候选保持未接受，本轮没有重试、裁剪或合成。

## 核查对象及证据边界

- 验收任务：`cmvcfg0xy0063s40xf7a6s8eq`；build `bld_20261017T132605017Z_09831FEB0F`；上游 task `2111448692308533250`。
- 部署镜像：`sha256:a6b42baa1671198f62dbde6b10f41fd656bdefe6458e014a4807013604e022b8`。
- 现有 candidate SHA256：`be3d64825243a878b39718eeed5dc82431916f82458787873c156988ee777a83`，与上游节点 214 相同，画面仍为源片婴儿及羊图案衣物。
- SQLite 以只读、WAL-aware 方式查询，当前运行表均空；公开 CLI inspect/logs 只有结果、回执和阶段信息。
- 上游节点 388 ZIP 仅含 `files/video_output_00001-audio.mp4`，没有输入参数或图片。该视频也是错误外观；媒体元数据没有工作流输入。节点 384 对照视频也未提供正确目标外观结果。
- 当前 schema 的认证只读请求成功，仅用于校验当前字段，不作为历史 schema 版本证明。

断网回放：复制原 `video.svml`、`video.svrun`、五图和 source；新容器 `--network none`，清空环境后仅传合成凭据、独立 HOME/workspace/dataRoot。执行现有 CLI 作为黑盒，不读取 vendor 源码。父进程、runtime worker、provider 子进程均观察到预加载标记。模拟上传按官方响应结构返回唯一文件名，记录实际 multipart 文件字节 SHA；捕获最终 POST 后立即终止，`sent=false`，没有模拟真实任务成功。

## 捕获的图片与参数

| 实际文件 | 作用 | 最终节点字段 | 上传字节 SHA256 |
| --- | --- | --- | --- |
| reference-0.png | 完整起态 | 51.image | 79af8f85f2cc4870952583d2105ecc80c6386cbb30e63097f9adb630033f2835 |
| reference-1.png | 商品平铺 | 366.image | a63a8e7f7bd7d31f5e403406a1cd6af9d2cf6c59f7cee67747bb87349c1c20e6 |
| reference-2.png | 商品细节 | 364.image | af43ebc842570ca0f1063520c3ccfc2ca75773bbb69a017c921a4808ac7fa89e |
| reference-3.png | 婴儿身份 | 43.image | 4d607351c63fe88f59acdba23d279b95abd4b6f29ca7e411a50adbd7ddaead25 |
| reference-4.png | 母亲身份 | 19.image | ec56b2ba4a2bc6cad97b7ecff3213c396f9bb1524e5353c69dbddec4fc8799cd |
| source.mp4 | 动作参考 | 27.video | bf6b1857d7c660393e68e4247a6e434cc11bf22456adac922d8000701f5c10fa |

第六槽 `23.image=None`。应用为 `2104148114306322433`，实际请求路径为 `/openapi/v2/run/ai-app/2104148114306322433`；上传路径为 `/openapi/v2/media/upload/binary`。

实际字段：`381.value=5`（加载秒数）、`376.index=1`（手动时长）、`259.value=5`（生成秒数）、`252.megapixels=0.4096`、`252.aspect_ratio=9:16 (Portrait Widescreen)`、`283.value=1.5`、`instanceType=default`、`usePersonalQueue=false`，没有其他提交字段。14 个节点字段均存在于当前公开 schema，无重复。0.4096 在公开范围内；schema 的 0.1 step 是否仅为 UI 步长，当前证据不能判定，未擅改为其他分辨率。

主代理逐张目视了实际五图的哈希绑定缩略图，确认是目标碎花上衣、细节、宝宝和妈妈。图 1 中没有妈妈或双手，因此仍需核对起态对操作者和接触位置的覆盖；不能仅凭 `start_state` 标签断言完整，也不能将这一观察直接认定为此次失败根因。

原 prompt 完整到达 `263.text`：UTF-8 2137 字节，SHA256 `2544fe55b2e8a0dc41743af2538831dd272e284bd7b76d0f40307ef4f2f99a0a`。

## 本轮代码修正

仅修改我方 `apps/web/lib/video/six-reference-plan.ts` 及其回归测试：

1. 删除未明确指向目标图的“保留其他原始属性”要求，明确 Picture 1 与各用途参考定义目标外观，并替换源视频对应外观。
2. 身份参考只提供身份，不把其无关服装、姿态或背景带入；商品参考定义外观和结构，不覆盖已确认的起始穿衣状态。
3. 源视频提供动作、接触、时序；下面的显式要求优先于源片运镜和切镜，未另行指定时才跟随源片镜头。
4. 从生成提示词移除“非专用端点”等实现细节；产品契约仍明确 start_state 是语义参考，不是硬首帧控制。
5. `SIX_REFERENCE_DIRECTION_VERSION=target-appearance-v2` 加入输入计划摘要，旧 review_token／renderConsent 不能授权新版提示词。已有 build 的 reconcile 仍可恢复／收取；旧 render 阶段重启会因旧确认失效暂停，不能因此建议重新付费生成。

修正后在同一镜像再回放，只有 SVML 提示词改变，五图、源片及参数均保持一致。最终 `263.text` 与我方函数输出逐字一致：2593 字节，SHA256 `6480e40f7002204907be720fd0f18b1a3a67f1bf734a4b71cb50d0d4e0a13297`。

## 验证

- 定向测试：修改前 12 项中 3 失败，修正后 12 通过。
- 最终 `npm run typecheck`：退出 0。
- 最终 `npm run video:test`：主套件 275 项，253 通过、22 条环境相关测试跳过、0 失败；provider 套件 13 通过、0 失败。新增 2 条测试，另更新既有提示词断言以反映本次已批准的语义修正。
- `assert-wire-capture.py`：原始回放与修正回放都 PASS；人为交换两图槽位和截断 prompt 两种变异均被检出。
- 补齐 Expert 0.11.3 的两个外层握手版本期望后，主代理独立运行 `node --test scripts/tests/*expert*.test.mjs`：96 通过、0 失败、0 跳过。版本更新没有放宽断言。
- 独立只读审计由实际 `gpt-6-astra / high` 子代理完成，未发现阻断性问题；其镜头优先级措辞建议已采纳。
- 最后只读数据库快照：原任务 `cmvao06jg000moa0j9advgue2` 仍 revision 14；本次验收任务仍 revision 12；均 review/render，无最终 output。候选和接受状态未变。

证据目录：`.codex-tmp/sixref-input-diagnosis-20261017/`，核心文件为 `wire-audit.json`、`offline-replay.json`、`offline-replay-corrected.json`、`current-schema.json`、`final-task-state.json`、`typecheck-final.log`、`video-test-final.log`。

回放夹具曾使用 Python 数字实体 `&#x27;`，与 runner 实际 `&apos;` 不同，被逐字比较检出后修正；此为测试夹具问题，不是生产问题。保留该失败证据，防止误写为适配器截断。

## 发布与尚未闭环部分

本轮后端补丁目前为本地修改，尚未部署。Expert 0.11.3 冻结包已通过主代理组织的独立离线验收，并已将结果同步给 Expert；尚未安装到 WorkBuddy。

- ZIP：`workbuddy-expert/releases/lampstage-creative-expert-0.11.3.zip`，119,194 字节，24 个文件。
- SHA256：`0ef21385156bb98f94ede6238d5046ca90c4bc743e5b51c96d96ee1d353b9c10`，独立审计前后及主代理复核均一致。
- 独立验收实际 spawn 参数为 `fork_turns=none, model=gpt-6-sol, reasoning_effort=medium`；显式版本／哈希验证器及两种本地握手通过。相较 0.11.2，8 个指引文件变化，另 2 个文件仅改版本号；连接器配置、上传逻辑和工具 schema 保持原字节。
- 审计记录：`.codex-tmp/sixref-input-diagnosis-20261017/expert-0113-independent-audit.md`。该结果仅确认包及指引适配，不确认宿主导入、在线工具行为或视觉效果。

没有 commit/push/schema 变更。为复刻目的读取或复制 Hypit 源码：否。断网测试容器及服务器上的重复输入副本已清理，生产容器未受影响。

历史真实 POST、上游内部实际采用的图像条件／工作流版本仍不可恢复。只有取得已有任务的上游执行输入记录，才能继续缩小历史失败原因；修正后的最终视觉效果仍未验收。用户禁止新增付费生成，本轮遵守此限制，不用新调用填补证据缺口，不把这版标为已跑通。

已整理针对现有上游 task 的核查问题：`.codex-tmp/sixref-input-diagnosis-20261017/upstream-existing-task-inquiry.md`，未向外部发送。当前仍待查明的是上游执行时实际采用的输入、节点绑定及图像条件，而非再次提交一条付费任务。

官方契约依据：[文件上传](https://rhtv.runninghub.cn/runninghub-api-doc-cn/api-425749007)、[应用调用示例](https://www.runninghub.cn/runninghub-api-doc-cn/api-425749011)、[AI 应用任务](https://rhtv.runninghub.cn/runninghub-api-doc-cn/api-425749010)。
