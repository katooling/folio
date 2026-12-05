# Storage, Surgical Patching & Expandable Vanilla JS Architecture

Folio is built to stay **fast, modular, and easy to extend** in pure vanilla ES Modules JavaScript — with rock-solid file safety when co-editing live alongside Cursor, Codex, and Git.

---

## 1. Strict Surgical Line Patching (Zero-Noise `git diff`)

Every disk mutation must preserve every byte of untouched Markdown, comments, frontmatter key order, trailing newlines, and CRLF vs LF line endings.

### 1.1 Lossless YAML Frontmatter Patcher (`js/markdown/frontmatter.js`)
- Detects frontmatter strictly when the file starts with `---` (or UTF-8 BOM stripped cleanly) followed by a matching closing `---` / `...` delimiter on its own line.
- **Reading (`parseFrontmatter(raw)`):** Zero-dep parser supporting standard frontmatter constructs used across Obsidian/Jekyll/static-site Markdown folders:
  - Simple `key: value` scalars (unquoted, single-quoted, double-quoted, booleans, numbers, dates).
  - Inline flow arrays (`tags: [a, b]`) and multi-line dash lists (`- item`).
  - Preserves unknown/nested YAML sections intact without losing data.
- **Patching (`patchFrontmatter(raw, patchMap)`):**
  - Splits lines preserving exact original EOL (`\r\n` vs `\n`).
  - For each `[key, value]` in `patchMap`:
    - **Update existing key:** Replaces ONLY that key's line span (single line, or key line + indented list items) in place — keeping original key position, comments, and every other key untouched.
    - **Delete key (`value === undefined`):** Removes only that key's line span.
    - **Insert new key:** Appends cleanly right before the closing `---` line.
    - **File has no frontmatter yet:** Prepends a clean `---\nkey: value\n---\n\n` block without altering any line of the body.
  - **No-op guarantee:** If the effective value already matches, returns the exact original string (`result === raw`) so zero disk write occurs.

### 1.2 Surgical Block-Range Patcher (`js/markdown/blocks.js`)
- `parseBlocks(bodyText)` scans lines in a single pass and returns blocks with `{ id, type, startLine, endLine, raw, meta }`.
- `patchBlock(fullFileText, block, newBlockRaw)`:
  - Computes absolute line offset (frontmatter line count + `block.startLine`..`block.endLine`).
  - Splices ONLY those exact lines.
  - If `newBlockRaw === ''` (block deleted), also collapses at most one adjacent blank separator line cleanly so deleted blocks don't leave triple blank lines.
- `reorderBlocks(fullFileText, fromIndex, toIndex)`:
  - Extracts the exact source slice for `fromIndex` and moves it before/after `toIndex` while keeping every other block's bytes untouched.

### 1.3 1-Line Checkbox Patcher (`js/markdown/checkbox.js`)
- Each rendered task list checkbox carries its exact body line index `data-line="<n>"`.
- Clicking checkbox at line `n` replaces ONLY the first `^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\])` match on that exact line (`' '` ↔ `'x'`).
- Guaranteed 1-line `git diff` on every checkbox toggle.

### 1.4 `_view.yaml` Parser & Serializer (`js/storage/viewConfig.js`)
- Clean zero-dep YAML reader/writer tailored for `_view.yaml` supporting:
  - `title`, `icon`, `view` (`board` | `table` | `list`), `group_by`, `columns` (both string arrays like `[inbox, shortlisted]` AND object arrays `{ id, label, color }`), `card_fields`, `sort: { field, direction }`, `filters`, and `collapsed_columns`.
  - Gracefully handles missing/partial fields with sensible defaults (never crashes on hand-edited `_view.yaml`).

---

## 2. Clean Expandable Vanilla JS Architecture

To ensure Folio stays effortless to extend without React or a bundler, enforce strict responsibility boundaries:

### 2.1 Unidirectional Store + Command Bus (`js/state/`)
- **`store.js`:** Tiny observable state container (`getState()`, `setState(patch)`, `subscribe(selectorOrListener)`). Holds:
  - `workspace`: `{ adapter, id, name, status }`
  - `tree`: recursive `WorkspaceEntry[]` + `expandedFolders` + `favorites`
  - `activePath`: currently open page or folder path
  - `peekPath`: currently open Side Peek path (synced with `?peek=`)
  - `history`: `{ stack, index }` for `Cmd+[` / `Cmd+]`
  - `openDocuments`: map of `path → { raw, mtime, blocks, frontmatter, dirtyBlockIndex, conflict }`
  - `settings`: `{ theme, font, width, shortcutHints, vimNav, sidebarWidth }`
- **`commands.js`:** Single entry point for all workspace mutations (`openPath`, `openPeek`, `closePeek`, `saveBlock`, `toggleCheckbox`, `patchProperty`, `createPage`, `createBoard`, `addBoardView`, `removeBoardView`, `renameEntry`, `duplicatePage`, `deleteEntry`, `reorderBlock`, `moveCard`, `setIcon`, `toggleFavorite`, `saveRawFile`).
  - Components **never** touch the filesystem directly — they dispatch commands, keeping UI code thin, clean, and decoupled from storage!
- **`dom.js` (`js/ui/dom.js`):** Tiny ~50-line DOM builder (`h(tag, attrs, ...children)`) + `clear(node)` + `trapFocus(container)` + `announce(text)` + `showToast(text)`. Keeps component code clean, readable, and XSS-safe without template string HTML injection.

### 2.2 `WorkspaceAdapter` Contract (`js/storage/`)
Both `FsAccessAdapter` (real disk) and `MemoryAdapter` (Interactive Demo) implement the exact same async interface:

```js
// WorkspaceAdapter interface
{
  kind: 'fs' | 'memory',
  rootName: string,
  workspaceId: string,
  listTree(),                              // -> WorkspaceEntry[]
  readFile(path),                          // -> { path, content, lastModified }
  readBlob(path),                          // -> Blob | File (for local images)
  writeFile(path, content, expectedRaw?),  // -> { path, content, lastModified }
  createFile(path, content),               // -> { path, content, lastModified }
  createDirectory(path),                   // -> void
  moveEntry(fromPath, toPath),             // -> void (safe copy-verify-delete fallback)
  deleteEntry(path, { recursive }?),       // -> void
  watchFiles(paths),                       // -> void
  subscribeChanges(listener),              // -> unsubscribe()
  onStatus(listener),                      // -> void
}
```

---

## 3. File System Access & Seamless Agent Co-Editing (`js/storage/fsAdapter.js`)

### 3.1 Handle Persistence & Reconnect
- Store `{ id, handle }` in IndexedDB (`folio-db`, object store `handles`) under key `'latest'` (and match existing workspaces via `handle.isSameEntry()` so favorites & expanded folders stay bound to the right directory).
- On startup:
  1. Check `savedDirectory()`.
  2. Call `handle.queryPermission({ mode: 'readwrite' })`.
  3. If `'granted'`, open the workspace immediately.
  4. If `'prompt'`, show the clean 1-click **`Reconnect "<folder>"`** screen (Chrome requires a user gesture to call `requestPermission()`).

### 3.2 Safety Rules
- **Protected names (never read, list, modify, or delete):** `.git`, `.hg`, `.svn`, `node_modules`, `.DS_Store`, `Thumbs.db`.
- **Path validation:** Reject `..`, leading `/`, null bytes, and empty segments.
- **Atomic writes:** Always use `handle.createWritable()` → `write()` → `close()` (with `abort()` on error) so partial files are never left on disk.
- **Safe renames/moves:** Use native `fileHandle.move()` when available; otherwise copy all files, verify SHA-256 hashes (via built-in `crypto.subtle.digest`), and remove the source **only** after full verification succeeds.

### 3.3 Live External Watching & Block-Aware Co-Editing
- **Dual watcher:** Start `FileSystemObserver` (recursive) when supported by Chromium **plus** a lightweight 2-second poll on open/visible files (checking `lastModified` + length/content) + `window.focus` refresh, so external edits by Cursor, Codex, or `git checkout` appear within ≤2 seconds reliably.
- **Block-aware live refresh (no heavy 3-way merge needed!):**
  When an external change is detected on a currently open file:
  1. If the user is **not currently editing a block** (and not dirty in Raw mode): silently update the document state and re-render cleanly while preserving scroll position.
  2. If the user **is actively editing block `k`**:
     - Parse the new disk content into blocks and check if the block matching the user's pre-edit snapshot `originalBlockRaw` still exists cleanly on disk unchanged.
     - **Different block changed on disk (95% of agent co-edits!):** Update all untouched blocks around the user silently while keeping the active block's textarea focused with caret intact! Show a quiet non-intrusive status pulse (`Updated from disk`).
     - **Same active block changed on disk (true conflict):** Never overwrite disk or throw away the user's typing. Show a **quiet, understated inline bar** directly above that block:
       `Updated on disk · [Keep mine] · [Use disk] · [Show diff]`
       - `Keep mine` saves the user's block over the disk block.
       - `Use disk` discards the user's block edit and loads disk's version.
       - `Show diff` toggles a compact inline red/green line comparison right inside the bar so the user can decide in 2 seconds.

---

## 4. Built-In Interactive Demo Workspace (`js/storage/memoryAdapter.js`)

Seeded cleanly in memory so Folio is immediately impressive and testable on GitHub Pages or non-Chromium browsers without touching disk:
- `README.md` — Welcome page showcasing headings, checklists, callouts (`[!TIP]`), syntax-highlighted code blocks, GFM table, and relative links to try clicking & `Cmd+Click` Side Peek.
- `ideas/_view.yaml` + 4 rich idea cards (`status: inbox / shortlisted / someday / done`, icons, priorities, checklists) — immediately demonstrates Board, Table, List views, drag-and-drop, and Side Peek.
- `tasks/_view.yaml` + 3 sprint task cards — demonstrates a second board with `due` dates and `priority`.
- `notes/architecture.md` — Demonstrates nested folder tree, code blocks, quotes, and full-text search (`Cmd+Shift+F`).
