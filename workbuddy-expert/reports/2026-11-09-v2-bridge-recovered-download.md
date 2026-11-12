# v2 bridge 恢复与单次下载回执

- 日期：2026-11-09（Asia/Shanghai）
- 项目：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103
- budget_root：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\budget
- request_id：kids-source-visible-20261108-seg-1-v2
- LampStage video_call_id：vc_c1bc38f3487911988545f87d57923dccaa47daa0937be9842c70867d2b7889b1
- 第三方 task ID：unknown

## 执行

- 通过交互式 stdin 恢复现有 lampstage-customer-video bridge；未修改 mcp.json、未创建连接、未关闭 drama/短剧项目、未换包。
- 未重新 poll；未 prepare、submit、生成、重试、重新上传或启动 seg-2。
- bridge 恢复后只调用一次 vrd_download_video，原 request_id 不变。
- 下载返回成功，generation_authorized=false，candidate_acceptance=pending_local_review。

## 远程输出与最终文件

- 远端输出 SHA256：06d67e7469fc12e051b14663d0ba6ccae39cf5772aa03813e4f0f021b4b709f5
- 最终文件：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\candidates\seg-1\kids-source-visible-20261108-seg-1-v2_06d67e7469fc.mp4
- 最终文件字节数：4414503
- 最终文件 SHA256：06d67e7469fc12e051b14663d0ba6ccae39cf5772aa03813e4f0f021b4b709f5

## 本地媒体校验

- ffprobe exit=0
- duration=6.583333 s
- width=720，height=1280
- fps=24/1
- frame_count=158
- audio stream=true
- ffmpeg decode exit=0
- workflow 本地状态：output_verified
- 输出仍为 pending_local_review，未宣称内容审片通过

## 计费与重复动作

- 本次下载未观察到新增扣费；未读取或输出账本正文。
- retry_attempts=0；没有重试、重复提交、再次生成或重新上传。
- 本回执不启动 seg-2，不改变预算或 Token。

状态：bridge_recovered_and_v2_download_verified_pending_review。
