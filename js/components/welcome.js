import { telemetryControl } from '../analytics.js'
import { h } from '../ui/dom.js'
import { icon } from '../ui/icons.js'

export function welcome({ supported, remembered, connecting, error, open, reconnect, demo, install, telemetry, onTelemetry }) {
  const title = h('h1', {}, 'Folio')
  const logo = h('img', { src: './assets/icons/icon.svg', alt: '', width: '54', height: '54' })
  const names = remembered
    ? [h('button', { type: 'button', class: 'button primary', onClick: reconnect }, `Reconnect “${remembered.name}”`),
      h('button', { type: 'button', class: 'button', onClick: open }, 'Open Different Folder')]
    : [h('button', { type: 'button', class: 'button primary', onClick: open }, icon('folder', 16), 'Open Local Folder')]
  return h('main', { class: 'welcome', 'aria-label': 'Folio' },
    h('section', { class: 'welcome-card' }, install(), logo, title,
      h('p', {}, 'A quiet workspace for the Markdown files on your disk.'),
      !supported ? h('p', { class: 'notice' }, 'Opening local folders requires Chromium over HTTPS or localhost.') : null,
      error ? h('p', { class: 'notice danger-text', role: 'alert' }, error) : null,
      connecting ? h('p', { class: 'notice', role: 'status' }, 'Checking for a saved workspace…') : h('div', { class: 'welcome-actions' },
        supported ? names : null,
        h('button', { type: 'button', class: 'button ' + (supported ? '' : 'primary'), onClick: demo },
          supported ? 'Try Interactive Demo' : 'Explore Interactive Demo')),
      h('div', { class: 'welcome-telemetry' }, telemetryControl({ enabled: telemetry, onChange: onTelemetry, compact: true }))))
}
