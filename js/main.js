import { bucketCount, setTelemetry, track, trackSessionOnce } from './analytics.js'
import { createStore, load, persist, settingsAction } from './state/store.js'
import { WorkspaceCommands } from './state/commands.js'
import { bindGlobal, pressed } from './state/shortcuts.js'
import { chooseDirectory, FsAccessAdapter, queryDirectory, recentDirectories, rememberDirectory, removeRecentDirectory, requestDirectory, supportsDisk } from './storage/fsAdapter.js'
import { demoWorkspace } from './storage/memoryAdapter.js'
import { basename, canPromote, dirname, flatten, isPage, pathParts, prettyName } from './storage/adapter.js'
import { displayValue } from './storage/viewConfig.js'
import { installButton, setupPwa } from './pwa.js'
import { announce, closeMenu, h, openMenu, report, showToast, typing } from './ui/dom.js'
import { createSidebar } from './components/sidebar.js'
import { topbar } from './components/topbar.js'
import { PageView } from './components/pageView.js'
import { sidePeek } from './components/sidePeek.js'
import { FolderView } from './components/folderView.js'
import { welcome } from './components/welcome.js'
import { Outline, outlineHeadings } from './components/outline.js'
import { openPalette } from './components/commandPalette.js'
import * as modals from './components/modals.js'

const app = document.querySelector('#app')
const store = createStore()
const commands = new WorkspaceCommands(store)
const state = store.getState
const media = matchMedia('(prefers-color-scheme: dark)')
const wideOutline = matchMedia('(min-width: 1180px)')
const supported = supportsDisk()
let recentFolders = []
let activeDirectory
let demoAdapter
let switchingWorkspace = false
let mounting = false
let ui
let chromeFrame = 0
let pendingFind
let lastContent
let lastPeek
let folderView
let pageView
let previewView
let folderVisible = []

function theme() {
  const { settings } = state()
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && media.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.dataset.font = settings.font
  document.querySelector('meta[name="theme-color"]').content = dark ? '#202020' : '#f7f7f5'
}
theme()
setTelemetry(state().settings.telemetry)
media.addEventListener('change', theme)
wideOutline.addEventListener('change', updateOutline)
setupPwa()

if (innerWidth < 820 && typeof load('settings', {})?.sidebarCollapsed !== 'boolean') {
  store.setState({ settings: { ...state().settings, sidebarCollapsed: true } })
}

function settings(patch) { settingsAction(store, patch) }
function toggleSidebar() { settings({ sidebarCollapsed: !state().settings.sidebarCollapsed }) }
function activeFolder(path = state().activePath) { return commands.getEntry(path)?.kind === 'file' ? dirname(path) : path }
function currentPage(target = document.activeElement) {
  if (previewView?.element.contains(target)) return previewView
  if (pageView?.element.contains(target)) return pageView
  return previewView || pageView
}

const entry = path => commands.getEntry(path)
const pagePath = path => commands.bundlePagePath(path)
const dispatch = command => commands.dispatch(command)
const favorite = path => { void dispatch({ type: 'toggleFavorite', path }).catch(report) }
const expanded = (path, force) => commands.toggleExpanded(path, force)

function children(path) {
  const entries = path ? entry(path)?.children || [] : state().tree.entries
  return entries.filter(item => item.name !== '_view.yaml').map(item => entry(item.path)).filter(Boolean)
}

function suggestions(path, field) {
  return [...new Set(commands.childPages(dirname(path)).map(item => displayValue(entry(item.path)?.properties?.[field])).filter(Boolean))]
}

function persistedHistory(workspace, next) {
  const key = 'folio:history:' + workspace.id
  try {
    if (next) { sessionStorage.setItem(key, JSON.stringify(next)); return }
    const value = JSON.parse(sessionStorage.getItem(key))
    return Array.isArray(value?.stack) ? value.stack : []
  } catch { return [] }
}

function urlRoute() {
  const params = new URLSearchParams(location.search)
  const valid = value => {
    try { if (value) pathParts(value); return value || '' } catch { return '' }
  }
  return { path: valid(params.get('path')), peek: valid(params.get('peek')), hasPath: params.has('path') }
}

function writeRoute(intent, workspace, historyData) {
  if (!intent || intent.intent === 'pop') return
  const url = new URL('./', location.href)
  if (intent.path) url.searchParams.set('path', intent.path)
  else url.searchParams.set('path', '')
  if (intent.peek) url.searchParams.set('peek', intent.peek)
  if (intent.anchor) url.hash = intent.anchor
  const next = { folio: workspace.id, index: intent.index }
  if (intent.intent === 'push' && url.href !== location.href) history.pushState(next, '', url)
  else history.replaceState(next, '', url)
  persistedHistory(workspace, historyData)
}

function welcomeScreen(connecting = false, error = '') {
  app.replaceChildren(welcome({
    supported, recent: recentFolders, connecting, error,
    open: () => { void switchFolder().catch(report) },
    reconnect: item => { void reconnect(item).catch(report) },
    forget: async id => { recentFolders = await removeRecentDirectory(id); welcomeScreen() },
    demo: () => { void switchDemo().catch(report) },
    install: installButton,
    telemetry: state().settings.telemetry,
    onTelemetry: value => settings({ telemetry: value }),
  }))
}

async function enter(adapter, keepRoute = false, mode = adapter.kind === 'memory' ? 'demo' : 'local', entries) {
  const switching = Boolean(state().workspace) && !keepRoute
  const saved = switching ? { path: '', peek: '', hasPath: false } : urlRoute()
  mounting = true
  try { await commands.connect(adapter, entries) }
  finally { mounting = false }
  persist('last-workspace', adapter.kind)
  const flat = flatten(state().tree.entries)
  const fileCount = flat.filter(item => item.kind === 'file' && isPage(item.path)).length
  const boardCount = flat.filter(item => item.kind === 'file' && item.name === '_view.yaml').length
  trackSessionOnce(adapter.kind === 'memory' ? 'demo' : 'local', state().settings)
  track('folio_workspace_opened', {
    mode,
    file_count_bucket: bucketCount(fileCount),
    board_count_bucket: bucketCount(boardCount),
  })
  const root = state().tree.entries
  const readme = root.find(item => /^readme\.md$/i.test(item.name) && item.kind === 'file')?.path
  const path = saved.hasPath && (!saved.path || entry(commands.route(saved.path))) ? saved.path : readme || ''
  const peek = pagePath(commands.route(saved.peek)) ? saved.peek : ''
  const { workspace } = state()
  if (!switching && history.state?.folio === workspace.id) {
    const stack = persistedHistory(workspace)
    const index = Math.min(Math.max(0, history.state.index || 0), Math.max(0, stack.length - 1))
    store.setState({ history: { stack, index } })
  }
  await commands.locateRoute(path, peek, { intent: 'replace', anchor: switching ? '' : location.hash.slice(1) })
  requestScroll(peek || path, location.hash.slice(1), false)
}

async function flushEditors() {
  const views = [pageView, previewView].filter(Boolean)
  const results = await Promise.all(views.map(view => view.flush()))
  return results.every(Boolean)
}

async function switchFolder() {
  if (!supported) { showToast('Opening local folders requires Chromium over HTTPS or localhost.'); return }
  return changeWorkspace(async () => openDirectory(await chooseDirectory()))
}

async function changeWorkspace(change) {
  if (switchingWorkspace) return
  switchingWorkspace = true
  try {
    if (!await flushEditors()) { showToast('Resolve the open edit before switching workspaces.'); return }
    await change()
  } catch (error) {
    if (error.name === 'AbortError') return
    const message = ['NotFoundError', 'NotAllowedError', 'SecurityError'].includes(error.name)
      ? 'Unable to access this folder. Restore access or use Open Another Folder to select it again.' : error.message
    if (!state().workspace) welcomeScreen(false, message)
    showToast(message, { error: true })
  } finally { switchingWorkspace = false }
}

async function openDirectory(handle, saved) {
  // Prove the destination is readable before disconnecting the current workspace.
  const candidate = new FsAccessAdapter(handle, saved?.id)
  const entries = await candidate.listTree()
  if (!await flushEditors()) throw new Error('Resolve the open edit before switching workspaces.')
  const remembered = await rememberDirectory(handle).catch(() => null)
  if (remembered) recentFolders = [remembered, ...recentFolders.filter(item => item.id !== remembered.id)].slice(0, 5)
  const directory = remembered || saved || { id: crypto.randomUUID(), handle, name: handle.name }
  if (state().workspace?.id === directory.id) await commands.refreshTree(entries)
  else await enter(new FsAccessAdapter(handle, directory.id), !state().workspace, saved ? 'reconnect' : 'local', entries)
  activeDirectory = directory
  if (!remembered) showToast('Folder opened. Browser storage is unavailable for reconnecting.')
}

function reconnect(item = state().workspace?.adapter.kind === 'fs' ? activeDirectory : recentFolders[0]) {
  if (!item) return switchFolder()
  return changeWorkspace(async () => {
    if (await requestDirectory(item.handle) !== 'granted') throw new Error('Grant read and write access to reconnect this folder.')
    await openDirectory(item.handle, item)
  })
}

function switchDemo() {
  if (state().workspace?.adapter.kind === 'memory') return
  return changeWorkspace(() => enter(demoAdapter ||= demoWorkspace()))
}

async function start() {
  welcomeScreen(supported)
  if (supported) recentFolders = await recentDirectories().catch(() => [])
  if (load('last-workspace', '') === 'memory') { await enter(demoAdapter ||= demoWorkspace(), true); return }
  const latest = recentFolders[0]
  try {
    if (latest && await queryDirectory(latest.handle) === 'granted') {
      const adapter = new FsAccessAdapter(latest.handle, latest.id)
      await enter(adapter, true, 'reconnect', await adapter.listTree())
      activeDirectory = latest
      return
    }
    welcomeScreen()
  } catch { welcomeScreen() }
}

async function navigate(path, asPeek = false, anchor = '', search = false, peekSource = '') {
  try {
    if (!await flushEditors()) return false
    path = commands.route(path)
    if (!entry(path)) throw new Error('That page or folder is no longer in the workspace.')
    const preview = asPeek && Boolean(pagePath(path))
    if (preview) {
      await dispatch({ type: 'openPeek', path, options: { anchor } })
      if (peekSource) track('folio_side_peek_opened', { source: peekSource })
    } else await dispatch({ type: 'openPath', path, options: { anchor: search ? '' : anchor } })
    if (!preview && innerWidth < 820 && !state().settings.sidebarCollapsed) settings({ sidebarCollapsed: true })
    if (anchor) requestScroll(path, anchor, search)
    return true
  } catch (error) { report(error); return false }
}

function requestScroll(path, value, search) {
  if (!value) return
  pendingFind = { path: pagePath(commands.route(path)), value, search }
  scrollPending()
}

function scrollPending() {
  if (!pendingFind) return
  const { path, value, search } = pendingFind
  const view = [previewView, pageView].find(view => view?.path === path && view.doc && !view.doc.error)
  if (!view) return
  pendingFind = null
  requestAnimationFrame(() => view.scrollTo(value, search))
}

async function closePeek() {
  if (state().peekPath && await flushEditors()) await dispatch({ type: 'closePeek' })
}

async function go(step) {
  const { stack, index } = state().history
  if (!stack[index + step] || !await flushEditors()) return
  history.go(step)
}

window.addEventListener('popstate', () => {
  if (!state().workspace) return
  void (async () => {
    // Browser history can move before we receive the event; preserve a
    // conflicted editor by restoring its address without replacing its DOM.
    if (!await flushEditors()) {
      const current = state()
      writeRoute({ path: current.activePath, peek: current.peekPath, index: current.history.index, intent: 'replace' }, current.workspace, current.history)
      return
    }
    const { path, peek } = urlRoute()
    const stack = state().history.stack[history.state?.index]
    const main = entry(commands.route(path)) ? path : stack?.path || ''
    const side = pagePath(commands.route(peek)) ? peek : stack?.peek || ''
    await commands.locateRoute(entry(commands.route(main)) ? main : '', pagePath(commands.route(side)) ? side : '',
      { intent: main === path && side === peek ? 'pop' : 'replace', index: history.state?.index, anchor: location.hash.slice(1) })
    requestScroll(peek || path, location.hash.slice(1), false)
  })().catch(report)
})

window.addEventListener('beforeunload', event => {
  if ([pageView, previewView].some(view => view && (view.imageTask || view.editor.dirty))) {
    void flushEditors()
    event.preventDefault()
    event.returnValue = ''
  }
})
for (const type of ['dragover', 'drop']) document.addEventListener(type, event => {
  if (state().workspace && event.dataTransfer?.types.includes('Files')) event.preventDefault()
})
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    for (const view of [pageView, previewView]) if (view?.editor.dirty) void view.editor.flush(false)
  }
})

function newPage(folder = activeFolder(), trigger) {
  modals.nameDialog('New Page', 'Page title', '', async title => {
    const path = await createPage(folder, title)
    await openNewPage(path)
    announce('Page created')
  }, trigger, 'Create page')
}

function newSubpage(path, trigger) {
  modals.nameDialog('New Subpage', 'Page title', '', async title => {
    if (!await flushEditors()) throw new Error('Resolve the open edit before adding a subpage.')
    await openNewPage(await dispatch({ type: 'createSubpage', path, title }))
    announce('Subpage created')
  }, trigger, 'Create page')
}

async function writeFolderPage(path) {
  if (!await flushEditors()) return
  await openNewPage(await dispatch({ type: 'writeFolderPage', path }))
}

async function createPage(folder, title, properties) {
  if (!await flushEditors()) throw new Error('Resolve the open edit before creating a page.')
  return dispatch({ type: 'createPage', folder, title, properties })
}

async function openNewPage(path, asPeek = false) {
  if (!await navigate(path, asPeek, '', false, asPeek ? 'board' : '')) return
  const view = asPeek ? previewView : pageView
  // In the modal flow, let the dialog close and finish its focus restoration first.
  requestAnimationFrame(() => {
    if (view?.element.isConnected && view.path === pagePath(commands.route(path)) && view.doc?.blocks?.length === 0
      && !view.editor.session && !document.querySelector('dialog[open]')) void view.editor.activateNew().catch(report)
  })
}

function newFolder(folder = activeFolder(), trigger) {
  modals.nameDialog('New Folder', 'Folder name', '', async name => {
    const path = await dispatch({ type: 'createFolder', folder, name })
    expanded(folder, true)
    await navigate(path)
  }, trigger, 'Create folder')
}

function newBoard(folder = activeFolder(), trigger) {
  modals.newBoard(folder, { createBoard: async (folder, title, icon, group, columns) => {
    if (!await flushEditors()) throw new Error('Resolve the open edit before creating a board.')
    const path = await dispatch({ type: 'createBoard', folder, title, icon, group, columns })
    track('folio_view_used', { view: 'board', action: 'board_created' })
    await navigate(path)
    announce('Board created')
  } }, trigger)
}

async function addBoard(path, trigger) {
  await commands.primeFolder(path)
  const pages = await commands.inspectFolder(path)
  modals.addBoardView(path, pages, async (path, group, columns) => {
    if (!await flushEditors()) throw new Error('Resolve the open edit before adding a board view.')
    await dispatch({ type: 'addBoardView', path, group, columns })
    track('folio_view_used', { view: 'board', action: 'board_added' })
    announce('Board view added')
  }, trigger)
}

function removeBoard(path) {
  modals.confirmDelete('Remove Board View', 'This removes the folder’s view configuration. Its pages stay in place.', async () => {
    await dispatch({ type: 'removeBoardView', path })
    announce('Board view removed')
  }, undefined, 'Remove view')
}

function pickIcon(path, folder, existing, trigger) {
  modals.iconPicker({ existing, trigger, save: icon => dispatch({ type: 'setIcon', path, folder, icon }) })
}

function deleteEntry(path, folder, trigger) {
  modals.confirmDelete(folder ? 'Delete folder' : 'Delete page',
    folder ? `Delete “${basename(path)}” and its contents from this workspace?` : `Delete “${entry(path)?.title || basename(path)}” from this workspace?`,
    async () => {
      if (!await flushEditors()) throw new Error('Resolve the open edit before deleting this entry.')
      await dispatch({ type: 'deleteEntry', path, folder })
      announce(folder ? 'Folder deleted' : 'Page deleted')
    }, trigger)
}

async function rename(path, name, folder) {
  if (!await flushEditors()) throw new Error('Resolve the open edit before renaming this entry.')
  const to = await dispatch({ type: 'renameEntry', path, name, folder })
  announce('Renamed to ' + basename(to))
  return to
}

async function move(path, to) {
  if (!await flushEditors()) throw new Error('Resolve the open edit before moving this entry.')
  return dispatch({ type: 'moveEntry', path, to })
}

async function nest(path, target) {
  if (!await flushEditors()) throw new Error('Resolve the open edit before nesting this entry.')
  await dispatch({ type: 'nestEntry', path, target })
  showToast('Nested inside ' + (entry(commands.route(target))?.title || prettyName(target)))
}

async function flattenBundle(path) {
  if (!await flushEditors()) return
  await dispatch({ type: 'flattenBundle', path })
  showToast('Converted to single file')
}

async function duplicate(path) {
  if (!await flushEditors()) return
  await navigate(await dispatch({ type: 'duplicatePage', path }))
}

async function copyRelative(path) {
  await navigator.clipboard.writeText('./' + path)
  showToast('Copied relative path')
}

function menu(path, folder, renameHere = ui?.sidebar.rename) {
  const item = entry(path)
  if (!item) return []
  const fav = state().tree.favorites.includes(path)
  const shared = [
    { label: 'Set Icon…', run: () => pickIcon(item.bundle ? pagePath(path) : path, folder && !item.bundle, item.icon) },
    path ? { label: fav ? 'Remove Favorite' : 'Add Favorite', run: () => favorite(path) } : null,
    path ? { label: 'Rename', hint: 'F2', run: () => { if (state().settings.sidebarCollapsed) toggleSidebar(); renameHere(path) } } : null,
    path ? { label: 'Copy Relative Path', run: () => copyRelative(path) } : null,
  ]
  if (item.bundle) return [
    { label: 'New Subpage', run: event => newSubpage(path, event?.currentTarget) },
    { label: 'Open in Side Peek', run: () => navigate(path, true, '', false, 'sidebar') },
    { label: 'Add Board View', run: () => addBoard(path) },
    ...shared,
    item.canFlatten ? { label: 'Convert to Single File', run: () => flattenBundle(path) } : null,
    { label: 'Delete', danger: true, run: () => deleteEntry(path, true) },
  ]
  return folder ? [
    { label: 'New Page', run: () => newPage(path) },
    { label: 'New Board…', run: () => newBoard(path) },
    { label: 'New Subfolder', run: () => newFolder(path) },
    item.config?.enabled ? { label: 'Remove Board View', run: () => removeBoard(path) }
      : { label: 'Add Board View', run: () => addBoard(path) },
    ...shared, path ? { label: 'Delete', danger: true, run: () => deleteEntry(path, true) } : null,
  ] : [
    { label: 'Open', run: () => navigate(path) },
    { label: 'Open in Side Peek', run: () => navigate(path, true, '', false, 'sidebar') },
    canPromote(path) ? { label: 'New Subpage', run: () => newSubpage(path) } : null,
    ...shared, { label: 'Duplicate', run: () => duplicate(path) },
    { label: 'Delete', danger: true, run: () => deleteEntry(path, false) },
  ]
}

function pageMenu(path, peek = false) {
  if (!pagePath(path)) return menu(path, true)
  const view = peek ? previewView : pageView
  return [
    { label: 'Print / Save as PDF', run: () => printPage(view) },
    { label: 'Copy Page as Markdown', run: () => view?.editor.copy() },
    { label: view?.editor.session?.rawMode ? 'Return to Live Blocks' : 'Edit Raw Markdown', run: () => view?.editor.toggleRaw() },
    { label: state().settings.width === 'wide' ? 'Page Width: Standard' : 'Page Width: Wide', run: () =>
      settings({ width: state().settings.width === 'wide' ? 'standard' : 'wide' }) },
    ...menu(path, Boolean(entry(path)?.bundle)).filter(action => action && action.label !== 'Open' && (!peek || action.label !== 'Open in Side Peek')),
  ]
}

async function printPage(view = currentPage()) {
  if (!view?.doc || view.doc.error || !await flushEditors() || !view.element.isConnected) return
  const copy = view.element.cloneNode(true)
  copy.classList.add('print-page')
  document.body.append(copy)
  try { window.print() }
  finally { copy.remove() }
}

function openSettings() { modals.settingsDialog(state(), { settings, switchFolder, reconnect }) }
function openShortcuts() { modals.shortcutsDialog() }
function workspaceMenu() {
  const { workspace } = state()
  const demo = workspace.adapter.kind === 'memory'
  return [
    ...recentFolders.map(item => ({ label: item.name, checked: item.id === workspace.id,
      disabled: item.id === workspace.id && workspace.status !== 'Reconnect', run: () => reconnect(item) })),
    recentFolders.length ? { separator: true } : null,
    { label: 'Open Another Folder…', disabled: !supported, run: switchFolder },
    { label: 'Interactive Demo', checked: demo, disabled: demo, run: switchDemo },
  ]
}

function palette(kind) {
  if (!state().workspace) return false
  const printView = currentPage()
  track('folio_search_used', {
    kind: kind === 'quick' ? 'quick_switcher' : kind === 'commands' ? 'command_palette' : 'full_text',
  })
  openPalette(kind, {
    docs: () => commands.docs(), entries: () => flatten(state().tree.entries)
      .filter(item => item.name !== '_view.yaml' && commands.route(item.path) === item.path).map(item => entry(item.path)),
    entry: path => entry(commands.route(path)), recent: () => state().recent.map(path => commands.route(path)),
    busy: () => state().indexBusy, hints: () => state().settings.shortcutHints, pretty: prettyName,
    open: path => navigate(path), find: (path, query) => navigate(path, false, query, true),
    subscribe: listen => store.subscribe((next, previous) => {
      if (next.metadata !== previous.metadata || next.indexBusy !== previous.indexBusy || next.tree !== previous.tree) listen()
    }),
    commands: () => [
      { name: 'New Page', icon: 'plus', shortcut: 'newPage', run: () => newPage() },
      { name: 'New Board…', icon: 'board', run: () => newBoard() },
      { name: 'New Folder', icon: 'folder', run: () => newFolder() },
      { name: 'Toggle Dark Mode', icon: 'sun', run: () => settings({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' }) },
      { name: 'Settings', icon: 'settings', shortcut: 'settings', run: openSettings },
      ...(supported ? [{ name: 'Open Another Folder…', icon: 'swap', run: switchFolder }] : []),
      ...recentFolders.filter(item => item.id !== state().workspace.id)
        .map(item => ({ name: 'Switch Workspace: ' + item.name, icon: 'folder', run: () => reconnect(item) })),
      ...(state().workspace.adapter.kind !== 'memory'
        ? [{ name: 'Switch Workspace: Interactive Demo', icon: 'swap', run: switchDemo }] : []),
      { name: 'Keyboard Shortcuts', icon: 'help', shortcut: 'shortcuts', run: openShortcuts },
      { name: 'Full-Text Search', icon: 'search', shortcut: 'search', run: () => palette('search') },
      { name: 'Toggle Sidebar', icon: 'panel', shortcut: 'sidebar', run: toggleSidebar },
      ...(outlineTarget() ? [{ name: 'Toggle Page Outline', icon: 'list', shortcut: 'outline', run: toggleOutline }] : []),
      ...(pageView || previewView ? [
        { name: 'Raw Markdown', icon: 'file', shortcut: 'raw', run: () => currentPage()?.editor.toggleRaw() },
        { name: 'Copy Page as Markdown', icon: 'copy', run: () => currentPage()?.editor.copy() },
        { name: 'Print / Save as PDF', icon: 'file', run: () => printPage(printView) },
      ] : []),
    ],
  })
}

function editorActions(surface = 'page', sourcePath) {
  const adapter = state().workspace.adapter
  return {
    surface, dispatch,
    sameWorkspace: () => state().workspace?.adapter === adapter,
    navigate: (path, asPeek = false, anchor = '', search = false) => navigate(path, asPeek, anchor, search, asPeek ? 'link' : ''),
    editState: (path, index, conflict) => commands.setEditState(path, index, conflict),
    image: path => commands.image(path), pickIcon, suggestions, menu: openMenu, newSubpage,
    resolveWiki: (target, from) => commands.resolveWiki(target, from),
    backlinks: path => commands.backlinksOf(path),
    missingWiki: (link, trigger) => {
      const defaultTitle = basename(link.target).replace(/\.md$/i, '').trim()
      if (!defaultTitle || defaultTitle === '.' || defaultTitle === '..') { showToast('That heading or page is not available.'); return }
      modals.nameDialog('Create linked page', 'Page title', defaultTitle, async title => {
        if (!await flushEditors()) throw new Error('Resolve the open edit before creating a page.')
        const path = commands.resolveWiki(link.target, sourcePath) ||
          await dispatch({ type: 'createPage', folder: dirname(sourcePath), title })
        await navigate(path)
      }, trigger, 'Create page')
    },
    saveImages: async (path, files, source) => {
      const results = await Promise.allSettled(files.map(file => dispatch({ type: 'saveImage', path, file, source })))
      const failed = results.find(result => result.status === 'rejected')
      if (failed) report(failed.reason)
      const images = results.filter(result => result.status === 'fulfilled').map(result => result.value)
      return images
    },
    imagesSaved: source => {
      track('folio_clipboard_used', { action: source })
      showToast('Saved image to ./assets/')
    },
    addProperty: (doc, trigger) => modals.addProperty(doc, (key, value) =>
      dispatch({ type: 'patchProperty', path: doc.path, key, value, expected: undefined }), trigger),
  }
}

function folderActions() {
  return {
    dispatch, entry, children, pretty: prettyName, pickIcon,
    navigate, peek: (path, source = 'board') => navigate(path, true, '', false, source), addBoard: (path, trigger) => { void addBoard(path, trigger).catch(report) },
    newPage, createPage, openNewPage, writePage: path => { void writeFolderPage(path).catch(report) },
    nameDialog: modals.nameDialog, filter: modals.filterDialog, fields: modals.fieldDialog, suggestions,
    visible: paths => {
      folderVisible = paths
      scheduledChrome()
      refreshWatch()
    },
  }
}

function mount(workspace) {
  ui?.outline.close()
  pageView?.forget()
  previewView?.forget()
  lastContent = lastPeek = pageView = previewView = folderView = null
  folderVisible = []
  const toolbar = h('header', { class: 'topbar' })
  const sidebar = createSidebar({
    entry, pretty: prettyName, folder: activeFolder, settings, install: installButton, quick: () => palette('quick'),
    openSettings, shortcuts: openShortcuts, workspaceMenu, reconnect: () => { void reconnect() },
    navigate, peek: path => navigate(path, true, '', false, 'sidebar'), rename, move, nest, expand: expanded,
    sort: sort => commands.folderPreferences({ sort }),
    newPage, newSubpage, newFolder, newBoard, delete: deleteEntry, menu,
    collapseAll: () => commands.folderPreferences({ expandedFolders: new Set() }),
  })
  const main = h('main', { class: 'content-scroll', tabindex: '0', 'aria-label': 'Workspace content' })
  const peek = sidePeek({ state, settings, pageMenu, favorite, navigate, peek: path => navigate(path, true), close: () => { void closePeek().catch(report) } })
  const backdrop = h('button', { class: 'sidebar-backdrop', type: 'button', tabindex: '-1', 'aria-label': 'Close sidebar', onClick: toggleSidebar })
  const column = h('div', { class: 'main-column' }, toolbar, h('div', { class: 'content-layout' }, main, peek.root))
  const shell = h('div', { class: 'workspace-shell' }, sidebar.node, backdrop, column)
  ui = { id: workspace.id, shell, sidebar, toolbar, column, main, peek, outline: new Outline() }
  app.replaceChildren(shell)
}

function layout() {
  const current = state()
  const { workspace, activePath, peekPath, settings } = current
  if (!workspace || mounting) return
  if (!ui || ui.id !== workspace.id) mount(workspace)
  ui.shell.classList.toggle('sidebar-closed', settings.sidebarCollapsed)
  ui.shell.style.setProperty('--sidebar-width', settings.sidebarWidth + 'px')
  if (settings.peekWidth) ui.shell.style.setProperty('--peek-width', settings.peekWidth + 'px')
  else ui.shell.style.removeProperty('--peek-width')
  const mainFile = pagePath(activePath)
  const peekFile = pagePath(peekPath)
  const mainKey = mainFile ? 'file:' + activePath + ':' + mainFile : 'folder:' + activePath
  const peekKey = peekFile && peekPath + ':' + peekFile
  if (lastContent !== mainKey) {
    pageView?.forget()
    pageView = folderView = null
    folderVisible = []
    if (mainFile) {
      pageView = new PageView(mainFile, editorActions('page', mainFile), entry(activePath)?.bundle ? activePath : '')
      ui.main.replaceChildren(pageView.element)
    } else {
      folderView = new FolderView(activePath, folderActions())
      ui.main.replaceChildren(folderView.element)
      folderView.update()
      const viewConfig = entry(activePath)?.config
      if (viewConfig?.enabled) track('folio_view_used', { view: viewConfig.view || 'board', action: 'open' })
    }
    ui.main.scrollTop = 0
    lastContent = mainKey
  }
  if (lastPeek !== peekKey) {
    previewView?.forget()
    previewView = peekFile ? new PageView(peekFile, editorActions('side_peek', peekFile), entry(peekPath)?.bundle ? peekPath : '') : null
    ui.peek.scroll.replaceChildren(...(previewView ? [previewView.element] : []))
    ui.peek.scroll.scrollTop = 0
    lastPeek = peekKey
    ui.peek.root.hidden = !peekFile
  }
  for (const [view, route] of [[pageView, activePath], [previewView, peekPath]]) {
    if (!view) continue
    const doc = current.openDocuments.get(view.path)
    view.update(view.bundlePath && doc && !doc.named && !doc.error ? { ...doc, title: entry(route).title } : doc,
      settings.width, current.linkVersion, current.wikiVersion)
  }
  updateOutline()
  refreshWatch()
  scrollPending()
}

function outlineTarget() {
  for (const view of [pageView, previewView]) {
    const headings = outlineHeadings(view)
    if (headings.length >= 2) return { view, headings }
  }
}

function toggleOutline() {
  if (!outlineTarget()) return false
  settings({ outlineOpen: !state().settings.outlineOpen })
}

function floatingOutline() { return Boolean(state().peekPath) || !wideOutline.matches }

function dismissOutline(restore = false) {
  if (!state().settings.outlineOpen || !floatingOutline() || !ui?.outline.element.isConnected) return false
  settings({ outlineOpen: false })
  if (restore) ui.toolbar.querySelector('.outline-toggle')?.focus()
  return true
}

function updateOutline() {
  if (!ui) return
  const target = state().settings.outlineOpen && outlineTarget()
  const floating = floatingOutline()
  ui.main.classList.toggle('with-outline', Boolean(target) && !floating)
  if (!target) { ui.outline.close(); return }
  const { view, headings } = target
  const parent = floating ? ui.column : ui.main
  if (ui.outline.element.parentNode !== parent) parent.append(ui.outline.element)
  ui.outline.update(view, headings, view === previewView ? ui.peek.scroll : ui.main, floating, async id => {
    if (!await view.flush() || !view.element.isConnected) return
    view.scrollTo(id, false)
    dismissOutline(true)
  })
}

document.addEventListener('pointerdown', event => {
  if (!event.target.closest?.('.outline-popover, .outline-toggle')) dismissOutline()
})

function refreshWatch() {
  const { activePath, peekPath } = state()
  const viewConfig = path => !path ? '_view.yaml' : entry(path)?.kind === 'directory' ? path + '/_view.yaml' : ''
  const view = ui?.main
  const onscreen = view ? [...view.querySelectorAll('.board-card .card-main, .entry-button')].filter(item => {
    const rect = item.getBoundingClientRect()
    const container = view.getBoundingClientRect()
    return rect.bottom >= container.top && rect.top <= container.bottom && rect.right >= container.left && rect.left <= container.right
  }) : []
  const visible = onscreen.map(item => item.dataset.path).filter(Boolean)
  commands.watch([...new Set([pagePath(activePath), pagePath(peekPath), viewConfig(activePath), peekPath && viewConfig(peekPath), ...visible.map(pagePath)])])
}

let previousChrome
let previousFolder
function scheduledChrome() {
  if (chromeFrame) return
  chromeFrame = requestAnimationFrame(() => {
    chromeFrame = 0
    if (!state().workspace || !ui || mounting) return
    const current = state()
    const prior = previousChrome
    if (pagePath(current.activePath) !== pageView?.path || pagePath(current.peekPath) !== previewView?.path) layout()
    for (const view of [pageView, previewView]) {
      if (view?.bundlePath) view.updateSubpages(children(view.bundlePath))
    }
    ui.sidebar.update(current, prior)
    if (!prior || prior.activePath !== current.activePath || prior.settings !== current.settings ||
      prior.peekPath !== current.peekPath || prior.openDocuments !== current.openDocuments ||
      prior.history !== current.history || prior.tree.favorites !== current.tree.favorites ||
      prior.metadata !== current.metadata || prior.tree.entries !== current.tree.entries) {
      const previousLabel = ui.toolbar.contains(document.activeElement) && document.activeElement.getAttribute('aria-label')
      ui.toolbar.replaceChildren(...topbar(current, { entry, history: step => { void go(step) }, navigate,
        favorite, toggleSidebar, pageMenu, outline: outlineTarget() ? toggleOutline : null }))
      if (previousLabel) [...ui.toolbar.querySelectorAll('[aria-label]')].find(item => item.getAttribute('aria-label') === previousLabel)?.focus({ preventScroll: true })
    }
    ui.peek.update(previewView ? current.peekPath : '', current,
      folderVisible.length ? folderVisible : children(dirname(current.peekPath)).filter(item => pagePath(item.path)).map(item => item.path))
    previousChrome = current
    if (folderView && (!previousFolder || previousFolder.view !== folderView ||
      previousFolder.metadata !== current.metadata || previousFolder.entries !== current.tree.entries)) {
      previousFolder = { view: folderView, metadata: current.metadata, entries: current.tree.entries }
      folderView.update()
    }
  })
}

store.subscribe((next, previous) => {
  if (next.settings !== previous.settings) {
    theme()
    if (next.settings.telemetry !== previous.settings.telemetry) {
      setTelemetry(next.settings.telemetry)
      if (next.settings.telemetry && next.workspace) {
        trackSessionOnce(next.workspace.adapter.kind === 'memory' ? 'demo' : 'local', next.settings)
      }
    }
  }
  if (mounting || !next.workspace) return
  if (!ui || ui.id !== next.workspace.id || next.activePath !== previous.activePath || next.peekPath !== previous.peekPath
    || next.openDocuments !== previous.openDocuments || next.settings !== previous.settings || next.locationIntent !== previous.locationIntent
    || next.linkVersion !== previous.linkVersion) layout()
  if (next.locationIntent !== previous.locationIntent) writeRoute(next.locationIntent, next.workspace, next.history)
  scheduledChrome()
})

function focusCanvas() {
  if (!ui) return false
  const view = previewView || pageView
  ;(view?.editor.element || ui.main).focus({ preventScroll: true })
}

function stepFocused(direction) {
  if (!state().settings.vimNav || !ui) return false
  const container = previewView ? ui.peek.scroll : ui.main
  const items = [...container.querySelectorAll('[data-item]')].filter(item => item.getClientRects().length)
  const index = items.indexOf(document.activeElement)
  const next = items[Math.max(0, Math.min(items.length - 1, index < 0 ? 0 : index + direction))]
  next?.focus()
}

bindGlobal({
  quick: () => palette('quick'), palette: () => palette('commands'), search: () => palette('search'),
  sidebar: () => ui ? toggleSidebar() : false,
  focusSidebar: () => {
    if (!ui) return false
    if (state().settings.sidebarCollapsed) toggleSidebar()
    ui.sidebar.focus()
  },
  focusCanvas, settings: openSettings, shortcuts: openShortcuts,
  outline: toggleOutline,
  newPage: () => ui ? newPage() : false,
  back: () => ui ? void go(-1) : false,
  forward: () => ui ? void go(1) : false,
  raw: event => {
    const view = currentPage(event.target)
    if (!view) return false
    void view.editor.toggleRaw().catch(report)
  },
  stepDown: () => stepFocused(1), stepUp: () => stepFocused(-1),
  escape: () => {
    if (document.querySelector('dialog[open]')) return false
    if (currentPage()?.editor.escape() || closeMenu() || dismissOutline(true)) return true
    if (state().peekPath) { void closePeek().catch(report); return true }
    return false
  },
})

document.addEventListener('keydown', event => {
  if (!pressed(event, 'selectPage') || typing(event.target) || document.querySelector('dialog[open]')) return
  const owner = ui?.peek.scroll.contains(event.target) ? previewView : ui?.main.contains(event.target) ? pageView : null
  if (owner?.doc && !owner.editor.session && !event.target.closest?.('nav,button')) {
    event.preventDefault()
    owner.editor.selectPage()
  }
})

void start().catch(error => welcomeScreen(false, error.message))
