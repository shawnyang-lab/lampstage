# C0–C5 后唯一下一步

1. 统筹复核 C-REPORT、C0 recovery manifest、C3 package/staging manifest、C4 formal staging manifest 和 C5 未提交逐文件台账。
2. 网站负责人/统筹先审核 C4 candidate policy 差异；没有批准前不把候选 formal stage 作为生产输入。
3. WorkBuddy 后续由用户手动发送 `staging/workbuddy-instruction.txt`，在原生入口核验包版本、认证、远端 guide ID/SHA 后仅执行一次 prepare；不满足即停。
4. 不重传 guide、不重投 unknown、不新增预算外任务、不部署 retry@2、不覆盖现用专家。
