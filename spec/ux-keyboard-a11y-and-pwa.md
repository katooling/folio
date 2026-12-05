# Visual Design, Keyboard-First UX, Accessibility & PWA

Folio combines **Notion's serene typography and hover-only visual restraint**, **IDE/Linear keyboard mastery**, **WCAG AA accessibility**, and **zero-server offline PWA installability**.

---

## 1. Visual Design System (`styles.css`)

### 1.1 Notion Warm-Stone Palette (CSS Custom Properties)
Define all colors via semantic CSS variables on `:root` (Light) and `[data-theme="dark"]` (Dark), with `@media (prefers-color-scheme: dark)` fallback when theme = `system`:

| Token | Light Mode (Notion Warm Stone) | Dark Mode (Notion Soft Charcoal) |
| --- | --- | --- |
| `--bg-canvas` | `#ffffff` | `#191919` |
| `--bg-sidebar` | `#f7f7f5` | `#202020` |
| `--bg-elevated` | `#ffffff` | `#252525` |
| `--bg-hover` | `rgba(55, 53, 47, 0.06)` | `rgba(255, 255, 255, 0.055)` |
| `--bg-active` | `rgba(55, 53, 47, 0.09)` | `rgba(255, 255, 255, 0.09)` |
| `--bg-code` | `#f7f6f3` | `#222222` |
| `--text-primary` | `#37352f` | `rgba(255, 255, 255, 0.85)` |
| `--text-secondary` | `#6b6a65` | `#9b9a97` |
| `--text-muted` | `#9b9a97` | `#6f6e6b` |
| `--border` | `rgba(55, 53, 47, 0.09)` | `rgba(255, 255, 255, 0.09)` |
| `--accent` | `#2383e2` | `#529cca` |
| `--accent-soft` | `rgba(35, 131, 226, 0.12)` | `rgba(82, 156, 202, 0.18)` |
| `--danger` | `#eb5757` | `#ff7369` |

Plus soft Notion badge/column tints (`gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `red`) tuned for AA legibility in both Light and Dark modes.

### 1.2 Typography & Rhythm
- **Selectable Page Fonts (Settings):**
  - `sans`: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif` (default)
  - `serif`: `Georgia, Cambria, "Times New Roman", serif`
  - `mono`: `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
- **Page width:** `Standard` = `720px` centered prose column with generous breathing room (`padding: 36px 48px 120px`); `Wide` = `100%` (capped at `1200px`).
- **Hover-only calm:** Block gutters (`+` / `⋮⋮`), sidebar `+`/`•••` buttons, code block `Copy` buttons, and `Add icon` / `Add property` hints stay invisible at rest (`opacity: 0`) and reveal cleanly on hover or keyboard `:focus-within`.
- **Anti-FOUC Pre-Paint Script (`index.html`):** Inline `<script>` in `<head>` reads `localStorage.getItem('folio:settings')` synchronously and sets `document.documentElement.dataset.theme` and `dataset.font` before `<link rel="stylesheet">` paints — zero white flash in dark mode!

---

## 2. Keyboard-First Navigation & Discovery (`js/state/shortcuts.js`)

All shortcuts live in one central registry (`shortcuts.js`) that powers: (a) actual key handling, (b) `Cmd+P` Command Palette badges, (c) hover tooltip hints, and (d) the searchable `?` Shortcuts Modal — guaranteeing they never drift out of sync.

Display `⌘` / `⌥` / `⇧` on macOS and `Ctrl` / `Alt` / `Shift` on Windows/Linux automatically.

### 2.1 Master Shortcut Map

| Shortcut | Scope | Action |
| --- | --- | --- |
| `Cmd+P` | Global | **Quick Switcher** (recent + fuzzy files/boards/folders). Prefix `>` switches to **Command Palette** (e.g. `> New Board`, `> Toggle Dark Mode`, `> Settings`, `> Switch Folder`, `> Copy Page as Markdown`). |
| `Cmd+Shift+P` | Global | Open Command Palette directly (pre-filled with `>`) |
| `Cmd+Shift+F` | Global | **Workspace Full-Text Search** (live grep across all `.md` files with highlighted context snippets; `Enter` opens & scrolls to match) |
| `Cmd+B` / `Cmd+\` | Global | Toggle Sidebar collapse/expand |
| `Cmd+1` | Global | Focus Sidebar file tree |
| `Cmd+2` | Global | Focus Main Canvas (or active Side Peek) |
| `Cmd+,` | Global | Open Settings modal |
| `?` | Non-editing | Open searchable Keyboard Shortcuts modal |
| `Alt+N` | Global | Create New Page in current folder |
| `Cmd+[` / `Cmd+]` | Global | Navigate Back / Forward in page history |
| `Cmd+Shift+M` | Page | Toggle Full-File Raw Markdown mode |
| `F2` | Sidebar | Inline rename focused file or folder |
| `↑` / `↓` / `←` / `→` | Sidebar | IDE tree navigation (expand/collapse/move) |
| `Space` | Sidebar | Open focused page in Side Peek |
| `J` / `K` | Non-editing (opt-in) | **Vim-style stepping:** move focus down/up across blocks on a page, cards/rows in a folder view, or items in lists; `Enter` edits/opens focused item |
| `Esc` | Layered | Exit active block edit → close slash/context menu → close modal → close Side Peek |
| `/` | Empty block | Open Notion Slash Command menu |
| `Alt+Shift+↑/↓` | Editing block | Reorder active block up/down |
| `Cmd+B / I / E / K` | Editing block | Bold / Italic / Inline Code / Link |

### 2.2 Shortcut Discovery & Learning UX
- **Configurable Hint Verbosity (Settings):**
  - `Always` (default): Compact styled `<kbd>` badges appear inside hover tooltips and `Cmd+P` Command Palette rows so you learn shortcuts organically while using the app.
  - `Palette only`: Shown in `Cmd+P` and `?` modal, omitted from hover tooltips.
  - `Off`: Cleanest minimal UI once memorized.
- **Searchable `?` Shortcuts Modal:** Grouped by *Navigation*, *Sidebar*, *Editing*, and *Boards & Views* with a live filter input (`type "board"` → shows only board shortcuts).

---

## 3. Accessibility (WCAG AA)

- **Semantic Landmarks:** `<nav aria-label="Workspace sidebar">`, `<header>` topbar, `<main aria-label="Workspace content">`, `<aside role="complementary" aria-label="Side Peek">`.
- **Tree & Dialog Semantics:**
  - Sidebar uses `role="tree"`, `role="treeitem"`, `aria-expanded`, `aria-selected`, and roving `tabindex` (`0` on active item, `-1` on others).
  - All modals (`Cmd+P`, `Cmd+Shift+F`, Settings, Shortcuts, New Board, Confirm Delete) use `role="dialog" aria-modal="true"`, trap `Tab` focus inside, and restore focus to the triggering element on close.
  - Context menus and Slash Menu use `role="menu"` / `role="listbox"` with `aria-activedescendant`.
- **Live Announcements:** Shared polite `aria-live="polite"` region announces key feedback cleanly (`Saved`, `Copied page as Markdown`, `Moved card to Done`, `External changes loaded`, `Filter applied: 4 items`).
- **Focus Visibility & Motion:** High-contrast `:focus-visible` outlines (`2px solid var(--accent)`) on every interactive control; honor `@media (prefers-reduced-motion: reduce)` by disabling slide/fade animations.

---

## 4. Settings Modal (`Cmd+,` · `js/components/modals.js`)

Clean, compact two-column or grouped modal persisted in `localStorage` (`folio:settings`):

1. **Appearance**
   - **Theme:** Segmented control `System` / `Light` / `Dark`
   - **Page Font:** `Sans` / `Serif` / `Mono`
   - **Default Page Width:** `Standard (720px)` / `Wide`
2. **Keyboard & Navigation**
   - **Shortcut Hints:** `Always (tooltips & palette)` / `Palette only` / `Off`
   - **Vim Navigation (`J` / `K`):** Toggle (`Off` by default) — step blocks/cards/rows when not typing
3. **Workspace**
   - Shows currently connected workspace name (`Demo` or local folder name), sync mode (`Watching` / `Polling`), and actions: `Switch Folder`, `Reconnect Permission`, `Reset Sidebar Width`.
4. **Privacy & Telemetry**
   - Quiet informational note: *"Folio runs locally with zero cookies or tracking by default. Enable optional anonymous feature counts on katooling.github.io below."*
   - Live opt-in switch (`Share anonymous usage stats`, **off by default**, also surfaced on the Welcome screen) paired with a `?` hover/focus popover disclosing the exact non-sensitive feature counts collected and what is never sent.

---

## 5. Offline PWA & GitHub Pages (`js/pwa.js`, `manifest.webmanifest`, `service-worker.js`)

Aligned directly with sibling `katooling` static apps (`diff-tool`, `media-minimizer`):

- **`manifest.webmanifest`:**
  - `name: "Folio"`, `short_name: "Folio"`, `start_url: "./"`, `scope: "./"`, `display: "standalone"`, `background_color: "#f7f7f5"`, `theme_color: "#f7f7f5"`.
  - Icons: `assets/icons/icon.svg`, `assets/icons/icon-192.png`, `assets/icons/icon-512.png`, `assets/icons/icon-maskable-512.png`.
  - Generate crisp minimal geometric PNG icons directly (simple Node/Python/Canvas-free or pure PNG generator script discarded after generating the PNG assets so zero build scripts remain in the repo!).
- **`service-worker.js`:**
  - Versioned cache (`folio-v1`) precaching `./`, `./index.html`, `./styles.css`, `./manifest.webmanifest`, `./assets/icons/*`, and every `./js/**/*.js` module using `new URL(path, self.registration.scope).href` so both root and `/folio/` GitHub Pages subpaths work seamlessly.
  - `activate` deletes stale `folio-*` caches and calls `self.clients.claim()`.
  - `fetch` handles same-origin `GET` requests cache-first (updating cache safely) with offline navigation fallback to `./index.html`.
- **In-App `Install` Button (`js/pwa.js`):**
  - Captures `beforeinstallprompt`, unhides the subtle `Install` button in the sidebar footer & welcome header, triggers the native browser install sheet on click, and hides automatically on `appinstalled` or when running in `display-mode: standalone`.
- **Welcome / Reconnect / Unsupported Browser Screen (`js/components/welcome.js`):**
  - **First visit (Chromium on HTTPS / localhost):** Crisp Notion-calm hero with **`Open Local Folder`** primary button + **`Try Interactive Demo`** secondary button.
  - **Return visit (remembered folder handle in IndexedDB):** Shows instant 1-click **`Reconnect "<folder-name>"`** primary button (or auto-opens immediately if `queryPermission` already returns `'granted'`), plus `Open Different Folder` and `Try Demo`.
  - **Unsupported browser (Safari/Firefox) or `file://` origin:** Clear, calm explanation (*"Opening local folders requires Chromium over HTTPS or localhost"*) with prominent **`Explore Interactive Demo`** button so the app is immediately usable everywhere.
