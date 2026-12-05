import { encodeYaml, parseMapping, patchMapping } from '../markdown/frontmatter.js'

export const viewPath = folder => folder ? folder + '/_view.yaml' : '_view.yaml'
export const tones = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']
export const fieldName = value => value.replace(/[_-]/g, ' ').replace(/^./, letter => letter.toUpperCase())
export const displayValue = value => Array.isArray(value) ? value.map(displayValue).join(', ')
  : value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)

const array = value => Array.isArray(value) ? value : []
const text = value => typeof value === 'string' && value.trim() ? value : undefined
const fields = value => [...new Set(array(value).filter(item => text(item)))]
const views = ['board', 'table', 'list']
const operators = ['is', 'is not', 'contains', 'is empty']

export function parseViewConfig(source) {
  const { values } = parseMapping(source)
  const columns = []
  for (const entry of array(values.columns)) {
    const column = typeof entry === 'string' ? { id: entry } : entry
    const id = text(column?.id)
    if (!id || columns.some(item => item.id === id)) continue
    columns.push({ id, label: text(column.label) || fieldName(id), color: tones.includes(column.color) ? column.color : tint(id) })
  }
  const sort = values.sort ?? values.default_sort
  const view = values.view ?? values.default_view
  return {
    title: text(values.title), icon: text(values.icon),
    enabled: views.includes(view) || Boolean(values.group_by) || columns.length > 0,
    view: views.includes(view) ? view : 'board', groupBy: text(values.group_by) || 'status', columns,
    cardFields: fields(values.card_fields), tableFields: fields(values.table_fields),
    sort: { field: text(sort?.field) || 'title', direction: sort?.direction === 'desc' ? 'desc' : 'asc' },
    filters: array(values.filters).filter(filter => text(filter?.field) && operators.includes(filter.operator)),
    collapsed: fields(values.collapsed_columns),
  }
}

export function serializeView(config) {
  return Object.entries(config).filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${encodeYaml(value)}\n`).join('')
}

export const patchView = (raw, changes) => patchMapping(raw, changes)

export function tint(value) {
  let hash = 0
  for (const char of String(value)) hash = (hash * 31 + char.codePointAt(0)) >>> 0
  return tones[hash % tones.length]
}

export const presets = {
  Tasks: ['To Do', 'Doing', 'Done'],
  Ideas: ['Inbox', 'Shortlisted', 'Someday', 'Done'],
  Priority: ['P0', 'P1', 'P2', 'Backlog'],
}
