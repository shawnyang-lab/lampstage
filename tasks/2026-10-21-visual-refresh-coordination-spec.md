[待执行]
# SPEC S5：视觉优化协同（Open Design 产出的合入规则）

日期：2026-10-21
对应 PRD：[主PRD](../docs/product/2026-10-21-lampstage-platform-prd.md) §1网站职责、§6保留已有设计；账户可靠使用关联CR08。
背景：用户正在本机用 Open Design 做网站视觉优化。本对话的 API Key 改动（S1）和另一个对话框的视频工作都还没提交，三方可能会同时改同一批文件。

> 上述为10-21背景。当前[C02](2026-10-25-c02-account-spec.md)已由[第二轮派单](2026-10-25-round02-dispatch.md)明确把account/developers/help三个页面的限定业务与文案修补交给04窗口；以该特定分派覆盖下方旧归属，不扩大到样式重写或其他文件。其他已有视觉成果继续保全。

## 1. 文件归属（避免互相覆盖）

| 区域 | 由谁负责 | 规则 |
| --- | --- | --- |
| `apps/web/app/globals.css`、`tailwind.config.ts`、`components/site/**`、`components/ui/**`、`app/page.tsx`、`app/developers/**`、`app/help/**`、`app/privacy/**`、`app/terms/**`、`public/` 下的展示素材 | Open Design 视觉优化 | 可以改样式、布局、文案；不改 API 调用和数据结构 |
| `app/account/page.tsx`、`components/account/**`、`components/auth/**`、`components/credits/**` | **业务逻辑负责方** | 视觉方只能改 className、样式变量和静态文案；`fetch`、状态和事件处理一行都不能动。确实需要改结构时，先出设计稿，由业务方实现 |
| `app/api/**`、`lib/**`、`prisma/**` | 业务逻辑负责方 | 视觉方不要碰 |
| `app/admin/**` | 业务逻辑负责方（S2 会在这里新增号池页面） | 视觉方只改样式 |

## 2. 设计约束

- 沿用现有的 CSS 变量名（`--color-*`）。改颜色时只改变量的值，不改变量名，这样账号页、弹窗等现有组件会自动跟着变。
- 保持深色主题（`d1200f1`）的基础对比度。正文对比度不低于 WCAG AA。
- 首页定位文案以 `PROJECT_CARD.md` 顶部为准：WorkBuddy Creative Expert + AI 内容/媒体 API 平台。**不要回到"灯具场景图工具"的定位**；灯具只是示例。
- 不要把还没上线的能力当作已有功能展示，例如号池、新的视频计费、桌面端。
- 首页的展示素材如果是 AI 生成的示例，要标明，不能冒充客户的真实成品。
- Open Design 本体是 Apache-2.0，部分子组件是 MIT。直接复用其模板或代码时，按 `THIRD_PARTY_NOTICES.md` 第 5 节登记（参见 `docs/knowledge/2026-10-16-opendesign-reuse-and-license.md`）。

## 3. 合入验收

- 视觉方交付时，附上改动的文件清单和 390 / 768 / 1440px 三种宽度的截图。
- 业务方复核：
  - typecheck 和 lint 通过；
  - 账号页的 API Key 生成、复制、重置、修改、停用、删除，以及充值弹窗、登录弹窗都能正常交互；
  - `git diff` 里没有 `lib/`、`app/api/`、`prisma/` 的改动。
- 如果视觉稿和 S1 的账号页有冲突，以 S1 的逻辑为准，再把视觉样式补上去。

## 4. 红线

不 commit、不 push、不部署；视觉改动和业务改动分开提交（见 S0 的分组）。

## 执行记录

（执行者追加）
