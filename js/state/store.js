export const defaults = {
  theme: 'system', font: 'sans', width: 'standard', shortcutHints: 'always',
  vimNav: false, telemetry: false, outlineOpen: false, sidebarWidth: 280, sidebarCollapsed: false, peekWidth: null,
}

export function load(key, fallback) {
  try {
    const value = localStorage.getItem('folio:' + key)
    return value ? JSON.parse(value) : fallback
  } catch { return fallback }
}

export function persist(key, value) {
  try { localStorage.setItem('folio:' + key, JSON.stringify(value)) }
  catch { /* Private browsing may disable local storage. */ }
}

function preferences() {
  const stored = load('settings', {})
  return {
    theme: ['light', 'dark', 'system'].includes(stored?.theme) ? stored.theme : defaults.theme,
    font: ['sans', 'serif', 'mono'].includes(stored?.font) ? stored.font : defaults.font,
    width: stored?.width === 'wide' ? 'wide' : 'standard',
    shortcutHints: ['always', 'palette', 'off'].includes(stored?.shortcutHints) ? stored.shortcutHints : 'always',
    vimNav: stored?.vimNav === true,
    telemetry: stored?.telemetry === true,
    outlineOpen: stored?.outlineOpen === true,
    sidebarWidth: Math.min(480, Math.max(220, Number(stored?.sidebarWidth) || defaults.sidebarWidth)),
    sidebarCollapsed: stored?.sidebarCollapsed === true,
    peekWidth: Number(stored?.peekWidth) || null,
  }
}

export function createStore() {
  let state = {
    workspace: null,
    tree: { entries: [], expandedFolders: new Set(), favorites: [] },
    metadata: new Map(),
    activePath: '',
    peekPath: '',
    history: { stack: [], index: 0 },
    openDocuments: new Map(),
    recent: [],
    settings: preferences(),
    indexBusy: false,
    linkVersion: 0,
    wikiVersion: 0,
    locationIntent: null,
  }
  const listeners = new Set()
  return {
    getState: () => state,
    setState(patch) {
      const next = typeof patch === 'function' ? patch(state) : patch
      if (Object.entries(next).every(([key, value]) => state[key] === value)) return
      const previous = state
      state = { ...state, ...next }
      for (const listener of [...listeners]) listener(state, previous)
    },
    subscribe(selector, listener) {
      const wrapped = listener ? (state, previous) => {
        const value = selector(state)
        const prior = selector(previous)
        if (!Object.is(value, prior)) listener(value, prior)
      } : selector
      listeners.add(wrapped)
      return () => listeners.delete(wrapped)
    },
  }
}

export function settingsAction(store, patch) {
  const settings = { ...store.getState().settings, ...patch }
  persist('settings', settings)
  store.setState({ settings })
}
