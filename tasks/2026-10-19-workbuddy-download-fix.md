[待验收]
# WorkBuddy 试用专家 Node22 产物下载修复

## 授权与目标

用户授权统筹修复工程缺陷并让原 WorkBuddy 对话继续完成复刻；真实首段已完成，但专家下载返回 local_or_network_failure。修复公开客户端，发布、安装0.1.5，保留原任务及连接，取回原输出后实际审片，不重新生成。

## 范围与边界

仅修复 api-tools.mjs 的固定地址 DNS lookup 回调兼容性，新增真实 Node22 网络/TLS 回归验证，更新版本、公开说明及冻结包。固定公网地址检查、TLS 验证、远端地址检查、大小/超时/重定向限制不得放宽。不访问密钥、私有缓存、受限 Hypit 源码或被拒目录。无第三方依赖、schema、migrate、commit、push或服务端部署。

## 验收

旧代码可复现 RED，新代码 GREEN；相关测试、包校验、项目规定检查通过；14个公开文件正常官方校验/注册并与发行 manifest 一致，凭据存储不访问。真实 WorkBuddy 工具回包0.1.5并成功取回原 vc_54f53fa8191c52a473715d83c6247a05b84759dfa6d6011d6b0b61035a98b07d 的输出。下载通过不等于内容通过。

## 执行记录

实际委派 download_lookup_fix：gpt-6-sol / medium / fork none，只改 api-tools.mjs 与其测试；download_security_review：gpt-6-astra / high / fork none，独立只读审查同一修复。主代理负责版本、打包、安装和原生验收。子代理报告 Node22 all:true 回调旧代码返回字符串，新代码按契约返回地址数组；本地 net.connect 与有 CA 验证的真实 HTTPS 测试通过，完整 API 测试27/27。主代理待复核并记录实际输出。

用于复刻目的触碰受限 Hypit 源码：否。密钥读取：否。生成模型新请求：0。

主代理实际验证：专家客户端42/42、包测试9/9、typecheck exit0、video:test main292通过/24跳过/0失败及adapter13/13。冻结0.1.5 ZIP SHA cc482419b09e0a40041cb4c4edfa33e91594a23037c82f4d8322aa72c645d5c5；14公开文件与source/installed匹配，官方validate/register成功。原生旧进程contract0.1.4，通过正常MCP连接管理重连一次后原会话真实contract0.1.5，trial_download_output成功。主代理独立读取原已下载产物，SHA与平台完全一致，ffprobe107帧/24fps/704×1280/4.458333秒，证明真实下载链路恢复。

内容验收不通过（套袖动作缺失、裤子重复），属于视频内容关口，不是下载修复未解决。原A保留失败样例；完整制作继续在overnight任务，不以下载通过称成片成功。证据位于.codex-tmp/workbuddy-download-fix-20261019/验证记录.md和overnight目录a1-native-output-review/。
