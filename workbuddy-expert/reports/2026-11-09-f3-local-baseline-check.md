# F3 本地离线基线检查回执

执行：2026-11-09 10:36–10:45（Asia/Shanghai）· WorkBuddy 专家｜执行与证据
范围：只读、离线。未调用平台（provider）、未 prepare/submit/生成/下载/重试/重连/上传/换包/生产修改，未读取凭据或账本正文。

## 一、入口搜索

搜索根目录（3 个）：
- `C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next`
- `C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp/workbuddy-expert`
- `C:/Users/boss0/.workbuddy/plugins/marketplaces/my-experts/plugins/lampstage-creative-expert`

使用命令：`Glob **/check_*.py`、`Glob **/*baseline*`、`Glob **/{validate,verify,package,check}_*.py`、`find … -name "*bridge*" -o -name "check_baseline*"`、`grep -rln "manifest|vrd_check_connection|readiness|call_record"`。

| # | 要求入口 | 结果 | 真实路径 |
|---|---|---|---|
| 1 | `scripts/check_baseline.py` | **NOT_FOUND** | 两个根目录均无此文件；`**/*baseline*` 只匹配到 docs/tasks 与历史 stdout 快照 |
| 2 | `scripts/check_connection_budget.py` | FOUND | `lamp-saas-mvp-next/scripts/check_connection_budget.py`（2026-11-05 建，C1–C4）|
| 3 | manifest 逐文件校验入口 | FOUND（两处） | 发布级：`workbuddy-expert/validate_expert_release.py`（需 `--archive/--source/--manifest/--expected-sha256/--expected-version`）；安装级：`workbuddy-expert/validation/verify_vrd_host_import.py`（可传目录参数）|
| 4 | bridge 单组检查入口 | FOUND（两处） | `workbuddy-expert/validation/verify_vrd_host_import.py` 内“连接器声明三项齐备”；`lamp-saas-mvp-next/scripts/check_connection_budget.py` 的 C1/C2 |
| 5 | authenticated / readiness / budget / call_record 只读入口 | FOUND（分类不同） | budget、call_record：`vrd_budget_status`、`vrd_call_record`（纯本地读取）；authenticated、readiness：仅 `vrd_check_connection`（**需联网**）|

未自行创建任何重复实现。

## 二、F3 四项检查

| 检查 | 判定 | 证据 | 失败负责人 |
|---|---|---|---|
| 连接预算 | **FAIL** | C1 PASS（常驻 2/4、临时 0）、C2 PASS（2 组无重复）、**C3 FAIL：存活进程 2 > 启用 stdio 条目 1** | 执行 2026-11-08 21:38 配置收敛者 |
| customer bridge 恰好一组 | PASS | `lampstage-customer-video` 启用条目 1 条；包内 `.mcp.json` 声明恰为 lampstage / lampstage-customer-video / lampstage-local-upload | — |
| 文件数与 manifest 逐文件一致 | PASS | 安装 69 = manifest 69 = current.json 69；缺失 0、哈希不一致 0、额外文件 0；manifest 文件自身 SHA 前 8 位 `32eae0be` 与 current.json 一致 | — |
| 只读握手四项 | 2 PASS / 2 NOT_RUN | budget：PASS（本地，见下）；call_record：PASS（本地，见下）；authenticated、readiness：**NOT_RUN**，两者必须联网，与本工单“禁止调用平台”冲突，按禁止优先 | 统筹（需澄清范围）|

### 握手的实测值

- budget：`authorization_id=kids-source-visible-realtest-20261103`，max 20 / committed 10 / reserved 10 / **remaining 0**，video_attempts 2 用 2 剩 **0**，unit Token。
- call_record（v1）：`state=remote_observed`，remote `completed`，`output_sha256=b47de522…`，billing charged 10，next_action `download`。
- call_record（v2，本轮新增发现）：`state=remote_observed`，remote **`queued`**（最后轮询 2026-11-08 23:21:12），charged 10，next_action `poll`。

## 三、两项基线漂移（超出四项但必须报）

1. **current.json 与账本不一致**：文件写 `test_budget_remaining: 10`、`submit: 1`、`generation: 1`；实测 remaining 0、两笔各扣 10、`requests/lampstage/` 下存在 **两个** request（v1 与 `…20261108-seg-1-v2`）。jobs.jsonl 73 条事件（prepared 2 / submitting 2 / remote_observed 68）。→ 负责人：统筹（current.json 未随 v2 更新）。
2. **存在未收尾的在途请求**：v2 远程 `queued`，最后观测 23:21；距今约 11 小时无新轮询。按工单不得 poll，故当前真实状态为 UNKNOWN。→ 负责人：WorkBuddy 专家执行（需授权后续动作）。

另注（风险，不计 FAIL）：`~/.workbuddy/mcp.json` 于 11-08 21:38 被收敛，`lampstage`（远端图片/人物/账户）与 `lampstage-local-upload` 两条已删除，其能力在宿主重启后不可用；PID 15444（`lampstage-http.mjs`）仍存活但已无配置归属。→ 负责人：网站/宿主负责人。

## 四、验收三件套

1. **实际运行回执**：`python scripts/check_connection_budget.py` → 输出见第二节，退出码 1；`python validation/verify_vrd_host_import.py <active>` → 14/15 通过，唯一 FAIL 为 `FILES.sha256.json` 基准缺失（路径 `integration/stage-director-0.2.6-20261031/builds/lampstage-creative-expert-0.12.2-vrd-dev.1-775212cdfa2a2f8d/FILES.sha256.json` 不存在），属基准文件缺失，非安装缺陷。
2. **不一致副本 FAIL 回执**：副本 69 文件，`README.md` 追加 1 字节（2118→2119），逐文件比对得 `哈希不一致: 1 ['README.md']`，判定 FAIL（符合预期）。
3. **临时副本路径与处理**：`C:\Users\boss0\AppData\Local\Temp\f3-inconsistent-copy-20261109`，验证后已 `rm -rf` 删除，复查不存在。

## 五、结论

F3 本地基线 **未通过**：1 项 FAIL（连接预算 C3）、2 项 NOT_RUN（需联网的 authenticated/readiness）、2 项额外漂移（current.json 落后于账本、v2 在途未收尾）。文件与 manifest 完整性、customer bridge 单组均 PASS。
