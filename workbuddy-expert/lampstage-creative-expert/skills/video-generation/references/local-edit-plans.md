# 局部编辑与修复计划

局部编辑计划是纯数据对象，用于描述一次有边界的修复或变体。它不执行像素编辑、跟踪、遮罩、渲染、上传或 Provider 调用。

计划至少包含：

- 不可变父版本 `id/version/hash` 与新子版本 `id/version/parentVersion/parentHash`；
- 帧率和总时长，以及编辑区间、上下文区间和重新插回区间；
- 0–1 归一化 `x/y/width/height` 区域；
- 遮罩来源及 `planned/review/blocked` 状态；
- 跟踪状态 `verified/observed/unknown/unsupported` 和跟踪缺口；
- 永远为 true 的 `productProtection.locked`；
- 音频策略、父子片段哈希和 `changedClipIds`；
- `status=planned` 与来源记录。

任何区间越界、父哈希缺失、商品保护未锁定、跟踪未知却被写成 verified、或子版本没有父版本关系时停止。局部计划通过只代表结构完整，不代表区域编辑已执行或视觉结果已验收。
