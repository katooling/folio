import { splitFrontmatter } from './frontmatter.js'
import { linesOf } from './lines.js'

export const taskPattern = /^([ \t]*(?:[-*+]|\d+[.)])[ \t]+\[)([ xX])(\])(?=\s|$)/

export function toggleCheckbox(raw, bodyLine, expected) {
  const { offset, body } = splitFrontmatter(raw)
  const line = linesOf(body)[bodyLine]
  if (!line || line.text !== expected) throw new Error('That checklist line changed on disk. Try again on the updated page.')
  const task = taskPattern.exec(line.text)
  if (!task) throw new Error('The selected line is no longer a checklist item.')
  const at = offset + line.start + task[1].length
  return raw.slice(0, at) + (task[2] === ' ' ? 'x' : ' ') + raw.slice(at + 1)
}
