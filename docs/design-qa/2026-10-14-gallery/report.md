# 2026-10-14 Lampstage「创作画廊」首页验收

final result: passed

范围：用户选择第 3 张后的正式站首页、共享导航与页脚、品牌字标和本地公开页面交互。通过不代表上线、真实账号、密钥创建或生成服务验收。

## 视觉依据与证据

- Source visual truth: `docs/design-qa/2026-10-14-gallery/selected-concept-3.png`。原图来自 `C:/Users/boss0/.codex/generated_images/01a139f5-68ff-7ee0-b358-611984c14785/exec-068d2f23-3c21-4bc7-86d4-e3816d2a2e67.png`。
- Implementation: `http://127.0.0.1:3000/`，截图 `docs/design-qa/2026-10-14-gallery/desktop-final.png`。
- Full-view comparison: `docs/design-qa/2026-10-14-gallery/comparison-final.png`。源图与实现已在同一图像输入内检查。
- Focused comparison: `docs/design-qa/2026-10-14-gallery/comparison-header.png`，检查标题字重、行距、Logo 边缘、导航和 CTA。
- Source pixels: 1159 × 1358；CSS viewport: 1159 × 1358；devicePixelRatio: 1；DOM client width: 1144（滚动条占位）。浏览器导出 1144 × 1325。比较时源图等比缩到 1144 宽，并截取两者共享顶部高度。保留导出与 CSS 视口的微小差异，不宣称像素级一致。
- State: `/`、中文、浅色、预览关闭、页面顶部、Logo 动效开启。字标取样处于循环不同帧，按完整边界和透明合成判断。
- Responsive evidence: `mobile-zh-final.png`（390 × 844 CSS、375 × 1883 整页）、`mobile-en.png`（390 × 844 CSS、375 × 1979 整页）、`tablet-en.png`（768 × 1024 CSS，展开导航状态）。另外检查 320px 中文窄屏。

## 迭代与修复

1. 初次比较 blocked：`comparison-1.png`、`desktop-iteration-1.png`。
   - P1：标题 600 字重过重。改为 400，校准到约 90px、行高 1.1、字距 -.035em，调整列比例和首屏留白。
   - P2：字标负偏移和 overflow 裁切尾部。取消裁切，使用完整媒体框，手机端等比缩放。
2. 修复后比较 `desktop-iteration-2.png`：标题与字标问题消除；继续调整支持文字位置、字号和按钮高度。
3. 独立只读代码复核发现 P2：手机菜单展开后放大为桌面宽度会保留第二套导航。增加 min-width:1024px 隐藏规则，浏览器跨断点验证菜单不可见。
4. 最终比较 passed：`comparison-final.png`、`comparison-header.png`。没有剩余可确定的 P0/P1/P2 首页设计或交互问题。

## 五项视觉检查

- 字体：中文系统无衬线栈，Windows 使用 Microsoft YaHei 回退；主标题两行、常规字重，支持文字和标签层级清楚。英文手机与中屏无溢出。生成效果图没有可靠可提取字体文件，系统字体轮廓差异为可接受约束。
- 间距：约 4.7% 页边距、1.69:1 画廊、22px 栏间距、右侧 3:2 图片和底部对齐。直角照片、细分隔线，手机纵向展示。320 / 390 / 768 / 1159px 无横向溢出。
- 颜色：暖白 #f9f8f3、近黑文字与按钮、暖灰标签、米色语言切换。源图页尾局部树影未平铺为整页背景，保留暖白属于 P3 差异。
- 图片：琥珀瓶、雕塑灯、亚麻三张独立摄影素材，实际 WebP 合计 469110 字节。没有 CSS/SVG 摄影替代物。瓶身落位、灯罩轮廓和织物纹理与源图有小幅变化，题材、材质、光线及比例一致，属于 P3。复用已有透明暖光 WebM 和静态 SVG 品牌资产，静态回退完整可见。
- 文案：保留所选稿标题、WorkBuddy 叙述与创作标签，全部支持中英。作品标为「创作示意」，短片标为「光影习作 · 视觉动效示意」，不暗示真实客户案例。保留指南、API 密钥、帮助、隐私和协议路径。

## 交互与验证

- `npm run build` 成功，包含全项目 lint、类型检查和 44 个静态生成项。此前单独 typecheck 与受影响文件 lint 通过。
- 两张图片均可打开预览，按钮和 Escape 可关闭，焦点回到触发控件。
- 10 秒静音 MP4 可播放（readyState 4、paused false）、循环，原生控制可用，Tab 可到达视频。视频为生成静帧的缓慢镜头运动，用于光影示意。
- 暂停字标后 video 卸载、静态 SVG opacity 1；重新开启正常播放。实现遵循 prefers-reduced-motion，隐藏页签暂停。生产首页控制台 errors/warnings 为空。
- 中/EN 切换、手机导航、指南跳转 `/developers#quickstart` 已验证，API 快速开始可见。账号入口可到 `/account`。
- 匿名 API `/api/account/api-keys` 返回 401 `not_signed_in`，鉴权边界保留。
- 原浏览器已有会话时账号请求遭遇原数据库连接失败，显示既有重试状态。此为当前本地环境问题；没有改动认证/数据库，也没有把密钥创建标为通过。未发送验证码、创建密钥、调用付费生成或部署生产。

## 实现清单

- [x] 首页、共享导航与页脚、流动暖光字标
- [x] 图片放大、可播放动效、中英和手机布局
- [x] 同图对比、重点区域检查与修复闭环
- [x] 类型、Lint、生产构建、浏览器验证
- [x] 保留后端实现与历史验收记录

本地预览在 `apps/web` 运行 `npm run start -- --hostname 127.0.0.1 --port 3000`（需先 `npm run build`）。本次服务已启动，正式网站尚未发布。
