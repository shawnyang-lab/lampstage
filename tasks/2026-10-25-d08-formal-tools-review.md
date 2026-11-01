[验收卡：01发送后执行]
# D08：正式构建输入工具独立验收

05只读固定源码F=R/.codex-tmp/round06-review/formal-build共12项，manifest SHA256=bc82846633c395043d22914c9acec1dd246b7cd0b9edb400f8a7968fcadac190。01已逐项复算最终交付SHA后复制，已读完整报告和主要代码。只新增D08-formal-tools-review.md及.codex-tmp/round08-D/formal-tools自有证据，不改业务/工具/测试或固定输入。当前A02a/B03交付尚未齐，此卡先行，下一验收由01另发。

检查来源为formal-stage-prep的before/最终增量/测试/类型日志和context-04。context-04固定manifest=74698ad8f200abef5b294af928d3a657b7b1762c14408925e099f0990d6d6dcf，只有工具验证意义；其业务输入是旧B02b overlay并有显式schema/billing合同覆写，不能当最新业务或最终发布。全部路径与证据来源在COORD-formal-stage-implementation.md明确。

## 独立检查

- 核12项固定哈希、实际变更边界、默认Dockerfile/根ignore/锁文件未改证据，review逐文件policy、新Dockerfile、脚本投影及生产tsconfig。8旧模块及旧worker在运行和type/resource图均不可达，不能靠exclude或transpile抹边；未知第一方依赖/资源必须拒绝。
- 抽验新目录/拒绝覆盖、缺文件/未知文件/禁止文件/链接或路径逃逸/同大小写冲突/复制中变化后不可ready，验证只输出显式清单，无glob全放行。使用自身新合成目录，不读个人库/真实.env/vendor实现。
- 重点独立核生成Dockerignore：父目录放行后重新排除子项的顺序、未知同级/深层文件及Next方括号路径；现有工具只有离线匹配模型，没有真实Docker实测，保持该限制。不得为验证自行启动daemon/WSL或安装Docker依赖。
- 离线typehost只读允许第一方与已有第三方依赖，缺模块不得回落仓库。核context03→04编译文件一致证据；不要把使用新Windows Prisma声明检查旧stage schema写成Linux生成已验。只抽一组独立恶意缺失模块或type-only旧import负例即可，不重复299文件全量编译。
- 自带纯Nodeverify对冻结context-04可实际只读运行一次；任何改写测试只在05新目录复制合成fixture，不能改旧context以制造失败。副本若依赖node_modules只显式解析现有工具库，不把当前移动业务源码导入成固定源码。

原报告50stage/6定向/11旧回归有重叠，核真实日志而不相加。Windows权限导致symlink/junction未能实施须明确，不用mock宣称OS验证。实际Docker/Next/build/layers/运行/来源资格都未通过，此批可以限定接受“构建工具”而不能接受“正式目标”。

有问题给精确P级、固定文件行号、最小可复现条件与最小修复范围；没有问题明确证据支持的范围。无需展开网站业务或无关安全审计，不对受限上游做复刻调查，不联网/生成/安装/部署/数据库/WorkBuddy。完成报告即收口，01负责最终判断与后续接线。
