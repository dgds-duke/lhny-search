# UI Reskin + Result Feedback — Design

- **Date:** 2026-06-01
- **Status:** Approved
- **Scope:** Frontend only — `app/public/index.html`. No worker/search changes.

## Goal

Make the operator search prototype look polished using Scale Justice's
(`scalejustice.org` / Pro Bono Net) visual identity, and add per-result feedback
controls. Organizations column is explicitly deferred to a later iteration.

## Design tokens (extracted from scalejustice.org computed styles)

| Token | Value | Use |
|-------|-------|-----|
| `--purple` | `#6b31ff` | primary: buttons, links, active states |
| `--purple-light` | `#8e79f6` | hover/secondary accents |
| `--ink` | `#160a30` | dark headings / header bar |
| `--lavender` | `#e8e8ff` | topic chip background |
| `--bg` | `#f7f7fa` | page background |
| `--card` | `#ffffff` | cards |
| `--text` | `#333` | body text |
| `--muted` | `#767273` | scores, secondary text |
| `--line` | `#e6e6ef` | borders |
| `--radius` | `6px` | corners |
| Font | **DM Sans** (Google Fonts) | headings + body; system-sans fallback |

DM Sans loaded via `<link rel="preconnect">` + stylesheet; headings use a lighter
weight (300–500) echoing the source site.

## Layout refresh

- **Header bar:** slim full-width bar (`--ink` background, white wordmark
  "LawHelpNY — Operator Search") with a thin `--purple` accent rule beneath.
- **Search hero:** centered card containing the one-line instruction + the
  input/button, more prominent than the current bare form.
- **Result cards:** DM Sans; `--ink` title link; lavender topic chip with purple
  text; muted relevance score; snippet; then a new action row.

## Feedback controls (per result, NOT wired to a backend)

Each result card gets an action row with three real `<button>`s:
- **Helpful** 👍 and **Not relevant** 🚫 — mutually-exclusive toggle; clicking
  sets an active style and `aria-pressed`. State held in a per-result JS object.
- **Copy link** — `navigator.clipboard.writeText(result.url)` with a transient
  "Copied" label (falls back silently if clipboard API unavailable).

A single seam function `recordFeedback(result, verdict)` centralizes the action;
today it updates local state + `console.debug`, leaving an obvious place to POST
to a backend later.

## Constraints / robustness

- Keep existing `escapeHtml` for all interpolated result fields and `safeHref`
  for the link `href` (the reskin must not reintroduce the XSS surface).
- Both the Worker (static assets) and `scripts/serve-local.mjs` serve this file,
  so the change updates both automatically.
- Color contrast: `--purple` on white and `--text` on `--bg` meet WCAG AA.

## Verification

No unit tests (static HTML/CSS). Verify by running `npm run serve` and opening
`http://localhost:8788` in Chrome: confirm the reskin renders, results show the
topic chip + score + snippet, Helpful/Not-relevant toggle, and Copy link works.

## Out of scope (deferred)

Organizations search + column (separate 2nd AI Search instance); wiring feedback
to any backend/store.
