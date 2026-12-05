import { announce, report } from '../ui/dom.js'
import { basename, canPromote, checkedImage, dirname, entryName, flatten, folderForPage, indexPath, isBundleIndex, isMissing, isPage, isWithin, join, pathParts, prettyName, slug } from '../storage/adapter.js'
import { parseViewConfig, patchView, presets, serializeView, tint, viewPath } from '../storage/viewConfig.js'
import { absoluteRange, insertBlock, parseBlocks, reorderBlocks, replaceRange } from '../markdown/blocks.js'
import { toggleCheckbox } from '../markdown/checkbox.js'
import { findInsertion, rebaseRange } from '../markdown/edits.js'
import { parseFrontmatter, patchFrontmatter } from '../markdown/frontmatter.js'
import { lineEnding, restoreEndings } from '../markdown/lines.js'
import { createWikilinkResolver, extractLinks, linkReferences, shiftRelativeLinks } from '../markdown/links.js'
import { load, persist } from './store.js'

export function derive(snapshot) {
  const raw = snapshot.content
  const frontmatter = parseFrontmatter(raw)
  const blocks = parseBlocks(frontmatter.body)
  const first = blocks[0]
  const h1 = first?.type === 'heading' && first.meta.level === 1 ? first : undefined
  const explicit = frontmatter.values.title
  const named = typeof explicit === 'string' && Boolean(explicit.trim())
  return {
    path: snapshot.path, raw, mtime: snapshot.lastModified, frontmatter, blocks, h1,
    title: named ? explicit : h1?.meta.label || prettyName(snapshot.path), named: named || Boolean(h1?.meta.label),
    icon: typeof frontmatter.values.icon === 'string' ? frontmatter.values.icon : '',
    properties: frontmatter.values, dirtyBlockIndex: null, conflict: null,
  }
}

const workspaceKey = (id, field) => `workspace:${id}:${field}`
function sidebarSort(value) {
  return { by: value?.by === 'modified' ? 'modified' : 'name',
    direction: value?.direction === 'desc' ? 'desc' : 'asc', foldersFirst: value?.foldersFirst !== false }
}

export class WorkspaceCommands {
  #store
  #adapter
  #stop
  #queue = Promise.resolve()
  #entries = new Map()
  #index = new Map()
  #resolveWiki = () => undefined
  #references = new Map()
  #outgoing = new Map()
  #incoming = new Map()
  #dirtyLinks = new Set()
  #linksScheduled = false
  #linkTopologyChanged = false
  #pending = new Set()
  #loading = false
  #generation = 0
  #treeVersion = 0
  #eventTimer
  #readVersions = new Map()
  #indexRun = 0

  constructor(store) { this.#store = store }
  get state() { return this.#store.getState() }
  #bundleIndex(path) {
    const folder = this.#entries.get(path)
    if (folder?.kind !== 'directory') return undefined
    const view = viewPath(path)
    const config = this.#index.get(view)?.config
    // If a view file is present, wait until it is read before hiding anything.
    if (this.#entries.has(view) && (!config || config.enabled)) return undefined
    const exact = indexPath(path)
    if (this.#entries.get(exact)?.kind === 'file') return exact
    return folder.children.find(item => item.kind === 'file' && isBundleIndex(item.path))?.path
  }

  route(path) {
    if (!path) return ''
    if (isBundleIndex(path)) {
      const index = this.#bundleIndex(dirname(path))
      if (index && (path === index || !this.#entries.has(path))) return dirname(path)
    }
    if (isPage(path) && !this.#entries.has(path) && this.#bundleIndex(folderForPage(path))) return folderForPage(path)
    return path
  }

  bundlePagePath(path) {
    const item = this.#entries.get(path)
    return item?.kind === 'file' && isPage(path) ? path : this.#bundleIndex(path)
  }

  getEntry(path) {
    if (!path) return { path: '', name: this.state.workspace?.name || 'Workspace', kind: 'directory', ...this.state.metadata.get('') }
    const entry = this.#entries.get(path)
    const index = this.#bundleIndex(path)
    if (index) {
      const details = this.state.metadata.get(index)
      return { ...entry, bundle: true, ...details, title: details?.named ? details.title : prettyName(path),
        children: entry.children.filter(child => child.path !== index), canFlatten: entry.count === 1 }
    }
    return entry && { ...entry, ...this.state.metadata.get(path) }
  }
  docs() { return [...this.#index.values()].filter(doc => doc.path && this.#entries.has(doc.path)).map(doc => {
    const path = this.route(doc.path)
    return path === doc.path ? doc : { ...doc, path, title: this.getEntry(path).title, bundle: true }
  }) }
  childPages(folder) {
    return (folder ? this.getEntry(folder)?.children || [] : this.state.tree.entries).filter(entry => isPage(entry.path) && entry.kind === 'file')
  }
  image(path) { return this.#adapter.readBlob(path) }
  parsed(path) { return this.#index.get(path) }
  resolveWiki(target, from) { return this.#resolveWiki(target, from) }
  backlinksOf(path) {
    return [...(this.#incoming.get(this.route(path)) || [])].flatMap(([from, snippet]) => {
      const entry = this.getEntry(this.route(from))
      return entry ? [{ ...entry, snippet }] : []
    }).sort((a, b) => (a.title || a.name).localeCompare(b.title || b.name) || a.path.localeCompare(b.path))
  }

  async connect(adapter, entries) {
    await this.#queue
    const generation = ++this.#generation
    ++this.#indexRun
    clearTimeout(this.#eventTimer)
    this.#stop?.()
    this.#adapter = adapter
    this.#entries.clear()
    this.#index.clear()
    this.#resolveWiki = () => undefined
    this.#references.clear()
    this.#outgoing.clear()
    this.#incoming.clear()
    this.#dirtyLinks.clear()
    this.#linkTopologyChanged = false
    this.#pending.clear()
    this.#loading = false
    this.#readVersions.clear()
    const id = adapter.workspaceId
    const saved = key => load(workspaceKey(id, key), [])
    const workspace = { adapter, id, name: adapter.rootName, status: adapter.kind === 'memory' ? 'Demo' : 'Polling' }
    this.#store.setState({
      workspace, tree: { entries: [], expandedFolders: new Set(saved('expanded')), favorites: saved('favorites'), sort: sidebarSort(saved('sort')) },
      openDocuments: new Map(), metadata: new Map(), activePath: '', peekPath: '', recent: saved('recent'),
      history: { stack: [], index: 0 }, locationIntent: null, indexBusy: false,
    })
    adapter.onStatus(status => {
      if (generation !== this.#generation || this.state.workspace?.status === status) return
      this.#store.setState({ workspace: { ...this.state.workspace, status } })
    })
    this.#stop = adapter.subscribeChanges(paths => { if (this.#adapter === adapter) this.#changed(paths) })
    await this.refreshTree(entries)
  }

  async refreshTree(initialEntries) {
    const adapter = this.#adapter
    if (!adapter) return
    const version = ++this.#treeVersion
    const entries = initialEntries || await adapter.listTree()
    const byPath = new Map(flatten(entries).map(entry => [entry.path, entry]))
    const unresolved = [...byPath.keys()].filter(path => basename(path) === '_view.yaml' && !this.#index.has(path) &&
      byPath.get(dirname(path))?.children.some(item => item.kind === 'file' && isBundleIndex(item.path)))
    const views = await Promise.allSettled(unresolved.map(path => adapter.readFile(path)))
    if (adapter !== this.#adapter || version !== this.#treeVersion) return
    const priorEntries = this.#entries
    const current = [...new Set([this.state.activePath, this.state.peekPath].filter(Boolean))]
    const openFiles = current.map(path => this.bundlePagePath(path))
    this.#entries = byPath
    const isMarkdown = item => item.kind === 'file' && isPage(item.path)
    const isIndexed = item => isMarkdown(item) || basename(item.path) === '_view.yaml'
    const changed = [...byPath.values()].some(item => isIndexed(item) && priorEntries.get(item.path)?.kind !== 'file')
      || [...priorEntries.values()].some(item => isIndexed(item) && byPath.get(item.path)?.kind !== 'file')
    const metadata = new Map(this.state.metadata)
    for (const path of metadata.keys()) {
      if (path && !this.#entries.has(path)) { metadata.delete(path); this.#index.delete(path) }
      else if (metadata.get(path)?.config && !byPath.has(viewPath(path))) metadata.delete(path)
    }
    for (const path of this.#index.keys()) if (!this.#entries.has(path)) this.#index.delete(path)
    for (const path of this.#references.keys()) if (!this.#entries.has(path)) this.#references.delete(path)
    if (changed) this.#refreshLinks(true)
    this.#store.setState({ metadata, tree: { ...this.state.tree, entries } })
    for (const result of views) if (result.status === 'fulfilled' && !this.#index.has(result.value.path)) this.#publish(result.value)
    this.#enqueue([...this.#entries.values()].filter(entry => entry.kind === 'file' && !this.#index.has(entry.path)).map(entry => entry.path))
    for (const [i, path] of current.entries()) {
      const file = this.bundlePagePath(path)
      if (file && file !== openFiles[i]) void this.#loadOpen(file)
    }
  }

  async primeFolder(folder) {
    const paths = [viewPath(folder), ...this.childPages(folder).map(entry => entry.path)]
      .filter(path => this.#entries.has(path) && !this.#index.has(path))
    this.#enqueue(paths)
  }

  async inspectFolder(folder) {
    const adapter = this.#adapter
    const pages = this.childPages(folder)
    const inspected = []
    for (let index = 0; index < pages.length; index += 16) {
      const batch = await Promise.allSettled(pages.slice(index, index + 16).map(entry =>
        this.#index.get(entry.path) || adapter.readFile(entry.path).then(derive)))
      for (const result of batch) if (result.status === 'fulfilled') inspected.push(result.value)
    }
    return inspected
  }

  watch(paths) { this.#adapter?.watchFiles(paths.filter(Boolean)) }

  folderPreferences(patch) {
    const tree = { ...this.state.tree, ...patch }
    const id = this.state.workspace.id
    if (patch.expandedFolders) persist(workspaceKey(id, 'expanded'), [...tree.expandedFolders])
    if (patch.favorites) persist(workspaceKey(id, 'favorites'), tree.favorites)
    if (patch.sort) {
      tree.sort = sidebarSort({ ...this.state.tree.sort, ...patch.sort })
      persist(workspaceKey(id, 'sort'), tree.sort)
    }
    this.#store.setState({ tree })
  }

  toggleExpanded(path, force) {
    const expanded = new Set(this.state.tree.expandedFolders)
    if (force ?? !expanded.has(path)) expanded.add(path)
    else expanded.delete(path)
    this.folderPreferences({ expandedFolders: expanded })
  }

  async locateRoute(path, peek = '', { intent = 'push', index, anchor = '' } = {}) {
    pathParts(path, true)
    if (peek) pathParts(peek)
    const requested = { path, peek }
    path = this.route(path)
    peek = this.route(peek)
    if (path && !this.#entries.has(path)) throw new Error('That page or folder is no longer in the workspace.')
    if (peek && !this.bundlePagePath(peek)) throw new Error('That page is no longer in the workspace.')
    const { activePath, peekPath, recent } = this.state
    const nextRecent = path && path !== recent[0] ? [path, ...recent.filter(other => other !== path)].slice(0, 20) : recent
    if (nextRecent !== recent) persist(workspaceKey(this.state.workspace.id, 'recent'), nextRecent)
    const tracks = this.state.tree.expandedFolders
    const expanded = new Set(tracks)
    for (let folder = dirname(path); folder; folder = dirname(folder)) expanded.add(folder)
    if (expanded.size !== tracks.size) this.folderPreferences({ expandedFolders: expanded })
    const route = { path, peek }
    const old = this.state.history
    if (intent === 'push' && path === activePath && peek === peekPath) intent = 'replace'
    const target = intent === 'pop' || Number.isInteger(index) ? Math.max(0, index || 0)
      : intent === 'push' && old.stack.length ? old.index + 1 : old.index
    const stack = intent === 'push' ? old.stack.slice(0, target + 1) : old.stack.slice()
    stack[target] = route
    this.#store.setState({
      activePath: path, peekPath: peek, history: { stack, index: target }, recent: nextRecent,
      locationIntent: { ...route, intent: intent === 'pop' && (path !== requested.path || peek !== requested.peek) ? 'replace' : intent, index: target, anchor },
    })
    const files = new Set([path, peek].map(item => this.bundlePagePath(item)).filter(Boolean))
    await Promise.all([...files].map(item => this.#loadOpen(item)))
    for (const route of new Set([path, peek])) {
      if (this.#entries.get(route)?.kind === 'directory' || (!route && route === path)) await this.primeFolder(route)
    }
  }

  async openPath(path, options) { return this.locateRoute(path, '', options) }
  async openPeek(path, options) { return this.locateRoute(this.state.activePath, path, options) }
  async closePeek() { return this.locateRoute(this.state.activePath, '') }

  setEditState(path, dirtyBlockIndex, conflict) {
    const current = this.state.openDocuments.get(path)
    if (!current || (current.dirtyBlockIndex === dirtyBlockIndex && current.conflict === conflict)) return
    const openDocuments = new Map(this.state.openDocuments)
    openDocuments.set(path, { ...current, dirtyBlockIndex, conflict })
    this.#store.setState({ openDocuments })
  }

  dispatch(command) {
    const adapter = this.#adapter
    const action = this.#queue.then(() => {
      if (!adapter || adapter !== this.#adapter) throw new Error('The workspace changed before the operation could start.')
      return this.#execute(command)
    })
    this.#queue = action.catch(() => {})
    return action
  }

  async #execute(command) {
    const { type, path } = command
    switch (type) {
      case 'openPath': return this.openPath(path, command.options)
      case 'openPeek': return this.openPeek(path, command.options)
      case 'closePeek': return this.closePeek()
      case 'saveBlock': return this.#saveBlock(command)
      case 'saveImage': return this.#saveImage(path, command.file, command.source)
      case 'appendBlocks': return this.#patch(path, raw =>
        insertBlock(raw, undefined, restoreEndings('', command.text, lineEnding(raw))))
      case 'saveRawFile': return this.#patch(path, raw => {
        if (raw !== command.base && raw !== command.content) return { conflict: true, disk: raw, range: { start: 0, end: raw.length } }
        return { raw: command.content }
      })
      case 'toggleCheckbox': return this.#patch(path, raw => ({ raw: toggleCheckbox(raw, command.line, command.expected) }))
      case 'patchProperty': return this.#patch(path, raw => {
        const values = parseFrontmatter(raw).values
        if (Object.hasOwn(command, 'expected') && JSON.stringify(values[command.key]) !== JSON.stringify(command.expected)) {
          if (JSON.stringify(values[command.key]) === JSON.stringify(command.value)) return { raw }
          throw new Error('This property changed on disk. Review the current value before editing again.')
        }
        return { raw: patchFrontmatter(raw, { [command.key]: command.value }) }
      })
      case 'setTitle': return this.#patch(path, raw => {
        const doc = derive({ path, content: raw })
        const range = doc.h1 && !Object.hasOwn(doc.properties, 'title') ? absoluteRange(raw, doc.h1) : null
        return { raw: range ? replaceRange(raw, range, '# ' + command.title) : patchFrontmatter(raw, { title: command.title }) }
      })
      case 'moveCard': return this.#patch(path, raw => ({ raw: patchFrontmatter(raw, { [command.field]: command.value }) }))
      case 'reorderBlock': return this.#patch(path, raw => {
        if (raw !== command.base) throw new Error('The blocks changed on disk. Try reordering on the updated page.')
        return { raw: reorderBlocks(raw, command.from, command.to) }
      })
      case 'setIcon': return command.folder ? this.#updateView(path, { icon: command.icon }, true)
        : this.#patch(path, raw => ({ raw: patchFrontmatter(raw, { icon: command.icon }) }))
      case 'updateView': return this.#updateView(path, command.changes)
      case 'addBoardView': return this.#updateView(path, {
        view: 'board', group_by: command.group, columns: command.columns,
      }, true)
      case 'removeBoardView': {
        await this.#adapter.deleteEntry(viewPath(path))
        this.#forget(viewPath(path))
        await this.refreshTree()
        if (this.#bundleIndex(path) && this.state.activePath === path) await this.#loadOpen(this.#bundleIndex(path))
        return
      }
      case 'createPage': return this.#createPage(command.folder, command.title, command.properties)
      case 'promoteToBundle': return this.#promoteToBundle(path)
      case 'createSubpage': {
        if (!command.title.trim()) throw new Error('Enter a page title.')
        const folder = this.#bundleIndex(path) ? path : await this.#promoteToBundle(path)
        this.toggleExpanded(folder, true)
        return this.#createPage(folder, command.title)
      }
      case 'nestEntry': {
        const target = command.target
        if (!this.#entries.has(path) || !canPromote(target)) throw new Error('Choose a page that can hold subpages.')
        const folder = folderForPage(target)
        const to = join(folder, basename(path))
        if (isWithin(target, path) || isWithin(folder, path) || dirname(path) === folder || this.#entries.has(to)
          || isBundleIndex(to)) throw new Error('That entry cannot be nested under this page.')
        await this.#promoteToBundle(target)
        return this.#rename(path, to)
      }
      case 'writeFolderPage': return this.#writeFolderPage(path)
      case 'flattenBundle': return this.#flattenBundle(path)
      case 'duplicatePage': {
        const disk = await this.#adapter.readFile(path)
        const title = derive(disk).title + ' copy'
        return this.#createPage(dirname(path), title, {}, patchFrontmatter(disk.content, { title }))
      }
      case 'createFolder': return this.#createFolder(command.folder, command.name)
      case 'createBoard': {
        const directory = await this.#createFolder(command.folder, command.title, false)
        const columns = command.columns || presets.Tasks.map(label => ({ id: slug(label), label, color: tint(label) }))
        try {
          const config = serializeView({ title: command.title, icon: command.icon, view: 'board', group_by: command.group, columns })
          this.#publish(await this.#adapter.createFile(viewPath(directory), config))
        } catch (error) {
          await this.#adapter.deleteEntry(directory).catch(() => {})
          await this.refreshTree()
          throw error
        }
        await this.refreshTree()
        return directory
      }
      case 'renameEntry':
        return this.#rename(path, join(dirname(path), entryName(command.name) + (command.folder || isPage(command.name) ? '' : '.md')))
      case 'moveEntry': return this.#rename(path, command.to)
      case 'deleteEntry': {
        await this.#adapter.deleteEntry(path, { recursive: command.folder })
        const { activePath, peekPath, tree } = this.state
        this.folderPreferences({ favorites: tree.favorites.filter(item => !isWithin(item, path)),
          expandedFolders: new Set([...tree.expandedFolders].filter(item => !isWithin(item, path))) })
        await this.refreshTree()
        if (isWithin(activePath, path)) await this.locateRoute(dirname(path), '', { intent: 'replace' })
        else if (peekPath && isWithin(peekPath, path)) await this.locateRoute(activePath, '', { intent: 'replace' })
        return
      }
      case 'toggleFavorite': {
        const { favorites } = this.state.tree
        this.folderPreferences({ favorites: favorites.includes(path) ? favorites.filter(item => item !== path) : [...favorites, path] })
        announce(favorites.includes(path) ? 'Removed from favorites' : 'Added to favorites')
        return
      }
      default: throw new Error('Unknown workspace command.')
    }
  }

  #saveBlock(command) {
    return this.#patch(command.path, disk => {
      if (command.insertion) {
        const match = findInsertion(command.base, disk, command.insertion)
        if (match.conflict) return { conflict: true, disk }
        if (!command.text) return { raw: disk }
        return insertBlock(disk, match.index, restoreEndings('', command.text, lineEnding(disk)))
      }
      const target = rebaseRange(command.base, disk, command.range)
      if (target.conflict || !target.range) return { conflict: true, disk, range: target.range }
      const original = disk.slice(target.range.start, target.range.end)
      const text = restoreEndings(original, command.text, lineEnding(original || disk))
      const raw = replaceRange(disk, target.range, text, text === '' && command.finish)
      return { raw, range: { start: target.range.start, end: target.range.start + text.length } }
    })
  }

  async #saveImage(pagePath, file, source) {
    if (!isPage(pagePath) || this.#entries.get(pagePath)?.kind !== 'file') throw new Error('Open a Markdown page before adding an image.')
    const { blob, extension } = checkedImage(file)
    const folder = join(dirname(pagePath), 'assets')
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')
    const stem = slug(basename(pagePath).replace(/\.md$/i, '')).slice(0, 44)
    const caption = (file.name || '').replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().replace(/\s+/g, ' ').slice(0, 90)
    const alt = source === 'paste_image' && /^(?:image|clipboard|pasted image)$/i.test(caption)
      ? 'Screenshot' : caption || (source === 'paste_image' ? 'Screenshot' : 'Image')
    for (let attempt = 0; attempt < 12; attempt++) {
      const suffix = crypto.getRandomValues(new Uint16Array(1))[0].toString(16).padStart(4, '0')
      const filename = `${stem}-${stamp}-${suffix}.${extension}`
      const path = join(folder, filename)
      try {
        await this.#adapter.writeBinary(path, blob)
        return { path, relativeUrl: './assets/' + encodeURIComponent(filename), alt }
      } catch (error) { if (error.name !== 'InvalidModificationError') throw error }
    }
    throw new Error('Could not find a free image filename. Try again.')
  }

  async #patch(path, transform) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const disk = await this.#adapter.readFile(path)
      const result = transform(disk.content)
      if (result.conflict || result.raw === disk.content) {
        this.#publish(disk)
        return result
      }
      try {
        const saved = await this.#adapter.writeFile(path, result.raw, disk.content)
        this.#readVersions.set(path, (this.#readVersions.get(path) || 0) + 1)
        this.#publish(saved)
        return result
      } catch (error) {
        if (attempt || error.name !== 'InvalidStateError') throw error
      }
    }
  }

  async #updateView(folder, changes, create = false) {
    const path = viewPath(folder)
    const bundle = this.#bundleIndex(folder)
    try { await this.#patch(path, raw => ({ raw: patchView(raw, changes) })) }
    catch (error) {
      if (!create || !isMissing(error)) throw error
      this.#publish(await this.#adapter.createFile(path, serializeView(changes)))
      await this.refreshTree()
    }
    if (bundle && !this.#bundleIndex(folder) && this.state.peekPath === folder) {
      await this.locateRoute(this.state.activePath, bundle, { intent: 'replace' })
    }
  }

  async #createPage(folder, title, properties = {}, raw) {
    if (!title.trim()) throw new Error('Enter a page title.')
    const root = slug(title)
    const content = raw ?? patchFrontmatter('', { ...properties, title: title.trim() })
    for (let suffix = 1; suffix <= 10000; suffix++) {
      const path = join(folder, root + (suffix === 1 ? '' : '-' + suffix) + '.md')
      if (isBundleIndex(path) && !this.getEntry(folder)?.config?.enabled) continue
      try {
        this.#publish(await this.#adapter.createFile(path, content))
        await this.refreshTree()
        return path
      } catch (error) { if (error.name !== 'InvalidModificationError') throw error }
    }
    throw new Error('Too many entries already use this name.')
  }

  async #createFolder(folder, title, refresh = true) {
    if (!title.trim()) throw new Error('Enter a folder name.')
    const stem = slug(title)
    for (let suffix = 1; suffix <= 10000; suffix++) {
      const path = join(folder, stem + (suffix === 1 ? '' : '-' + suffix))
      try {
        await this.#adapter.createDirectory(path)
        if (refresh) await this.refreshTree()
        return path
      } catch (error) { if (error.name !== 'InvalidModificationError') throw error }
    }
    throw new Error('Too many entries already use this name.')
  }

  async #rename(from, to) {
    if (from === to) return to
    await this.#adapter.moveEntry(from, to)
    const remap = path => isWithin(path, from) ? to + path.slice(from.length) : path
    await this.#remapRoutes(remap)
    return to
  }

  async #promoteToBundle(path) {
    if (!canPromote(path) || this.#entries.get(path)?.kind !== 'file') throw new Error('This page cannot be promoted. Root README.md and index.md stay at the workspace root.')
    const folder = folderForPage(path)
    const dest = indexPath(folder)
    const disk = await this.#adapter.readFile(path)
    const tree = new Map(flatten(await this.#adapter.listTree()).map(item => [item.path, item]))
    const existing = tree.get(folder)
    if (existing?.children?.some(item => isBundleIndex(item.path))) throw new Error('A bundle page already exists at ' + dest)
    if (existing && existing.kind !== 'directory') throw new Error('A file already occupies ' + folder)
    if (tree.has(viewPath(folder))) {
      const view = await this.#adapter.readFile(viewPath(folder))
      if (parseViewConfig(view.content).enabled) throw new Error('A board already uses ' + folder + '. Move or rename this page first.')
    }
    const original = derive(disk)
    const content = shiftRelativeLinks(original, true)
    if (!existing) await this.#adapter.createDirectory(folder)
    let saved
    try { saved = await this.#adapter.createFile(dest, content) }
    catch (error) {
      if (!existing) await this.#adapter.deleteEntry(folder).catch(() => {})
      if (error.name === 'InvalidModificationError') throw new Error('A bundle page already exists at ' + dest)
      throw error
    }
    try { await this.#finishConversion(saved, path, { expectedRaw: disk.content }) }
    catch (error) {
      if (!existing) await this.#adapter.deleteEntry(folder).catch(() => {})
      throw error
    }
    await this.#remapRoutes(value => value === path ? folder : value, folder)
    return folder
  }

  async #writeFolderPage(folder) {
    const item = flatten(await this.#adapter.listTree()).find(entry => entry.path === folder)
    if (!folder || item?.kind !== 'directory' || item.bundle || item.children.some(child => child.name === '_view.yaml' || isBundleIndex(child.path))) {
      throw new Error('Only a plain folder can be turned into a page here.')
    }
    const saved = await this.#adapter.createFile(indexPath(folder), patchFrontmatter('', { title: item.title || prettyName(folder) }))
    this.#publish(saved)
    await this.refreshTree()
    return folder
  }

  async #flattenBundle(folder) {
    const item = this.getEntry(folder)
    if (!item?.canFlatten) throw new Error('Move the other files and subfolders out before converting this page.')
    const path = this.#bundleIndex(folder)
    const old = await this.#adapter.readFile(path)
    const dest = folder + '.md'
    const saved = await this.#adapter.createFile(dest, shiftRelativeLinks(derive(old), false))
    await this.#finishConversion(saved, folder, { recursive: true, onlyFile: basename(path), expectedRaw: old.content })
    await this.#remapRoutes(value => value === folder || value === path ? dest : value, '', folder)
    return dest
  }

  async #finishConversion(saved, source, remove) {
    try {
      const check = await this.#adapter.readFile(saved.path)
      if (check.content !== saved.content) throw new Error('The new page changed before it could be verified.')
      await this.#adapter.deleteEntry(source, remove)
    } catch (error) {
      // Roll back only the copy we wrote, never a version edited in another window.
      if (!isMissing(error)) await this.#adapter.deleteEntry(saved.path, { expectedRaw: saved.content }).catch(() => {})
      await this.refreshTree()
      throw error
    }
    this.#publish(saved)
  }

  async #remapRoutes(remap, expand = '', collapse = '') {
    const { tree, activePath, peekPath, recent } = this.state
    const folders = new Set([...tree.expandedFolders].filter(path => path !== collapse).map(remap))
    if (expand) folders.add(expand)
    this.folderPreferences({ favorites: [...new Set(tree.favorites.map(remap))], expandedFolders: folders })
    const renamedRecent = [...new Set(recent.map(remap))]
    persist(workspaceKey(this.state.workspace.id, 'recent'), renamedRecent)
    const history = this.state.history
    this.#store.setState({ recent: renamedRecent, history: { ...history, stack: history.stack.map(route => route && ({
      path: remap(route.path), peek: remap(route.peek),
    })) } })
    await this.refreshTree()
    if (remap(activePath) !== activePath || remap(peekPath) !== peekPath) {
      await this.locateRoute(remap(activePath), remap(peekPath), { intent: 'replace' })
    }
  }

  #forget(path) {
    this.#index.delete(path)
    if (isPage(path)) {
      this.#references.delete(path)
      this.#refreshLinks(true)
    }
    const metadata = new Map(this.state.metadata)
    const openDocuments = new Map(this.state.openDocuments)
    metadata.delete(basename(path) === '_view.yaml' ? dirname(path) : path)
    openDocuments.delete(path)
    this.#store.setState({ metadata, openDocuments })
  }

  async #loadOpen(path) {
    const adapter = this.#adapter
    const version = (this.#readVersions.get(path) || 0) + 1
    this.#readVersions.set(path, version)
    const current = () => this.#adapter === adapter && this.#readVersions.get(path) === version
    try {
      const snapshot = await adapter.readFile(path)
      if (current()) this.#publish(snapshot, true)
    } catch (error) {
      if (current()) {
        const openDocuments = new Map(this.state.openDocuments)
        openDocuments.set(path, { path, error: error.message })
        this.#store.setState({ openDocuments })
      }
    }
  }

  #publish(snapshot, open = false) {
    const { metadata, openDocuments } = this.state
    const update = { metadata: new Map(metadata) }
    const path = snapshot.path
    const old = this.#index.get(path)
    if (basename(path) === '_view.yaml') {
      if (old?.raw === snapshot.content && metadata.has(dirname(path))) return
      const config = parseViewConfig(snapshot.content)
      this.#index.set(path, { raw: snapshot.content, config })
      update.metadata.set(dirname(path), { title: config.title, icon: config.icon, config })
      if (old?.config?.enabled !== config.enabled) this.#refreshLinks(true)
    } else if (isPage(path)) {
      const doc = old?.raw === snapshot.content && old?.mtime === snapshot.lastModified ? old : derive(snapshot)
      this.#index.set(path, doc)
      if (old?.raw !== doc.raw) {
        this.#references.set(path, linkReferences(doc))
        this.#dirtyLinks.add(path)
        this.#refreshLinks(old?.title !== doc.title)
      } else if (old?.icon !== doc.icon) this.#refreshLinks()
      if (old !== doc || !metadata.has(path)) update.metadata.set(path, { title: doc.title, named: doc.named, icon: doc.icon, properties: doc.properties, mtime: doc.mtime })
      const current = openDocuments.get(path)
      if ((open || current) && (current?.raw !== doc.raw || current?.mtime !== doc.mtime)) {
        update.openDocuments = new Map(openDocuments)
        update.openDocuments.set(path, { ...doc, dirtyBlockIndex: current?.dirtyBlockIndex, conflict: current?.conflict })
      }
      if (old === doc && !update.openDocuments && metadata.has(path)) return
    }
    this.#store.setState(update)
  }

  #refreshLinks(topology = false) {
    this.#linkTopologyChanged ||= topology
    if (this.#linksScheduled) return
    this.#linksScheduled = true
    queueMicrotask(() => {
      this.#linksScheduled = false
      const topology = this.#linkTopologyChanged
      if (topology) {
        this.#resolveWiki = createWikilinkResolver(this.#entries, this.#index, path => this.route(path))
        this.#incoming.clear()
        this.#outgoing.clear()
        this.#dirtyLinks = new Set(this.#references.keys())
        this.#linkTopologyChanged = false
      }
      for (const path of this.#dirtyLinks) {
        for (const target of this.#outgoing.get(path) || []) {
          const sources = this.#incoming.get(target)
          sources.delete(path)
          if (!sources.size) this.#incoming.delete(target)
        }
        const doc = this.#index.get(path)
        if (!doc || !this.#entries.has(path)) { this.#outgoing.delete(path); continue }
        const links = extractLinks(doc, this.#resolveWiki, this.#references.get(path), target => {
          const route = this.route(target)
          return this.bundlePagePath(route) ? route : undefined
        })
        this.#outgoing.set(path, new Set(links.map(link => link.targetPath)))
        for (const { targetPath, snippet } of links) {
          if (!this.#incoming.has(targetPath)) this.#incoming.set(targetPath, new Map())
          this.#incoming.get(targetPath).set(path, snippet)
        }
      }
      this.#dirtyLinks.clear()
      this.#store.setState(current => ({
        linkVersion: current.linkVersion + 1, wikiVersion: current.wikiVersion + Number(topology),
      }))
    })
  }

  #changed(paths) {
    clearTimeout(this.#eventTimer)
    if (!paths) this.#enqueue([...this.#entries.values()].filter(entry => entry.kind === 'file').map(entry => entry.path))
    else this.#enqueue(paths.filter(path => isPage(path) || basename(path) === '_view.yaml'))
    const current = new Set([this.state.activePath, this.state.peekPath].map(path => this.bundlePagePath(path)).filter(path =>
      path && (!paths || paths.some(candidate => isWithin(path, candidate)))))
    for (const path of current) void this.#loadOpen(path)
    this.#eventTimer = setTimeout(() => { void this.refreshTree().catch(error => {
      if (error.name !== 'NotAllowedError') report(error)
    }) }, 120)
  }

  #enqueue(paths) {
    for (const path of paths) this.#pending.add(path)
    if (this.#loading || !this.#pending.size) return
    this.#loading = true
    this.#store.setState({ indexBusy: true })
    const run = this.#indexRun
    const schedule = () => {
      if (typeof requestIdleCallback === 'function') requestIdleCallback(batch, { timeout: 120 })
      else setTimeout(batch, 12)
    }
    const batch = async () => {
      if (run !== this.#indexRun) return
      const current = [...this.#pending].slice(0, 14)
      for (const path of current) this.#pending.delete(path)
      const snapshots = await Promise.allSettled(current.map(path => this.#adapter.readFile(path)))
      if (run !== this.#indexRun) return
      for (const [index, result] of snapshots.entries()) {
        const path = current[index]
        // Open editor snapshots are refreshed independently, and must not be
        // replaced by a metadata read that started before an atomic save.
        if (this.state.openDocuments.has(path)) continue
        if (result.status === 'fulfilled' && this.#entries.has(path)) this.#publish(result.value)
        else if (isMissing(result.reason)) this.#forget(path)
      }
      if (this.#pending.size) schedule()
      else { this.#loading = false; this.#store.setState({ indexBusy: false }) }
    }
    schedule()
  }
}
