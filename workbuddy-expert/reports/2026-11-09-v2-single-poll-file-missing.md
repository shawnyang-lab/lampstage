# v2 单次轮询 FILE_MISSING 回执

- 日期：2026-11-09（Asia/Shanghai）
- 状态：`FILE_MISSING`
- 本轮动作：未执行平台轮询；未调用 `vrd_follow_platform_video` 或等价入口。
- 未执行：prepare、submit、生成、重试、重新上传、下载、创建/重连连接、seg-2、Computer Use。

## 用户指定目录

用户授权指令要求使用：

```text
C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-source-visible-test-20261103
```

只读检查：

```text
Test-Path "C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-source-visible-test-20261103"
Get-Item "C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-source-visible-test-20261103"
```

结果：目录不存在；`Get-Item` 返回路径不存在错误。

## 实际搜索

```text
rg -n --glob "*.py" --glob "*.md" --glob "*.json" "vrd_follow_platform_video|follow_platform_video|kids-source-visible-20261108-seg-1-v2|vc_c1bc38f" "C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert"
```

搜索到相似但不同的本地路径：

```text
C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\...
```

按授权要求未将该相似目录当作用户指定目录使用，未猜测、未轮询。

## 本次轮询结果

- `request_id`：`kids-source-visible-20261108-seg-1-v2`
- LampStage `video_call_id`：`unknown`（因指定项目目录缺失，未进入请求摘要/轮询流程）
- 第三方 task ID：`unknown`
- `remote_status`：`unknown`（未轮询）
- workflow 状态：`not_started_due_to_file_missing`
- 是否下载：否
- 输出路径/SHA/元数据：无
- 扣费变化：未观察；未调用平台或账本
- 重试/重复提交：均未发生

下一步需要统筹或用户提供/确认真实项目路径；在此之前不改用相似目录、不 poll、不下载。
