# AGENT.md — working notes for coding agents

## Project

**Refined for Gemini** is a Chrome/Firefox content-script extension that re-themes
`gemini.google.com` (20 themes), adds a floating settings panel, atmosphere effects
(snow / rain / fireflies / sakura) and PDF export.

Layout: `content.js` runs the main loop, `modules/` holds theme, UI, PDF and
atmosphere logic, and the `.css` files are injected by `manifest.json`.

## Ground rules

- **Never merge pull requests.** Open them and leave them for the maintainer.
- **Do not open a PR unless the user asks.** Some work is deliberately local.
- Verify UI changes in the user's **real Chrome** with the extension actually
  reloaded (browse MCP) before committing or pushing.
- Keep the existing module/formatting conventions and the Turkish comments.
- Issue/PR map: #1 light-mode contrast (PR #3), #2 quiz (PR #4), #5 draggable
  settings icon (PR #6), #7 auto theme (PR #8, stacked on #3).

## Local-only work (NOT pushed, no PR)

### 2026-12-14 — Settings panel polish

These changes live on `local/all-fixes` on purpose. **Do not push them to a PR
branch or open a PR for them until the user explicitly asks.**

1. **Settings gear is docked to the side by default.**
   - The saved position changed from absolute `{x, y}` to `{side, y}`
     (`midnight-settings-pos-v2`), so resizing the window keeps the gear on the
     edge instead of stranding it in the middle of the page.
   - Old `{x, y}` positions are migrated once by docking to the nearest side.
   - The button is clamped fully on-screen with a 15 px margin (no more half-cut
     gear) and snaps to whichever side is closest after a drag.

2. **Themes are a compact 2-column table instead of cards.**
   - The theme grid is `2 × n` rows (20 themes → 2 × 10) so every theme is
     visible without the huge preview cards.
   - Each row = 40×26 px preview + name + sun/moon badge when selected.
   - `.theme-card` / `data-theme-id` / `data-scheme` class and attribute names
     are intentionally kept so the selection logic in `modules/ui.js` is unchanged.
   - Added `aria-pressed` and Enter/Space keyboard activation.

Files touched: `modules/ui.js`, `settings.css`.
