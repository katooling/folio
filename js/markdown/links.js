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
  const contents = text.slice(close + 2, end)
  const raw = contents.trim()
  const target = /^(?:<([^>]+)>|(\S+?))(?:\s+["'][\s\S]*["'])?$/.exec(raw)
  if (!target) return
  const destination = target[1] || target[2]
  const hrefStart = close + 2 + contents.length - contents.trimStart().length + Number(Boolean(target[1]))
  return { end: end + 1, img, label: text.slice(start, close), destination, hrefStart,
    href: destination.replace(/\\([()])/g, '$1') }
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

export function createWikilinkResolver(entries, docs, route = path => path) {
  const paths = new Set()
  const byPath = new Map()
  const byStem = new Map()
  const byTitle = new Map()
  for (const { path, kind } of entries.values()) {
    if ((kind && kind !== 'file') || !isPage(path)) continue
    paths.add(route(path))
    byPath.set(folded(path), route(path))
  }
  for (const path of [...paths].sort(pathOrder)) {
    const key = folded(path)
    byPath.set(key, path)
    if (!isPage(path) && !byPath.has(folded(path + '.md'))) byPath.set(folded(path + '.md'), path)
    const name = folded(stem(basename(path)))
    byStem.set(name, byStem.has(name) ? null : path)
  }
  for (const { path: file, title } of docs.values()) {
    const path = file && route(file)
    if (!title || !paths.has(path)) continue
    const key = folded(title)
    const first = byTitle.get(key)
    if (!first || pathOrder(path, first) < 0) byTitle.set(key, path)
  }
  const matchPath = path => {
    path = path.replace(/\/$/, '')
    const markdown = path + '.md'
    return (paths.has(path) && path) || (paths.has(markdown) && markdown) || byPath.get(folded(path)) || byPath.get(folded(markdown))
  }
  return (target, fromPath) => {
    const query = target.trim()
    if (!query) return paths.has(route(fromPath)) ? route(fromPath) : undefined
    if (query.startsWith('./') || query.startsWith('../')) return matchPath(linkTarget(fromPath, query) || '')
    const folder = dirname(fromPath)
    return matchPath(query) || (!query.includes('/') && (matchPath(join(folder, query)) ||
      (route(fromPath) === folder && matchPath(join(dirname(folder), query))) ||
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
  if (block.type === 'code') return ''
  if (block.type !== 'list' && block.type !== 'blockquote') return block.raw
  // Mask nested fences without moving any source offsets.
  let fence
  return linesOf(block.raw).map(({ text, eol }) => {
    const line = text.replace(/^(?:[ \t]*>[ \t]?)+/, '').replace(/^\s*(?:[-*+]|\d+[.)])[ \t]+/, '')
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
    if (marker && !fence) { fence = marker[1]; return ' '.repeat(text.length) + eol }
    if (!fence) return text + eol
    if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null
    return ' '.repeat(text.length) + eol
  }).join('')
}

export function linkReferences(doc) {
  const refs = []
  for (const block of doc.blocks) {
    const text = block.type === 'image' ? '' : visibleSource(block)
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

export function extractLinks(doc, resolve, references = linkReferences(doc), pageRoute = path => isPage(path) ? path : undefined) {
  const links = new Map()
  for (const { wiki, href, snippet } of references) {
    const target = wiki ? resolve(wiki.target, doc.path) : linkTarget(doc.path, href)
    const targetPath = target && pageRoute(target)
    if (targetPath && targetPath !== pageRoute(doc.path) && !links.has(targetPath)) links.set(targetPath, { targetPath, snippet })
  }
  return [...links.values()]
}

// Change only path tokens, retaining YAML, code, line endings, aliases and link titles.
export function shiftRelativeLinks(doc, deeper) {
  const { raw, frontmatter, blocks } = doc
  const edits = []
  const shift = (destination, start, relativeOnly = false) => {
    if (!destination || /^(?:[a-z][a-z\d+.-]*:|[/?#])/i.test(destination)) return
    if (relativeOnly && !/^\.\.?\//.test(destination)) return
    const next = deeper ? '../' + destination.replace(/^\.\//, '')
      : destination.startsWith('../') ? destination.slice(3).replace(/^(?!\.\.\/)/, './') : destination
    if (next !== destination) edits.push({ start, end: start + destination.length, next })
  }
  for (const block of blocks) {
    const text = visibleSource(block)
    const start = frontmatter.offset + block.start
    for (let index = 0; index < text.length;) {
      const char = text[index]
      if (index === 0 || /[\r\n]/.test(text[index - 1])) {
        const definition = /^( {0,3}\[(?!\[)[^\]\r\n]+\]:[ \t]*)(?:<([^>\r\n]+)>|([^\s]+))/.exec(text.slice(index))
        if (definition) {
          shift(definition[2] || definition[3], start + index + definition[1].length + Number(Boolean(definition[2])))
          index += definition[0].length
          continue
        }
      }
      if (char === '\\') { index += 2; continue }
      if (char === '`') { index = codeSpan(text, index).end; continue }
      const wiki = char === '[' ? wikiSyntax(text, index) : undefined
      if (wiki) {
        const leading = /^\s*/.exec(text.slice(index + 2))[0].length
        shift(wiki.target, start + index + 2 + leading, true)
        index = wiki.end
        continue
      }
      const link = char === '[' || char === '!' ? linkSyntax(text, index) : undefined
      if (link) {
        shift(link.destination, start + link.hrefStart)
        // A linked image can have a second destination inside its label.
        const labelStart = index + (link.img ? 2 : 1)
        for (let cursor = link.label.indexOf('!['); cursor >= 0; cursor = link.label.indexOf('![', cursor + 2)) {
          const image = linkSyntax(text, labelStart + cursor)
          if (image?.end <= labelStart + link.label.length) shift(image.destination, start + image.hrefStart)
        }
        index = link.end
      } else index++
    }
  }
  let content = raw
  for (const { start, end, next } of edits.sort((a, b) => b.start - a.start)) content = content.slice(0, start) + next + content.slice(end)
  return content
}
