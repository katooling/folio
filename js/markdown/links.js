import { basename, dirname, isPage, join, linkTarget, slug } from '../storage/adapter.js'
import { linesOf } from './lines.js'

export function linkSyntax(text, index) {
  const img = text[index] === '!'
  const start = index + (img ? 2 : 1)
  if (img && text[index + 1] !== '[') return
  let nested = 0
  let close = start
  for (; close < text.length && close - start < 1000; close++) {
    if (text[close] === '\\') close++
    else if (text[close] === '[') nested++
    else if (text[close] === ']') { if (!nested) break; nested-- }
  }
  if (text.slice(close, close + 2) !== '](') return
  let end = close + 2
  let parentheses = 0
  for (; end < text.length && end - close < 2500; end++) {
    if (text[end] === '\\') end++
    else if (text[end] === '(') parentheses++
    else if (text[end] === ')') { if (!parentheses) break; parentheses-- }
  }
  if (text[end] !== ')') return
  const raw = text.slice(close + 2, end).trim()
  const target = /^(?:<([^>]+)>|(\S+?))(?:\s+["'][\s\S]*["'])?$/.exec(raw)
  if (!target) return
  return { end: end + 1, img, label: text.slice(start, close), href: (target[1] || target[2]).replace(/\\([()])/g, '$1') }
}

export function wikiSyntax(text, index) {
  if (!text.startsWith('[[', index)) return
  const match = /^\[\[([^\]\[\r\n]{1,500})\]\]/.exec(text.slice(index, index + 504))
  if (!match) return
  const [destination, alias] = match[1].replaceAll('\\|', '|').split(/\|(.*)/s, 2).map(part => part.trim())
  const [target, heading] = destination.split(/#(.*)/s, 2).map(part => part.trim())
  if (!target && !heading) return
  return { end: index + match[0].length, target, heading, label: alias || (target ? destination : heading) }
}

export function codeSpan(text, index) {
  let endTicks = index + 1
  while (text[endTicks] === '`') endTicks++
  const ticks = text.slice(index, endTicks)
  let end = text.indexOf(ticks, endTicks)
  while (end >= 0 && (text[end - 1] === '`' || text[end + ticks.length] === '`')) end = text.indexOf(ticks, end + 1)
  if (end < 0) return { end: endTicks }
  let code = text.slice(endTicks, end).replace(/\r\n?|\n/g, ' ')
  if (code.startsWith(' ') && code.endsWith(' ') && code.trim()) code = code.slice(1, -1)
  return { code, end: end + ticks.length }
}

const folded = value => value.normalize('NFC').toLowerCase()
const stem = value => value.replace(/\.md$/i, '')
const pathOrder = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)

export function createWikilinkResolver(entries, docs) {
  const paths = new Set()
  const byPath = new Map()
  const byStem = new Map()
  const byTitle = new Map()
  for (const { path, kind } of entries.values()) {
    if ((kind && kind !== 'file') || !isPage(path)) continue
    paths.add(path)
  }
  for (const path of [...paths].sort(pathOrder)) {
    const key = folded(path)
    if (!byPath.has(key)) byPath.set(key, path)
    const name = folded(stem(basename(path)))
    byStem.set(name, byStem.has(name) ? null : path)
  }
  for (const { path, title } of docs.values()) {
    if (!title || !paths.has(path)) continue
    const key = folded(title)
    const first = byTitle.get(key)
    if (!first || pathOrder(path, first) < 0) byTitle.set(key, path)
  }
  const matchPath = path => {
    const markdown = path + '.md'
    return (paths.has(path) && path) || (paths.has(markdown) && markdown) || byPath.get(folded(path)) || byPath.get(folded(markdown))
  }
  return (target, fromPath) => {
    const query = target.trim()
    if (!query) return paths.has(fromPath) ? fromPath : undefined
    if (query.startsWith('./') || query.startsWith('../')) return matchPath(linkTarget(fromPath, query) || '')
    return matchPath(query) || (!query.includes('/') && (matchPath(join(dirname(fromPath), query)) ||
      byStem.get(folded(stem(query))) || byTitle.get(folded(query)))) || undefined
  }
}

export function resolveWikilink(target, fromPath, entries, docs) {
  return createWikilinkResolver(entries, docs)(target, fromPath)
}

export function headingAnchors(blocks) {
  const used = new Set()
  return blocks.flatMap((block, index) => {
    if (block.type !== 'heading') return []
    const { level, label } = block.meta
    const base = slug(label)
    let id = base
    for (let suffix = 2; used.has(id); suffix++) id = base + '-' + suffix
    used.add(id)
    return [{ id, index, label, level }]
  })
}

function visibleSource(block) {
  if (block.type === 'code' || block.type === 'image') return ''
  if (block.type !== 'list' && block.type !== 'blockquote') return block.raw
  // Do not count links inside fenced code nested in quotes or lists.
  let fence
  return linesOf(block.raw).map(({ text }) => {
    const line = text.replace(/^(?:[ \t]*>[ \t]?)+/, '').replace(/^\s*(?:[-*+]|\d+[.)])[ \t]+/, '')
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
    if (marker && !fence) { fence = marker[1]; return '' }
    if (!fence) return line
    if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null
    return ''
  }).join('\n')
}

export function linkReferences(doc) {
  const refs = []
  for (const block of doc.blocks) {
    const text = visibleSource(block)
    for (let index = 0; index < text.length;) {
      const char = text[index]
      if (char === '\\') { index += 2; continue }
      if (char === '`') { index = codeSpan(text, index).end; continue }
      const wiki = char === '[' ? wikiSyntax(text, index) : undefined
      const link = !wiki && (char === '[' || char === '!') ? linkSyntax(text, index) : undefined
      if (wiki || (link && !link.img)) {
        const lineStart = Math.max(text.lastIndexOf('\n', index - 1), text.lastIndexOf('\r', index - 1)) + 1
        const lineEnd = text.slice(index).search(/[\r\n]/)
        const line = text.slice(lineStart, lineEnd < 0 ? text.length : index + lineEnd).trim().replace(/\s+/g, ' ')
        refs.push({ wiki, href: link?.href, snippet: line.length > 110 ? line.slice(0, 109).trimEnd() + '…' : line })
      }
      index = (wiki || link)?.end || index + 1
    }
  }
  return refs
}

export function extractLinks(doc, resolve, references = linkReferences(doc)) {
  const links = new Map()
  for (const { wiki, href, snippet } of references) {
    const targetPath = wiki ? resolve(wiki.target, doc.path) : linkTarget(doc.path, href)
    if (targetPath && isPage(targetPath) && targetPath !== doc.path && !links.has(targetPath)) links.set(targetPath, { targetPath, snippet })
  }
  return [...links.values()]
}
