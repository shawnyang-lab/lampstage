# D2B持久身份与桌面登录执行计划

准确范围见 `tasks/LAMP-AGENT-DESKTOP-D2B.md` 及后续 `tasks/LAMP-AGENT-DESKTOP-D2B2.md`。B1与B2均已完成本地验收，未接生产登录或商家发行。

1. 主线程发布逐记录异步事务契约及四表schema/SQL，保持旧26项协议行为。
2. PG适配与PG测试分别交不同子代理，新文件互不重叠，主线程改核心与内存适配。
3. 主线程检查原行为、schema离线校验、真实隔离PG多client验证与必要旧表兼容，所有DB/全局检查串行。
4. 独立只读审查后处理可证实问题、保存哈希与真实日志、更新控制单。
5. 基于真实持久版本继续B2：独立HTTP/CSRF宿主、Host临时loopback/state/PKCE、DPAPI私有grant、单飞刷新和不确定恢复、Electron系统浏览器意图、可信UI状态与账号epoch；先补共享文件准确授权，再实现与真实桌面验收。

## 当前进度

步骤1–4的B1持久仓库部分完成，主线程实际51项Node测试统计、全局typecheck与离线schema校验通过；独立审查指出的闲置策略缩短问题已用PG红绿回归修复。完整证据见同日D2B1报告和CONTROL56。

步骤5已按B2独立准确规格完成：HTTP/CSRF与真实系统浏览器、临时loopback/PKCE、Host私有DPAPI、单飞刷新/不确定恢复、账号epoch和安全UI贯通。真实A授权→退出进程→重开刷新/me恢复→登出→B授权→最终登出通过，保持原1件离线作品。最终桌面构建和网站typecheck通过，本批进程/监听/隔离PG已清理。证据见同日D2B2报告与CONTROL57。下一步为D2C单次流式模型网关规格，D2及整体产品仍未完成。
