import { track } from '../analytics.js'
import { safeUrl } from './renderer.js'

const skip = new Set(['script', 'style', 'meta', 'iframe', 'object', 'svg', 'form', 'textarea', 'button', 'noscript'])

function parseHtml(html) {
  // Parse in a template so pasted URLs cannot trigger image or frame loads.
  const inert = html.replace(/<\/template(?=[\s/>])[^>]*>/gi, '')
  return new DOMParser().parseFromString('<template id="clipboard-fragment">' + inert + '</template>', 'text/html')
    .getElementById('clipboard-fragment').content
}

function codeFence(text) {
  const longest = Math.max(2, ...(text.match(/`+/g) || []).map(run => run.length))
  return '`'.repeat(longest + 1)
}

const linkLabel = text => text.replace(/[\[\]\\]/g, '\\$&')
const linkUrl = url => url.replace(/[()]/g, char => char === '(' ? '%28' : '%29')
const inlineText = text => text.replace(/[^\S\r\n]+/g, ' ').replace(/([\\`*_~\[\]<>])/g, '\\$1')
export const imageMarkdown = ({ alt, relativeUrl }) => `![${alt}](${relativeUrl})`

function stringify(node, depth = 0) {
  if (node.nodeType === Node.TEXT_NODE) return inlineText(node.textContent)
  const name = node.localName
  if (skip.has(name) || node.hasAttribute?.('data-chrome')) return ''
  const children = () => Array.from(node.childNodes, child => stringify(child, depth)).join('')
  if (name === 'pre') {
    const code = node.querySelector('code')
    const text = (code || node).textContent
    const language = /(?:^|\s)language-([\w+-]+)/.exec(code?.className || '')?.[1] || ''
    const delimiter = codeFence(text)
    return delimiter + language + '\n' + text.replace(/\n$/, '') + '\n' + delimiter + '\n\n'
  }
  if (name === 'code') {
    const text = node.textContent
    const delimiter = '`'.repeat(Math.max(0, ...(text.match(/`+/g) || []).map(run => run.length)) + 1)
    const padding = /^`|`$|^ .* $/.test(text) ? ' ' : ''
    return delimiter + padding + text + padding + delimiter
  }
  if (name === 'ul' || name === 'ol') {
    let number = Number(node.getAttribute('start')) || 1
    const items = [...node.children].filter(child => child.localName === 'li')
    return items.map(item => {
      const children = [...item.childNodes]
      const lists = children.filter(child => ['ul', 'ol'].includes(child.localName))
      const checkbox = item.querySelector(':scope > input[type=checkbox], :scope > p > input[type=checkbox]')
      const marker = name === 'ol' ? number++ + '. ' : '- '
      const task = checkbox ? checkbox.checked || checkbox.hasAttribute('checked') ? '[x] ' : '[ ] ' : ''
      const text = children.filter(child => !lists.includes(child)).map(child => stringify(child, depth + 1)).join('').trim()
      const padding = ' '.repeat(depth + marker.length)
      return ' '.repeat(depth) + marker + task + text.replace(/\n/g, '\n' + padding) + '\n' +
        lists.map(list => stringify(list, depth + marker.length)).join('')
    }).join('') + (depth === 0 ? '\n' : '')
  }
  if (name === 'table') {
    const rows = [...node.rows].map(row => [...row.cells].map(cell => stringify(cell, depth).trim().replace(/\n+/g, ' ').replace(/(?<!\\)\|/g, '\\|')))
    if (!rows.length) return ''
    const width = Math.max(...rows.map(row => row.length))
    const row = cells => '| ' + Array.from({ length: width }, (_, index) => cells[index] || '').join(' | ') + ' |'
    return [row(rows[0]), row(Array(width).fill('---')), ...rows.slice(1).map(row)].join('\n') + '\n\n'
  }
  if (name === 'img') {
    const alt = node.getAttribute('alt') || ''
    const url = safeUrl(node.getAttribute('src') || '')
    return url ? `![${linkLabel(alt)}](${linkUrl(url)})` : inlineText(alt)
  }
  if (name === 'input') return ''
  const body = children()
  if (!body.trim() && !['br', 'hr'].includes(name)) return body
  if (/^h[1-6]$/.test(name)) return '#'.repeat(Number(name[1])) + ' ' + body.trim() + '\n\n'
  if (name === 'a') {
    const url = safeUrl(node.getAttribute('href') || '')
    return url ? '[' + body.trim() + '](' + linkUrl(url) + ')' : body
  }
  const format = { strong: '**', b: '**', em: '*', i: '*', del: '~~', s: '~~', strike: '~~' }[name]
  if (format) return body.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, first, text, last) => first + format + text + format + last)
  if (name === 'blockquote') return body.trim().split('\n').map(line => '> ' + line).join('\n') + '\n\n'
  if (name === 'hr') return '---\n\n'
  if (name === 'br') return '\n'
  if (['p', 'div', 'section', 'article', 'li'].includes(name)) return body.trim() + '\n\n'
  return body
}

export function htmlToMarkdown(fragment) { return stringify(fragment).trim() }

function alreadyMarkdown(plain, html) {
  return /(?:vscode|cursor-editor|codex-editor|font-family\s*:\s*[^;"']*(?:monospace|Menlo|Consolas))/i.test(html)
    || /^(?:#{1,6} |[-*+] \[[ xX]\] |`{3,}|~{3,}|> \[!)/m.test(plain)
}

export function pastedMarkdown(data, selection = '', plainOnly = false) {
  const plain = data.getData('text/plain')
  const html = data.getData('text/html')
  if (plainOnly) return plain
  const url = safeUrl(plain.trim())
  if (selection && url && /^https?:\/\//i.test(url)) {
    track('folio_clipboard_used', { action: 'paste_url_wrap' })
    return `[${linkLabel(selection)}](${linkUrl(url)})`
  }
  if (!html || alreadyMarkdown(plain, html)) return plain
  const converted = htmlToMarkdown(parseHtml(html))
  if (converted) track('folio_clipboard_used', { action: 'paste_html_to_md' })
  return converted || plain
}

const semanticTags = new Set('h1 h2 h3 h4 h5 h6 p strong em del code pre a br ul ol li blockquote table thead tbody tr th td hr img input figure'.split(' '))

function cleanHtml(fragment) {
  const container = document.createElement('div')
  const visit = (node, parent) => {
    if (node.nodeType === Node.TEXT_NODE) { parent.append(node.textContent); return }
    const name = node.localName
    if (skip.has(name) || node.hasAttribute?.('data-chrome')) return
    let target = parent
    if (semanticTags.has(name) && (name !== 'a' || node.hasAttribute('href'))) {
      if (name === 'img') {
        const alt = node.getAttribute('alt') || ''
        const url = safeUrl(node.getAttribute('src') || '')
        if (!url) { parent.append(alt); return }
      }
      target = document.createElement(name)
      if (name === 'a' && safeUrl(node.getAttribute('href') || '')) target.setAttribute('href', node.getAttribute('href'))
      if (name === 'img') {
        // A copied workspace image should never carry a transient blob URL.
        target.setAttribute('alt', node.getAttribute('alt') || '')
      }
      if (name === 'ol' && /^\d+$/.test(node.getAttribute('start') || '')) target.setAttribute('start', node.getAttribute('start'))
      if (name === 'input' && node.type === 'checkbox') {
        target.setAttribute('type', 'checkbox')
        if (node.checked) target.setAttribute('checked', '')
      }
      parent.append(target)
    }
    for (const child of node.childNodes) visit(child, target)
  }
  visit(fragment, container)
  return container.innerHTML
}

function bodyRange(element) {
  const range = document.createRange()
  range.selectNodeContents(element)
  return range
}

function covered(selection, content) {
  return selection.compareBoundaryPoints(Range.START_TO_START, content) <= 0 &&
    selection.compareBoundaryPoints(Range.END_TO_END, content) >= 0
}

function selectedFragment(selection, element) {
  const bounds = bodyRange(element)
  const range = selection.cloneRange()
  if (range.compareBoundaryPoints(Range.START_TO_START, bounds) < 0) range.setStart(bounds.startContainer, bounds.startOffset)
  if (range.compareBoundaryPoints(Range.END_TO_END, bounds) > 0) range.setEnd(bounds.endContainer, bounds.endOffset)
  let fragment = range.cloneContents()
  let ancestor = range.commonAncestorContainer
  if (ancestor.nodeType !== Node.ELEMENT_NODE) ancestor = ancestor.parentElement
  while (ancestor && ancestor !== element && element.contains(ancestor)) {
    const wrapper = ancestor.cloneNode(false)
    wrapper.append(fragment)
    fragment = document.createDocumentFragment()
    fragment.append(wrapper)
    ancestor = ancestor.parentElement
  }
  return fragment
}

export function copySelection(event, canvas, documentState, fullSelection) {
  const selection = getSelection()
  if (!event.clipboardData || !selection?.rangeCount || selection.isCollapsed || event.target.closest?.('input,textarea')) return
  const range = selection.getRangeAt(0)
  if (!canvas.contains(range.startContainer) || !canvas.contains(range.endContainer)) return
  const targets = [...canvas.querySelectorAll('[data-block-content]')].filter(row => range.intersectsNode(row))
  if (!targets.length) return
  const all = fullSelection || covered(range, bodyRange(canvas))
  const html = document.createDocumentFragment()
  let markdown = ''
  let previous
  for (const target of targets) {
    const block = documentState.blocks[Number(target.dataset.blockContent)]
    if (!block) continue
    const rangeCoversBlock = all || covered(range, bodyRange(target))
    const selected = rangeCoversBlock ? bodyRange(target).cloneContents() : selectedFragment(range, target)
    let text
    if (rangeCoversBlock) text = block.raw
    else if (block.type === 'code' && range.startContainer.parentElement?.closest('pre code')
      && range.endContainer.parentElement?.closest('pre code')) text = selected.textContent
    else text = htmlToMarkdown(selected)
    if (previous) markdown += documentState.frontmatter.body.slice(previous.end, block.start) || '\n\n'
    markdown += text
    previous = block
    html.append(selected)
  }
  event.preventDefault()
  event.clipboardData.setData('text/plain', all ? documentState.frontmatter.body : markdown)
  event.clipboardData.setData('text/html', cleanHtml(html))
  track('folio_clipboard_used', { action: all ? 'copy_page' : 'copy_selection' })
  return true
}

export async function copyPage(canvas, rawBody) {
  const fragment = document.createDocumentFragment()
  for (const element of canvas.querySelectorAll('[data-block-content]')) fragment.append(bodyRange(element).cloneContents())
  if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
    await navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob([rawBody], { type: 'text/plain' }),
      'text/html': new Blob([cleanHtml(fragment)], { type: 'text/html' }),
    })])
  } else {
    const copy = event => {
      event.preventDefault()
      event.clipboardData?.setData('text/plain', rawBody)
      event.clipboardData?.setData('text/html', cleanHtml(fragment))
    }
    document.addEventListener('copy', copy, { once: true })
    try { if (!document.execCommand('copy')) throw new Error('Clipboard access is unavailable.') }
    finally { document.removeEventListener('copy', copy) }
  }
  track('folio_clipboard_used', { action: 'copy_page' })
}

export function copyCode(source) {
  track('folio_clipboard_used', { action: 'copy_code' })
  return navigator.clipboard.writeText(source)
}
