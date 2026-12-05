import { shortcutHint } from '../state/shortcuts.js'
import { h, report } from '../ui/dom.js'
import { entryIcon, icon } from '../ui/icons.js'
import { dialog } from './modals.js'

const fold = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()

function fuzzy(query, text) {
  const lower = fold(text)
  if (lower === query) return 200
  const exact = lower.indexOf(query)
  if (exact >= 0) return 130 - Math.min(exact, 55)
  let index = -1
  let score = 50
  for (const char of query) {
    const next = lower.indexOf(char, index + 1)
    if (next < 0) return 0
    const gap = next - index - 1
    score -= Math.min(gap, 7)
    if (next === 0 || /[ /_-]/.test(lower[next - 1])) score += 4
    index = next
  }
  return Math.max(1, score)
}

function highlightSnippet(text, found, length) {
  const start = Math.max(0, found - 39)
  const end = Math.min(text.length, found + length + 63)
  return [start ? '…' : '', text.slice(start, found), h('mark', {}, text.slice(found, found + length)), text.slice(found + length, end), end < text.length ? '…' : '']
}

function searchResults(documents, query, navigate) {
  const hits = []
  for (const doc of documents) {
    const body = doc.frontmatter?.body
    if (body == null) continue
    const text = body.replace(/\s+/g, ' ')
    const at = text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase())
    if (at < 0) continue
    hits.push({ name: doc.title, detail: doc.path, snippet: highlightSnippet(text, at, query.length),
      entry: doc, guide: false, run: () => navigate(doc.path, query) })
    if (hits.length >= 40) break
  }
  return hits
}

export function openPalette(kind, actions, trigger) {
  const full = kind === 'search'
  const panel = dialog(full ? 'Full-text search' : 'Quick switcher', { trigger, className: 'palette' })
  const optionsId = 'palette-options'
  const input = h('input', { class: 'palette-input', role: 'combobox', 'aria-autocomplete': 'list',
    'aria-controls': optionsId, 'aria-expanded': 'true', 'aria-label': full ? 'Search Markdown content' : 'Search pages and commands',
    placeholder: full ? 'Search Markdown content…' : 'Jump to a page or type > for commands…', value: kind === 'commands' ? '> ' : '' })
  const body = h('div', { class: 'palette-results', role: 'listbox', id: optionsId, 'aria-label': 'Results' })
  const empty = h('p', { class: 'palette-empty muted', role: 'status' })
  const keys = h('div', { class: 'palette-footer' }, h('kbd', {}, '↑ ↓'), ' navigate ', h('kbd', {}, 'Enter'), ' open')
  const top = h('div', { class: 'palette-search' }, icon('search', 18), input)
  panel.body.append(top, body, empty, keys)
  let active = 0
  let results = []

  const run = index => {
    const command = results[index]
    if (!command) return
    panel.close()
    // Native folder picking must begin inside the key or pointer gesture.
    try { Promise.resolve(command.run()).catch(report) }
    catch (error) { report(error) }
  }

  const select = (next, scroll = false) => {
    active = next
    for (const [index, item] of [...body.children].entries()) item.setAttribute('aria-selected', String(index === active))
    const chosen = body.children[active]
    if (chosen) {
      input.setAttribute('aria-activedescendant', chosen.id)
      if (scroll) chosen.scrollIntoView({ block: 'nearest' })
    } else input.removeAttribute('aria-activedescendant')
  }

  const draw = () => {
    const text = input.value.trim()
    const commands = !full && text.startsWith('>')
    const query = commands ? text.slice(1).trim() : text
    const needle = fold(query)
    if (full) results = query ? searchResults(actions.docs(), query, actions.find) : []
    else if (commands) {
      results = actions.commands().map(item => ({ ...item, score: needle ? fuzzy(needle, item.name) : 1 }))
        .filter(item => item.score).sort((a, b) => b.score - a.score)
    } else {
      const entries = query ? actions.entries() : [...new Set([...actions.recent(), ...actions.entries().map(entry => entry.path)])].slice(0, 9)
        .map(path => actions.entry(path)).filter(Boolean)
      results = entries.map(entry => {
        const name = entry.title || actions.pretty(entry.path)
        const score = needle ? Math.max(fuzzy(needle, name), fuzzy(needle, entry.path) - 8) : 1
        return { name, detail: entry.path, entry, score, run: () => actions.open(entry.path) }
      }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 30)
    }
    const selected = results[Math.min(active, Math.max(0, results.length - 1))]
    body.replaceChildren(...results.map((item, index) => h('button', {
      type: 'button', role: 'option', tabindex: '-1', id: 'palette-result-' + index,
      onPointerMove: () => select(index), onClick: () => run(index),
    }, item.entry ? entryIcon(item.entry) : icon(item.icon || 'command'), h('span', { class: 'palette-summary' },
      h('strong', {}, item.name), item.snippet ? h('span', { class: 'palette-snippet' }, item.snippet) : '',
      item.detail ? h('small', {}, item.detail) : ''),
    item.shortcut && actions.hints() !== 'off' ? h('kbd', {}, shortcutHint(item.shortcut)) : '')))
    empty.hidden = Boolean(results.length)
    empty.textContent = full && !query ? 'Type a word or phrase to search the workspace.'
      : actions.busy() && !commands ? 'Indexing workspace…' : 'No matches.'
    select(selected ? results.indexOf(selected) : 0)
  }

  input.addEventListener('input', () => { active = 0; draw() })
  input.addEventListener('keydown', event => {
    if (event.isComposing) return
    if (event.key === 'Enter') { event.preventDefault(); run(active) }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (results.length) select((active + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length, true)
    }
  })
  let timer
  const stop = actions.subscribe(() => {
    clearTimeout(timer)
    timer = setTimeout(draw, 45)
  })
  panel.element.addEventListener('close', () => { stop(); clearTimeout(timer) }, { once: true })
  draw()
  panel.show(input)
  input.setSelectionRange(input.value.length, input.value.length)
}
