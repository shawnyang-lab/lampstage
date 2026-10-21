# CLAUDE.md

本仓库的执行规则统一写在 [AGENTS.md](AGENTS.md)，动手前先完整读它。

最常被搞错的一条：**生产部署在腾讯云香港（`infra/tencent/` 的 docker compose + Caddy），不是 Vercel。** Vercel 已于 2026-10-16 退役暂停，不要用 vercel CLI、`.vercel/`、`vercel.json` 或 `scripts/deploy_vercel.py` 等脚本做任何部署或排查。详见 AGENTS.md 第 0 节。
