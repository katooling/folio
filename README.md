# Folio

A quiet, zero-dependency local Markdown workspace and offline PWA. Click any block to edit it in place, browse folders as Kanban boards, tables, or lists, peek at pages side by side, and keep every file directly in your own local folder as plain `.md` and `_view.yaml`.

**Live app:** [Open Folio](https://katooling.github.io/folio/)

![Folio’s Interactive Demo showing its Markdown editor and outline](./assets/screenshots/page-editor.png)

![The Ideas Holding Tank board with a card open in Side Peek](./assets/screenshots/board-side-peek.png)

## Features

- **Local-first & lossless** — Opens any folder via the browser File System Access API (or explore immediately with the built-in Interactive Demo). Surgical line-level patching preserves untouched lines and frontmatter byte-for-byte.
- **Nested pages** — Use a page’s **+** to add a subpage, or drop a sidebar item onto a page to nest it. Folio keeps leaf pages as `.md` files and stores parents as portable `folder/index.md` page bundles. Use **Write page** to turn a plain folder into a page; Board folders stay Boards.
- **Live per-block editing** — Click any paragraph, heading, list, code block, or table to edit in place with `/` slash commands, drag-reorder, 1-click checkboxes, and a `Cmd/Ctrl+Shift+M` raw Markdown hatch.
- **Dual-format clipboard** — Copy selections or full pages as both exact Markdown (`text/plain`, excluding frontmatter) and clean semantic HTML (`text/html`). Paste rich HTML to convert cleanly to Markdown, or paste a URL over selected text to wrap it as a link.
- **Board, Table & List views** — Turn any folder into a drag-and-drop Kanban board, sortable table, or compact list backed by `_view.yaml`, with URL-bound Side Peek (`?peek=`).
- **Recent workspaces & quick-add cards** — Switch between up to five remembered folders and the Interactive Demo from the sidebar or Command Palette. Use **+ New** inside a board column to set the card’s grouping property and open it in Side Peek.
- **Local image attachments** — Paste or drop PNG, JPEG, WebP, GIF, or SVG images (up to 15 MB). Folio saves them next to the page in `./assets/` and inserts relative Markdown links.
- **Wikilinks & backlinks** — Use `[[note]]`, `[[note|label]]`, or `[[note#heading]]`. Related pages appear under **Linked from**, and Cmd/Ctrl-click opens links in Side Peek.
- **Outline & print/PDF** — Jump between headings using the responsive page outline, or choose **Print / Save as PDF** from the Command Palette or page menu for a clean, light print layout.
- **IDE sidebar & keyboard navigation** — Resizable file tree, Favorites, portable emoji icons, `Cmd/Ctrl+P` Quick Switcher & `>` Command Palette, `Cmd/Ctrl+Shift+F` full-text search, and optional Vim `J`/`K` navigation.
- **Zero dependencies & offline PWA** — Pure HTML, CSS, and ES Modules with no build step. Works offline after first load and installs cleanly as a desktop app.

## Privacy & optional analytics

Folio runs locally in your browser with **zero cookies, zero tracking, and zero external requests by default**. An optional **"Share anonymous usage stats"** toggle (off by default, available on the welcome screen and in **Settings → Privacy & telemetry**) lets you opt in to anonymous feature counts on `katooling.github.io` — never collecting file names, folder names, document text, properties, or search queries.

## Run locally

From the repository root:

```sh
python3 -m http.server 8000
```

Open [Folio on localhost](http://localhost:8000/) in desktop Chromium. Choose **Open Local Folder**, or choose **Try Interactive Demo** to explore a sample workspace without writing to disk. Demo edits live in memory and reset on reload.

## Publish and install

Publish the repository root as a static site on GitHub Pages. The app uses relative paths and works at a root or a project subpath. No build is required. After the first visit on HTTPS or localhost, the service worker caches the app shell for offline use. If Chromium offers installation, choose **Install** on the welcome screen or in the sidebar.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| Cmd/Ctrl+P | Quick switcher. Type `>` for commands. |
| Cmd/Ctrl+Shift+F | Search Markdown across the workspace |
| Cmd/Ctrl+1 / 2 | Focus the sidebar / canvas |
| F2 | Rename the focused sidebar entry |
| Cmd/Ctrl+Shift+M | Toggle whole-file Markdown |
| Cmd/Ctrl+Shift+O | Toggle the outline on pages with two or more headings |
| Cmd/Ctrl+, | Settings |
| ? | Search all shortcuts |

Click a block, then press **Esc** or **Cmd/Ctrl+Enter** to finish. To copy a page in both Markdown and HTML, use **Copy Page as Markdown** in its menu, or select the page body with **Cmd/Ctrl+A** and copy. Folder views and icons are stored in `_view.yaml`. Page icons and properties are stored in Markdown frontmatter.

## License

MIT — see [LICENSE](./LICENSE).
