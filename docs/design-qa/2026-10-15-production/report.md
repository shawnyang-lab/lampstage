# Lampstage 正式站发布验收

final result: passed

正式地址：https://lampstage.com/ （https://www.lampstage.com/ 同步生效）。北京时间 2026-10-15 00:11:42 发布完成，UTC 2026-10-14T16:11:42Z。

## 发布范围

- 发布提交：`69070f88950f0242872e54f118f1f98ccb3f7daf`，已推送至 `boss007jie-ui/lampstage` 的 `master`。
- 15 个文件：9 个首页、导航、页脚与品牌组件文件，6 个获批静态媒体文件。
- 正式镜像：`sha256:4d28fcf838d1c757b0bfe3175020179eaa3c7771c6ac1a4fbcb322ca6d464dd5`。
- 部署到现有香港主机，仅重建并切换 `web` 服务。worker、数据库及 Caddy 的容器 ID 核对一致；没有数据库迁移、凭据修改或新的视频生成任务。
- 本次验收覆盖首页及公开页面可达性，不代表登录、付费或生成接口的完整业务验收。

## 验证结果

- 发布前类型检查、暂存区空白检查通过；服务器 Docker 生产构建通过，完成类型检查及 44 项静态生成。
- 公网 15 项检查全部通过，原始结果见 `public-verification.json`：主域和 www 返回新版首页；6 个媒体文件的 SHA256 与发布提交的 Git blob 一致；视频 Range 请求返回 206；健康检查及 developers、help、account、privacy、terms 返回 200。
- SVG 使用 Git 规范内容进行校验，避免 Windows 工作区 CRLF 与服务器 LF 造成误报。
- 在正式站浏览器中实际播放：暖光 Logo readyState=4、paused=false；灯具视频 1024×576、duration=8，完整播放后 currentTime=8、ended=true，无媒体错误。
- Escape 关闭视频弹窗后，焦点回到“观看 8 秒灯具品牌短片”。浏览器控制台 error/warn 记录为空。
- 手机 390×844 CSS 视口，clientWidth=scrollWidth=375，无横向溢出；作品单列、播放入口与时长正常。

## 视觉比较

- 本地获批版本：`../2026-10-14-video-revision/desktop-after.png`；正式站：`desktop-home.png`。
- 已打开并检查 `comparison.jpg` 和 `tile-comparison.jpg`，字体层级、作品布局、暖白与琥珀色彩、媒体资产及中文文案保持批准的设计。
- 两张全页截图均为 1264×1660，CSS 视口宽度同为 1280；本地截图视口高度 900，正式站高度 720。均为中文、浅色、弹窗关闭、首页顶部状态。比较为视觉验收，不宣称逐像素一致；动态字标取样帧不同。
- 正式站证据：`desktop-home.png`、`mobile-home.png`、`film-ended.png`。最后一张记录真实播放结束的 0:08/0:08 状态。

## 回退记录

- 上一提交：`4f05055c3602b0f5de8ab48eeda22c30c09a71fd`。
- 上一镜像：`sha256:6bfd20ae2b944667577e6ce6d10e97e395d79208eff046a5bcd34afa1765ba72`，已保留标签 `lampstage-web:rollback-gallery-69070f8`。
- 发布脚本保存于本地 `.codex-tmp/gallery-release/deploy-web.sh`，服务器副本为 `/tmp/lampstage-gallery-69070f8.sh`；服务器验收记录目录 `/srv/lampstage/releases/gallery-69070f8`。
- 发布脚本包含切换失败后的旧镜像回退；本次健康检查成功，未触发回退。
- 本报告是本地验收资料，没有为补充报告再次重建或部署正式站。
