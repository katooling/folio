# Editor, Markdown Renderer & Dual-Format Clipboard

Folio's page canvas feels like Notion when reading and like a crisp Markdown editor when touching any block — with **no "Edit" button** in the corner and **exact industry-standard clipboard parity** with Cursor, Codex, and Slack.

---

## 1. Per-Block Live Editing Model

### 1.1 Block Segmentation (`js/markdown/blocks.js`)
The Markdown body (everything after optional YAML frontmatter) is parsed into an ordered array of top-level blocks, each tracking its exact 0-based line range `[startLine, endLine]` (inclusive) and raw source slice `raw`:

| Block Type | Syntax Recognized | Editing Granularity |
| --- | --- | --- |
| `heading` | `#` through `######` ATX headings | Single block (renders/edits in matching heading size & weight) |
| `paragraph` | Contiguous non-empty lines not starting another block | Single block |
| `list` | Contiguous bullet (`-`, `*`, `+`), numbered (`1.`), or task (`- [ ]`, `- [x]`) list including indented nested items | **Whole contiguous list** opens as one auto-sized inline editor (simpler bulk selection & editing) |
| `blockquote` | Contiguous `>` lines; if first line matches `^>\s*\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]` renders as a styled **Callout**; plain `>` stays a classic **Quote** | Whole blockquote/callout block |
| `code` | Fenced ```` ```lang ```` or `~~~lang` blocks | Whole fenced block (monospace editor) |
| `table` | GFM pipe table (header + `---` separator + rows) | Whole table block (monospace aligned editor) |
| `hr` | `---`, `***`, `___` thematic break | Click selects; `Backspace`/`Delete` removes |
| `image` | Standalone `![alt](src)` line | Renders image cleanly; click/Edit shows Markdown source line |

**Critical Invariant:** When saving an edited block, Folio splices ONLY lines `[startLine..endLine]` in the document string (preserving exact `\n` / `\r\n` endings and every single byte outside that range).

### 1.2 Seamless Click-to-Edit & Zero Layout Jump
- **Reading by default:** Every block renders cleanly as styled HTML.
- **Direct interactive controls (do NOT trigger edit mode):**
  - Clicking a **task checkbox** (`- [ ]` / `- [x]`) immediately toggles it via surgical 1-line patch (`checkbox.js`) and stays in rendered view.
  - Clicking a **link** navigates (external URLs open in new tab; relative `.md` links open in Folio; `Cmd/Ctrl+Click` opens in Side Peek).
  - Clicking a code block's hover **Copy** button copies the code block's raw content and flashes `Copied`.
- **Entering edit mode:**
  - Clicking anywhere else on a block activates inline editing on **that block only** using a borderless, auto-growing `<textarea>` styled to match the block's exact typography (`font-size`, `font-weight`, `line-height`, `font-family`, margins) so there is zero layout shift.
  - **Smart caret placement:** Approximate the clicked character offset from the click coordinates/selection so the cursor lands right near where the user clicked (never jumping blindly to line 1, col 0).
  - Clicking empty whitespace below the last block creates (or focuses) a new trailing empty paragraph block immediately so you can always click at the bottom and start typing (exact Notion behavior).
- **Exiting & committing:**
  - Clicking outside the active block, pressing `Esc`, or pressing `Cmd/Ctrl+Enter` commits changes immediately and renders the block back into clean HTML.
  - **Auto-save:** While typing inside a block, debounce surgical disk saves at **`500ms`** of idle (plus immediate flush on blur / block switch / `beforeunload`). If content is unchanged, write **zero bytes** to disk.

### 1.3 Natural Keyboard Editing Transitions
Make keyboard editing feel effortless across block boundaries (Obsidian Live Preview + Notion conventions):

- **Single-line-flow blocks (`paragraph`, `heading`):**
  - `Enter`: Splits the block at the caret (if mid-text) or commits and inserts a new empty block below, focusing it immediately.
  - `Shift+Enter`: Inserts a literal newline inside the current block.
- **Multi-line blocks (`list`, `blockquote`, `code`, `table`):**
  - `Enter`: Inserts a newline inside the block.
    - Inside `list`: auto-continues the current marker (`- `, `* `, `- [ ] `, or incremented `2. `) at the same indentation. Pressing `Enter` on an empty list item (`- ` or `- [ ] `) removes the empty marker cleanly (or exits the list on a second Enter).
    - Inside `blockquote`: auto-continues `> ` (Enter on empty `> ` exits).
  - `Tab` / `Shift+Tab`: Indents / outdents the current line or all selected lines by 2 spaces (never traps focus away unexpectedly — `Esc` exits the block so keyboard users can always tab out!).
  - `Cmd/Ctrl+Enter` or `Esc`: Commits and renders back.
- **Seamless vertical block navigation:**
  - `ArrowUp` when the caret is on the **first visual line** of the active block commits and moves into the **previous block** (caret at end).
  - `ArrowDown` when the caret is on the **last visual line** of the active block commits and moves into the **next block** (caret at start).
- **Merging & deleting:**
  - `Backspace` at caret position `0` of an **empty** block deletes that block and focuses the end of the previous block.
  - `Backspace` at caret position `0` of a non-empty paragraph merges it into the previous paragraph (when previous is also a paragraph).
- **Inline Markdown shortcuts (inside active block):**
  - `Cmd/Ctrl+B` → wrap/unwrap `**bold**`
  - `Cmd/Ctrl+I` → wrap/unwrap `*italic*`
  - `Cmd/Ctrl+E` → wrap/unwrap `` `code` ``
  - `Cmd/Ctrl+Shift+S` → wrap/unwrap `~~strike~~`
  - `Cmd/Ctrl+K` → wrap `[selection](url)` (selecting `url` ready to type/paste)
  - Auto-pair brackets/backticks gently only when wrapping a non-empty selection (never annoying mid-word auto-closing).

### 1.4 Notion `/` Slash Command Menu & Block Gutter Controls
- **Slash Menu (`/`):**
  - Typing `/` at the start of an empty block (or after whitespace on a blank line) opens a crisp floating popover anchored to the caret.
  - Continues filtering live as you type (`/h2`, `/todo`, `/code`, `/tab`, `/call`).
  - `↑` / `↓` navigate, `Enter` inserts the template & positions caret inside, `Esc` dismisses and leaves `/` as plain text.
  - **Items:** Heading 1 (`# `), Heading 2 (`## `), Heading 3 (`### `), Bullet List (`- `), Numbered List (`1. `), To-do List (`- [ ] `), Quote (`> `), Callout (`> [!NOTE]\n> `), Code Block (```` ```\n\n``` ````), Table (2x2 GFM starter), Divider (`---`).
- **Hover Block Gutter (Notion calm — hidden until row hover/focus):**
  - Left of each block: subtle `+` (insert empty block below & open `/` menu) and `⋮⋮` drag handle.
  - Dragging `⋮⋮` reorders top-level blocks with a crisp blue drop-line indicator and updates the file cleanly without touching untouched blocks.
  - Keyboard alternative: `Alt+Shift+ArrowUp` / `Alt+Shift+ArrowDown` swaps the active block up/down.

### 1.5 Full-File Raw Markdown Escape Hatch (`Cmd+Shift+M`)
- **No prominent top-right "Edit" button.**
- Inside the subtle top-right `•••` page menu (and via `Cmd+Shift+M` or `Cmd+P` → `> Raw Markdown`), users can toggle **Raw Markdown Mode** to inspect or bulk-edit the entire raw file (including YAML frontmatter) in one monospace textarea with live save & `Esc` / `Cmd+Shift+M` to return.

---

## 2. Zero-Dependency Markdown Renderer & Highlighter

### 2.1 Supported GFM Syntax (`js/markdown/renderer.js`)
- Headings `H1–H6` (with stable slug IDs), paragraphs, soft/hard line breaks.
- Inline: `**bold**`, `*italic*`, `***bold italic***`, `~~strikethrough~~`, `` `inline code` ``, `[label](url)` links, autolinks (`https://...`), escaped characters (`\*`, `\_`, `\[`), inline images `![alt](src)`.
- Lists: nested unordered (`-`, `*`, `+`), ordered (`1.`), and GFM task lists (`- [ ]`, `- [x]`) with interactive checkboxes.
- Blockquotes (`>`) and GitHub/Obsidian Callouts (`> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`, `> [!IMPORTANT]`, `> [!CAUTION]`) with subtle tinted left border + icon + title.
- Fenced code blocks (` ```lang `) with language label pill, hover **Copy** button, and syntax highlighting.
- GFM Tables with column alignment (`:---`, `:---:`, `---:`), horizontal scroll wrapper on narrow screens.
- Horizontal rules (`---`, `***`, `___`).
- **Local Relative Links & Images:**
  - Relative `.md` links (e.g. `../guidelines/working-agreement.md` or `./notes.md`) resolve against the current file's directory and open inside Folio (`Cmd/Ctrl+Click` opens in Side Peek).
  - Relative image paths (`./diagram.png`) load via `adapter.readBlob(resolvedPath)` → `URL.createObjectURL(blob)` with proper cleanup (`URL.revokeObjectURL`) when navigating away.

### 2.2 Strict XSS Security
- Never pass raw user/file HTML directly into `innerHTML` unescaped.
- Escape all HTML metacharacters (`& < > " '`) before applying inline Markdown formatting.
- Validate all link `href` and image `src` URLs against a strict allowlist (`http:`, `https:`, `mailto:`, `#`, or relative paths without scheme). Block `javascript:`, `vbscript:`, and untrusted `data:` URLs.

### 2.3 Lightweight Zero-Dep Syntax Highlighter (`js/markdown/highlight.js`)
- ~150-line single-pass regex tokenizer (zero dependencies, zero catastrophic backtracking) producing clean `<span class="tok-*">` spans for:
  - `js` / `jsx` / `ts` / `tsx`, `py` / `python`, `sh` / `bash` / `zsh`, `json`, `yaml` / `yml`, `sql`, `go`, `html` / `xml`, `css`.
- Token classes: `tok-comment`, `tok-string`, `tok-keyword`, `tok-number`, `tok-func`, `tok-key`, `tok-op`, `tok-tag` — styled cleanly in both Light and Dark Notion themes.
- Unknown languages render cleanly as escaped plain monospace text without error.

---

## 3. Dual-Format Clipboard & Paste Parity (`js/markdown/clipboard.js`)

This matches how modern developer/knowledge tools (**Cursor, Codex, Notion, Slack, GitHub**) handle copy and paste seamlessly across apps.

### 3.1 Copying FROM Folio (Single Block, Cross-Block Selection, Full Page)
Listen to the `copy` event on the page canvas & Side Peek (when not inside a plain text input/raw textarea):

1. **Determine selected Markdown:**
   - **Full-page selection (`Cmd+A` on Reading canvas):** Selects the entire page body (**excluding YAML frontmatter**) so pasting into Slack/Docs/Cursor never leaks `---\nid: ...\n---` noise.
   - **Multi-block drag selection:** Inspect `window.getSelection()` start/end DOM containers mapped to `data-block-index`:
     - Fully covered middle blocks contribute their **exact raw Markdown** verbatim.
     - Partially selected first/last blocks convert the selected DOM fragment accurately back to clean Markdown (preserving inline `**bold**`, `*italic*`, `` `code` ``, `[links](url)`, list markers, etc.) — or slice verbatim when selection aligns with block boundaries.
   - **Single-block partial selection:** Converts the selected inline fragment accurately to Markdown (or if inside a `<code>` / `<pre>` block, copies the raw code text verbatim).
   - **Page Menu "Copy Page as Markdown":** Copies the complete body (excluding frontmatter) in dual format and shows a subtle toast `Copied page as Markdown`.
2. **Write BOTH MIME types simultaneously:**
   - `e.clipboardData.setData('text/plain', markdownText)` → **exact clean Markdown** (consumed by Cursor, Codex, VS Code, Terminal, GitHub raw editors).
   - `e.clipboardData.setData('text/html', semanticHtml)` → **clean, self-contained semantic HTML** (`<h1>`, `<p>`, `<strong>`, `<em>`, `<ul>`, `<ol>`, `<li>`, `<pre><code>`, `<blockquote>`, `<table>`, `<a href>`, zero Folio-internal `data-*` attributes or button chrome like "Copy" labels!) (consumed by Slack, Google Docs, Notion, Gmail, Confluence).
   - Call `e.preventDefault()`.

### 3.2 Pasting INTO Folio
Listen to the `paste` event inside active block editors (and when a page has focus):

1. **Plain-text paste (`Cmd/Ctrl+Shift+V`, or when clipboard has no `text/html`):**
   - Insert `text/plain` verbatim at the caret.
2. **Smart URL-over-selection paste (Notion / Slack / GitHub standard):**
   - If the pasted `text/plain` is a single `http://` or `https://` URL and the user currently has non-empty text selected, wrap the selection as `[selected text](url)` instead of overwriting it.
3. **Code-editor / plain-Markdown source detection:**
   - Apps like VS Code, Cursor, and Codex often place syntax-highlighted HTML in `text/html` alongside exact Markdown or code in `text/plain` (detectable via `<meta name="generator">` / `vscode` classes / `font-family: monospace` wrapper or when `text/plain` already contains clear Markdown syntax like `# `, `- [ ] `, ```` ``` ````). In those cases, prefer `text/plain` directly so Markdown is never double-escaped!
4. **Rich HTML → Markdown conversion (from Slack, Notion, Confluence, Google Docs, web pages):**
   - Parse `text/html` safely using `DOMParser` (`new DOMParser().parseFromString(html, 'text/html')` — inert document, never executes scripts) and walk the DOM to emit clean GFM Markdown:
     - `h1`–`h6` → `# `–`###### `
     - `strong`/`b` → `**...**`, `em`/`i` → `*...*`, `del`/`s` → `~~...~~`, inline `code` → `` `...` ``
     - `a[href]` → `[text](href)` (valid URLs only)
     - `ul`/`ol`/`li` (preserving nesting & `<input type="checkbox">` → `- [ ]` / `- [x]`)
     - `blockquote` → `> ` prefixed lines
     - `pre > code` / `pre` → fenced ```` ```lang ```` blocks
     - `table` → GFM pipe tables
     - `hr` → `---`, `br` → newline
   - Strip all inline CSS, `style`, `class`, Slack emoji wrapper noise, and empty spans cleanly.
5. **Multi-block paste handling:**
   - If pasted Markdown contains multiple top-level blocks (separated by blank lines) while editing a `paragraph`, save & re-segment cleanly so the pasted headings/lists/code blocks become proper live blocks immediately!
