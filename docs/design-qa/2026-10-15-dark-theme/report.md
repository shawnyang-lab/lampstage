# Lampstage 暗黑主题发布验收

结果：通过。正式站 https://lampstage.com/ 与 https://www.lampstage.com/ 已切换暗黑主题，恢复原有流动字标的浅色版本。

## 发布范围

- 发布提交：`d1200f16d35816ef2e5a5eef42f221d1586898c4`，共 18 个主题、页面、组件和品牌资产文件。
- 发布完成：2026-10-15 10:52:06（北京时间）；独立公网及浏览器复验：2026-10-15 14:30–14:35。
- 主背景 `#111310`，表面 `#1a1d18`，主要文字 `#f1f0e9`，按钮使用暖白色。全局声明 `color-scheme: dark`，同步调整边框、表单、弹窗、状态色和旧工作区样式。
- 字标使用原有透明白色 `lampstage-white.webm`：800×240、8 秒循环；静态回退为 `lampstage-white.svg`。没有使用被用户否决的 LS 图形方案。
- 保留既有画廊布局、图片、灯具短片；修复开发者快速开始区域在 390px 手机宽度下的横向溢出。
- 支付二维码和商品原图保留必要的白色底图，媒体本身没有改色。

## 验证结果

1. 本地 TypeScript 检查与 Git 差异格式检查通过。生产 Docker 构建通过，包括 Next.js 编译、Lint、类型校验及 44 个静态页面生成。
2. 公网 12 项检查通过，记录见 `public-verification.json`：两个域名均为 HTTP 200，发布 CSS 含暗黑主题标记；白色 SVG/WebM 与发布提交逐字节一致；WebM Range 请求返回 206；健康、能力接口及五个公开子页面正常。
3. 生产首页与开发者、账户页面在 1440×1000 视口下无横向溢出。首页、开发者、帮助、账户、隐私政策和用户协议在 390×844 下的 `scrollWidth` 均为 390。扫描这些页面未发现残留大面积浅色 UI 面板。
4. 生产 Logo 视频 `readyState=4`、`paused=false`、时长 8 秒。启用减少动态效果后，视频节点移除，白色 SVG 已加载且 opacity 为 1。
5. 点击灯具短片后自然播放至 `currentTime=8`、`duration=8`、`ended=true`、`readyState=4`；Escape 正常关闭弹窗。
6. 登录弹窗背景为 `rgb(26,29,24)`，输入框为暗底浅字。手机切换英文并展开导航后无溢出；四个菜单链接可见。未提交登录、注册或密钥表单。
7. 浏览器无 JavaScript pageerror。账户页未登录时的 `/api/account/api-keys` 401 为预期鉴权响应，已单独确认，不将其归类为页面异常。
8. 主代理已视觉检查桌面首页、开发者页面、手机首页，以及登录弹窗和英文菜单截图。

## 保护现有服务

- 发布前将线上 271 个应用源文件与当时运行的 web 容器逐一比较，确认一致；发布前后核对 257 个非主题源文件与配置哈希，均保留。
- 仅重建并替换 web。worker、数据库及 edge 容器实例未变化；六参考图能力接口仍在。本次没有迁移数据库、创建付费生成任务或修改账号数据。
- 新镜像：`sha256:f5dd14bfd400114b2e8e1d64a530fa4dc3dadd41ad1fcbca13da3fc27d0bab1b`。
- 回退镜像标签：`lampstage-web:rollback-dark-d1200f1`，对应发布前的实际生产镜像 `sha256:f098d00b77122bb5add39bc0dae3d2f97cb4eb7465a6db05901f4588130836be`。
- 服务端发布证据：`/srv/lampstage/releases/dark-d1200f1/`。发布脚本保留原有后端未提交修改；没有把工作目录中的其他改动纳入主题提交。

## 截图

- `dark-production-home-desktop.png`：桌面完整首页。
- `dark-production-preview.png`：桌面首屏。
- `dark-production-film-ended.png`：短片自然播放终帧。
- `dark-production-desktop-developers.png`、`dark-production-desktop-account.png`：桌面子页面。
- `dark-production-mobile-{home,developers,help,account,privacy,terms}.png`：六个手机公开页面。
- `dark-production-login.png`：登录弹窗。
- `dark-production-mobile-english-menu.png`：手机英文菜单。

截图来自真实生产页面。流动 Logo 的取样帧可能不同；视口尺寸为 CSS 像素。

## 验证边界

已验证公开页面和未登录状态；管理员页面与已登录账户、充值状态未做真实业务操作。旧工作区与案例路径当前重定向至开发者页面，其 CSS 修改经过代码审查及构建检查，不能视为对不可达界面的登录后视觉验收。后端能力仅确认健康和公开能力声明；本次没有执行付费图片或视频生成。
