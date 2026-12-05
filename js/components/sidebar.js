import { dirname, isWithin, join } from '../storage/adapter.js'
import { pressed, shortcutHint, tooltip } from '../state/shortcuts.js'
import { h, openMenu, report, resizeRail, typing } from '../ui/dom.js'
import { entryIcon, icon, iconButton } from '../ui/icons.js'

export function createSidebar(actions) {
  const brand = h('div', { class: 'sidebar-head' })
  const tools = h('div', { class: 'sidebar-tools' })
  const foot = h('div', { class: 'sidebar-foot' })
  const favorites = h('section', { class: 'favorites', 'aria-label': 'Favorites' })
  const tree = h('div', { role: 'tree', 'aria-label': 'File Explorer', tabindex: '-1' })
  const scroll = h('div', { class: 'tree-scroll' }, favorites, h('h2', { class: 'tree-title' }, 'File Explorer'), tree)
  const rail = h('div', { class: 'resize-rail sidebar-rail', role: 'separator', tabindex: '0',
    'aria-label': 'Resize sidebar', 'aria-orientation': 'vertical', 'aria-valuemin': '220', 'aria-valuemax': '480' })
  const node = h('nav', { class: 'sidebar', 'aria-label': 'Workspace sidebar' }, brand, tools, scroll, foot, rail)
  let focused = ''
  let editing
  let drag
  let state
  const ordered = () => [...tree.querySelectorAll('[role="treeitem"]')]
  const rowOf = path => ordered().find(row => row.dataset.path === path)

  const focus = path => {
    const row = rowOf(path) || rowOf(state.activePath) || ordered()[0]
    if (!row) { tree.focus(); return }
    for (const item of ordered()) item.tabIndex = item === row ? 0 : -1
    focused = row.dataset.path
    row.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'nearest' })
  }

  function rename(path) {
    const row = rowOf(path)
    const entry = actions.entry(path)
    if (!row || !entry || editing) return
    const label = row.querySelector('.tree-label')
    const input = h('input', { class: 'field tree-rename', 'aria-label': 'Rename ' + entry.name,
      value: entry.kind === 'file' ? entry.name.replace(/\.md$/i, '') : entry.name })
    editing = path
    label.replaceWith(input)
    input.focus()
    input.select()
    const finish = async value => {
      if (editing !== path) return
      try {
        if (value !== undefined) {
          input.readOnly = true
          const next = await actions.rename(path, value, entry.kind === 'directory')
          focused = next || path
        }
        editing = undefined
        renderTree()
        focus(focused || path)
      } catch (error) {
        input.readOnly = false
        input.focus()
        input.select()
        report(error)
      }
    }
    input.addEventListener('keydown', event => {
      if (!['Escape', 'Enter'].includes(event.key)) return
      event.stopPropagation()
      event.preventDefault()
      void finish(event.key === 'Enter' ? input.value : undefined)
    })
    input.addEventListener('blur', () => { if (!input.readOnly) void finish() })
  }

  function renderTree() {
    if (editing || !state) return
    const { activePath, tree: data } = state
    const restore = tree.contains(document.activeElement)
    let ordinal = 0
    const branch = (entries, depth = 1) => entries.filter(entry => entry.name !== '_view.yaml').map(entry => {
      const metadata = actions.entry(entry.path)
      const folder = entry.kind === 'directory'
      const expanded = data.expandedFolders.has(entry.path)
      const groupId = 'tree-children-' + ++ordinal
      const label = metadata?.title || (folder ? entry.name : actions.pretty(entry.path))
      const row = h('div', { class: 'tree-row', role: 'treeitem', tabindex: '-1', 'aria-level': String(depth),
        'aria-label': label, 'aria-expanded': folder ? String(expanded) : undefined,
        'aria-selected': String(entry.path === activePath), 'aria-owns': folder && expanded ? groupId : undefined,
        draggable: true, dataset: { path: entry.path, folder: String(folder) } })
      const arrow = folder ? iconButton('right', `${expanded ? 'Collapse' : 'Expand'} ${entry.name}`, event => {
        event.stopPropagation()
        focused = entry.path
        actions.expand(entry.path)
        focus(entry.path)
      }, { class: 'tree-arrow', tabindex: '-1' }) : h('span', { class: 'tree-indent' })
      const plus = folder ? iconButton('plus', `New page in ${entry.name}`, event => {
        event.stopPropagation()
        actions.newPage(entry.path, event.currentTarget)
      }, { class: 'tree-action', tabindex: '-1' }) : null
      const menu = iconButton('more', 'Actions for ' + label, event => {
        event.stopPropagation()
        openMenu(event.currentTarget, actions.menu(entry.path, folder, rename))
      }, { class: 'tree-action', tabindex: '-1' })
      row.append(arrow, h('span', { class: 'tree-icon' }, entryIcon(metadata)), h('span', { class: 'tree-label', title: entry.name }, label), plus || '', menu)
      row.addEventListener('click', event => {
        if (event.target.closest('input,button')) return
        focus(entry.path)
        actions.navigate(entry.path)
      })
      row.addEventListener('dblclick', event => {
        if (!folder || event.target.closest('input,button')) return
        actions.expand(entry.path)
        focus(entry.path)
      })
      row.addEventListener('contextmenu', event => {
        event.preventDefault()
        event.stopPropagation()
        focus(entry.path)
        openMenu(row, actions.menu(entry.path, folder, rename), { x: event.clientX, y: event.clientY })
      })
      row.addEventListener('dragstart', event => {
        if (typing(event.target)) { event.preventDefault(); return }
        drag = entry.path
        event.dataTransfer.setData('application/x-folio-entry', entry.path)
        event.dataTransfer.effectAllowed = 'move'
      })
      row.addEventListener('dragend', () => { drag = undefined; tree.querySelector('.tree-drop')?.classList.remove('tree-drop') })
      if (folder) {
        row.addEventListener('dragover', event => {
          if (!drag || isWithin(entry.path, drag) || dirname(drag) === entry.path) return
          event.preventDefault()
          row.classList.add('tree-drop')
        })
        row.addEventListener('dragleave', event => { if (!row.contains(event.relatedTarget)) row.classList.remove('tree-drop') })
        row.addEventListener('drop', event => {
          const path = event.dataTransfer.getData('application/x-folio-entry')
          if (!path || isWithin(entry.path, path) || dirname(path) === entry.path) return
          event.preventDefault()
          row.classList.remove('tree-drop')
          void actions.move(path, join(entry.path, actions.entry(path).name)).then(() => actions.expand(entry.path, true)).catch(report)
        })
      }
      if (folder && expanded) return [row, h('div', { class: 'tree-group', role: 'group', id: groupId }, branch(entry.children || [], depth + 1))]
      return row
    })
    tree.replaceChildren(...branch(data.entries).flat())
    const first = rowOf(focused) || rowOf(activePath) || ordered()[0]
    if (first) first.tabIndex = 0
    if (restore) focus(focused)
  }

  tree.addEventListener('keydown', event => {
    if (typing(event.target)) return
    const row = event.target.closest('[role="treeitem"]')
    if (!row) return
    const path = row.dataset.path
    const entry = actions.entry(path)
    const folder = entry.kind === 'directory'
    const expanded = state.tree.expandedFolders.has(path)
    const rows = ordered()
    const index = rows.indexOf(row)
    let action
    if (pressed(event, 'rename')) action = () => rename(path)
    else if (pressed(event, 'treeUp')) action = () => focus(rows[index - 1]?.dataset.path || path)
    else if (pressed(event, 'treeDown')) action = () => focus(rows[index + 1]?.dataset.path || path)
    else if (pressed(event, 'treeExpand') && folder) action = () => {
      if (!expanded) { focused = path; actions.expand(path, true); focus(path) }
      else if (rows[index + 1]?.dataset.path.startsWith(path + '/')) focus(rows[index + 1].dataset.path)
    }
    else if (pressed(event, 'treeCollapse')) action = () => {
      if (folder && expanded) { focused = path; actions.expand(path, false); focus(path) }
      else if (dirname(path)) focus(dirname(path))
    }
    else if (pressed(event, 'treeOpen')) action = () => actions.navigate(path)
    else if (pressed(event, 'treePeek') && !folder) action = () => actions.peek(path)
    else if (pressed(event, 'treeDelete')) action = () => actions.delete(path, folder, row)
    else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) action = () => openMenu(row, actions.menu(path, folder, rename))
    else if (event.key === 'Home') action = () => focus(rows[0]?.dataset.path)
    else if (event.key === 'End') action = () => focus(rows.at(-1)?.dataset.path)
    if (action) { event.preventDefault(); event.stopPropagation(); action() }
  })

  scroll.addEventListener('contextmenu', event => {
    if (event.target.closest('.tree-row,button')) return
    event.preventDefault()
    openMenu(scroll, [
      { label: 'New Page', run: () => actions.newPage('') },
      { label: 'New Board…', run: () => actions.newBoard('') },
      { label: 'New Folder', run: () => actions.newFolder('') },
      { label: 'Collapse All Folders', run: actions.collapseAll },
    ], { x: event.clientX, y: event.clientY })
  })
  scroll.tabIndex = -1

  resizeRail(rail, {
    min: 220, max: 480, value: () => state.settings.sidebarWidth,
    update: width => actions.settings({ sidebarWidth: width }), reset: () => actions.settings({ sidebarWidth: 280 }),
  })

  return {
    node, rename,
    focus: () => focus(focused || state.activePath),
    update(next, previous) {
      const old = state
      state = next
      const { workspace, settings } = state
      if (!old || old.workspace?.id !== workspace.id || old.settings.shortcutHints !== settings.shortcutHints) {
        brand.replaceChildren(
          h('button', { type: 'button', class: 'workspace-name', title: workspace.name,
            'aria-label': 'Switch workspace: ' + workspace.name, 'aria-haspopup': 'menu', 'aria-expanded': 'false',
            onClick: event => openMenu(event.currentTarget, actions.workspaceMenu()) },
            h('span', { class: 'brand-mark' }, icon('mark')), h('span', {}, workspace.name), icon('down', 14)),
        )
        tools.replaceChildren(
          h('button', { type: 'button', class: 'sidebar-quick', title: tooltip('Quick switcher', 'quick', settings), onClick: actions.quick },
            icon('search', 15), 'Search…', settings.shortcutHints === 'always' ? h('kbd', {}, shortcutHint('quick')) : ''),
          iconButton('plus', 'Create new', event => {
            const folder = actions.folder()
            openMenu(event.currentTarget, [
              { label: 'New Page', run: () => actions.newPage(folder), hint: settings.shortcutHints === 'always' ? shortcutHint('newPage') : '' },
              { label: 'New Board…', run: () => actions.newBoard(folder) },
              { label: 'New Folder', run: () => actions.newFolder(folder) },
            ])
          }),
        )
      }
      if (!old || old.workspace.status !== workspace.status || old.settings.shortcutHints !== settings.shortcutHints) {
        const attrs = { class: 'sync', 'data-status': workspace.status, title: 'Workspace sync: ' + workspace.status }
        const status = [h('span', { class: 'sync-dot' }), workspace.status]
        foot.replaceChildren(workspace.status === 'Reconnect'
          ? h('button', { ...attrs, type: 'button', onClick: actions.reconnect }, status)
          : h('span', attrs, status),
        actions.install(),
        iconButton('help', tooltip('Keyboard shortcuts', 'shortcuts', settings), actions.shortcuts),
        iconButton('settings', tooltip('Settings', 'settings', settings), actions.openSettings))
      }
      rail.setAttribute('aria-valuenow', settings.sidebarWidth)
      if (!old || old.activePath !== state.activePath || old.tree !== state.tree || old.metadata !== state.metadata) {
        const pinned = state.tree.favorites.map(actions.entry).filter(Boolean)
        favorites.hidden = !pinned.length
        favorites.replaceChildren(h('h2', { class: 'tree-title' }, 'Favorites'),
          ...pinned.map(entry => h('button', { class: 'favorite-link', type: 'button', onClick: () => actions.navigate(entry.path) },
            entryIcon(entry), h('span', { class: 'tree-label' }, entry.title || actions.pretty(entry.path)))))
        renderTree()
      }
    },
  }
}
