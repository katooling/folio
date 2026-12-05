import { basename, dirname, diskChanged, exists, isSystemFile, isWithin, notFound, pathParts, sortEntries, visibleName, writableAsset, writableText } from './adapter.js'

export class MemoryAdapter {
  kind = 'memory'
  rootName = 'Demo workspace'
  workspaceId = 'folio-demo-v2'
  #files = new Map()
  #blobs = new Map()
  #folders = new Set([''])
  #listeners = new Set()
  #clock = Date.now()

  constructor(seed) {
    for (const [path, content] of Object.entries(seed)) {
      pathParts(path)
      let folder = dirname(path)
      while (folder) { this.#folders.add(folder); folder = dirname(folder) }
      this.#files.set(path, { path, content, lastModified: ++this.#clock })
    }
  }

  async listTree() {
    const byFolder = new Map()
    const counts = new Map()
    for (const path of [...this.#folders, ...this.#files.keys(), ...this.#blobs.keys()]) {
      if (!path) continue
      const kind = this.#folders.has(path) ? 'directory' : 'file'
      const name = basename(path)
      const folder = dirname(path)
      if (!(kind === 'file' && isSystemFile(name))) counts.set(folder, (counts.get(folder) || 0) + 1)
      if (!visibleName(name, kind)) continue
      const siblings = byFolder.get(folder) || []
      siblings.push({ path, name, kind })
      byFolder.set(folder, siblings)
    }
    const branch = folder => (byFolder.get(folder) || []).sort(sortEntries).map(entry =>
      entry.kind === 'directory' ? { ...entry, count: counts.get(entry.path) || 0, children: branch(entry.path) } : entry)
    return branch('')
  }

  async readFile(path) {
    pathParts(path)
    const entry = this.#files.get(path)
    if (!entry) throw notFound(path)
    return { ...entry }
  }

  async readBlob(path) {
    if (this.#blobs.has(path)) return this.#blobs.get(path)
    const { content } = await this.readFile(path)
    return new Blob([content], { type: path.endsWith('.svg') ? 'image/svg+xml' : 'text/plain' })
  }

  async writeBinary(path, blob) {
    const data = writableAsset(path, blob)
    const assets = dirname(path)
    if (!this.#folders.has(dirname(assets))) throw notFound(dirname(assets))
    if (this.#files.has(assets) || this.#blobs.has(assets)) throw exists(assets)
    this.#folders.add(assets)
    this.#available(path)
    this.#blobs.set(path, data)
    this.#emit([path])
  }

  async writeFile(path, content, expectedRaw) {
    writableText(path)
    if (typeof content !== 'string') throw new TypeError('Markdown and view configuration must be text.')
    const current = this.#files.get(path)
    if (!current) throw notFound(path)
    if (current.content === content) return { ...current }
    if (expectedRaw !== undefined && current.content !== expectedRaw) throw diskChanged()
    return this.#put(path, content)
  }

  async createFile(path, content) {
    writableText(path)
    this.#available(path)
    return this.#put(path, content)
  }

  async createDirectory(path) {
    pathParts(path)
    this.#available(path)
    this.#folders.add(path)
    this.#emit([path])
  }

  async moveEntry(from, to) {
    pathParts(from)
    pathParts(to)
    if (from === to) return
    if (isWithin(to, from)) throw new Error('A folder cannot move inside itself.')
    this.#available(to)
    const file = this.#files.get(from)
    if (file) {
      writableText(from)
      writableText(to)
      this.#files.set(to, { ...file, path: to })
      this.#files.delete(from)
    } else {
      if (!this.#folders.has(from)) throw notFound(from)
      const children = [...this.#folders].filter(path => isWithin(path, from))
      const files = [...this.#files].filter(([path]) => isWithin(path, from))
      const blobs = [...this.#blobs].filter(([path]) => isWithin(path, from))
      const remap = path => to + path.slice(from.length)
      for (const path of children) this.#folders.add(remap(path))
      for (const [path, entry] of files) this.#files.set(remap(path), { ...entry, path: remap(path) })
      for (const [path, blob] of blobs) this.#blobs.set(remap(path), blob)
      for (const path of children) this.#folders.delete(path)
      for (const [path] of files) this.#files.delete(path)
      for (const [path] of blobs) this.#blobs.delete(path)
    }
    this.#emit([from, to])
  }

  async deleteEntry(path, { recursive = false, expectedRaw, onlyFile } = {}) {
    pathParts(path)
    if (this.#files.has(path)) {
      writableText(path)
      if (onlyFile || (expectedRaw !== undefined && this.#files.get(path).content !== expectedRaw)) throw diskChanged()
      this.#files.delete(path)
    } else {
      if (!this.#folders.has(path)) throw notFound(path)
      const folders = [...this.#folders].filter(entry => isWithin(entry, path))
      const files = [...this.#files.keys()].filter(entry => isWithin(entry, path))
      const blobs = [...this.#blobs.keys()].filter(entry => isWithin(entry, path))
      if (onlyFile) {
        const index = path + '/' + onlyFile
        if (folders.length > 1 || blobs.length || files.some(file => file !== index && !isSystemFile(basename(file)))
          || this.#files.get(index)?.content !== expectedRaw) throw diskChanged()
      } else if (expectedRaw !== undefined) throw diskChanged()
      if (!recursive && (folders.length > 1 || files.length || blobs.length)) throw new Error('The folder is not empty.')
      for (const entry of folders) this.#folders.delete(entry)
      for (const entry of files) this.#files.delete(entry)
      for (const entry of blobs) this.#blobs.delete(entry)
    }
    this.#emit([path])
  }

  watchFiles() {}
  onStatus(listener) { listener('Demo') }
  subscribeChanges(listener) {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  #available(path) {
    if (!this.#folders.has(dirname(path))) throw notFound(dirname(path))
    if (this.#folders.has(path) || this.#files.has(path) || this.#blobs.has(path)) throw exists(path)
  }

  #put(path, content) {
    const entry = { path, content, lastModified: ++this.#clock }
    this.#files.set(path, entry)
    this.#emit([path])
    return { ...entry }
  }

  #emit(paths) { for (const listener of this.#listeners) listener(paths) }
}

const guide = `---
title: Welcome to Folio
icon: 🌿
---
A quiet place for the Markdown files you already own. Click any block to make it yours, or start with the [Ideas board](./ideas) and the [[architecture|Architecture notes]].

## Make yourself at home

- [ ] Click this checkbox to mark it done
- [ ] Click this list to edit all its items
  - Nested notes stay with their list
- [x] Your workspace is ready

> [!TIP]
> Press **⌘ P** to jump anywhere. Hold **⌘** when clicking a page link to open it beside your current page.

## A little source, a lot of freedom

\`\`\`js
// The workspace lives on your disk.
const note = { title: 'Small ideas', format: 'Markdown' };
console.log(note.title);
\`\`\`

| View | Best for |
| :--- | :--- |
| Board | Moving work through stages |
| Table | Comparing a few properties |
| List | A quiet reading queue |

## See what else is here

Try the [Sprint tasks](./tasks), peek at [Map the onboarding journey](./ideas/map-onboarding.md), or open the [[field-notebook|Field Notes]].

![A green Folio mark with three offset pages](./media/folio-mark.svg)
`

const card = (title, icon, field, value, priority, body, extra = '') =>
  `---\ntitle: ${title}\nicon: ${icon}\n${field}: ${value}\npriority: ${priority}\n${extra}---\n${body}\n`

export function demoWorkspace() {
  return new MemoryAdapter({
    'README.md': guide,
    'ideas/_view.yaml': 'title: Ideas Holding Tank\nicon: 💡\nview: board\ngroup_by: status\ncolumns: [{id: inbox, label: Inbox, color: gray}, {id: shortlisted, label: Shortlisted, color: blue}, {id: someday, label: Someday, color: yellow}, {id: done, label: Done, color: green}]\ncard_fields: [priority, track, due]\n',
    'ideas/map-onboarding.md': card('Map the onboarding journey', '🗺️', 'status', 'inbox', 'P1', 'Collect the first questions new teammates ask.\n\n- [ ] Talk to two recent joiners\n- [ ] Mark gaps in the setup guide', 'track: Product\ndue: 2027-01-12\n'),
    'ideas/reading-room.md': card('A better reading room', '📚', 'status', 'shortlisted', 'P2', 'A small place to keep books, essays, and notes.\n\n- [ ] Draft the first reading list', 'track: Research\n'),
    'ideas/desk-radio.md': card('Build a desk radio', '📻', 'status', 'someday', 'P2', 'Try a physical dial for picking a focus playlist.\n\n- [ ] Sketch two enclosures', 'track: Making\n'),
    'ideas/swap-meet.md': card('Run a notebook swap', '🍊', 'status', 'done', 'P1', 'A tiny exchange for notebooks people have stopped using.\n\n- [x] Book the meeting room', 'track: Community\n'),
    'tasks/_view.yaml': 'title: Sprint Tasks\nicon: 📋\nview: board\ngroup_by: status\ncolumns: [{id: to-do, label: To Do, color: gray}, {id: doing, label: Doing, color: blue}, {id: done, label: Done, color: green}]\ncard_fields: [priority, due]\n',
    'tasks/draft-release-notes.md': card('Draft release notes', '📝', 'status', 'to-do', 'P0', '- [ ] Check the changelog\n- [ ] Write a short summary', 'due: 2027-01-06\n'),
    'tasks/keyboard-pass.md': card('Keyboard pass', '⌨️', 'status', 'doing', 'P1', '- [ ] Walk through the menus with the keyboard', 'due: 2027-01-09\n'),
    'tasks/close-out.md': card('Close out the pilot', '✅', 'status', 'done', 'P2', '- [x] Collect feedback from pilot readers', 'due: 2027-01-03\n'),
    'notes/architecture.md': '---\ntitle: Architecture notes\nicon: 🧭\ntags: [design, notes]\n---\nThe **lantern protocol** is our working name for checking a change one step at a time.\n\n## An ordinary folder\n\n> [!NOTE]\n> Plain text is a good interface between people and tools.\n\n```bash\npython3 -m http.server 8000\n```\n\n### Notes worth keeping\n\nContinue to [[field-notebook|Field Notes]] or return to [[README|the welcome page]].\n',
    'notes/field-notebook.md': '---\ntitle: Field notebook\nicon: 🍃\nstatus: draft\n---\nSmall observations worth keeping.\n\n- [ ] Look for patterns in the first week\n',
    'notes/research/interviews.md': '---\ntitle: Interview notes\n---\n## Questions\n\nWhat took longer than expected? What would you repeat?\n',
    'media/folio-mark.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 450 120"><rect width="450" height="120" rx="12" fill="#e9efe8"/><path d="M210 31h24v53h-24zM217 27h24v53h-24zM224 23h24v53h-24z" fill="#315c4a" stroke="#e9efe8" stroke-width="2"/></svg>',
  })
}
