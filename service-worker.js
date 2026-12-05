// Bump the shell version when changing a static asset or ES module.
const prefix = 'folio-' + new URL(self.registration.scope).pathname + '-'
const current = prefix + 'v2.7'
const scoped = path => new URL(path, self.registration.scope).href

const shell = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './assets/icons/icon.svg', './assets/icons/icon-192.png', './assets/icons/icon-512.png', './assets/icons/icon-maskable-512.png',
  './js/main.js', './js/pwa.js', './js/analytics.js',
  './js/state/store.js', './js/state/commands.js', './js/state/shortcuts.js',
  './js/storage/adapter.js', './js/storage/fsAdapter.js', './js/storage/memoryAdapter.js', './js/storage/viewConfig.js',
  './js/markdown/lines.js', './js/markdown/frontmatter.js', './js/markdown/blocks.js', './js/markdown/checkbox.js',
  './js/markdown/edits.js', './js/markdown/renderer.js', './js/markdown/highlight.js', './js/markdown/clipboard.js',
  './js/markdown/links.js',
  './js/ui/dom.js', './js/ui/icons.js',
  './js/components/welcome.js', './js/components/sidebar.js', './js/components/topbar.js', './js/components/pageView.js',
  './js/components/blockEditor.js', './js/components/propertyBar.js', './js/components/folderView.js',
  './js/components/sidePeek.js', './js/components/commandPalette.js', './js/components/modals.js',
  './js/components/outline.js',
].map(scoped)
const precached = new Set(shell)

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(current)
    await cache.addAll(shell.map(url => new Request(url, { cache: 'reload' })))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== current).map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return
  const canonical = new URL(url.href)
  canonical.search = ''
  canonical.hash = ''
  const navigation = event.request.mode === 'navigate' && [scoped('./'), scoped('./index.html')].includes(canonical.href)
  if (!navigation && !precached.has(canonical.href)) return
  event.respondWith((async () => {
    const cache = await caches.open(current)
    const key = navigation ? scoped('./index.html') : canonical.href
    const saved = await cache.match(key)
    if (saved) return saved
    try {
      const response = await fetch(event.request)
      if (response.ok) await cache.put(key, response.clone())
      return response
    } catch (error) {
      if (!navigation) throw error
      return (await cache.match(scoped('./'))) || Response.error()
    }
  })())
})
