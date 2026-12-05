import { splitFrontmatter } from './frontmatter.js'
import { endingAfter, lineEnding, linesOf, restoreEndings } from './lines.js'
import { wikiSyntax } from './links.js'

export const marker = /^([ \t]*)([-*+]|\d+[.)])(?:[ \t]+(.*)|$)/
const heading = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|$)/
const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/
const rule = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/
const quote = /^ {0,3}>/
const image = /^ {0,3}!\[[^\]]*\]\(.+\)[ \t]*$/

export function tableCells(line) {
  const cells = []
  const source = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
  let cell = ''
  let ticks = 0
  for (let index = 0; index < source.length; index++) {
    const char = source[index]
    if (char === '\\' && source[index + 1]) cell += char + source[++index]
    else if (char === '`') {
      let end = index + 1
      while (source[end] === '`') end++
      const count = end - index
      if (!ticks) ticks = count
      else if (ticks === count) ticks = 0
      cell += source.slice(index, end)
      index = end - 1
    } else if (char === '[' && !ticks) {
      const wiki = wikiSyntax(source, index)
      if (wiki) { cell += source.slice(index, wiki.end); index = wiki.end - 1 }
      else cell += char
    } else if (char === '|' && !ticks) { cells.push(cell.trim()); cell = '' }
    else cell += char
  }
  cells.push(cell.trim())
  return cells
}

function tableAt(lines, index) {
  const top = lines[index]?.text
  const next = lines[index + 1]?.text
  if (!top?.includes('|') || !next?.includes('|')) return false
  const cells = tableCells(next)
  return cells.length === tableCells(top).length && cells.every(cell => /^:?-{3,}:?$/.test(cell))
}

function kindAt(lines, index) {
  const text = lines[index]?.text || ''
  if (!text.trim()) return 'empty'
  if (heading.test(text)) return 'heading'
  if (fence.test(text)) return 'code'
  if (rule.test(text)) return 'hr'
  if (quote.test(text)) return 'blockquote'
  if (marker.test(text)) return 'list'
  if (image.test(text)) return 'image'
  if (tableAt(lines, index)) return 'table'
  return 'paragraph'
}

export function parseBlocks(body) {
  const lines = linesOf(body)
  const blocks = []
  for (let index = 0; index < lines.length;) {
    const startLine = index
    const type = kindAt(lines, index++)
    if (type === 'empty') continue
    const meta = {}
    if (type === 'heading') {
      const [, marks, label = ''] = heading.exec(lines[startLine].text)
      meta.level = marks.length
      meta.label = label.replace(/[ \t]+#+[ \t]*$/, '')
    } else if (type === 'code') {
      const [, marks, info] = fence.exec(lines[startLine].text)
      meta.language = info.trim().split(/\s/, 1)[0]
      const close = new RegExp('^ {0,3}' + marks[0] + '{' + marks.length + ',}[ \\t]*$')
      while (index < lines.length && !close.test(lines[index].text)) index++
      meta.content = body.slice(endingAfter(lines[startLine]), lines[index]?.start ?? body.length)
      if (index < lines.length) index++
    } else if (type === 'list') {
      const indent = marker.exec(lines[startLine].text)[1].length
      while (index < lines.length) {
        const text = lines[index].text
        const nextKind = kindAt(lines, index)
        if (nextKind === 'list' || (text.trim() && /^[ \t]+/.test(text) && text.length - text.trimStart().length > indent)) index++
        else if (!text.trim() && (kindAt(lines, index + 1) === 'list' || /^\s{2,}\S/.test(lines[index + 1]?.text || ''))) index++
        else break
      }
    } else if (type === 'blockquote') {
      while (index < lines.length && quote.test(lines[index].text)) index++
    } else if (type === 'table') {
      index++
      while (index < lines.length && lines[index].text.trim() && lines[index].text.includes('|') && !rule.test(lines[index].text)) index++
    } else if (type === 'paragraph') {
      while (index < lines.length && kindAt(lines, index) === 'paragraph') index++
    }
    const start = lines[startLine].start
    const endLine = index - 1
    const end = lines[endLine].end
    blocks.push({ id: `b-${startLine}`, type, startLine, endLine, start, end, raw: body.slice(start, end), meta })
  }
  return blocks
}

export function absoluteRange(raw, block) {
  const { offset } = splitFrontmatter(raw)
  return { start: offset + block.start, end: offset + block.end }
}

export function replaceRange(raw, range, text, collapse = false) {
  if (raw.slice(range.start, range.end) === text) return raw
  let { start, end } = range
  if (!text && collapse) {
    const ends = /^(?:\r\n|\n|\r)(?:[ \t]*(?:\r\n|\n|\r))?/.exec(raw.slice(end))
    if (ends) end += ends[0].length
    else {
      const left = /(?:\r\n|\n|\r)(?:[ \t]*(?:\r\n|\n|\r))?$/.exec(raw.slice(splitFrontmatter(raw).offset, start))
      if (left) start -= left[0].length
    }
  }
  return raw.slice(0, start) + text + raw.slice(end)
}

export function patchBlock(raw, block, next) {
  const range = absoluteRange(raw, block)
  return replaceRange(raw, range, restoreEndings(block.raw, next, lineEnding(block.raw || raw)), !next)
}

export function reorderBlocks(raw, from, to) {
  if (from === to) return raw
  const { body, offset } = splitFrontmatter(raw)
  const all = parseBlocks(body)
  if (!all[from] || !all[to]) throw new Error('The blocks changed on disk. Reopen the page before moving them.')
  const start = Math.min(from, to)
  const end = Math.max(from, to)
  const positions = all.slice(start, end + 1)
  const contents = positions.map(block => block.raw)
  const [moved] = contents.splice(from - start, 1)
  contents.splice(to - start, 0, moved)
  const next = positions.map((block, index) => contents[index] +
    (positions[index + 1] ? body.slice(block.end, positions[index + 1].start) : '')).join('')
  return raw.slice(0, offset + positions[0].start) + next + raw.slice(offset + positions.at(-1).end)
}

export function insertBlock(raw, after, value) {
  const eol = lineEnding(raw)
  const parts = splitFrontmatter(raw)
  const blocks = parseBlocks(parts.body)
  if (!blocks.length) {
    const separator = parts.offset > 0 && !/(?:\r\n|\n|\r)$/.test(raw) ? eol : ''
    const start = raw.length + separator.length
    return { raw: raw + separator + value, range: { start, end: start + value.length } }
  }
  const pivot = blocks[after] || blocks.at(-1)
  const end = parts.offset + pivot.end
  const suffix = raw.slice(end)
  const atEnd = pivot === blocks.at(-1)
  const start = end + eol.length * 2
  return { raw: raw.slice(0, end) + eol + eol + value + (atEnd ? suffix : eol + eol + suffix.replace(/^(?:[ \t]*(?:\r\n|\n|\r)){1,2}/, '')),
    range: { start, end: start + value.length } }
}
