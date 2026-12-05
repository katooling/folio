import { telemetryControl } from '../analytics.js'
import { attempt, h } from '../ui/dom.js'
import { icon, iconButton } from '../ui/icons.js'

export function welcome({ supported, recent, connecting, error, open, reconnect, forget, demo, install, telemetry, onTelemetry }) {
  const title = h('h1', {}, 'Folio')
  const logo = h('img', { src: './assets/icons/icon.svg', alt: '', width: '54', height: '54' })
  const latest = recent[0]
  return h('main', { class: 'welcome', 'aria-label': 'Folio' },
    h('section', { class: 'welcome-card' }, install(), logo, title,
      h('p', {}, 'A quiet workspace for the Markdown files on your disk.'),
      !supported ? h('p', { class: 'notice' }, 'Opening local folders requires Chromium over HTTPS or localhost.') : null,
      error ? h('p', { class: 'notice danger-text', role: 'alert' }, error) : null,
      connecting ? h('p', { class: 'notice', role: 'status' }, 'Checking for a saved workspace…') : h('div', { class: 'welcome-actions' },
        supported ? h('button', { type: 'button', class: 'button primary', onClick: open }, icon('folder', 16), 'Open Local Folder') : null,
        latest ? h('button', { type: 'button', class: 'button', onClick: () => reconnect(latest) }, `Reconnect “${latest.name}”`) : null,
        h('button', { type: 'button', class: 'button ' + (supported ? '' : 'primary'), onClick: demo },
          supported ? 'Try Interactive Demo' : 'Explore Interactive Demo')),
      !connecting && recent.length > 1 ? h('section', { class: 'recent-folders', 'aria-label': 'Recent folders' },
        h('h2', {}, 'Recent folders'),
        h('ul', {}, recent.slice(1).map(item => h('li', {},
          h('button', { type: 'button', onClick: () => reconnect(item) }, icon('folder', 15), item.name),
          iconButton('close', 'Forget ' + item.name, attempt(() => forget(item.id))))))) : null,
      h('div', { class: 'welcome-telemetry' }, telemetryControl({ enabled: telemetry, onChange: onTelemetry, compact: true }))))
}
