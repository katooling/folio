import { endingAfter, lineEnding, linesOf } from './lines.js'

const keyPattern = /^(?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[\w.-]+)\s*:/
const empty = () => Object.create(null)

function scan(text, delimiter) {
  let quote = ''
  let depth = 0
  let scalarStart = true
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (quote) {
      if (quote === '"' && char === '\\') index++
      else if (quote === "'" && char === "'" && text[index + 1] === "'") index++
      else if (char === quote) quote = ''
      continue
    }
    if (char === '#' && (index === 0 || /\s/.test(text[index - 1]))) {
      if (delimiter === '#') return index
      // Flow collections with comments are deliberately left as opaque YAML.
      if (depth) return -1
    }
    if (depth === 0 && char === delimiter) return index
    if (/\s/.test(char)) continue
    if ((char === '"' || char === "'") && scalarStart) {
      quote = char
      scalarStart = false
    } else if (char === '[' || char === '{') {
      depth++
      scalarStart = true
    } else if (char === ']' || char === '}') {
      depth--
      scalarStart = false
    } else if (char === ',' || char === ':') scalarStart = true
    else scalarStart = false
  }
  return -1
}

function flowParts(text) {
  const parts = []
  let remaining = text.trim()
  while (remaining) {
    const comma = scan(remaining, ',')
    if (comma < 0) { parts.push(remaining); break }
    parts.push(remaining.slice(0, comma).trim())
    remaining = remaining.slice(comma + 1).trim()
  }
  return parts
}

export function scalar(text) {
  const value = text.trim()
  if (!value || /^(?:null|~)$/i.test(value)) return null
  if (value[0] === "'") return /^'(?:[^']|'')*'$/.test(value) ? value.slice(1, -1).replaceAll("''", "'") : value
  if (value[0] === '"') {
    try { return JSON.parse(value) } catch { return value }
  }
  if (/^(true|false)$/i.test(value)) return value.toLowerCase() === 'true'
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value))) return Number(value)
  if (value.startsWith('[') && value.endsWith(']')) return flowParts(value.slice(1, -1)).map(scalar)
  if (value.startsWith('{') && value.endsWith('}')) {
    const object = empty()
    for (const part of flowParts(value.slice(1, -1))) {
      const colon = scan(part, ':')
      if (colon < 1) return value
      object[String(scalar(part.slice(0, colon)))] = scalar(part.slice(colon + 1))
    }
    return object
  }
  return value
}

export function encodeYaml(value, flow = false) {
  if (Array.isArray(value)) return '[' + value.map(item => encodeYaml(item, true)).join(', ') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.entries(value).map(([key, item]) => encodeYaml(key, true) + ': ' + encodeYaml(item, true)).join(', ') + '}'
  }
  if (typeof value !== 'string') return String(value ?? 'null')
  const safe = value.length && value.trim() === value && scalar(value) === value
    && !/^[\[\]{},&*!|>'"%@#\u0060]|^[-:?](?:$|\s)|^(?:---|\.\.\.)(?:\s|$)|:(?:\s|$)|\s#|[\u0000-\u001f\u007f-\u009f]/u.test(value)
    && (!flow || !/[\[\]{},:]/.test(value))
  return safe ? value : JSON.stringify(value)
}

export function splitFrontmatter(raw) {
  const bom = raw.startsWith('\uFEFF') ? '\uFEFF' : ''
  const opening = /^---[ \t]*(?:\r\n|\n|\r)/.exec(raw.slice(bom.length))
  if (opening) {
    const start = bom.length + opening[0].length
    const closing = /^(?:---|\.\.\.)[ \t]*(?:\r\n|\n|\r|$)/m.exec(raw.slice(start))
    if (closing) {
      const yamlEnd = start + closing.index
      const offset = yamlEnd + closing[0].length
      return { bom, offset, start, yamlEnd, yaml: raw.slice(start, yamlEnd), body: raw.slice(offset), hasFrontmatter: true }
    }
  }
  return { bom, offset: bom.length, start: bom.length, yamlEnd: bom.length, yaml: '', body: raw.slice(bom.length), hasFrontmatter: false }
}

function keyLine(text) {
  const match = keyPattern.exec(text)
  if (!match) return
  const colon = match[0].length - 1
  const key = String(scalar(text.slice(0, colon)))
  const right = text.slice(colon + 1)
  const comment = scan(right, '#')
  const valueEnd = comment < 0 ? right.length : comment
  const leading = /^\s*/.exec(right.slice(0, valueEnd))[0]
  const tail = right.slice(leading.length, valueEnd)
  const value = tail.trimEnd()
  return { key, colon, value, leading, suffix: right.slice(leading.length + value.length) }
}

function significant(lines) {
  return lines.filter(line => line.text.trim() && !/^\s*#/.test(line.text))
}

function contentIndent(line) { return /^ */.exec(line.text)[0].length }

function valueOf(node, continuation, depth) {
  if (depth >= 16) return node.value
  if (node.value && !/^[|>][-+\d]*$/.test(node.value)) return scalar(node.value)
  const content = significant(continuation)
  if (!content.length) return node.value ? '' : null
  if (/^[|>]/.test(node.value)) return continuation.map(line => line.text.slice(contentIndent(content[0]))).join(node.value[0] === '>' ? ' ' : '\n')
  const indent = contentIndent(content[0])
  if (/^-(?:\s|$)/.test(content[0].text.trimStart())) {
    const items = []
    for (let index = 0; index < content.length;) {
      const text = content[index].text.slice(indent)
      const item = /^-[ \t]*(.*)$/.exec(text)
      if (!item) { index++; continue }
      const next = index + 1
      index = next
      while (index < content.length && contentIndent(content[index]) > indent) index++
      const nested = content.slice(next, index)
      const first = item[1]
      if (!first && nested.length) items.push(parseMapping(nested.map(line => line.text).join('\n'), depth + 1).values)
      else if (keyLine(first)) {
        const childIndent = nested.length ? Math.min(...nested.map(contentIndent)) : indent + 2
        const listItem = [first, ...nested.map(line => line.text.slice(childIndent))].join('\n')
        items.push(parseMapping(listItem, depth + 1).values)
      } else items.push(scalar(first.slice(0, scan(first, '#') < 0 ? undefined : scan(first, '#'))))
    }
    return items
  }
  return parseMapping(continuation.map(line => line.text).join('\n'), depth + 1).values
}

/** Read Folio's YAML subset without serializing any unowned content. */
export function parseMapping(source, depth = 0) {
  const lines = linesOf(source)
  const content = significant(lines)
  const indent = content.length ? contentIndent(content[0]) : 0
  const values = empty()
  const spans = new Map()
  const ambiguous = new Set()
  let unsupported = false
  for (let index = 0; index < lines.length;) {
    const line = lines[index]
    const node = contentIndent(line) === indent ? keyLine(line.text.slice(indent)) : null
    if (!node) {
      if (line.text.trim() && !line.text.trimStart().startsWith('#') && contentIndent(line) <= indent) unsupported = true
      index++
      continue
    }
    const from = index++
    let end = from
    if (!node.value || /^[|>][-+\d]*$/.test(node.value)) {
      while (index < lines.length) {
        const next = lines[index]
        const isComment = /^\s*#/.test(next.text)
        if (next.text.trim() && !isComment && contentIndent(next) <= indent && !/^ *-(?:\s|$)/.test(next.text)) break
        if (next.text.trim() && !isComment) end = index
        index++
      }
    }
    if (spans.has(node.key)) ambiguous.add(node.key)
    const continuation = lines.slice(from + 1, end + 1)
    const value = valueOf(node, continuation, depth)
    const opaque = (node.value && /^[&*!]/.test(node.value)) ||
      (node.value.startsWith('[') && !Array.isArray(value)) ||
      (node.value.startsWith('{') && (value === null || typeof value !== 'object'))
    values[node.key] = value
    spans.set(node.key, { ...node, line, indent, end: lines[end], continuation, opaque })
  }
  return { values, spans, ambiguous, indent, unsupported }
}

export const parseFrontmatter = raw => {
  const parts = splitFrontmatter(raw)
  return { ...parts, ...parseMapping(parts.yaml) }
}

function patchKey(source, key, value, fallback) {
  const { values, spans, ambiguous, unsupported, indent } = parseMapping(source)
  const span = spans.get(key)
  if (!span && value === undefined) return source
  if (span && JSON.stringify(values[key]) === JSON.stringify(value)) return source
  if (ambiguous.has(key)) throw new Error(`Multiple YAML entries use “${key}”. Edit the raw Markdown to resolve them.`)
  if (span?.opaque || (unsupported && !span)) throw new Error('This YAML needs a raw Markdown edit before Folio can update the property.')
  const eol = lineEnding(source || fallback)
  if (!span) {
    const prefix = source && !/[\r\n]$/.test(source) ? eol : ''
    const name = /^[\w.-]+$/.test(key) && scalar(key) === key ? key : JSON.stringify(key)
    return source + prefix + ' '.repeat(indent) + name + ': ' + encodeYaml(value) + (prefix ? '' : eol)
  }
  const { line, end, leading, suffix, continuation } = span
  const last = endingAfter(end)
  // Standalone comments aren't owned by a property, even when interleaved
  // with a block list. Keep them verbatim when replacing that list.
  const comments = continuation.filter(item => /^\s*#/.test(item.text)).map(item => source.slice(item.start, endingAfter(item))).join('')
  const prefix = source.slice(0, line.start)
  if (value === undefined) return prefix + comments + source.slice(last)
  const keyHead = line.text.slice(0, indent + span.colon + 1) + (leading || ' ')
  const commentTail = suffix.startsWith('#') ? ' ' + suffix : suffix
  return prefix + keyHead + encodeYaml(value) + commentTail + (end.eol || (comments ? eol : '')) + comments + source.slice(last)
}

export function patchMapping(source, patch, eol = '\n') {
  let next = source
  for (const [key, value] of Object.entries(patch)) {
    if (!key.trim() || /[\0\r\n]/.test(key)) throw new Error('Enter a single-line property name.')
    next = patchKey(next, key, value, eol)
  }
  return next
}

export function patchFrontmatter(raw, patch) {
  const parts = splitFrontmatter(raw)
  const eol = lineEnding(raw)
  const yaml = patchMapping(parts.yaml, patch, eol)
  if (yaml === parts.yaml) return raw
  if (parts.hasFrontmatter) return raw.slice(0, parts.start) + yaml + raw.slice(parts.yamlEnd)
  return parts.bom + '---' + eol + yaml + '---' + eol + eol + parts.body
}
