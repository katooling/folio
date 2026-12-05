import { telemetryControl } from '../analytics.js'
import { basename, slug } from '../storage/adapter.js'
import { displayValue, fieldName, presets, tint } from '../storage/viewConfig.js'
import { load, persist } from '../state/store.js'
import { shortcutHint, shortcuts } from '../state/shortcuts.js'
import { h, report, trapFocus } from '../ui/dom.js'
import { emojiGroups, icon, iconButton } from '../ui/icons.js'
import { parsePropertyInput } from './propertyBar.js'

let count = 0

export function dialog(title, { className = '', trigger = document.activeElement } = {}) {
  const label = 'dialog-title-' + ++count
  const element = h('dialog', { class: 'dialog ' + className, 'aria-modal': 'true', 'aria-labelledby': label })
  const body = h('div', { class: 'dialog-body' })
  const heading = h('div', { class: 'dialog-heading' }, h('h2', { id: label }, title),
    iconButton('close', 'Close ' + title, () => element.close()))
  element.append(h('div', { class: 'dialog-inner' }, heading, body))
  document.querySelector('#overlays').append(element)
  const untrap = trapFocus(element)
  element.addEventListener('click', event => { if (event.target === element) element.close() })
  element.addEventListener('close', () => {
    untrap()
    element.remove()
    if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
  }, { once: true })
  return {
    element, body, close: () => element.close(),
    show(focus) {
      element.showModal()
      ;(focus || body.querySelector('input,select,button') || heading.querySelector('button'))?.focus()
    },
  }
}

export function button(label, run, tone = '') { return h('button', { class: 'button ' + tone, type: 'button', onClick: run }, label) }
const input = (label, value = '', attributes = {}) => h('input', { class: 'field', value, 'aria-label': label, ...attributes })
const label = (text, element) => h('label', { class: 'form-label' }, h('span', {}, text), element)
const options = (selected, values, name) => {
  const control = h('select', { class: 'field', 'aria-label': name }, values.map(value => {
    const [id, caption] = Array.isArray(value) ? value : [value, fieldName(value)]
    return h('option', { value: id }, caption)
  }))
  control.value = selected
  return control
}

function formDialog(window, fields, action, submitLabel, danger = false) {
  const error = h('p', { class: 'dialog-error', role: 'alert', hidden: true })
  const submit = h('button', { type: 'submit', class: 'button ' + (danger ? 'danger' : 'primary') }, submitLabel)
  const form = h('form', { class: 'dialog-form', onSubmit: async event => {
    event.preventDefault()
    if (submit.disabled) return
    submit.disabled = true
    error.hidden = true
    try {
      await action(new FormData(form))
      if (window.element.open) window.close()
    } catch (caught) { error.hidden = false; error.textContent = caught.message || String(caught) }
    finally { submit.disabled = false }
  } }, fields, error, h('div', { class: 'dialog-actions' }, button('Cancel', window.close), submit))
  window.body.append(form)
  return form
}

export function nameDialog(title, name, value, action, trigger, submitLabel = title) {
  const window = dialog(title, { trigger })
  const field = input(name, value, { required: true, name: 'name' })
  formDialog(window, label(name, field), async () => {
    if (!field.value.trim()) throw new Error('Enter a name.')
    await action(field.value)
  }, submitLabel)
  window.show(field)
  field.select()
}

export function confirmDelete(title, message, action, trigger, submitLabel = 'Delete') {
  const window = dialog(title, { trigger })
  formDialog(window, h('p', { class: 'dialog-copy' }, message), action, submitLabel, true)
  window.show(window.body.querySelector('.dialog-actions button'))
}

export function newBoard(folder, actions, trigger) {
  const window = dialog('New Board', { trigger })
  const title = input('Board name', '', { required: true, placeholder: 'e.g. Sprint tasks' })
  const group = input('Group by property', 'status', { required: true })
  const preset = options('Tasks', [...Object.keys(presets), 'Custom'], 'Columns preset')
  const chips = h('div', { class: 'custom-columns' })
  const chosen = h('button', { type: 'button', class: 'icon-choice emoji', 'aria-label': 'Choose board icon' }, '📋')
  let glyph = '📋'
  chosen.addEventListener('click', () => iconPicker({ existing: glyph, trigger: chosen,
    save: emoji => { glyph = emoji; chosen.textContent = emoji || '＋' } }))
  let labels = presets.Tasks.slice()
  const draw = () => {
    if (preset.value !== 'Custom') {
      chips.replaceChildren(...labels.map(name => h('span', { class: 'pill tone-' + tint(name) }, name)))
      return
    }
    const controls = labels.map((value, index) => h('div', { class: 'custom-chip' },
      input('Column ' + (index + 1), value, { onInput: event => { labels[index] = event.target.value } }),
      iconButton('up', 'Move column earlier', () => {
        ;[labels[index], labels[index - 1]] = [labels[index - 1], labels[index]]; draw()
      }, { disabled: index === 0 }),
      iconButton('down', 'Move column later', () => {
        ;[labels[index], labels[index + 1]] = [labels[index + 1], labels[index]]; draw()
      }, { disabled: index === labels.length - 1 }),
      iconButton('close', 'Remove column', () => { labels.splice(index, 1); draw() })))
    chips.replaceChildren(...controls, button('Add column', () => {
      labels.push('')
      draw()
      chips.querySelectorAll('input')[labels.length - 1]?.focus()
    }))
  }
  preset.addEventListener('change', () => { if (preset.value !== 'Custom') labels = presets[preset.value].slice(); draw() })
  draw()
  formDialog(window, [h('div', { class: 'board-name-row' }, chosen, label('Board name', title)),
    label('Group by property', group), label('Columns preset', preset), chips], () => {
    const names = labels.map(value => value.trim()).filter(Boolean)
    if (!title.value.trim() || !group.value.trim()) throw new Error('Enter a board name and group-by property.')
    if (!names.length) throw new Error('Add at least one column.')
    if (new Set(names.map(slug)).size !== names.length) throw new Error('Use a distinct name for each column.')
    return actions.createBoard(folder, title.value.trim(), glyph, group.value.trim(),
      names.map((name, index) => ({ id: slug(name), label: name, color: ['gray', 'blue', 'yellow', 'green'][index] || tint(name) })))
  }, 'Create board')
  window.show(title)
}

export function addBoardView(folder, pages, save, trigger) {
  const window = dialog('Add Board View', { trigger, className: 'compact-dialog' })
  const counts = new Map()
  for (const page of pages) for (const [key, value] of Object.entries(page.properties || {})) {
    if (['title', 'icon'].includes(key) || value == null || typeof value === 'object') continue
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const suggested = [...counts.keys()].sort((a, b) => (counts.get(b) - counts.get(a)) || a.localeCompare(b))
  const groups = [...new Set(['status', ...suggested])]
  const optionsList = h('datalist', { id: 'grouping-fields-' + count }, groups.map(key => h('option', { value: key })))
  const mostUseful = ['status', 'bucket', 'priority', 'stage'].find(key => counts.has(key)) || suggested[0] || 'status'
  const key = input('Group by property', mostUseful, { required: true, list: optionsList.id })
  formDialog(window, [h('p', { class: 'dialog-copy' }, 'Choose a property to group the pages in this folder.'), label('Group by property', key), optionsList],
    async () => {
      const field = key.value.trim()
      if (!field) throw new Error('Enter a group-by property.')
      const values = [...new Set(pages.map(page => displayValue(page.properties?.[field])).filter(Boolean))]
      const labels = values.length ? values : field === 'status' ? presets.Tasks : []
      await save(folder, field, labels.map(item => ({
        id: values.length ? item : slug(item), label: values.length ? fieldName(item) : item, color: tint(item),
      })))
    }, 'Add Board View')
  window.show(key)
  key.select()
}

function validEmoji(value) {
  if (!value || !/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(value)) return false
  if (typeof Intl.Segmenter === 'function') return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value)].length === 1
  return !/\s/.test(value) && [...value].length <= 10
}

export function iconPicker({ existing, save, trigger }) {
  const window = dialog('Set icon', { trigger, className: 'emoji-dialog' })
  if (trigger?.isConnected) {
    const rect = trigger.getBoundingClientRect()
    window.element.style.margin = '0'
    window.element.style.top = Math.max(8, Math.min(rect.bottom + 6, innerHeight - 355)) + 'px'
    window.element.style.left = Math.max(8, Math.min(rect.left, innerWidth - 420)) + 'px'
  }
  const search = input('Search icons or paste an emoji', '', { placeholder: 'Search icons or paste an emoji…' })
  const recent = load('recent-icons', [])
  const groups = { Recent: recent.map(emoji => ({ emoji, words: 'recent' })), ...emojiGroups }
  const all = Object.values(emojiGroups).flat()
  let category = recent.length ? 'Recent' : 'Work & Status'
  const tabs = h('div', { class: 'emoji-tabs', role: 'group', 'aria-label': 'Emoji categories' })
  const gallery = h('div', { class: 'emoji-grid', 'aria-label': 'Matching icons' })
  const select = async emoji => {
    try {
      await save(emoji)
      if (emoji) persist('recent-icons', [emoji, ...recent.filter(item => item !== emoji)].slice(0, 18))
      window.close()
    } catch (error) { report(error) }
  }
  const draw = () => {
    const query = search.value.trim().toLowerCase()
    const matches = query ? all.filter(item => item.words.includes(query) || item.emoji === query) : groups[category]
    const found = validEmoji(search.value.trim()) && !matches.some(item => item.emoji === search.value.trim())
      ? [{ emoji: search.value.trim(), words: 'Use pasted emoji' }, ...matches] : matches
    tabs.replaceChildren(...Object.keys(groups).map(name => h('button', {
      type: 'button', 'aria-pressed': String(name === category), onClick: () => {
        category = name
        search.value = ''
        draw()
        search.focus()
      },
    }, name)))
    gallery.replaceChildren(...found.map(item => h('button', { type: 'button', class: 'emoji',
      'aria-label': item.words, title: item.words, onClick: () => { void select(item.emoji) },
    }, item.emoji)))
    if (!gallery.children.length) gallery.append(h('p', { class: 'dialog-copy' }, query ? 'No matching icons' : 'Recently used icons appear here.'))
  }
  search.addEventListener('input', draw)
  search.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    if (validEmoji(search.value.trim())) void select(search.value.trim())
    else gallery.querySelector('button')?.click()
  })
  window.body.append(search, tabs, gallery, h('div', { class: 'dialog-actions' },
    button('Random', () => { void select(all[Math.floor(Math.random() * all.length)].emoji) }),
    h('button', { class: 'button', type: 'button', disabled: !existing, onClick: () => { void select(undefined) } }, 'Remove')))
  draw()
  window.show(search)
}

export function addProperty(doc, action, trigger) {
  const window = dialog('Add property', { trigger })
  const key = input('Property name', '', { required: true })
  const value = input('Value', '')
  formDialog(window, [label('Property name', key), label('Value', value)], () => {
    const name = key.value.trim()
    if (!name) throw new Error('Enter a property name.')
    if (Object.hasOwn(doc.properties, name) || ['icon', 'title'].includes(name)) throw new Error('A property already has that name.')
    return action(name, value.value ? parsePropertyInput(value.value) : '')
  }, 'Add property')
  window.show(key)
}

export function filterDialog(trigger, fields, config, pages, apply) {
  const window = dialog('Filter pages', { trigger, className: 'compact-dialog' })
  const keys = ['title', ...fields]
  const field = options(keys[0], keys, 'Filter property')
  const operator = options('is', ['is', 'is not', 'contains', 'is empty'].map(key => [key, key]), 'Operator')
  const value = input('Filter value', '', { list: 'filter-values-' + count })
  const suggested = h('datalist', { id: 'filter-values-' + count })
  const update = () => {
    value.disabled = operator.value === 'is empty'
    const values = pages.map(item => field.value === 'title' ? item.title : item.properties?.[field.value])
    suggested.replaceChildren(...[...new Set(values.flatMap(item => Array.isArray(item) ? item : [item]).map(displayValue).filter(Boolean))]
      .map(item => h('option', { value: item })))
  }
  field.addEventListener('change', update)
  operator.addEventListener('change', update)
  update()
  formDialog(window, [label('Property', field), label('Operator', operator), label('Value', value), suggested],
    () => apply([...config.filters, { field: field.value, operator: operator.value, value: value.value }]), 'Apply filter')
  window.show(field)
}

export function fieldDialog(trigger, fields, active, apply) {
  const window = dialog('Displayed properties', { trigger, className: 'compact-dialog' })
  const choices = fields.map(field => h('label', { class: 'checkbox-label' },
    h('input', { type: 'checkbox', name: 'field', value: field, checked: active.includes(field) }), fieldName(field)))
  formDialog(window, choices.length ? choices : h('p', { class: 'dialog-copy' }, 'Create a page property to display it here.'),
    data => apply(data.getAll('field')), 'Save properties')
  window.show()
}

export function shortcutsDialog(trigger) {
  const panel = dialog('Keyboard shortcuts', { trigger })
  const search = input('Search keyboard shortcuts', '', { placeholder: 'Find a shortcut…' })
  const list = h('div', { class: 'shortcut-list' })
  const draw = () => {
    const query = search.value.trim().toLowerCase()
    const groups = Map.groupBy(shortcuts.filter(item => (item.label + ' ' + item.group + ' ' + shortcutHint(item.id)).toLowerCase().includes(query)), item => item.group)
    list.replaceChildren(...[...groups].map(([name, items]) => h('section', {},
      h('h3', {}, name), items.map(item => h('div', {}, item.label, h('kbd', {}, shortcutHint(item.id)))))))
    if (!list.childNodes.length) list.append(h('p', { class: 'dialog-copy' }, 'No matching shortcuts.'))
  }
  search.addEventListener('input', draw)
  draw()
  panel.body.append(search, list)
  panel.show(search)
}

function segment(items, selected, change, name) {
  const control = h('div', { class: 'segmented', role: 'group', 'aria-label': name })
  for (const [value, caption] of items) {
    const choice = h('button', { type: 'button', 'aria-pressed': String(value === selected), onClick: () => {
      for (const item of control.children) item.setAttribute('aria-pressed', String(item === choice))
      change(value)
    } }, caption)
    control.append(choice)
  }
  return control
}

export function settingsDialog(state, actions, trigger) {
  const panel = dialog('Settings', { trigger, className: 'settings-dialog' })
  const s = state.settings
  const setting = (key, name, values) => h('div', { class: 'setting-row' }, h('span', {}, name),
    segment(values, s[key], value => actions.settings({ [key]: value }), name))
  const group = (title, children) => h('section', { class: 'setting-section' }, h('h3', {}, title), children)
  const vim = h('input', { type: 'checkbox', checked: s.vimNav, onChange: event => actions.settings({ vimNav: event.target.checked }) })
  panel.body.append(
    group('Appearance', [
      setting('theme', 'Theme', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]),
      setting('font', 'Page font', [['sans', 'Sans'], ['serif', 'Serif'], ['mono', 'Mono']]),
      setting('width', 'Page width', [['standard', 'Standard'], ['wide', 'Wide']]),
    ]),
    group('Keyboard & navigation', [
      setting('shortcutHints', 'Shortcut hints', [['always', 'Always'], ['palette', 'Palette only'], ['off', 'Off']]),
      h('label', { class: 'setting-row' }, h('span', {}, 'Vim navigation (J / K)'), vim),
    ]),
    group('Workspace', [h('p', { class: 'workspace-summary' }, state.workspace?.name || 'No workspace', state.workspace ? h('span', { class: 'pill' }, state.workspace.status) : ''),
      h('div', { class: 'settings-actions' }, button('Switch Folder', () => { panel.close(); void actions.switchFolder().catch(report) }),
        button('Reconnect Permission', () => { panel.close(); void actions.reconnect().catch(report) }),
        button('Reset Sidebar Width', () => actions.settings({ sidebarWidth: 280 }))),
    ]),
    group('Privacy & telemetry', [
      h('p', { class: 'dialog-copy' }, 'Folio runs locally with zero cookies or tracking by default. Enable optional anonymous feature counts on katooling.github.io below.'),
      telemetryControl({ enabled: s.telemetry, onChange: value => actions.settings({ telemetry: value }) }),
    ]),
  )
  panel.show(panel.body.querySelector('button'))
}
