# D2 WorkBuddy 实测接续包

这是当前版本的安全接续文件，替代旧的 staging 指令。它只描述已冻结本地输入和真实宿主动作，不代表 prepare、quote、submit 或生成已经发生。

## 当前运行包与基线

- 当前完整 candidate 包：`.codex-tmp/opencode-rework-20261104/c3-staging-full/releases/lampstage-creative-expert-0.12.2-vrd-dev.1.zip`
- candidate SHA256：`53413fb3715746d42e751ec35b2cdf4c8a056ecb044b289bea1959a0a7b8c3ca`
- candidate manifest：`.codex-tmp/opencode-rework-20261104/c3-staging-full/releases/lampstage-creative-expert-0.12.2-vrd-dev.1.manifest.json`
- 当前批准基线包：0.12.0，SHA256 `453a4dbce6452f5face9275322a89ed31edb4dc87a0c3b2c65be3ba2eec84fff`
- 0.12.0 已离线验证 `verified/installed=false/online_verified=false`；candidate dev 版本不在历史发行验证器白名单内，必须先由包所有者审核，不安装或覆盖现用专家。

## 冻结项目与真实输入

- project：`project-6e5ad373465f46a9bd987c71d8f9d060`
- revision：`revision-02b33c16f36e47b8923f04b41d465315`
- source SHA256：`031af9a662abaa50d3e3c5fd27f9ed3f248dc164f0abd0f9441c64b02b20566f`
- guide seg-1 SHA256：`5f79563a4761bcd7b20e5a53a3c5eac826f563ae120ea6e1347dc51efcf3200c`
- guide seg-2 SHA256：`e13c33d1e56763015c2029a5f4e9f8e3bf47ce173b7804dbcc6755e23d21aea4`
- seg-1 prompt 原 CRLF SHA256：`dc2d072cbab74f8223d29443dfc3e5ab01c6d89d3e2c76dd6f225af414b9dd0d`
- seg-2 prompt 原 CRLF SHA256：`09f02d22ed22b1c9f5ae373e4dafe73a94f8ed3364a7e8978c0d805d0427076f`
- 六参考顺序固定为：`start_state_seg-N.png` → `identity_01b_closeup.png` → `identity_01.png` → `product_01.png` → `product_02.png` → `identity_02.png`
- 本地 validator：exit 0、`ok=true`、`errors=[]`、两段 `ready_for_review`、`generation_authorized=false`
- 两段 plan review：当前记录为 pass；source review complete；audio 保持 unknown/本次非必需
- 所有真实远端 project/revision/guide/task/artifact ID：`unknown`，必须由真实客户工具核验，不用本地 ID 冒充

## 宿主加载与核验

1. 在 WorkBuddy 原生入口加载 candidate 包到独立 staging，不覆盖现用专家；记录宿主版本、加载路径、每个实际运行文件 SHA 和工具发现结果。
2. 运行包内 validator 与 plan-review 检查，核 project/revision、三媒体 SHA、六参考顺序、两 prompt CRLF SHA。
3. 核当前宿主是否有正确的 `vrd_prepare_platform_video` 或等价客户单次请求工具；旧 create/prepare/render 链不是替代入口。
4. 如果包版本、认证、工具、远端 guide 归属、权利或完整播放/真人审阅入口任一不满足，停止在 prepare 前，记录具体缺口；不拼 HTTP、不提取密钥、不上传替代媒体。

## 单次执行合同

- 总预算上限 20 Token；seg-1 6 秒最多 10，seg-2 5 秒最多 10。
- seg-1 最多一次；只有 seg-1 技术、动作、人物商品、可见末态和切镜检查通过，且与 guide2/start_state 无实质冲突，才允许 seg-2 最多一次。
- 不自动重试；`delivery_policy` 缺省；unknown 只查询原 request/task ID，绝不重投。
- prepare 必须返回准确 quote、request_sha256、真实远端 ID 和实际包/输入绑定；没有这些字段不进入 submit。
- 超过单段10或总计20、prompt截断、guide/参考顺序/SHA不符、发生未知提交痕迹，立即停止。
- 音频写 `unknown`，不要求重复听音；不能用抽帧、metadata 或 ASR替代完整播放和真人审阅。

## 回执格式

返回：宿主版本/加载状态；candidate package SHA；validator/plan-review命令与结果；本地 project/revision；真实远端 ID/SHA（未知写 unknown）；request_id；request_sha256；quote；实际消耗；artifact/version/SHA；技术/动作/人物商品/末态/切镜证据；audio=unknown；continue/stop 原因。不得写 `accepted`，用户最终内容接受仍独立记录。
