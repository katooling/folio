export function linesOf(text) {
  const lines = []
  const endings = /\r\n|\n|\r/g
  let start = 0
  for (const match of text.matchAll(endings)) {
    lines.push({ text: text.slice(start, match.index), start, end: match.index, eol: match[0] })
    start = match.index + match[0].length
  }
  if (start < text.length) lines.push({ text: text.slice(start), start, end: text.length, eol: '' })
  return lines
}

export const lineEnding = text => text.match(/\r\n|\n|\r/)?.[0] || '\n'
export const normalizeLines = text => text.replace(/\r\n?|\n/g, '\n')
export const endingAfter = line => line.end + line.eol.length

// A textarea normalizes line endings. Keep line endings from its original
// source for retained lines and use the local convention for inserted lines.
export function restoreEndings(original, edited, fallback = '\n') {
  if (normalizeLines(original) === edited) return original
  if (!original.includes('\r') && fallback === '\n') return edited
  const before = linesOf(original)
  const after = linesOf(edited)
  let prefix = 0
  let suffix = 0
  while (prefix < Math.min(before.length, after.length) && before[prefix].text === after[prefix].text) prefix++
  while (suffix < Math.min(before.length, after.length) - prefix
    && before[before.length - 1 - suffix].text === after[after.length - 1 - suffix].text) suffix++
  const retained = new Map()
  for (let index = prefix; index < before.length - suffix; index++) {
    const line = before[index]
    retained.set(line.text, retained.has(line.text) ? null : line)
  }
  return after.map((line, index) => {
    if (!line.eol) return line.text
    const prior = index < prefix ? before[index] : index >= after.length - suffix
      ? before[before.length - after.length + index]
      : retained.get(line.text) || (index < before.length - suffix ? before[index] : null)
    return line.text + (prior?.eol || fallback)
  }).join('')
}
