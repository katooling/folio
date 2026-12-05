import { h, report } from '../ui/dom.js'
import { icon, iconButton } from '../ui/icons.js'
import { scalar } from '../markdown/frontmatter.js'
import { safeUrl } from '../markdown/renderer.js'
import { displayValue, tint } from '../storage/viewConfig.js'

export const pill = value => h('span', { class: 'pill tone-' + tint(displayValue(value)) }, displayValue(value))

export function inlineInput(host, { value = '', label, type = 'text', suggestions = [], save, cancel, placeholder }) {
  const previous = [...host.childNodes]
  const input = h('input', { class: 'field property-edit', type, value, 'aria-label': label, placeholder })
  let datalist
  if (suggestions.length && type === 'text') {
    const id = 'values-' + crypto.getRandomValues(new Uint32Array(1))[0]
    datalist = h('datalist', { id }, suggestions.map(option => h('option', { value: option })))
    input.setAttribute('list', id)
  }
  let complete = false
  const finish = async commit => {
    if (complete) return
    complete = true
    const changed = input.value !== value
    host.replaceChildren(...previous)
    if (commit && changed) {
      try { await save(input.value) } catch (error) { report(error) }
    } else if (!commit) cancel?.()
  }
  host.replaceChildren(input, ...(datalist ? [datalist] : []))
  input.focus()
  if (type !== 'date') input.select()
  input.addEventListener('blur', () => { void finish(true) })
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      void finish(event.key === 'Enter')
      previous.find(child => child instanceof HTMLElement && child.tabIndex >= 0)?.focus({ preventScroll: true })
    }
  })
  return input
}

function coerce(value, previous) {
  if (typeof previous === 'number' && value.trim() && Number.isFinite(Number(value))) return Number(value)
  if (previous && typeof previous === 'object' && !Array.isArray(previous)) {
    const parsed = JSON.parse(value)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Enter a JSON object or edit the raw YAML.')
    return parsed
  }
  return value
}

export function propertyValue(key, value, save, { suggestions = [], compact = false } = {}) {
  const host = h('div', { class: 'property-value' })
  const commit = next => save(next, value)
  const edit = (shown = displayValue(value)) => inlineInput(host, {
    value: shown, label: 'Edit ' + key,
    type: (/^\d{4}-\d{2}-\d{2}$/.test(shown) || (!shown && /^(due|date|deadline|updated|created)$/.test(key))) ? 'date' : 'text',
    suggestions, save: text => commit(coerce(text, value)),
  })
  if (Array.isArray(value)) {
    for (const item of value) {
      host.append(h('span', { class: 'pill tone-' + tint(displayValue(item)) }, displayValue(item),
        h('button', { type: 'button', class: 'chip-remove', 'aria-label': `Remove ${displayValue(item)} from ${key}`,
          onClick: () => { void commit(value.filter(other => other !== item)).catch(report) } }, '×')))
    }
    host.append(iconButton('plus', 'Add to ' + key, () => {
      const field = h('input', { class: 'field property-edit', placeholder: 'Add a value', 'aria-label': 'New ' + key + ' value' })
      host.append(field)
      field.focus()
      field.addEventListener('blur', () => field.remove())
      field.addEventListener('keydown', event => {
        if (!['Enter', 'Escape'].includes(event.key)) return
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Enter' && field.value.trim() && !value.includes(field.value.trim())) {
          void commit([...value, field.value.trim()]).catch(report)
        }
        field.remove()
      })
    }))
    return host
  }
  if (typeof value === 'boolean') {
    host.append(h('button', { type: 'button', class: 'property-button', 'aria-pressed': String(value),
      'aria-label': 'Toggle ' + key, onClick: () => { void commit(!value).catch(report) } }, pill(value)))
    return host
  }
  const url = typeof value === 'string' && /^https?:/i.test(value) && safeUrl(value)
  if (url) {
    host.append(h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'plain-value' }, value),
      iconButton('link', 'Edit ' + key, () => edit()))
    return host
  }
  host.append(h('button', { type: 'button', class: 'property-button', 'aria-label': `Edit ${key}${value == null ? '' : ': ' + displayValue(value)}`,
    onClick: () => edit() }, value == null || value === '' ? h('span', { class: 'muted' }, 'Empty')
    : compact || typeof value !== 'object' ? pill(value) : h('span', { class: 'plain-value' }, displayValue(value))))
  return host
}

export function propertyBar(doc, actions, expanded, changeExpanded) {
  const fields = Object.entries(doc.properties).filter(([key]) => !['title', 'icon'].includes(key))
  const container = h('div', { class: 'property-list', 'aria-label': 'Page properties' })
  for (const [key, value] of expanded ? fields : fields.slice(0, 6)) {
    container.append(h('div', { class: 'property-line' },
      h('div', { class: 'property-key', title: key }, key),
      propertyValue(key, value, (next, expected) => actions.dispatch({ type: 'patchProperty', path: doc.path, key, value: next, expected }),
        { suggestions: actions.suggestions(doc.path, key) })))
  }
  if (fields.length > 6) container.append(h('button', { class: 'prop-more', type: 'button', onClick: changeExpanded, 'aria-expanded': String(expanded) },
    expanded ? 'Show fewer properties' : `Show all ${fields.length} properties`))
  container.append(h('button', { class: 'prop-plus reveal', type: 'button', title: 'Add frontmatter properties or tags',
    onClick: event => actions.addProperty(doc, event.currentTarget) },
    icon('plus', 14), 'Add property'))
  return container
}

export const parsePropertyInput = value => scalar(value)
