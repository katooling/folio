# Folio — Specification (v2 · Pure Vanilla JS Rebuild)

**Folio** is a zero-server, zero-dependency, offline-installable PWA that gives any local Markdown folder a calm, fast **Notion-style workspace** paired with **IDE-grade keyboard & sidebar ergonomics** — while keeping every `.md` file 100% plain, standard Markdown so humans and coding agents (Cursor, Codex, Claude) edit the exact same directory cleanly.

---

## 1. Hard Constraints (Non-Negotiable)

Rebuild Folio **completely from scratch** on a clean slate. Do **not** migrate, copy, or carry over any React, Vite, TypeScript, or test infrastructure.

1. **Pure Vanilla HTML + CSS + ES Modules JavaScript ONLY:**
   - **Zero external runtime or dev dependencies.**
   - **Zero build step** (no Vite, no TypeScript, no Webpack, no bundler).
   - **Zero `package.json`, zero `node_modules`, zero lockfiles.**
   - Opening the repo root via any static HTTP server (`python3 -m http.server 8000`) or GitHub Pages runs the app directly.
2. **No Automated Test Suites:**
   - Do **not** create `tests/`, Playwright configs, Vitest/Jest harnesses, or regression test files. Focus 100% of effort on clean architecture, rock-solid edge-case handling, and exceptional UI/UX craft.
3. **Zero Backend & Opt-In Anonymous Telemetry (Off by Default):**
   - All file access runs locally in Chromium via the File System Access API (`showDirectoryPicker`).
   - Zero cookies, zero tracking, and zero external requests by default. An optional opt-in toggle on the Welcome screen and in Settings (`Cmd+,`) lazily enables anonymous PostHog feature counts strictly on `katooling.github.io`, with a hard allowlist of 9 non-sensitive events and URL query/hash stripping.
4. **Strict Surgical Line Patching:**
   - Editing one block, toggling a checkbox, dragging a Kanban card, or changing a frontmatter property modifies **only those exact lines**. Untouched lines in `.md` files remain byte-for-byte identical.
5. **PWA + GitHub Pages Ready:**
   - All URLs and asset paths must be strictly relative (`./`) so the app runs identically at `/` or a subpath like `https://katooling.github.io/folio/`.
   - Includes `manifest.webmanifest`, `service-worker.js`, and an in-app `Install` button.

---

## 2. Spec Modules (Read All Before Implementing)

1. **[Editor, Markdown Renderer & Dual-Format Clipboard (`spec/editor-and-clipboard.md`)](spec/editor-and-clipboard.md)**
   Per-block live editing (no "Edit" button), whole-list block editing, `/` slash menu, drag-reordering, zero-dep Markdown + syntax highlighter + callouts, and industry-standard dual-format Copy (`text/plain` Markdown + `text/html` rich) & HTML-to-Markdown Paste parity.
2. **[IDE Sidebar, Icons, Multi-View Folders & Side Peek (`spec/workspace-sidebar-and-views.md`)](spec/workspace-sidebar-and-views.md)**
   `280px` resizable IDE-style tree sidebar, inline rename (`F2`), right-click menus, portable emoji icon picker, inline page title & properties, declarative `_view.yaml` **Board / Table / List** views, **New Board** creator + non-destructive **+ Add Board View** on existing folders, and URL-bound **Side Peek** drawer.
3. **[Visual Design, Keyboard-First UX, Accessibility & PWA (`spec/ux-keyboard-a11y-and-pwa.md`)](spec/ux-keyboard-a11y-and-pwa.md)**
   Notion warm-stone Light/Dark design tokens, `Cmd+P` Quick Switcher & Command Palette, `Cmd+Shift+F` Full-Text Search, full keyboard navigation + optional Vim `J`/`K`, WCAG AA accessibility, Settings modal (`Cmd+,`), offline PWA, and Interactive Demo Mode.
4. **[Storage, Surgical Patching & Expandable JS Architecture (`spec/storage-and-architecture.md`)](spec/storage-and-architecture.md)**
   Module layout, unidirectional store + typed command bus, lossless YAML frontmatter & block-range patchers, IndexedDB handle persistence, `FileSystemObserver` + 2s polling, and block-aware live co-editing with Cursor/Codex.

---

## 3. Target Repository Layout

```text
folio/
├── index.html                  # App shell + anti-FOUC pre-paint theme/font script
├── styles.css                  # Complete Notion-calm design system (Light/Dark tokens + layout)
├── manifest.webmanifest        # Standalone PWA manifest (relative ./ paths)
├── service-worker.js           # Offline-first app-shell precache + version cleanup
├── README.md                   # Short user guide: local server, GitHub Pages, PWA install, shortcuts
├── SPEC.md                     # This file
├── spec/                       # Modular specification docs
├── assets/
│   └── icons/
│       ├── icon.svg            # Crisp minimal Folio geometric mark
│       ├── icon-192.png        # Generated PNG PWA icon
│       ├── icon-512.png        # Generated PNG PWA icon
│       └── icon-maskable-512.png
└── js/
    ├── main.js                 # Bootstrapping, URL sync, global keyboard bindings, PWA init
    ├── pwa.js                  # Service worker registration + beforeinstallprompt Install button
    ├── analytics.js            # Opt-in (off by default) lazy PostHog wrapper + consent switch UI
    ├── state/
    │   ├── store.js            # Lightweight observable state store + settings persistence
    │   ├── commands.js         # Typed workspace mutations (create, patch, move, delete, reorder)
    │   └── shortcuts.js        # Central shortcut registry (drives bindings, tooltips, palette, ? modal)
    ├── storage/
    │   ├── adapter.js          # Shared adapter helpers, path guards, snapshot utilities
    │   ├── fsAdapter.js        # File System Access API + IndexedDB handles + Observer/2s poll
    │   ├── memoryAdapter.js    # In-memory adapter + rich built-in Interactive Demo workspace
    │   └── viewConfig.js       # Zero-dep parser/serializer for folder _view.yaml configs
    ├── markdown/
    │   ├── frontmatter.js      # Lossless YAML frontmatter parser + surgical 1-key line patcher
    │   ├── blocks.js           # Line-indexed top-level block parser + surgical range patcher
    │   ├── renderer.js         # XSS-safe GFM renderer (tables, callouts, checklists, links, images)
    │   ├── highlight.js        # Lightweight zero-dep syntax highlighter (JS/TS/Py/Bash/JSON/YAML/SQL/Go/HTML/CSS)
    │   └── clipboard.js        # Dual-format Copy (Markdown + HTML) + HTML-to-Markdown Paste converter
    ├── components/
    │   ├── sidebar.js          # Resizable IDE file tree, Favorites, F2 rename, context menu, sync pill
    │   ├── topbar.js           # Breadcrumbs, history, favorite star, ••• page menu
    │   ├── pageView.js         # Icon + inline title + PropertyBar + live block editor + Raw toggle
    │   ├── blockEditor.js      # Click-to-edit per-block inline editor, slash menu, drag-reorder, conflict bar
    │   ├── propertyBar.js      # Notion-style inline frontmatter property pills + add/edit controls
    │   ├── folderView.js       # Board / Table / List views, drag-drop Kanban, filters/sort, + Add Board
    │   ├── sidePeek.js         # URL-bound (?peek=) right drawer with prev/next stepping & live editing
    │   ├── commandPalette.js   # Cmd+P Quick Switcher + > Commands + Cmd+Shift+F Full-Text Search
    │   ├── modals.js           # Settings (Cmd+,), Shortcuts (?), New Board modal, Icon Picker, Confirm
    │   └── welcome.js          # Landing / Reconnect / Chromium fallback + Interactive Demo entry
    └── ui/
        ├── dom.js              # Tiny safe DOM builder, focus trap, toast & aria-live announcer
        └── icons.js            # Crisp inline SVG icon library + curated searchable emoji dataset
```

---

## 4. Recommended Phased Build Order

1. **Phase 1 — Foundation & Surgical Data Layer:** `js/ui/dom.js`, `js/ui/icons.js`, `js/storage/*`, `js/markdown/frontmatter.js`, `js/markdown/blocks.js`, `js/markdown/renderer.js`, `js/markdown/highlight.js`, `js/markdown/clipboard.js`.
2. **Phase 2 — State, Shortcuts & App Shell:** `index.html`, `styles.css`, `js/state/*`, `js/components/welcome.js`, `js/components/sidebar.js`, `js/components/topbar.js`, `js/pwa.js`.
3. **Phase 3 — Live Block Editor & Page Experience:** `js/components/propertyBar.js`, `js/components/blockEditor.js`, `js/components/pageView.js`, `js/components/sidePeek.js`.
4. **Phase 4 — Multi-View Folders & Power UX:** `js/components/folderView.js` (Board + Table + List + New Board + Add/Remove Board View), `js/components/commandPalette.js` (`Cmd+P` & `Cmd+Shift+F`), `js/components/modals.js` (Settings, Shortcuts, Icon Picker).
5. **Phase 5 — PWA Assets, Polish & Manual Smoke Check:** `manifest.webmanifest`, `service-worker.js`, `assets/icons/*`, `README.md`, and live browser verification via `python3 -m http.server`.

---

## 5. Manual Acceptance Checklist (Verify Before Finishing)

Start `python3 -m http.server 8000` from the repo root and verify in Chromium with zero console errors:
- [ ] **Zero-dep check:** No `package.json`, no `node_modules`, no test directory, zero external network requests in DevTools Network tab while telemetry is off.
- [ ] **Demo & Local Disk:** Interactive Demo loads cleanly; picking a real folder (e.g. `~/notes/my-workspace/`) persists handle across reload with 1-click Reconnect.
- [ ] **In-Place Live Editing:** Clicking any paragraph, heading, list, code block, or table edits it smoothly in place with zero "Edit" button and zero layout jump; clicking a checkbox toggles it immediately (`git diff` = 1 line).
- [ ] **Dual-Format Clipboard:** Drag-selecting multiple blocks (or `Cmd+A` on a page) and pressing `Cmd+C` populates both exact source Markdown (`text/plain`, excluding frontmatter) and clean HTML (`text/html`). Pasting rich HTML converts cleanly to Markdown.
- [ ] **IDE Sidebar & Icons:** Drag-resize sidebar (`220–480px`), keyboard navigate (`Cmd+1`, arrows, `F2` rename), right-click context menu, set a page/folder icon (writes `icon:` to frontmatter / `_view.yaml`).
- [ ] **Boards & Views:** Create a new Board (`New Board…`), convert a plain folder (`+ Add Board View`) & remove it cleanly, switch **Board / Table / List**, drag a card across columns (`git diff` = 1 line), open **Side Peek** (`?peek=`) and step prev/next.
- [ ] **Keyboard & Settings:** `Cmd+P` fuzzy jump + `>` commands, `Cmd+Shift+F` full-text search, `Cmd+,` Settings (theme, font, width, hints, Vim `J`/`K`), `?` searchable shortcuts modal.
- [ ] **Agent Co-Editing:** Editing a file externally updates untouched blocks live within ≤2s without breaking focus; conflicting edits on the active block show the calm inline conflict bar.
- [ ] **PWA:** Manifest valid, service worker registers and serves the app offline after reload.
