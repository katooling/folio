import { splitFrontmatter } from './frontmatter.js'
import { linesOf } from './lines.js'
import { parseBlocks } from './blocks.js'

function matchingEdges(before, after) {
  let prefix = 0
  let suffix = 0
  const limit = Math.min(before.length, after.length)
  while (prefix < limit && before[prefix].text === after[prefix].text) prefix++
  while (suffix < limit - prefix && before[before.length - 1 - suffix].text === after[after.length - 1 - suffix].text) suffix++
  return { prefix, suffix }
}

function enclosingLines(lines, range) {
  const first = lines.findIndex(line => line.start === range.start)
  const last = lines.findIndex(line => line.end === range.end)
  return first >= 0 && last >= first ? [first, last] : null
}

// Map an editor's exact source range to fresh disk content. An unchanged slice
// must still have block boundaries; a new adjoining line in the same paragraph
// is a conflict even when the old text remains a substring.
export function rebaseRange(base, disk, range) {
  if (base === disk) return { range }
  const previous = splitFrontmatter(base)
  const fresh = splitFrontmatter(disk)
  const local = { start: range.start - previous.offset, end: range.end - previous.offset }
  const absolute = (start, end) => ({ start: start + fresh.offset, end: end + fresh.offset })
  if (previous.body === fresh.body) return { range: absolute(local.start, local.end) }
  const before = linesOf(previous.body)
  const after = linesOf(fresh.body)
  const at = enclosingLines(before, local)
  if (!at) return { conflict: true }
  const [first, last] = at
  const { prefix, suffix } = matchingEdges(before, after)
  const blocks = parseBlocks(fresh.body)
  const begins = new Set(blocks.map(block => block.start))
  const ends = new Set(blocks.map(block => block.end))
  const candidate = index => {
    const start = after[index]
    const end = after[index + last - first]
    if (!start || !end) return
    if (begins.has(start.start) && ends.has(end.end)) return absolute(start.start, end.end)
    const enclosing = blocks.find(block => block.start <= start.start && block.end >= end.end)
    if (enclosing) return { conflict: true, range: absolute(enclosing.start, enclosing.end) }
  }
  if (last < prefix) {
    const found = candidate(first)
    if (found) return found.conflict ? found : { range: found }
  }
  if (first >= before.length - suffix) {
    const found = candidate(first + after.length - before.length)
    if (found) return found.conflict ? found : { range: found }
  }
  const wanted = before.slice(first, last + 1)
  const matches = []
  for (let index = 0; index <= after.length - wanted.length; index++) {
    if (after[index].text !== wanted[0].text) continue
    if (wanted.every((line, offset) => after[index + offset].text === line.text)) matches.push(index)
    if (matches.length > 1) break
  }
  if (matches.length === 1) {
    const found = candidate(matches[0])
    if (found) return found.conflict ? found : { range: found }
  }
  if (first <= prefix && last >= before.length - suffix - 1) {
    const start = after[first]?.start ?? fresh.body.length
    const finish = after[after.length - (before.length - 1 - last) - 1]?.end ?? start
    if (finish >= start) return { conflict: true, range: absolute(start, finish) }
  }
  return { conflict: true }
}

export function findInsertion(base, disk, plan) {
  const { body } = splitFrontmatter(disk)
  const blocks = parseBlocks(body)
  if (!plan.after) return { index: blocks.length - 1 }
  const target = rebaseRange(base, disk, plan.after)
  if (target.conflict) return { conflict: true, ...target }
  const offset = splitFrontmatter(disk).offset
  return { index: blocks.findIndex(block => block.end + offset === target.range.end) }
}
