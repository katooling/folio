import { track } from './analytics.js'
import { h } from './ui/dom.js'
import { icon } from './ui/icons.js'

let installPrompt
let installed = matchMedia('(display-mode: standalone)').matches
let installSource = 'browser_prompt'

function refreshButtons() {
  for (const button of document.querySelectorAll('[data-install]')) button.hidden = installed || !installPrompt
}

export function setupPwa() {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    installPrompt = event
    refreshButtons()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    installPrompt = undefined
    refreshButtons()
    track('folio_pwa_installed', { source: installSource })
    installSource = 'browser_prompt'
  })
  if (isSecureContext && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('./service-worker.js', { scope: './' }).catch(() => {
      document.documentElement.dataset.offline = 'unavailable'
    })
  }
}

export function installButton() {
  return h('button', { class: 'button subtle install', type: 'button', 'data-install': '',
    hidden: installed || !installPrompt, title: 'Install Folio', onClick: async () => {
      const prompt = installPrompt
      if (!prompt) return
      installSource = 'install_button'
      installPrompt = undefined
      refreshButtons()
      try {
        await prompt.prompt()
        const choice = await prompt.userChoice
        if (choice?.outcome !== 'accepted') installSource = 'browser_prompt'
      } catch { installSource = 'browser_prompt' }
    },
  }, icon('download', 14), 'Install')
}
