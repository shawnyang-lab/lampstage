# 正式 source_audio_scope 修订兼容候选回执

日期：2026-11-10（Asia/Shanghai）  
工作区：`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next`  
分支：`codex/opencode-longrun-20261104`  
状态：候选修复已完成离线验证，未安装、未切包

## 改动

- 修改 `workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/source_audio_scope.py`。
  - 保留原 `revision-02b33c16...` 的固定白名单行为。
  - 新增 `revision-f4390a5c...` 的独立证据、source 和两份 guide 路径/SHA/时长白名单。
  - 未把 audio unknown 放宽为通用规则；未知项目、未知修订、证据重绑或媒体改写仍返回失败。
- 修改 `workbuddy-expert/validation/test_source_audio_scope.py`，增加新修订独立绑定回归；旧行为测试继续保留。

## 实际验证

```text
python -B -m unittest discover -s workbuddy-expert/validation -p test_source_audio_scope.py -v
Ran 17 tests in 0.502s
OK
exit=0

python -m py_compile workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/source_audio_scope.py workbuddy-expert/validation/test_source_audio_scope.py
exit=0

git diff --check -- workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/source_audio_scope.py workbuddy-expert/validation/test_source_audio_scope.py
exit=0
```

对当前 seg-2 离线副本运行正式 `validate_plan.validate`：

```json
{"ok": true, "errors": [], "ready_for_review": ["seg-1", "seg-2"], "generation_authorized": false}
```

同一副本通过正式 CLI `validate_plan.py --project <副本> --plan <副本>/edit/production-plan.json`，退出码 `0`，输出与上面一致。

## 边界

- 仅候选文件和回归测试；没有复制到 active 安装目录，不改变 manifest/archive 指纹。
- 没有 prepare、submit、上传、下载、生成、重试、预算变更、连接变更、生产发布或文件删除。
- 用于复刻目的未触碰 Hypit 源码：否。
- F3 环境基线仍为既有 `connection_budget=FAIL`、宿主回执 `FAIL/UNKNOWN`；这不由本候选修复改变。

