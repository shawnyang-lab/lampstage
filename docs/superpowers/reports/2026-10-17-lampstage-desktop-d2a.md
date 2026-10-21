# Lampstage D2A本地身份协议验收

日期：2026-10-17。依据用户已接受的桌面总设计与CONTROL54。**本批26项身份协议测试和网站全局typecheck通过；尚未实现实际桌面登录，D2整体未完成。**

## 已落盘

`apps/web/lib/desktop-auth/` 新增 contracts、validation、crypto、memory-repository、service、index 与 README，共7文件；专项测试在 `apps/web/scripts/tests/desktop-auth-core.test.ts`。无默认网络、cookie、数据库或环境读取。旧网页/Expert/三专项、D1桌面、schema、routes、包锁保持本批未改。

新核心完成S256授权码的一次交换、固定loopback回调、当前scope校验、短期access、refresh一次轮换/重用检测、家族与设备撤销，以及摘要存储和事务引用隔离。输入在首个await前复制，错误只返回固定代码；撤销在事务提交后再返回拒绝，避免回滚已发现的重用。

新内存仓库只用于协议测试，具有容量上限、过期清理、串行事务和throw/Promise回滚。refresh历史保留到家族绝对到期。后续PG需单独设计按记录锁定/原子写入，不可将此state整体存为生产fallback。

## 实际验证

| 统筹实际运行 | 结果 | 原始证据 |
|---|---|---|
| `tsx --test scripts/tests/desktop-auth-core.test.ts` | 26通过、0失败、0跳过、退出0；528.8524ms TAP统计 | `.codex-tmp/commerce-agent/desktop/d2a/core-tests-final.log` |
| `npm run typecheck`（apps/web） | `tsc --noEmit`，退出0 | 同目录 `website-typecheck-final.log` |
| 独立安全/正确性只读审查 | 无剩余可证实P1/P2 | 实际native agent `desktop_d2a_auth_review` 运行记录 |

源码/测试SHA256与字节数保存在同目录 `acceptance-manifest.json`。测试使用合成身份和令牌；断言不输出完整令牌，仓库快照验证无原始code/access/refresh。没有读取或验证真实账号凭据。

覆盖正常登录协议、错误证明不消耗code、不授权重放撤销、并发交换与刷新、权限下降和账号消失、scope边界、跨账户设备隔离、取消/晚到刷新、闲置/绝对到期、容量与历史保留、严格输入与引用逃逸、固定错误和摘要存储。第一个异常用例夹具漏注入fake时钟导致1次失败；补一致时钟后仍保留原断言。相关初始日志完整保留。

## 分工与限制

三项只读接缝盘点实际参数均为 `gpt-6-sol / medium / fork_turns=none`；测试子代理实际同参数，交付18项。主线程接管后补8项、执行验证并最终验收。安全审查实际 `gpt-6-astra / high / fork_turns=none`，没有写文件或跑全局检查。主线程模型/推理配置未改变。审查初报的JS正则末尾换行问题已按官方规范撤回，主线程追加真实拒绝回归确认。

未运行数据库、桌面应用或真实worker；无依赖安装、付费调用、生产迁移、部署、commit/push。未为复刻目的触碰Hypit源码，未覆盖其他工作区改动。D1已经通过且未变化的构建不重跑。

下一批D2B须先写持久身份、HTTP/CSRF、系统浏览器loopback、Host单飞刷新与DPAPI接线准确规格。商家界面与实际浏览器登录尚不可用；之后仍有单次流式模型网关、确定性图片事务与真实桌面隔离闭环。没有新用户操作要求。
