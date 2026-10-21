# 静态 Logo 发布记录

2026-10-15 23:39 CST 已上线。用户要求保留 Logo 字体、取消动效。

- 沿用原浅色 `lampstage-white.svg`，文件逐字节未改。SHA256：`09258dbb86c662c45eeb9a1ea43c852784f94de696588df81369e0c17bc0c067`。
- 删除字标视频播放逻辑、动画 Provider、页脚动效开关及其专用样式/文案。主页内容视频保持原实现。
- 只改动6个品牌展示文件：FluidWordmark、SiteFooter、layout、globals.css、brand.ts，以及删除 BrandMotion.tsx。清单位于 `.codex-tmp/static-logo/candidate/manifest.json`。
- 本地定向 TypeScript 和 diff whitespace 检查通过。生产 Next 构建、lint、类型检查及43个静态页面生成通过。
- 发布前308项应用源码与运行镜像一致；304项非本次改动源码/配置在发布后保持原哈希。web 单独切换，worker/db/edge 容器 ID 未变化；无数据库迁移或生成任务。
- 新 web 镜像：`sha256:a81785c9bc2d151b2e14411b6f52a15e0cccecbc4740a4695f837acdcdb6e201`。
- 发布目录：`/srv/lampstage/releases/20261015-static-logo-01`，内含源文件备份、原容器身份、构建日志、release.yml、rollback.yml 和 result.json。旧镜像以 `lampstage-web:rollback-20261015-static-logo-01` 保留。
- 发布后 health 为 ready，首页、account、developers、help 公网HTTP均200、静态字标存在且动效控制消失；公网 SVG 哈希与原文件一致。当前账户页引用的JS包也核对了静态SVG与动画代码移除。
- 本次浏览器自动化连接超时，未取得新的生产截图；以上验收依据为源码、构建、运行镜像、服务健康及公开页面/当前脚本包检查，不冒称完成截图验收。

本地证据：`.codex-tmp/static-logo/deploy-result.json`、`public-verification.json`、`bundle-verification.json`。
