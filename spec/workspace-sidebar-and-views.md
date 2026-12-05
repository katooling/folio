# IDE Sidebar, Notion Icons, Multi-View Folders & Side Peek

Folio blends the **fast, spacious, keyboard-navigable tree of VS Code / Sublime** with **Notion's icon picker, inline properties, multi-view databases (`_view.yaml`), and Side Peek drawer**.

---

## 1. IDE-Grade Resizable Sidebar (`js/components/sidebar.js`)

### 1.1 Dimensions & Chrome
- **Default width:** **`280px`** (wider and more comfortable than Notion's cramped default).
- **Drag-resizable:** `4px` invisible hit-area along the right border highlights softly on hover; drag smoothly between **`220px` and `480px`** (double-click the divider to reset to `280px`). Width persists in `localStorage`.
- **Collapsible:** `Cmd/Ctrl+B` or `Cmd/Ctrl+\` toggles collapse smoothly; a quiet floating expand button appears in the top-left when collapsed. On narrow viewports (`< 820px`), the sidebar opens as a slide-over overlay with backdrop.

### 1.2 Sidebar Structure (Top to Bottom)
1. **Workspace Header:**
   - Current folder name (truncated gracefully with tooltip) + subtle Switch Folder icon button.
   - Compact **Quick Open** bar button showing `Search…` + `<kbd>⌘P</kbd>` hint (opens `Cmd+P`).
   - Quick `+` button with dropdown: `New Page`, `New Board…`, `New Folder`.
2. **Favorites Section (pinned):**
   - Appears automatically when ≥1 page/folder is starred; hidden when empty so there's zero clutter.
   - Stored per workspace ID in `localStorage`.
3. **IDE File Explorer Tree (`role="tree"`):**
   - Clean folder hierarchy with subtle vertical indent guides (VS Code style), crisp rotate-on-expand chevrons (`▸`/`▾`), and file/folder/board icons:
     - Shows custom emoji `icon:` from frontmatter / `_view.yaml` if present; otherwise crisp muted inline SVG icon (Board grid icon for folders containing `_view.yaml`, Folder icon for normal folders, Document icon for `.md` files).
   - Folders sorted first (alphabetically), then Markdown files (showing frontmatter `title:` or prettified filename, with filename tooltip on hover). Hide `_view.yaml`, dotfiles (`.git`, `.DS_Store`), and non-content noise cleanly.
   - **Hover actions** (appear smoothly on row hover, zero clutter at rest):
     - On folders/boards: subtle `+` (create page directly inside that folder) and `•••` (opens context menu).
     - On pages: subtle `•••` (opens context menu).
   - **Active row highlight** + auto-expand ancestor folders when opening a page via `Cmd+P` or relative link.
4. **Sidebar Footer (compact, single quiet strip):**
   - **Sync status dot + label:** `Watching` (green dot), `Polling` (muted dot), `Demo` (blue dot), or clickable `Reconnect` (amber dot).
   - Icon buttons: `?` (Shortcuts), `⚙` (Settings `Cmd+,`), and `Install` (hidden unless PWA installable).

### 1.3 IDE Keyboard Navigation & Inline Rename
- **`Cmd/Ctrl+1`** moves focus to the Sidebar tree (roving `tabindex`).
- **`↑` / `↓`**: Move selection across visible rows.
- **`→`**: Expand collapsed folder, or move to its first child if already expanded.
- **`←`**: Collapse expanded folder, or jump to parent folder.
- **`Enter`**: Open selected page/folder in main canvas (and move focus to canvas if desired).
- **`Space`**: Open selected page in **Side Peek** without losing tree focus.
- **`F2`** (or Context Menu → `Rename`): Turns the row's label into an inline text input right inside the tree (pre-selecting stem without `.md`). `Enter` renames safely on disk (`moveEntry` with extension preserved); `Esc` cancels.
- **`Delete` / `Backspace`**: Prompts lightweight confirmation modal before deleting (never deletes silently or touches protected folders).

### 1.4 Right-Click Context Menu
Right-clicking any tree row (or clicking its hover `•••` button) opens a crisp, keyboard-navigable (`↑`/`↓`/`Enter`/`Esc`) menu positioned inside the viewport:
- **Folder / Board actions:** `New Page`, `New Board…`, `New Subfolder`, `Set Icon…`, `Add Board View` / `Remove Board View`, `Add/Remove Favorite`, `Rename (F2)`, `Copy Relative Path`, `Delete`.
- **Page actions:** `Open`, `Open in Side Peek`, `Set Icon…`, `Add/Remove Favorite`, `Rename (F2)`, `Duplicate`, `Copy Relative Path`, `Delete`.
- **Empty sidebar area:** `New Page`, `New Board…`, `New Folder`, `Collapse All Folders`.

---

## 2. Portable Notion Icon Picker (`js/components/modals.js`)

- **Trigger points:**
  - Hovering above a Page Title reveals subtle `Add icon` (when unset); clicking an existing icon above the title opens the picker.
  - Clicking a Folder / Board header icon opens the picker.
  - Sidebar right-click → `Set Icon…`.
- **Zero-dependency curated picker:**
  - Floating popover with instant keyword search input (auto-focused), category tabs (**Recent**, **Work & Status**, **Docs & Writing**, **Dev & Tech**, **Symbols & Colors**, **Objects** — ~120 high-signal curated emojis), a **"Random"** button, a **"Remove"** button, and ability to paste/type any single Unicode emoji.
- **Portable on-disk storage:**
  - **Pages:** Surgically patches `icon: 🚀` into YAML frontmatter (adds frontmatter block cleanly if the file had none; removes only the `icon:` line on Remove).
  - **Folders / Boards:** Saves `icon: 📋` inside `<folder>/_view.yaml` (creates minimal `_view.yaml` if needed).
  - Because icons live in plain YAML, they sync via Git and remain visible to Cursor/Codex.

---

## 3. Page Header & Inline Property Pills (`js/components/pageView.js`, `propertyBar.js`)

- **Top Bar (`js/components/topbar.js`):**
  - History `←` / `→` buttons (`Cmd+[` / `Cmd+]`), clickable **Breadcrumbs** (`folder / subfolder / page`), subtle **Favorite ★** toggle, and quiet **`•••` Page Menu** (`Copy Page as Markdown`, `Edit Raw Markdown (⌘⇧M)`, `Page Width: Standard / Wide`, `Open in Side Peek`, `Duplicate`, `Delete`).
  - **No top-right "Edit" button.**
- **Page Header:**
  - Large clickable Icon (42px when set) + subtle hover `Add icon` / `Add property` row.
  - Borderless inline-editable **Page Title** (`32px`, bold). Editing patches `title:` in frontmatter (or H1 if no frontmatter title exists) without touching the rest of the file.
- **Property Bar (`js/components/propertyBar.js`):**
  - Clean, quiet Notion-style metadata rows directly below the title (excluding internal keys like `icon` and `title` already shown in the header).
  - Clicking any value edits it inline:
    - **Tags / arrays** (`tags: [a, b]`): pill chips with `×` remove + inline `+ add` input.
    - **Dates** (`due`, `created`, `updated`, or `YYYY-MM-DD` values): native date input or quick text edit.
    - **Enums / short status values** (`status`, `priority`, `bucket`): suggests existing values seen across sibling pages in the same folder!
    - **Booleans**: quick toggle pill.
    - **URLs**: clickable link pill + edit icon.
  - **`+ Add property`** button adds a new key/value cleanly via surgical frontmatter patch.
  - If a file has >6 properties, show a subtle `Show all N properties` / collapse toggle so the reading canvas stays calm.

---

## 4. Declarative Multi-View Folders (`_view.yaml` · `js/components/folderView.js`)

### 4.1 Two Easy Ways to Create / Use Boards
1. **Create a Brand-New Board (`New Board…`):**
   - Triggered from Sidebar `+`, Sidebar right-click → `New Board…`, or `Cmd+P` → `> New Board`.
   - Crisp modal asks for:
     - **Board Name** (slugified to folder name, e.g. `Sprint Tasks` → `sprint-tasks/`)
     - **Icon** (defaults to `📋`, clickable to change)
     - **Group-by Property** (default `status`)
     - **Columns Preset:**
       - *Tasks:* `To Do`, `Doing`, `Done`
       - *Ideas:* `Inbox`, `Shortlisted`, `Someday`, `Done`
       - *Priority:* `P0`, `P1`, `P2`, `Backlog`
       - *Custom:* inline add/remove/reorder column chips
   - Creates `<folder>/_view.yaml` and immediately opens the new board ready for cards.
2. **Convert Any Existing Folder (`+ Add Board View`):**
   - Clicking any plain folder in the sidebar shows a clean directory listing + a subtle **`+ Add Board View`** button in the folder header.
   - Clicking it opens a compact popover that **auto-scans existing `.md` files in that folder** for common frontmatter keys (e.g. `status`, `bucket`, `priority`, `stage`) and lets you pick which key to group by (or create `status`).
   - **100% Non-Destructive:** Writes **only `_view.yaml`** — never touches any existing `.md` files!
   - Pages that don't have the grouped field yet appear safely in an automatic **"No `<Property>`"** column. Dragging a card from "No Status" into `Doing` cleanly patches `status: doing` into that file's frontmatter.
   - **Reversible Anytime:** Folder `•••` menu → **`Remove Board View`** deletes only `_view.yaml`, leaving every `.md` file untouched.

### 4.2 Three Folder View Tabs (All Persisted in `_view.yaml`)
Any folder with `_view.yaml` shows clean Notion-style view switcher tabs in its header:

1. **Board View (Kanban):**
   - Horizontal scrollable columns with tinted Notion pill headers + card count badge.
   - **Drag-and-drop cards** between columns (smooth visual drop target + ghost styling) → patches **only the grouped frontmatter line** on disk (`git diff` = 1 line).
   - Cards show icon + title + up to 3 configured `card_fields` property pills (e.g. `priority`, `due`, `effort`).
   - Clicking a card opens it in **Side Peek** (instant preview & full live editing without leaving the board!).
   - **`+ New`** inline button at the bottom of every column → inline title input → `Enter` creates `<slug>.md` with the column's YAML value pre-filled (handles duplicate filenames automatically by suffixing `-2`, `-3`).
   - **In-board column management:** Column `•••` menu (`Rename column`, `Move left`, `Move right`, `Collapse column`, `Delete column`) + **`+ Add column`** button at the right edge — all saved cleanly to `_view.yaml`.
   - **`Group by` switcher** in toolbar lets you pivot columns dynamically by any frontmatter key present in the folder (e.g., switch `status` ↔ `priority`).
2. **Table View:**
   - Clean Notion-styled data table with sticky header row.
   - Columns: Page title (icon + title, click → Side Peek) + all configured/detected frontmatter properties.
   - Click any column header to sort ascending / descending (type-aware: numbers, dates, `P0/P1/P2` priorities, alphabetical).
   - Click any property cell to edit it inline (surgically patches that file's frontmatter).
   - Inline **`+ New`** row at the bottom of the table.
3. **List View:**
   - Ultra-clean compact Notion rows: icon + title on the left, subtle muted property badges on the right (hover highlights softly; click → Side Peek or full page). Ideal for notes, meetings, and reading lists.

### 4.3 Shared View Toolbar (Filter & Sort)
- **Filter:** Click `Filter` → pick property + operator (`is`, `is not`, `contains`, `is empty`) + value → displays removable filter chips (`priority: P1 ×`).
- **Sort:** Pick any frontmatter property or `Title` / `Modified` + `Asc / Desc`.
- **Customize Properties:** Toggle which frontmatter properties appear on cards / table columns (`card_fields`).

### 4.4 Declarative `_view.yaml` Schema
```yaml
title: Ideas Holding Tank
icon: 💡
view: board          # board | table | list
group_by: status
columns:
  - id: inbox
    label: Inbox
    color: gray
  - id: shortlisted
    label: Shortlisted
    color: blue
  - id: someday
    label: Someday
    color: yellow
  - id: done
    label: Done
    color: green
card_fields:
  - priority
  - track
  - due
sort:
  field: priority
  direction: asc
```
*(Backward-compatible with `_view.yaml` files that use either object columns `{id, label}` or plain string arrays `columns: [inbox, shortlisted]`.)*

---

## 5. URL-Bound Side Peek Drawer (`js/components/sidePeek.js`)

- Opens smoothly from the right (`width: clamp(440px, 50vw, 720px)`, drag-resizable left edge) whenever you:
  - Click a card/row in **Board**, **Table**, or **List** view.
  - `Cmd/Ctrl+Click` any relative `.md` link inside a page.
  - Press `Space` on a page in the Sidebar tree.
- **URL-bound (`?peek=relative/path.md`):** Reloading or navigating back/forward preserves the exact peeked page cleanly.
- **Full interactive experience inside Side Peek:** Hosts the exact same `PageView` component (icon picker, inline title, property pills, per-block live editing, checkboxes, dual-format copy/paste).
- **Drawer Header Controls:**
  - `«` Close (`Esc`)
  - `⤢` Open as full page (closes peek and navigates main canvas)
  - `↑` / `↓` Step to previous / next card in the underlying Board/Table/List view!
  - `★` Favorite & `•••` Page Menu.
