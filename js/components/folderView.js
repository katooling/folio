import { track } from '../analytics.js'
import { basename, slug } from '../storage/adapter.js'
import { displayValue, fieldName, tint } from '../storage/viewConfig.js'
import { announce, h, openMenu, report, showToast, typing } from '../ui/dom.js'
import { entryIcon, icon, iconButton } from '../ui/icons.js'
import { pill, propertyValue } from './propertyBar.js'

const missing = Symbol('missing')
const other = Symbol('other')
const comparator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const unique = values => [...new Set(values)]

function valueOf(entry, field) {
  if (field === 'title') return entry.title || entry.name
  if (field === 'modified') return entry.mtime
  return entry.properties?.[field]
}

function filterMatch(entry, filter) {
  const value = valueOf(entry, filter.field)
  const text = displayValue(value).toLocaleLowerCase()
  const query = displayValue(filter.value).toLocaleLowerCase()
  if (filter.operator === 'is empty') return !text.trim()
  if (filter.operator === 'contains') return text.includes(query)
  const same = Array.isArray(value) ? value.some(item => displayValue(item).toLocaleLowerCase() === query) : text === query
  return filter.operator === 'is not' ? !same : same
}

function compare(a, b, { field, direction }) {
  const x = valueOf(a, field)
  const y = valueOf(b, field)
  if (x == null || y == null) return Number(x == null) - Number(y == null) || comparator.compare(a.title || a.name, b.title || b.name)
  const order = typeof x === 'number' && typeof y === 'number' ? x - y : comparator.compare(displayValue(x), displayValue(y))
  return (direction === 'desc' ? -order : order) || comparator.compare(a.title || a.name, b.title || b.name)
}

function select(label, options, value, onChange) {
  const input = h('select', { class: 'field', 'aria-label': label, onChange: event => onChange(event.target.value) },
    options.map(([id, name]) => h('option', { value: id }, name)))
  input.value = value
  return input
}

export class FolderView {
  constructor(path, actions) {
    this.path = path
    this.actions = actions
    this.element = h('section', { class: 'folder-frame', 'aria-label': 'Folder contents' })
    this.element.addEventListener('focusout', () => {
      queueMicrotask(() => {
        if (this.pendingUpdate && !this.editingControl()) {
          this.pendingUpdate = false
          this.update()
        }
      })
    })
    this.visible = []
  }

  editingControl() { return this.element.contains(document.activeElement) && typing(document.activeElement) }

  update() {
    if (this.editingControl() || this.dragging) { this.pendingUpdate = true; return }
    const entry = this.actions.entry(this.path)
    if (!entry) { this.element.replaceChildren(h('p', { class: 'folder-empty' }, 'This folder is no longer available.')); return }
    const items = this.actions.children(this.path)
    const pages = items.filter(item => item.kind === 'file')
    const folders = items.filter(item => item.kind === 'directory')
    const config = entry.config
    const fields = unique([...(config?.cardFields || []), ...(config?.tableFields || []),
      ...pages.flatMap(page => Object.keys(page.properties || {}))]).filter(field => !['title', 'icon'].includes(field))
    const title = entry.title || (this.path ? basename(this.path) : entry.name)

    const oldBoard = this.element.querySelector('.board-scroll')
    const oldX = oldBoard?.scrollLeft || 0
    const focus = this.element.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') || '' : ''
    const header = h('header', { class: 'folder-title' }, h('button', { type: 'button', class: 'folder-icon',
      'aria-label': 'Set folder icon', onClick: event => this.actions.pickIcon(this.path, true, entry.icon, event.currentTarget),
    }, entry.icon ? h('span', { class: 'emoji' }, entry.icon) : entryIcon(entry, 30)), h('h1', {}, title),
    this.path && !entry.children.some(child => child.name === '_view.yaml' || /^index\.md$/i.test(child.name))
      ? h('button', { type: 'button', class: 'button', onClick: () => this.actions.writePage(this.path) }, icon('file', 15), 'Write page') : '',
    !config?.enabled ? h('button', { type: 'button', class: 'button', onClick: event => this.actions.addBoard(this.path, event.currentTarget) }, icon('plus', 15), 'Add Board View') : '')
    if (!config?.enabled) {
      this.visible = pages.map(page => page.path)
      const list = this.list([...folders, ...pages], [], false)
      this.element.replaceChildren(header, list)
      this.actions.visible(this.visible)
      return
    }

    const visible = pages.filter(page => config.filters.every(filter => filterMatch(page, filter))).sort((a, b) => compare(a, b, config.sort))
    let layout
    if (config.view === 'board') {
      const groups = this.groups(visible, pages, config)
      this.visible = groups.filter(group => !config.collapsed.includes(group.id)).flatMap(group => group.pages.map(page => page.path))
      layout = this.board(groups, config)
    } else {
      this.visible = visible.map(page => page.path)
      const shown = config.cardFields.length ? config.cardFields : fields
      layout = config.view === 'table' ? this.table(visible, config, config.tableFields.length ? config.tableFields : shown)
        : this.list(visible, shown, true)
    }

    const subfolders = folders.length ? h('div', { class: 'subfolders' }, folders.map(folder => this.entryButton(folder, false))) : ''
    this.element.replaceChildren(header, subfolders, this.toolbar(config, fields, pages), layout)
    const board = this.element.querySelector('.board-scroll')
    if (board) board.scrollLeft = oldX
    if (focus) [...this.element.querySelectorAll('[aria-label]')].find(node => node.getAttribute('aria-label') === focus)?.focus({ preventScroll: true })
    this.actions.visible(this.visible)
  }

  toolbar(config, fields, pages) {
    const tabs = h('div', { class: 'view-tabs', role: 'group', 'aria-label': 'Folder views' })
    for (const mode of ['board', 'table', 'list']) tabs.append(h('button', { type: 'button', 'aria-pressed': String(config.view === mode),
      onClick: () => {
        if (config.view !== mode) track('folio_view_used', { view: mode, action: 'switch' })
        this.configure({ view: mode })
      }, 'aria-label': fieldName(mode) }, icon(mode, 15), fieldName(mode)))
    const controls = h('div', { class: 'view-controls' },
      h('button', { type: 'button', class: 'view-tool', onClick: event => this.actions.filter(event.currentTarget, fields, config, pages,
        filters => {
          track('folio_view_used', { view: config.view, action: 'filter' })
          this.configure({ filters }); announce('Filter applied')
        }) }, icon('filter', 15), 'Filter'),
      h('label', { class: 'view-select' }, icon('sort', 15),
        select('Sort by', unique(['title', 'modified', ...fields, config.sort.field]).flatMap(field =>
          ['asc', 'desc'].map(direction => [field + '|' + direction, fieldName(field) + (direction === 'asc' ? ' ↑' : ' ↓')])),
        config.sort.field + '|' + config.sort.direction, selection => {
          const [field, direction] = selection.split('|')
          track('folio_view_used', { view: config.view, action: 'sort' })
          this.configure({ sort: { field, direction } })
        })),
      config.view === 'board' ? h('label', { class: 'view-select group-by' }, 'Group by',
        select('Group by', unique([config.groupBy, ...fields]).map(key => [key, fieldName(key)]), config.groupBy, group => {
          const values = unique(pages.map(page => displayValue(valueOf(page, group))).filter(Boolean))
          this.configure({ group_by: group, columns: values.map(id => ({ id, label: fieldName(id), color: tint(id) })), collapsed_columns: [] })
        })) : '',
      iconButton('settings', 'Customize displayed properties', event => this.actions.fields(event.currentTarget, fields, config.cardFields, cardFields => this.configure({ card_fields: cardFields }))),
      h('button', { type: 'button', class: 'button primary', onClick: event => this.actions.newPage(this.path, event.currentTarget) }, icon('plus', 15), 'New'))
    const chips = config.filters.length ? h('div', { class: 'filter-chips' }, config.filters.map((filter, index) => h('button', {
      class: 'pill tone-blue', type: 'button', 'aria-label': 'Remove ' + filter.field + ' filter',
      onClick: () => this.configure({ filters: config.filters.filter((_, item) => index !== item) }),
    }, fieldName(filter.field) + ' ' + filter.operator + (filter.operator === 'is empty' ? '' : ' ' + displayValue(filter.value)), icon('close', 12)))) : ''
    return h('div', {}, h('div', { class: 'view-toolbar' }, tabs, controls), chips)
  }

  groups(visible, all, config) {
    const key = config.groupBy
    const existing = new Map(all.map(page => [displayValue(valueOf(page, key)), valueOf(page, key)]))
    const defined = config.columns.length ? config.columns
      : [...existing.keys()].filter(Boolean).sort(comparator.compare).map(id => ({ id, label: fieldName(id), color: tint(id) }))
    const groups = new Map(defined.map(column => [column.id, { ...column, value: existing.get(column.id) ?? column.id, pages: [] }]))
    const unassigned = { id: missing, value: undefined, label: 'No ' + fieldName(key), color: 'gray', pages: [] }
    const unexpected = { id: other, value: undefined, label: 'Other ' + fieldName(key), color: 'gray', pages: [] }
    let hasOther = false
    for (const page of all) {
      const value = displayValue(valueOf(page, key))
      if (value && !groups.has(value)) hasOther = true
    }
    for (const page of visible) {
      const value = displayValue(valueOf(page, key))
      const column = groups.get(value) || (value ? unexpected : unassigned)
      column.pages.push(page)
    }
    return [...groups.values(), unassigned, ...(hasOther ? [unexpected] : [])]
  }

  configure(changes) {
    void this.actions.dispatch({ type: 'updateView', path: this.path, changes }).catch(report)
  }

  entryButton(entry, peek, source = '') {
    return h('button', { type: 'button', class: 'entry-button', 'data-item': '', 'data-path': entry.path, 'aria-label': entry.title || this.actions.pretty(entry.path),
      onClick: () => (peek && entry.kind === 'file' ? this.actions.peek(entry.path, source) : this.actions.navigate(entry.path)) },
    entryIcon(entry), h('span', {}, entry.title || (entry.kind === 'directory' ? entry.name : this.actions.pretty(entry.path))))
  }

  card(page, column, groups, config) {
    const badges = config.cardFields.slice(0, 3).map(field => valueOf(page, field)).filter(value => displayValue(value))
    const main = h('button', { type: 'button', class: 'card-main', 'data-item': '', 'data-path': page.path, onClick: () => this.actions.peek(page.path, 'board'),
      'aria-label': page.title || this.actions.pretty(page.path) },
    h('span', { class: 'card-title' }, entryIcon(page), page.title || this.actions.pretty(page.path)),
    badges.length ? h('span', { class: 'card-pills' }, badges.map(pill)) : '')
    const menu = iconButton('more', 'Move ' + (page.title || page.name), event => openMenu(event.currentTarget,
      groups.filter(group => group.id !== column.id && group.id !== other).map(group => ({
        label: 'Move to ' + group.label, run: () => this.move(page.path, group, config),
      }))), { class: 'card-menu' })
    const card = h('div', { class: 'board-card' }, main, menu)
    main.addEventListener('pointerdown', event => this.beginDrag(event, card, page, config))
    return card
  }

  beginDrag(event, card, page, config) {
    if (event.button !== 0 || !event.isPrimary || event.metaKey || event.ctrlKey) return
    const { pointerId } = event
    const originX = event.clientX
    const originY = event.clientY
    let ghost
    let target
    const setTarget = next => {
      if (next === target) return
      target?.classList.remove('board-drop')
      target = next
      target?.classList.add('board-drop')
    }
    const move = next => {
      if (next.pointerId !== pointerId) return
      if (!ghost) {
        if (Math.hypot(next.clientX - originX, next.clientY - originY) < 6) return
        this.dragging = true
        card.setPointerCapture(pointerId)
        card.classList.add('dragging')
        ghost = h('div', { class: 'card-ghost', 'aria-hidden': 'true' }, entryIcon(page), page.title || page.name)
        document.body.append(ghost)
      }
      next.preventDefault()
      ghost.style.transform = `translate(${next.clientX + 9}px, ${next.clientY + 12}px)`
      const nextColumn = document.elementFromPoint(next.clientX, next.clientY)?.closest('.board-column')
      setTarget(this.columns.has(nextColumn) ? nextColumn : undefined)
      const tray = this.element.querySelector('.board-scroll')
      const rect = tray?.getBoundingClientRect()
      if (rect && next.clientY > rect.top && next.clientY < rect.bottom) {
        if (next.clientX > rect.right - 25) tray.scrollLeft += 18
        if (next.clientX < rect.left + 25) tray.scrollLeft -= 18
      }
    }
    const finish = next => {
      if (next.pointerId !== pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      if (!ghost) return
      const group = next.type === 'pointerup' ? this.columns.get(target) : undefined
      const preventClick = click => { click.preventDefault(); click.stopPropagation() }
      card.addEventListener('click', preventClick, { capture: true, once: true })
      setTimeout(() => card.removeEventListener('click', preventClick, { capture: true }), 0)
      setTarget(undefined)
      ghost.remove()
      card.classList.remove('dragging')
      if (card.hasPointerCapture(pointerId)) card.releasePointerCapture(pointerId)
      this.dragging = false
      if (group) void this.move(page.path, group, config).catch(report)
      if (this.pendingUpdate) {
        this.pendingUpdate = false
        this.update()
      }
    }
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  async move(path, group, config) {
    const page = this.actions.entry(path)
    if (!page || displayValue(valueOf(page, config.groupBy)) === displayValue(group.value)) return
    await this.actions.dispatch({ type: 'moveCard', path, field: config.groupBy, value: group.value })
    track('folio_view_used', { view: 'board', action: 'card_moved' })
    showToast('Moved card to ' + group.label)
  }

  board(groups, config) {
    const tray = h('div', { class: 'board-columns' })
    this.columns = new Map()
    for (const column of groups) {
      const hasId = typeof column.id === 'string'
      const collapsed = hasId && config.collapsed.includes(column.id)
      const inside = h('div', { class: 'board-column' + (collapsed ? ' collapsed' : ''), role: 'region', 'aria-label': column.label })
      const heading = h('div', { class: 'column-head' }, h('span', { class: 'pill tone-' + column.color }, column.label),
        h('span', { class: 'column-count', 'aria-label': `${column.pages.length} cards` }, column.pages.length))
      if (hasId) heading.append(iconButton('more', column.label + ' column menu', event => {
        const current = config.columns.length ? config.columns : groups.filter(group => typeof group.id === 'string')
          .map(({ id, label, color }) => ({ id, label, color }))
        const index = current.findIndex(item => item.id === column.id)
        const move = step => {
          const next = current.slice()
          const [item] = next.splice(index, 1)
          next.splice(index + step, 0, item)
          this.configure({ columns: next })
        }
        openMenu(event.currentTarget, [
          { label: 'Rename column', run: () => this.actions.nameDialog('Rename column', 'Column name', column.label, label => {
            if (label.trim()) this.configure({ columns: current.map(item => item.id === column.id ? { ...item, label: label.trim() } : item) })
          }) },
          { label: 'Move left', disabled: index <= 0, run: () => move(-1) },
          { label: 'Move right', disabled: index < 0 || index >= current.length - 1, run: () => move(1) },
          { label: collapsed ? 'Expand column' : 'Collapse column', run: () => this.configure({
            collapsed_columns: collapsed ? config.collapsed.filter(id => id !== column.id) : [...config.collapsed, column.id],
          }) },
          { label: 'Delete column', danger: true, run: () => this.configure({
            columns: current.filter(item => item.id !== column.id), collapsed_columns: config.collapsed.filter(id => id !== column.id),
          }) },
        ])
      }, { class: 'column-menu' }))
      inside.append(heading)
      if (!collapsed) inside.append(h('div', { class: 'column-cards' }, column.pages.map(page => this.card(page, column, groups, config))),
        column.id !== other ? this.inlineNew(column.label, column.id === missing ? {} : { [config.groupBy]: column.value }) : null)
      if (column.id !== other) this.columns.set(inside, column)
      tray.append(inside)
    }
    tray.append(h('button', { type: 'button', class: 'add-column button subtle', onClick: () => {
      this.actions.nameDialog('Add column', 'Column name', '', label => {
        if (!label.trim()) return
        const columns = config.columns.length ? config.columns : groups.filter(group => typeof group.id === 'string')
          .map(({ id, label, color }) => ({ id, label, color }))
        const id = slug(label)
        if (columns.some(item => item.id === id)) throw new Error('A column already has that name.')
        this.configure({ columns: [...columns, { id, label: label.trim(), color: tint(id) }] })
      })
    } }, icon('plus', 15), 'Add column'))
    return h('div', { class: 'board-scroll' }, tray)
  }

  inlineNew(label, properties) {
    const card = properties !== undefined
    const shell = h('div', { class: 'inline-new' })
    const open = h('button', { type: 'button', class: card ? 'column-new column-add' : 'column-new',
      'aria-label': (card ? 'Add card in ' : 'New page in ') + label, onClick: () => {
      const title = h('input', { class: 'field', value: '', required: true, placeholder: card ? 'Card title…' : 'Page title',
        'aria-label': (card ? 'New card in ' : 'New page title in ') + label })
      const cancel = (focus = false) => { shell.replaceChildren(open); if (focus) open.focus() }
      const form = h('form', { onSubmit: async event => {
        event.preventDefault()
        if (!title.value.trim() || title.readOnly) return
        title.readOnly = true
        try {
          const path = await this.actions.createPage(this.path, title.value, properties)
          cancel()
          this.update()
          if (card) {
            track('folio_view_used', { view: 'board', action: 'card_created' })
            if (this.element.isConnected) await this.actions.openNewPage(path, true)
            announce('Card created')
          } else {
            if (this.element.isConnected) await this.actions.openNewPage(path)
            announce('Page created')
          }
        } catch (error) { title.readOnly = false; title.focus(); report(error) }
      }, onKeyDown: event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!title.readOnly) cancel(true) }
      } }, title, !card ? [iconButton('check', 'Create page', undefined, { type: 'submit' }),
        iconButton('close', 'Cancel', () => cancel(true))] : null)
      if (card) title.addEventListener('blur', () => { if (!title.value.trim() && !title.readOnly) cancel() })
      shell.replaceChildren(form)
      title.focus()
    } }, icon('plus', 15), 'New')
    shell.append(open)
    return shell
  }

  table(pages, config, fields) {
    const headers = ['title', ...fields].map(field => h('th', { scope: 'col',
      'aria-sort': config.sort.field === field ? config.sort.direction === 'desc' ? 'descending' : 'ascending' : 'none' },
    h('button', { type: 'button', 'aria-label': 'Sort by ' + fieldName(field), onClick: () => this.configure({
      sort: { field, direction: config.sort.field === field && config.sort.direction === 'asc' ? 'desc' : 'asc' },
    }) }, fieldName(field), config.sort.field === field ? icon(config.sort.direction === 'asc' ? 'up' : 'down', 13) : '')))
    const body = pages.map(page => h('tr', {}, h('th', { scope: 'row' }, this.entryButton(page, true, 'table')),
      ...fields.map(field => h('td', {}, propertyValue(field, valueOf(page, field),
        (value, expected) => this.actions.dispatch({ type: 'patchProperty', path: page.path, key: field, value, expected }),
        { compact: true, suggestions: this.actions.suggestions(page.path, field) })))))
    return h('div', { class: 'database-table-scroll' }, h('table', { class: 'database-table', 'aria-label': 'Folder pages' },
      h('thead', {}, h('tr', {}, headers)), h('tbody', {}, body, h('tr', {}, h('td', { colspan: String(fields.length + 1) }, this.inlineNew('Table'))))))
  }

  list(entries, fields, peek) {
    return h('div', { class: 'folder-list' },
      entries.map(entry => h('div', { class: 'folder-list-row' }, this.entryButton(entry, peek, 'list'),
        h('span', { class: 'row-pills' }, fields.slice(0, 3).map(field => valueOf(entry, field)).filter(value => displayValue(value)).map(pill)))),
      this.inlineNew('List'))
  }
}
