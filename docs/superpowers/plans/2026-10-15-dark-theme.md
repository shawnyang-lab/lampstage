# Lampstage Dark Theme Implementation Plan

> **For agentic workers:** Implement in this session with one independent CSS subtask; preserve unrelated working changes.

**Goal:** Restore the existing fluid wordmark in a light color and apply a cohesive dark theme to the entire site.

**Architecture:** Keep the approved gallery layout, media and existing interactions. Centralize charcoal surfaces, warm-white type, muted body copy and semantic status colors in globals.css. Replace legacy light utility colors with those tokens and update the separate video workspace CSS module. Use the previously delivered transparent white organic wordmark WebM with a white static SVG fallback.

**Tech Stack:** Next.js 14, React, CSS modules, Tailwind CSS, transparent VP9 WebM.

## User direction

The user rejected the LS monogram explorations and explicitly requested returning to the flowing logo, making the whole site dark and the logo light. The existing gallery design remains the layout reference. This revision is a color and brand-asset change, with no new image/video generation or backend changes.

## Tasks

- [x] Add shared surface/type/control/status tokens and adapt global components, form fields, dialogs and focus states.
- [x] Convert home.module.css and page/component color utilities to semantic tokens. Keep the payment QR inset white and media-overlay text light.
- [x] Adapt the independent video-workspace CSS module using the same tokens.
- [x] Copy the existing white 800×240 organic-loop asset and matching static SVG, and connect FluidWordmark to them.
- [x] Run type checking and production build; inspect desktop/mobile homepage, light logo playback/static fallback, login, account, help, developers, policies, admin access state and video workspace. Check status contrasts, overflow and console errors. Protected/unreachable UI was reviewed in source; see the verification boundaries in the report.
- [x] Save screenshots and a scoped release record; publish only verified theme files under the user's existing site-change authorization if production base and release scope remain safe.

Released as `d1200f1` on 2026-10-15 at 10:52:06 Asia/Shanghai. Public verification and browser acceptance completed at 14:35. See [release report](../../design-qa/2026-10-15-dark-theme/report.md).

## Acceptance

All reachable site surfaces use the dark palette, with readable text and controls. The header uses the original fluid wordmark in white, including a static fallback when motion is disabled or unsupported. The existing eight-second lamp film still plays. No paid generation, account mutation, payment creation, database migration or unrelated backend work is part of verification or release.
