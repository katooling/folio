import { typing } from '../ui/dom.js'

const mac = /Mac|iPhone|iPad/i.test(navigator.userAgentData?.platform || navigator.platform)
const entry = (id, label, key, group, options = {}) => ({ id, label, key, group, ...options })

export const shortcuts = [
  entry('quick', 'Quick switcher', 'p', 'Navigation', { mod: true }),
  entry('palette', 'Command palette', 'p', 'Navigation', { mod: true, shift: true }),
  entry('search', 'Full-text search', 'f', 'Navigation', { mod: true, shift: true }),
  entry('focusCanvas', 'Focus main canvas', '2', 'Navigation', { mod: true }),
  entry('back', 'Go back', '[', 'Navigation', { mod: true }),
  entry('forward', 'Go forward', ']', 'Navigation', { mod: true }),
  entry('settings', 'Settings', ',', 'Navigation', { mod: true }),
  entry('outline', 'Toggle page outline', 'o', 'Navigation', { mod: true, shift: true }),
  entry('shortcuts', 'Keyboard shortcuts', '?', 'Navigation'),
  entry('stepDown', 'Step to next item (Vim)', 'j', 'Navigation'),
  entry('stepUp', 'Step to previous item (Vim)', 'k', 'Navigation'),
  entry('sidebar', 'Toggle sidebar', 'b', 'Sidebar', { mod: true, alternative: '\\' }),
  entry('focusSidebar', 'Focus sidebar', '1', 'Sidebar', { mod: true }),
  entry('rename', 'Rename selected entry', 'F2', 'Sidebar', { scope: 'tree' }),
  entry('treeUp', 'Previous sidebar entry', 'ArrowUp', 'Sidebar', { scope: 'tree' }),
  entry('treeDown', 'Next sidebar entry', 'ArrowDown', 'Sidebar', { scope: 'tree' }),
  entry('treeExpand', 'Expand folder or focus first child', 'ArrowRight', 'Sidebar', { scope: 'tree' }),
  entry('treeCollapse', 'Collapse folder or focus parent', 'ArrowLeft', 'Sidebar', { scope: 'tree' }),
  entry('treeOpen', 'Open focused entry', 'Enter', 'Sidebar', { scope: 'tree' }),
  entry('treePeek', 'Open focused page in Side Peek', ' ', 'Sidebar', { scope: 'tree' }),
  entry('treeDelete', 'Delete selected entry', 'Delete', 'Sidebar', { scope: 'tree', alternative: 'Backspace' }),
  entry('newPage', 'New page', 'n', 'Editing', { alt: true }),
  entry('raw', 'Toggle raw Markdown', 'm', 'Editing', { mod: true, shift: true }),
  entry('bold', 'Bold Markdown', 'b', 'Editing', { mod: true, scope: 'editor' }),
  entry('italic', 'Italic Markdown', 'i', 'Editing', { mod: true, scope: 'editor' }),
  entry('code', 'Inline code', 'e', 'Editing', { mod: true, scope: 'editor' }),
  entry('strike', 'Strikethrough', 's', 'Editing', { mod: true, shift: true, scope: 'editor' }),
  entry('link', 'Insert Markdown link', 'k', 'Editing', { mod: true, scope: 'editor' }),
  entry('commit', 'Save and exit block', 'Enter', 'Editing', { mod: true, scope: 'editor' }),
  entry('plainPaste', 'Paste as plain text', 'v', 'Editing', { mod: true, shift: true, scope: 'editor' }),
  entry('slash', 'Open block insertion menu', '/', 'Editing', { scope: 'editor' }),
  entry('blockUp', 'Move block up', 'ArrowUp', 'Editing', { alt: true, shift: true, scope: 'editor' }),
  entry('blockDown', 'Move block down', 'ArrowDown', 'Editing', { alt: true, shift: true, scope: 'editor' }),
  entry('selectPage', 'Select block, then press again for full page body', 'a', 'Editing', { mod: true, scope: 'canvas' }),
  entry('escape', 'Close the active layer or Side Peek', 'Escape', 'Navigation'),
  entry('boardPeek', 'Open a board card in Side Peek', 'Enter', 'Boards & Views', { scope: 'card' }),
  entry('boardPrevious', 'Focus the previous board card (Vim)', 'k', 'Boards & Views', { scope: 'card' }),
  entry('boardNext', 'Focus the next board card (Vim)', 'j', 'Boards & Views', { scope: 'card' }),
]

export function match(event, binding) {
  if (!binding || event.defaultPrevented || event.isComposing) return false
  const itemKey = event.key.length === 1 ? event.key.toLowerCase() : event.key
  const alternate = binding.alt && event.code === 'Key' + binding.key.toUpperCase() ? binding.key : itemKey
  return (alternate === binding.key || alternate === binding.alternative) &&
    Boolean(event.metaKey || event.ctrlKey) === Boolean(binding.mod) &&
    event.altKey === Boolean(binding.alt) && (binding.key === '?' || event.shiftKey === Boolean(binding.shift))
}

export const binding = id => shortcuts.find(item => item.id === id)
export const pressed = (event, id) => match(event, binding(id))

const symbols = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ' ': 'Space', Escape: 'Esc' }
export function shortcutHint(id) {
  const item = binding(id)
  if (!item) return ''
  const modifiers = [item.mod && (mac ? '⌘' : 'Ctrl'), item.alt && (mac ? '⌥' : 'Alt'), item.shift && (mac ? '⇧' : 'Shift')].filter(Boolean)
  const format = key => [...modifiers, symbols[key] || (key.length === 1 ? key.toUpperCase() : key)].join(mac ? '' : '+')
  return format(item.key) + (item.alternative && item.id === 'sidebar' ? ' / ' + format(item.alternative) : '')
}

export const tooltip = (label, id, settings) => settings?.shortcutHints === 'always' && shortcutHint(id) ? `${label} (${shortcutHint(id)})` : label

export function bindGlobal(actions) {
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing) return
    const inInput = typing(event.target)
    const dialogOpen = Boolean(document.querySelector('dialog[open]'))
    for (const binding of shortcuts) {
      if (binding.scope || !actions[binding.id] || !match(event, binding)) continue
      if (dialogOpen && binding.id !== 'escape') return
      if (inInput && !binding.mod && binding.id !== 'escape') return
      if (actions[binding.id](event) !== false) event.preventDefault()
      return
    }
  })
}
