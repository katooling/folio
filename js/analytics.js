import { h } from './ui/dom.js'

const CONFIG = {
  projectToken: 'phc_z5emDekjS4HtajRjMNt79PH48qNb6y86FZ8FP4SBsqqz',
  apiHost: 'https://us.i.posthog.com',
  assetHost: 'https://us-assets.i.posthog.com',
  allowedHostnames: ['katooling.github.io'],
  eventVersion: 1,
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', ''])
const DENYLIST = [
  'text', 'content', 'markdown', 'body', 'title', 'name', 'file', 'filename',
  'folder', 'path', 'peek', 'query', 'search', 'value', 'property', 'properties',
  'message', 'error', 'url', 'href', '$initial_referrer', '$referrer',
]

const ALLOWED = {
  folio_session_started: ['mode', 'display_mode', 'theme', 'font', 'width', 'vim_nav'],
  folio_workspace_opened: ['mode', 'file_count_bucket', 'board_count_bucket'],
  folio_block_edited: ['block_type', 'method'],
  folio_checkbox_toggled: ['surface'],
  folio_view_used: ['view', 'action'],
  folio_side_peek_opened: ['source'],
  folio_search_used: ['kind'],
  folio_clipboard_used: ['action'],
  folio_pwa_installed: ['source'],
}

export const ANALYTICS_DETAILS = {
  summary: 'Optional, anonymous feature counts — off by default.',
  sent: [
    'Workspace mode (local / reconnect / demo) & rough file/board count bucket',
    'Block types edited, checkbox toggles, and Board / Table / List view actions',
    'Side Peek, Cmd+P / search, dual-format copy/paste, and PWA install events',
    'Appearance preferences (theme, font, width, browser vs. installed mode)',
  ],
  never: 'Never sends file names, folder names, document text, properties, search terms, or cookies. Only active on katooling.github.io.',
}

let enabled = false
let initialized = false
let loaded = false
let sessionTracked = false

function liveHost() {
  try {
    const host = String(location.hostname || '').toLowerCase()
    return Boolean(host && !LOCAL_HOSTS.has(host) && CONFIG.allowedHostnames.includes(host))
  } catch { return false }
}

function stripUrl(value) {
  if (typeof value !== 'string') return value
  try {
    const url = new URL(value, location.origin)
    return url.origin + url.pathname
  } catch { return undefined }
}

function sanitizeProperties(properties) {
  const clean = { ...properties }
  for (const key of ['$current_url', '$referrer', '$referring_domain', '$initial_current_url']) {
    if (key in clean) clean[key] = key === '$current_url' || key === '$initial_current_url' ? stripUrl(clean[key]) : undefined
  }
  return clean
}

function injectSdk() {
  if (loaded || globalThis.posthog?.__SV) { loaded = true; return }
  loaded = true
  const ph = globalThis.posthog || []
  globalThis.posthog = ph
  ph._i = ph._i || []
  ph.init = function initQueued(token, options, name) {
    const target = typeof name !== 'undefined' ? (ph[name] = []) : ph
    for (const method of ['capture', 'opt_in_capturing', 'opt_out_capturing', 'reset']) {
      target[method] = function queued() { target.push([method, ...arguments]) }
    }
    ph._i.push([token, options, name])
  }
  ph.__SV = 1
  const script = document.createElement('script')
  script.type = 'text/javascript'
  script.async = true
  script.crossOrigin = 'anonymous'
  script.src = CONFIG.assetHost.replace(/\/$/, '') + '/static/array.js'
  document.head.append(script)
}

function ensureInit() {
  if (initialized || !liveHost() || !CONFIG.projectToken) return
  initialized = true
  try {
    injectSdk()
    globalThis.posthog.init(CONFIG.projectToken, {
      api_host: CONFIG.apiHost,
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      capture_dead_clicks: false,
      disable_session_recording: true,
      disable_surveys: true,
      advanced_disable_flags: true,
      person_profiles: 'identified_only',
      persistence: 'memory',
      sanitize_properties: sanitizeProperties,
      property_denylist: DENYLIST,
    })
  } catch { initialized = false }
}

export function setTelemetry(next) {
  enabled = Boolean(next)
  if (!enabled) {
    if (initialized) {
      try { globalThis.posthog?.opt_out_capturing?.() } catch { /* ignore */ }
    }
    return
  }
  if (!liveHost()) return
  ensureInit()
  try { globalThis.posthog?.opt_in_capturing?.() } catch { /* ignore */ }
}

export function bucketCount(count) {
  const n = Number(count) || 0
  if (n <= 0) return '0'
  if (n <= 10) return '1-10'
  if (n <= 50) return '11-50'
  if (n <= 200) return '51-200'
  return '200+'
}

export function track(event, raw = {}) {
  if (!enabled || !Object.hasOwn(ALLOWED, event)) return
  const props = { app: 'folio', event_version: CONFIG.eventVersion }
  for (const key of ALLOWED[event]) {
    const value = raw[key]
    if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') props[key] = value
  }
  if (!liveHost()) return
  ensureInit()
  try { globalThis.posthog?.capture?.(event, props) } catch { /* ignore */ }
}

export function trackSessionOnce(mode, settings) {
  if (!enabled || sessionTracked) return
  sessionTracked = true
  track('folio_session_started', {
    mode,
    display_mode: matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'browser',
    theme: document.documentElement.dataset.theme || settings.theme,
    font: settings.font,
    width: settings.width,
    vim_nav: Boolean(settings.vimNav),
  })
}

export function telemetryControl({ enabled: checked, onChange, compact = false }) {
  const tipId = 'telemetry-tip-' + Math.random().toString(36).slice(2, 8)
  const toggle = h('input', {
    type: 'checkbox',
    class: 'switch-input',
    checked: Boolean(checked),
    onChange: event => onChange(event.target.checked),
  })
  const tooltip = h('div', { class: 'info-popover', id: tipId, role: 'tooltip' },
    h('strong', {}, 'What is collected (when enabled)'),
    h('ul', {}, ANALYTICS_DETAILS.sent.map(item => h('li', {}, item))),
    h('p', {}, ANALYTICS_DETAILS.never),
  )
  const help = h('span', { class: 'info-tip-wrap' },
    h('button', {
      type: 'button',
      class: 'info-tip-btn',
      'aria-label': 'What anonymous usage stats are collected?',
      'aria-describedby': tipId,
    }, '?'),
    tooltip,
  )
  return h('div', { class: 'telemetry-row' + (compact ? ' compact' : '') },
    h('label', { class: 'telemetry-label' },
      toggle,
      h('span', { class: 'switch-track', 'aria-hidden': 'true' }),
      h('span', { class: 'telemetry-text' }, 'Share anonymous usage stats'),
    ),
    help,
  )
}
