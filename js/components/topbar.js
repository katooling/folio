import { h, openMenu } from '../ui/dom.js'
import { icon, iconButton } from '../ui/icons.js'
import { join, prettyName } from '../storage/adapter.js'
import { tooltip } from '../state/shortcuts.js'

export function topbar(state, actions) {
  const { activePath, history, settings, workspace, tree } = state
  const title = path => actions.entry(path)?.title || (path ? prettyName(path) : workspace.name)
  const bread = h('nav', { class: 'breadcrumbs', 'aria-label': 'Breadcrumbs' })
  const names = ['']
  let path = ''
  if (activePath) for (const segment of activePath.split('/')) { path = join(path, segment); names.push(path) }
  for (const [index, item] of names.entries()) {
    if (index) bread.append(icon('right', 13))
    if (index === names.length - 1) bread.append(h('span', { 'aria-current': 'page', title: title(item) }, title(item)))
    else bread.append(h('button', { type: 'button', onClick: () => actions.navigate(item), title: title(item) }, title(item)))
  }
  const favorite = tree.favorites.includes(activePath)
  return [
    iconButton('panel', tooltip(settings.sidebarCollapsed ? 'Expand sidebar' : 'Toggle sidebar', 'sidebar', settings), actions.toggleSidebar,
      { class: 'sidebar-toggle', 'aria-expanded': String(!settings.sidebarCollapsed) }),
    iconButton('back', tooltip('Go back', 'back', settings), () => actions.history(-1), { disabled: history.index === 0 }),
    iconButton('forward', tooltip('Go forward', 'forward', settings), () => actions.history(1), { disabled: history.index >= history.stack.length - 1 }),
    bread,
    activePath ? iconButton('star', favorite ? 'Remove favorite' : 'Add favorite', () => actions.favorite(activePath),
      { class: favorite ? 'starred' : '', 'aria-pressed': String(favorite) }) : null,
    iconButton('more', actions.entry(activePath)?.kind === 'file' || actions.entry(activePath)?.bundle ? 'Page menu' : 'Folder menu',
      event => openMenu(event.currentTarget, actions.pageMenu(activePath))),
    actions.outline ? iconButton('list', 'Outline', actions.outline, {
      class: 'outline-toggle', title: tooltip('Outline', 'outline', settings),
      'aria-pressed': String(settings.outlineOpen), 'aria-controls': 'page-outline',
    }) : null,
  ].filter(Boolean)
}
