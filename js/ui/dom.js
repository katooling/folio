export function h(tag, attributes, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attributes || {})) {
    if (value == null || (value === false && key !== 'draggable')) continue
    if (key === 'class') node.className = value
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value)
    else if (key === 'dataset') Object.assign(node.dataset, value)
    else if (key === 'style') Object.assign(node.style, value)
    else if (key === 'value' || key === 'checked' || key === 'selected' || key === 'draggable') node[key] = value
    else node.setAttribute(key, value === true ? '' : value)
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue
    node.append(child instanceof Node ? child : String(child))
  }
  return node
}

export const clear = node => node.replaceChildren()
export const typing = target => target instanceof Element && Boolean(target.closest('input, textarea, select, [contenteditable]'))

export function announce(text) {
  const live = document.querySelector('#announcer')
  live.textContent = ''
  requestAnimationFrame(() => { live.textContent = text })
}

let toastTimer
export function showToast(text, { error = false, action } = {}) {
  const region = document.querySelector('#toast')
  region.replaceChildren(text)
  if (action) region.append(h('button', { type: 'button', class: 'toast-action', onClick: () => {
    clearTimeout(toastTimer)
    region.hidden = true
    attempt(action.run)()
  } }, action.label))
  region.hidden = false
  region.classList.toggle('error', error)
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { region.hidden = true }, action ? 8000 : 3400)
  announce(action ? text + '. ' + action.label + ' available.' : text)
}

export function report(error) { showToast(error?.message || String(error), { error: true }) }
export function attempt(action) { return (...args) => Promise.resolve().then(() => action(...args)).catch(report) }

export function trapFocus(container) {
  const listener = event => {
    if (event.key !== 'Tab') return
    const controls = [...container.querySelectorAll('button, input, select, textarea, a[href], [tabindex="0"]')]
      .filter(node => !node.disabled && node.tabIndex >= 0 && node.getClientRects().length)
    const boundary = event.shiftKey ? controls[0] : controls.at(-1)
    const opposite = event.shiftKey ? controls.at(-1) : controls[0]
    if (!boundary || document.activeElement === boundary || !container.contains(document.activeElement)) {
      event.preventDefault()
      opposite?.focus()
    }
  }
  container.addEventListener('keydown', listener)
  return () => container.removeEventListener('keydown', listener)
}

let floating

export function closeMenu(restore = true) {
  if (!floating) return false
  const { menu, anchor, cleanup } = floating
  floating = undefined
  cleanup()
  menu.remove()
  if (anchor?.hasAttribute('aria-expanded')) anchor.setAttribute('aria-expanded', 'false')
  if (restore && anchor?.isConnected) anchor.focus({ preventScroll: true })
  return true
}

export function openMenu(anchor, items, point) {
  closeMenu(false)
  const menu = h('div', { class: 'menu popup', role: 'menu', tabindex: '0', 'aria-label': 'Actions' })
  let index = 0
  const options = items.filter(Boolean)
  const buttons = options.filter(item => !item.separator).map((item, position) => h('button', {
    type: 'button', role: item.role || (item.checked == null ? 'menuitem' : 'menuitemradio'), tabindex: '-1',
    'aria-checked': item.checked == null ? null : String(item.checked),
    id: `menu-option-${position}`, class: item.danger ? 'danger-text' : '',
    disabled: item.disabled, onClick: () => { closeMenu(); attempt(item.run)() },
    onPointerMove: () => select(position),
  }, item.label, item.checked ? h('span', { class: 'menu-check', 'aria-hidden': 'true' }, '✓')
    : item.hint ? h('kbd', {}, item.hint) : null))
  const select = position => {
    index = position
    for (const [at, button] of buttons.entries()) button.classList.toggle('highlighted', at === index)
    if (buttons[index]) menu.setAttribute('aria-activedescendant', buttons[index].id)
  }
  let nextButton = 0
  menu.append(...options.map(item => item.separator ? h('hr', { class: 'menu-divider', role: 'separator' }) : buttons[nextButton++]))
  const layer = anchor?.closest('dialog[open]') || document.body
  layer.append(menu)
  if (anchor?.hasAttribute('aria-expanded')) anchor.setAttribute('aria-expanded', 'true')
  const rect = anchor?.getBoundingClientRect()
  const x = point?.x ?? rect?.left ?? 8
  const y = point?.y ?? rect?.bottom ?? 8
  menu.style.left = Math.max(8, Math.min(x, innerWidth - menu.offsetWidth - 8)) + 'px'
  menu.style.top = Math.max(8, y + menu.offsetHeight <= innerHeight - 8 ? y : Math.min(y, rect?.top ?? y) - menu.offsetHeight) + 'px'
  const outside = event => { if (!menu.contains(event.target)) closeMenu(false) }
  const dismiss = () => closeMenu(false)
  document.addEventListener('pointerdown', outside, true)
  window.addEventListener('resize', dismiss)
  floating = { menu, anchor, cleanup: () => {
    document.removeEventListener('pointerdown', outside, true)
    window.removeEventListener('resize', dismiss)
  } }
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(); return }
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); buttons[index]?.click(); return }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !buttons.length) return
    event.preventDefault()
    const step = event.key === 'ArrowUp' || event.key === 'End' ? -1 : 1
    let next = event.key === 'Home' ? -1 : event.key === 'End' ? buttons.length : index
    for (let tried = 0; tried < buttons.length; tried++) {
      next = (next + step + buttons.length) % buttons.length
      if (!buttons[next].disabled) { select(next); buttons[next].scrollIntoView({ block: 'nearest' }); break }
    }
  })
  select(Math.max(0, buttons.findIndex(button => !button.disabled)))
  menu.focus({ preventScroll: true })
  return menu
}

export function resizeRail(node, { value, update, min, max, reset, reverse = false }) {
  const set = next => update(Math.max(min, Math.min(max, next)))
  node.addEventListener('pointerdown', event => {
    if (event.button !== 0) return
    event.preventDefault()
    const initial = value()
    const x = event.clientX
    node.setPointerCapture(event.pointerId)
    const move = event => set(initial + (event.clientX - x) * (reverse ? -1 : 1))
    node.addEventListener('pointermove', move)
    node.addEventListener('lostpointercapture', () => node.removeEventListener('pointermove', move), { once: true })
  })
  node.addEventListener('dblclick', reset)
  node.addEventListener('keydown', event => {
    if (event.key === 'Home') set(min)
    else if (event.key === 'End') set(max)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      set(value() + (event.key === 'ArrowLeft' ? -10 : 10) * (reverse ? -1 : 1))
    } else return
    event.preventDefault()
  })
}
