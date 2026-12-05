import { h, report } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { linkTarget, slug } from '../storage/adapter.js'
import { fieldName } from '../storage/viewConfig.js'
import { parseBlocks, marker, tableCells } from './blocks.js'
import { taskPattern } from './checkbox.js'
import { linesOf } from './lines.js'
import { copyCode } from './clipboard.js'
import { codeSpan, linkSyntax, wikiSyntax } from './links.js'

export function safeUrl(value) {
  const url = value.trim()
  if (!url || /[\u0000-\u0020\u007f\\]/.test(url) || url.startsWith('//')) return
  if (/^(?:https?:|mailto:|#)/i.test(url)) return url
  if (!/^[^/?#]*:/.test(url)) return url
}

function makeLink(href, label, context) {
  const url = safeUrl(href)
  if (!url) return h('span', {}, label)
  const external = /^(?:https?:|mailto:)/i.test(url)
  if (external) return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, label)
  const local = linkTarget(context.path || '', url)
  if (url.startsWith('#')) {
    return h('a', { href: url, onClick: context.navigateAnchor ? event => {
      event.preventDefault()
      context.navigateAnchor(url.slice(1))
    } : undefined }, label)
  }
  if (local && context.navigate) return h('a', { href: url, onClick: event => {
    event.preventDefault()
    context.navigate(local, event.metaKey || event.ctrlKey, url.includes('#') ? url.split('#').at(-1) : '')
  } }, label)
  return h('a', { href: url }, label)
}

function makeWikilink(link, context) {
  const path = context.resolveWiki?.(link.target, context.path)
  const anchor = link.heading ? slug(link.heading) : ''
  if (path) {
    const href = './?path=' + encodeURIComponent(path) + (anchor ? '#' + encodeURIComponent(anchor) : '')
    return h('a', { class: 'wikilink', href, onClick: context.navigate ? event => {
      event.preventDefault()
      context.navigate(path, event.metaKey || event.ctrlKey, anchor)
    } : undefined }, link.label)
  }
  if (!context.missingWiki || context.semantic) return h('span', {}, link.label)
  const open = event => {
    event.preventDefault()
    Promise.resolve(context.missingWiki(link, event.currentTarget)).catch(report)
  }
  return h('a', { class: 'wikilink wikilink-missing', role: 'button', tabindex: '0',
    title: 'Page not found: ' + link.target, onClick: open,
    onKeyDown: event => { if (event.key === 'Enter' || event.key === ' ') open(event) },
  }, link.label)
}

function makeImage(href, label, context) {
  const url = safeUrl(href)
  const local = url && linkTarget(context.path || '', url)
  if (!local || !context.image) return url && /^https?:/i.test(url)
    ? makeLink(url, label || 'Open image', context)
    : h('span', { class: 'image-placeholder' }, label || 'Image')
  const img = h('img', { alt: label, decoding: 'async', loading: 'lazy' })
  void context.image(local, img).catch(() => { img.classList.add('image-missing') })
  return img
}

const emphasis = [
  ['***', 'strong', 'em'], ['___', 'strong', 'em'], ['**', 'strong'], ['__', 'strong'],
  ['~~', 'del'], ['*', 'em'], ['_', 'em'],
]
const special = /[\\`!\[<*_~\r\nh]/g

function closingDelimiter(text, symbol, start) {
  let end = start
  while ((end = text.indexOf(symbol, end)) >= 0) {
    let escapes = 0
    for (let position = end - 1; text[position] === '\\'; position--) escapes++
    if (escapes % 2 === 0 && end > start && !/\s/.test(text[end - 1])) return end
    end += symbol.length
  }
  return -1
}

export function inline(text, context = {}, depth = 0, insideLink = false) {
  const fragment = document.createDocumentFragment()
  if (depth > 8) { fragment.append(text); return fragment }
  let plain = 0
  const push = (at, end, node) => {
    if (at > plain) fragment.append(text.slice(plain, at))
    fragment.append(node)
    plain = end
  }
  for (let index = 0; index < text.length;) {
    special.lastIndex = index
    const next = special.exec(text)
    if (!next) break
    index = next.index
    const char = text[index]
    const after = text[index + 1]
    if (char === '\\' && after && /[!-/:-@[-`{-~]/.test(after)) {
      push(index, index + 2, after)
      index += 2
      continue
    }
    if (char === '\n' || char === '\r') {
      const end = index + (char === '\r' && after === '\n' ? 2 : 1)
      const trailing = /(?: {2,}|\\)$/.exec(text.slice(plain, index))
      push(trailing ? index - trailing[0].length : index, end, trailing ? h('br') : '\n')
      index = end
      continue
    }
    if (char === '`') {
      const span = codeSpan(text, index)
      if (span.code !== undefined) push(index, span.end, h('code', {}, span.code))
      index = span.end
      continue
    }
    if (char === '[' && !insideLink) {
      const link = wikiSyntax(text, index)
      if (link) {
        push(index, link.end, makeWikilink(link, context))
        index = link.end
        continue
      }
    }
    if (char === '!' || char === '[') {
      const link = linkSyntax(text, index)
      if (link && (!insideLink || link.img)) {
        const node = link.img ? makeImage(link.href, link.label, context)
          : makeLink(link.href, inline(link.label, context, depth + 1, true), context)
        push(index, link.end, node)
        index = link.end
        continue
      }
    }
    if (!insideLink && (char === 'h' || char === '<')) {
      const match = char === '<' ? /^<((?:https?:\/\/|mailto:)[^<>\s]+)>/.exec(text.slice(index))
        : (index === 0 || /[\s(]/.test(text[index - 1])) && /^https?:\/\/[^\s<>]+/.exec(text.slice(index))
      if (match) {
        const url = match[1] || match[0].replace(/[.,!?;:]+$/, '').replace(/\)+$/, '')
        const end = index + (char === '<' ? match[0].length : url.length)
        push(index, end, makeLink(url, url, context))
        index = end
        continue
      }
    }
    if (char === '*' || char === '_' || char === '~') {
      let found = false
      for (const [symbol, name, inner] of emphasis) {
        if (!text.startsWith(symbol, index) || /\s/.test(text[index + symbol.length] || ' ')) continue
        if (char === '_' && /[\p{L}\p{N}]/u.test(text[index - 1] || '')) continue
        const end = closingDelimiter(text, symbol, index + symbol.length)
        if (end < 0) continue
        const formatted = inline(text.slice(index + symbol.length, end), context, depth + 1, insideLink)
        const all = end + symbol.length
        push(index, all, h(name, {}, inner ? h(inner, {}, formatted) : formatted))
        index = all
        found = true
        break
      }
      if (found) continue
    }
    index++
  }
  fragment.append(text.slice(plain))
  return fragment
}

function renderList(block, context) {
  const fragment = document.createDocumentFragment()
  const stack = []
  linesOf(block.raw).forEach((line, index) => {
    const item = marker.exec(line.text)
    if (!item) {
      if (line.text.trim() && stack.at(-1)?.item) stack.at(-1).item.append(h('p', {}, inline(line.text.trim(), context)))
      return
    }
    const indentation = item[1].replaceAll('\t', '    ').length
    const ordered = /^\d/.test(item[2])
    while (stack.length && stack.at(-1).indent > indentation) stack.pop()
    if (stack.at(-1)?.indent === indentation && stack.at(-1).ordered !== ordered) stack.pop()
    if (stack.at(-1)?.indent !== indentation) {
      const start = ordered ? Number.parseInt(item[2], 10) : 1
      const list = h(ordered ? 'ol' : 'ul', { start: ordered && start !== 1 ? String(start) : undefined })
      const parent = stack.at(-1)?.item || fragment
      parent.append(list)
      stack.push({ indent: indentation, ordered, list })
    }
    const level = stack.at(-1)
    const task = taskPattern.exec(line.text)
    const label = task ? line.text.slice(task[0].length).trimStart() : item[3] || ''
    const entry = h('li', { class: task ? 'task' : '' })
    if (task) {
      const checked = task[2] !== ' '
      const box = h('input', {
        type: 'checkbox', checked, 'aria-label': label || 'Task checkbox', 'data-line': String(block.startLine + index),
        disabled: !context.toggle, onChange: event => {
          const current = event.currentTarget
          Promise.resolve(context.toggle(block.startLine + index, line.text)).catch(error => {
            current.checked = checked
            report(error)
          })
        },
      })
      if (checked) box.setAttribute('checked', '')
      entry.append(box)
    }
    entry.append(inline(label, context))
    level.list.append(entry)
    level.item = entry
  })
  return fragment
}

function renderTable(block, context) {
  const rows = linesOf(block.raw).map(line => tableCells(line.text))
  const alignment = rows[1].map(cell => cell.endsWith(':') ? cell.startsWith(':') ? 'center' : 'right' : 'left')
  const row = (cells, header) => h('tr', {}, rows[0].map((_, index) => h(header ? 'th' : 'td', {
    class: 'align-' + alignment[index], scope: header ? 'col' : undefined,
  }, inline(cells[index] || '', context))))
  return h('div', { class: 'md-table-scroll' }, h('table', { class: 'md-table' },
    h('thead', {}, row(rows[0], true)), h('tbody', {}, rows.slice(2).map(cells => row(cells, false)))))
}

function renderQuote(block, context) {
  const lines = linesOf(block.raw).map(line => line.text.replace(/^ {0,3}>[ \t]?/, ''))
  const callout = /^\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\](?:[ \t]+(.*))?$/i.exec(lines[0])
  const children = parseBlocks((callout ? lines.slice(1) : lines).join('\n'))
  const nested = { ...context, toggle: undefined, controls: false, headingId: undefined }
  if (!callout) return h('blockquote', {}, children.map(child => renderBlock(child, nested)))
  const tag = callout[1].toLowerCase()
  return h('blockquote', { class: 'callout callout-' + tag },
    h('div', { class: 'callout-title' }, icon(/warning|caution/.test(tag) ? 'alert' : 'note', 16), callout[2] || fieldName(tag)),
    children.map(child => renderBlock(child, nested)))
}

export function renderBlock(block, context = {}) {
  if (block.type === 'heading') return h('h' + block.meta.level, {
    id: context.headingId?.(block) ?? (!context.semantic ? slug(block.meta.label) : undefined),
  }, inline(block.meta.label, context))
  if (block.type === 'list') return renderList(block, context)
  if (block.type === 'blockquote') return renderQuote(block, context)
  if (block.type === 'table') return renderTable(block, context)
  if (block.type === 'hr') return h('hr')
  if (block.type === 'code') {
    const code = h('pre', {}, h('code', {
      class: /^[-\w]+$/.test(block.meta.language) ? 'language-' + block.meta.language : undefined,
    }, context.semantic ? block.meta.content : context.highlight?.(block.meta.content, block.meta.language) || block.meta.content))
    if (context.controls === false || context.semantic) return code
    const button = h('button', { class: 'code-copy', type: 'button', 'data-chrome': '', onClick: async () => {
      try { await copyCode(block.meta.content); button.textContent = 'Copied'; setTimeout(() => { button.textContent = 'Copy' }, 1000) }
      catch (error) { report(error) }
    } }, 'Copy')
    return h('div', { class: 'code-block' }, h('div', { class: 'code-chrome', 'data-chrome': '' },
      h('span', {}, block.meta.language || 'Plain text'), button), code)
  }
  return h(block.type === 'image' ? 'figure' : 'p', {}, inline(block.raw, context))
}
