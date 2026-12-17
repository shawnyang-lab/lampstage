# 同源复用、局部补查与独立修订

复用的是可核的历史观察材料；本次商品、人物、场景、脚本、时长或剪裁变化仍需评估。不能继承父项目的费用授权、素材通过、候选QA或用户接受。

先 `vrd_check_connection {}`，再用 `vrd_find_analysis {library_root,source}` 查当前认证归属下的相同源字节。固定analysis_id，核档案的源片摘要、观察范围/方法、证据和历史参数。查不到或档案无效就重新完整观察；不扫描其他账户或凭个人配置猜归属。

`vrd_assess_analysis_reuse` 必填 `library_root,source,analysis_id,current_parameters_file,proposed_plan_file`，各文件与根路径均为绝对路径。当前参数和拟议计划须显式提供；历史参数由档案读取，不接受调用者伪造旧参数。根据返回的影响范围、阻塞项和recheck_items，实际查看受影响时间窗、商品/人物/场景、音频与动作，缺证据不能无条件复用。

宿主把实际补查整理为文件，`recheck_materials_file` 的JSON外层必须为 `{"recheck_materials":[...]}`，每项符合实际补查合同并绑定真实证据；`material_root` 指向这些材料根。不能把空数组、旧观察或自动生成的“pass”当补查完成。

创建子项目使用 `vrd_create_reuse_revision`，必填 `library_root,source,analysis_id,current_parameters_file,dest,parent_project,change_file,run_directory`，按需加入recheck_materials_file和material_root。dest必须为新的绝对路径；change_file明确记录本次变更及拟议计划，run_directory保存本次计量。缺补查时工具应拒绝，不删要求以绕过；所有前置满足后才创建独立子项目。

不使用分析档案的本地父子修订另有真实CLI：

```powershell
python scripts/vrd-customer/init_expert_project.py --dest "C:/work/project-v2" --parent-project "C:/work/project-v1" --change "C:/work/change-v2.json"
python scripts/vrd-customer/expert_status.py --project "C:/work/project-v2"
```

两种方式都不能称为已经完成语义补查或获得新生成授权。对子项目按[工作流](customer-workflow.md)创建独立预算、审核当前输入与提示词、一次提交，再[逐段审核](customer-review.md)。父候选可作为已核来源线索，不自动继承通过；人物固定版本改变也须重新核对实际图片。

只报告实际metrics。真实宿主无模型调用回执时model_api_calls为unknown；测试合成观察始终synthetic，不能声称减少真实模型调用、提高真实速度或质量。

## 哪些镜头需要随动

同一条片先保留一个多镜计划。所有镜头逐一填写 continuity_from，列出需要前镜结果才能成立的镜号。确认相互独立的填空数组，没看清的保留未确定状态并先补查。逐镜共用的人物图和商品图应带原始角色、素材编号和内容哈希。上一镜成片直接提供下一镜起态时另用 start_from_segment。切点相邻不保证动作接得上。

通过完整父子计划验证的本地镜头修订，只有改动 prompt、camera 或 guide_spec 且完整的静态参考没有变化时才缩小影响范围。共享动作图、商品事实、上一镜尾帧和接续关系仍会传递影响。affected_segments 按改动复核，review_only_segments 是必须额外复看的邻接镜头，可保留原字节。直接复用必须另行核对候选文件及授权。单独使用旧计划或替换商品仍按原有保守规则处理。
