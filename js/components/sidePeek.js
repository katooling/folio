import { h, openMenu, resizeRail } from '../ui/dom.js'
import { iconButton } from '../ui/icons.js'

export function sidePeek(actions) {
  const toolbar = h('div', { class: 'peek-bar' })
  const scroll = h('div', { class: 'peek-scroll', tabindex: '0', 'aria-label': 'Preview page' })
  const rail = h('div', { class: 'resize-rail peek-rail', role: 'separator', tabindex: '0',
    'aria-orientation': 'vertical', 'aria-label': 'Resize Side Peek', 'aria-valuemin': '400', 'aria-valuemax': '900' })
  resizeRail(rail, { min: 400, max: 900, reverse: true,
    value: () => actions.state().settings.peekWidth || root.clientWidth,
    update: value => actions.settings({ peekWidth: value }), reset: () => actions.settings({ peekWidth: null }) })
  const root = h('aside', { class: 'peek', role: 'complementary', 'aria-label': 'Side Peek', hidden: true }, rail, toolbar, scroll)
  return {
    root, scroll,
    update(path, state, peers) {
      root.hidden = !path
      if (!path) return
      rail.setAttribute('aria-valuenow', String(state.settings.peekWidth || Math.round(root.clientWidth)))
      const index = peers.indexOf(path)
      const starred = state.tree.favorites.includes(path)
      toolbar.replaceChildren(
        iconButton('close', 'Close Side Peek', actions.close),
        iconButton('expand', 'Open as full page', () => actions.navigate(path)),
        iconButton('up', 'Previous page', () => actions.peek(peers[index - 1]), { disabled: index <= 0 }),
        iconButton('down', 'Next page', () => actions.peek(peers[index + 1]), { disabled: index < 0 || index >= peers.length - 1 }),
        h('span', { class: 'peek-bar-spacer' }),
        iconButton('star', starred ? 'Remove favorite' : 'Add favorite', () => actions.favorite(path),
          { class: starred ? 'starred' : '', 'aria-pressed': String(starred) }),
        iconButton('more', 'Preview page menu', event => openMenu(event.currentTarget, actions.pageMenu(path, true))),
      )
    },
  }
}
