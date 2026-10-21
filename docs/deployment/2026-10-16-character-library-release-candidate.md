# 角色库发布候选：精确增量与生产比较

发布后注记：本候选随后获批并于 2026-10-16 09:40:25 CST 上线，冻结 manifest 与包未改动。下文为批准前快照；实际维护、迁移、登记和线上验收见[发布记录](2026-10-16-character-library.md)。

状态：仅在本地准备；未上传、构建生产镜像、迁移、登记图片、切换服务或执行任何生成。生产最后只读比对：`2026-10-16T01:21:05.037429+00:00`。

## 可复核结果

- 生产静态 Logo 发布后基线 310 项，当前全部一致，0 漂移。
- 精确增量 **38 文件：19 更新、19 新增、0 删除**；未涉及的 291 基线路径保持生产原哈希/删除状态。新候选预期 329 项路径（328 文件、1 项保持已删除）。
- 包含 `apps/web/scripts/backfill-image-content.ts`、加法 schema/migration、素材共享登记、角色服务、8个 account/v1 路由、两条上传入口、视频角色绑定/准备校验、模板/交付、MCP/capabilities、7个 UI 文件。
- `six-reference-plan.ts` 包含主协调在诊断后修正的停顿规则。它改变的是未来调用的提示词，不改变任何已有候选，也没有进行新视觉效果验证。
- 当前 38 个源文件 SHA 与候选包逐项相同；直接本地 import 解析 158 项，全部存在于生产基线或本包，没有缺失路径。
- tar.gz 共39项普通文件（38应用文件+manifest），没有绝对/越界路径、凭证文件、私人原图、上游产物、日志、测试、Expert 包或开发临时数据。解包内容逐文件 SHA 复核通过。
- 当前本地与未改生产基线另有43项差异，其中38项仅CRLF/LF，5项为测试/测试helper变化；全部不打包。SVG也只是换行差异，生产原字节继续保留。不得改用整仓覆盖。

包：`.codex-tmp/character-library-release-20261016/20261016-character-library-01.tar.gz`，109641字节。

SHA256：`133017f81845a9b782a6d719588eff11a91d5465d1c29e50fda3605c94d35334`。

[精确 manifest](2026-10-16-character-library.manifest.json) 包含每项 before/after SHA、字节数、更新/新增类型及291项保留断言。[本地包验收](2026-10-16-character-library-package-verification.json)；原始生产哈希比对在 `.codex-tmp/character-library-release-20261016/production-comparison.json`。

## 静态 Logo 与回滚基线

5个静态展示文件与 BrandMotion 已删除状态均保持当前生产值；`lampstage-white.svg` 必须继续为 `09258dbb86c662c45eeb9a1ea43c852784f94de696588df81369e0c17bc0c067`。

- 旧 web：`sha256:a81785c9bc2d151b2e14411b6f52a15e0cccecbc4740a4695f837acdcdb6e201`。
- 旧 worker：`sha256:d51d9c28c375a68038debbeb1ff67ec2aa106e33cbc11e6ec481c9fda43c5aca`。

两者本来不同，回滚必须分别固定，不能以同一 mutable latest 替代。发布时迁移和回填用同一新镜像；新web与新worker在开放前同时就绪，避免旧worker消费新增角色绑定任务。

## 已交付 CLI 与切换门槛

脚本：`apps/web/scripts/backfill-image-content.ts`。新镜像工作目录 `/app/apps/web`，先执行新迁移，再从同一镜像的一次性容器运行：

```sh
./node_modules/.bin/tsx scripts/backfill-image-content.ts --dry-run
./node_modules/.bin/tsx scripts/backfill-image-content.ts --apply
./node_modules/.bin/tsx scripts/backfill-image-content.ts --dry-run
```

不带参数默认为dry-run；不接受未知参数或同时两种模式。不用npx下载回退。上述命令**尚未在生产执行**。

首次dry-run要求退出0、failed=0、扫描数及同账户去重分组符合即时冻结快照。此时unindexed>0/index_complete=false可以正常，complete固定false。apply要求退出0、failed=0、unindexed=0、index_complete=true、complete=true；之后dry-run仍然complete=false，应检查index_complete=true。08:20的只读快照预期19旧资产→18内容、19关联，正式窗口须重新取数。

先关闭并排空所有写入口、确认任务/租约/许可空闲、停旧web/worker；新鲜数据库备份及隔离恢复验证通过后，迁移→dry-run→apply→二次dry-run/对象及字段不变量→新web/worker验证→开放。保留所有旧ID/URL/商品字段与对象，不删除历史重复。详见[维护顺序](2026-10-16-character-library-maintenance-order.md)。

主协调已确认包含停顿规则修正的最终统一构建退出0，相关定向测试14/14通过；此处没有重复启动整仓构建。打包验收独立核对了上述38文件当前SHA和归档内容。生产执行仍等待明确放行，本包本身不授予部署权限。

## 38项路径

| 操作 | 路径 | 候选 SHA256 |
| --- | --- | --- |
| 更新 | `apps/web/app/account/page.tsx` | `69e6fd2908a941e3c9e4dcd7a9d5692aa8a563f3ec35267d6038928cf96e56f1` |
| 新增 | `apps/web/app/api/account/character-assets/route.ts` | `62ace9b8ed632edabb41d19d515da9a33b10f4f8d5c69118468f5d8a2092433a` |
| 新增 | `apps/web/app/api/account/characters/[id]/route.ts` | `f144725a126e24f95298d8866d5f89f25458e1141539a969e50e937a26cca854` |
| 新增 | `apps/web/app/api/account/characters/[id]/versions/route.ts` | `cdae018312595e8ddff3be90dd491ab8d3f42ed0893632f2107dfe1b0356abd5` |
| 新增 | `apps/web/app/api/account/characters/route.ts` | `1028052167315ac943facfa5b5fa5798c5cb1fdc34744d71d608525b9c4f8771` |
| 更新 | `apps/web/app/api/uploads/route.ts` | `966dc4ef94de34f076bfaf4bd2ba877363b1608ab9b5501c2f3cefce0c9178eb` |
| 更新 | `apps/web/app/api/v1/assets/route.ts` | `0f1c9c622a1e03b13dfe55b089b67bb192691ab9d78303ae4b7f3f7d3689f30e` |
| 更新 | `apps/web/app/api/v1/capabilities/route.ts` | `ea306aa7640d6439b7b94e16b521fe2e99426dc346cf97cba8cb1a75a5388623` |
| 新增 | `apps/web/app/api/v1/character-assets/route.ts` | `2a6eff2d28a67d8e1a6aa2a9ba1c3a6cf78d926ec5253f4de3a16769dec75bc7` |
| 新增 | `apps/web/app/api/v1/characters/[id]/route.ts` | `6c6ce82d15e15c53dd799df75a2b5a183949556dd6a8d724a712b23662df7efd` |
| 新增 | `apps/web/app/api/v1/characters/[id]/versions/route.ts` | `f4e5aab56604d7dac8e04dcd25ea02efbd61a3e03fd594b428bda739eecdb289` |
| 新增 | `apps/web/app/api/v1/characters/route.ts` | `08d29a2bddd7c7c033022cbfbe70ef0b83d6cc120b83480c810711d81f665745` |
| 更新 | `apps/web/app/api/v1/video-jobs/route.ts` | `db2f0e8c9f468da039a57e9e2dcb10b5cfc184c33829771e1fe4618e09877e7b` |
| 更新 | `apps/web/app/api/videos/projects/route.ts` | `5751865be431ed401b36a73eeb2618082694132ef9c614bbbf2aa99645fca07f` |
| 新增 | `apps/web/components/account/CharacterLibraryManager.tsx` | `35fc1a746e1d71517cc1872279c212c6b4af76763342fdea74e72b5c8282393c` |
| 新增 | `apps/web/components/account/CharacterSaveDialog.tsx` | `f440c48ef8eed19a9a1e55c04b0ca77527eb0e999fbed15d4c98c69b089eb799` |
| 更新 | `apps/web/components/account/VideoDeliveryPanel.tsx` | `6bbe73e74ec7dbdff43a649670fa2f318b41eba3060eb97bf02d33b624fb04c0` |
| 更新 | `apps/web/components/account/VideoJobManager.tsx` | `99ac58cf052f15a6ad889cb63b4e29089d7322660f70638d7720c0d52c46db72` |
| 更新 | `apps/web/components/account/VideoTemplateManager.tsx` | `f2ed9fbad2ee299166c334f6785527580733b98da7c7f4a5d8bc8739517d64d7` |
| 新增 | `apps/web/components/account/character-ui.ts` | `ce9a1b20056da5ff8643f4594417fa8d9367767c57f850ca8a66959e3b04b414` |
| 新增 | `apps/web/lib/assets/image-content.ts` | `f84fdc0072440e4df43eaca8619ffd14f76f24c42796aaab340e8ddb5ff61e71` |
| 新增 | `apps/web/lib/assets/image-upload-http.ts` | `6f63e95c6a7be761a027c1c7bed2b365a70c81e562a88b6eb71363984ae79ed5` |
| 新增 | `apps/web/lib/characters/bindings.ts` | `ad8163265a1799048e5c61f5fbf7b037301e74b2c4d3b043e3c8d2f0e9bf3740` |
| 新增 | `apps/web/lib/characters/contracts.ts` | `4be20a3b2d9254da04acd9812edb80289c50f1e509d3e58639e049673cb15c54` |
| 新增 | `apps/web/lib/characters/http.ts` | `31b2c8c79e11855f5fe12df00a7620afb67374e5506c5f22ddb1f36cc7708ff2` |
| 新增 | `apps/web/lib/characters/service.ts` | `f973dc499433bf82c2cd7bea1860c8ddffb22e5f34a0eb85646214edcfc77be7` |
| 更新 | `apps/web/lib/mcp-tools.ts` | `6da25a2ce34de6621164930411615cc6b8a8f890931913a524c72835e906bcbb` |
| 更新 | `apps/web/lib/storage.ts` | `3f8759f859c07b1d628e1dd12c15e1d1c2f1a2115b3ac2c043db1f136ba673a4` |
| 更新 | `apps/web/lib/video/delivery-service.ts` | `e80292fbb158b8c247b9667e29d7b34dc8d5db56c8ac1bfd2498008c88ee37b4` |
| 更新 | `apps/web/lib/video/job-quota.ts` | `e61bd0cfc2bcf2f013702369c30d020452f1c6a78b4c41b72a0c7c09ea640b22` |
| 更新 | `apps/web/lib/video/reference-inputs.ts` | `2ffc073c462794dc3d352e671c39046f66b0b3e2643242a7ba642e6afcfd6fce` |
| 更新 | `apps/web/lib/video/six-reference-plan.ts` | `550ad826e125fcd678c1f8d5030ae8341c62b85efb8fcd38d56f94247103eed3` |
| 更新 | `apps/web/lib/video/sixref-processor.ts` | `519fb7f459e88d505fb5a38e6bbd7181837bc6bf62636d11e0cfa0f0ccc8a572` |
| 更新 | `apps/web/lib/video/template-contracts.ts` | `760f10e0f752238febe30868b17fc298bd7d73cf4805504ff6c82f3457a7eb38` |
| 更新 | `apps/web/lib/video/template-service.ts` | `ff2fffba53b9a5a1032e8c7ee714b184d24655fa475d257a289ee42c0d8bc342` |
| 新增 | `apps/web/prisma/migrations/20261016010000_character_library/migration.sql` | `4511f348a3a30c875d3fe18a1c39d4df61dc6c82451d74aa277ae9d84db507b1` |
| 更新 | `apps/web/prisma/schema.prisma` | `3ed757c8e1cfdcabdeae1880b4d2dc5d1587a8d03b67567a82d3836ba1ea3389` |
| 新增 | `apps/web/scripts/backfill-image-content.ts` | `388612c142082abb47dfd0bb5c1b15464025a4760aab2234bcc10609d952f242` |
