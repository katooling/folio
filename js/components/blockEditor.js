import { absoluteRange } from '../markdown/blocks.js'
import { track } from '../analytics.js'
import { copyPage, copySelection, imageMarkdown, pastedMarkdown } from '../markdown/clipboard.js'
import { clipboardImages } from '../storage/adapter.js'
import { findInsertion, rebaseRange } from '../markdown/edits.js'
import { highlight } from '../markdown/highlight.js'
import { lineEnding, normalizeLines, restoreEndings } from '../markdown/lines.js'
import { renderBlock } from '../markdown/renderer.js'
import { headingAnchors } from '../markdown/links.js'
import { h, report, showToast } from '../ui/dom.js'
import { iconButton } from '../ui/icons.js'
import { pressed } from '../state/shortcuts.js'

const emptyPrompt = 'Start writing, or type / for blocks…'
const templates = [
  ['Heading 1', 'h1 title', '# '], ['Heading 2', 'h2 heading', '## '], ['Heading 3', 'h3 heading', '### '],
  ['Bullet list', 'bullet ul', '- '], ['Numbered list', 'number ol', '1. '], ['To-do list', 'todo checklist', '- [ ] '],
  ['Quote', 'quote blockquote', '> '], ['Callout', 'call tip note', '> [!NOTE]\n> '],
  ['Code block', 'code fence', '```\n\n```', 4],
  ['Table', 'tab grid', '| Column | Column |\n| --- | --- |\n|     |     |'],
  ['Divider', 'divider rule hr', '---'],
]
let editorSequence = 0

function nativeInsert(input, value, start = input.selectionStart, end = input.selectionEnd, cursor = start + value.length, selectionEnd = cursor) {
  input.focus({ preventScroll: true })
  input.setSelectionRange(start, end)
  if (!document.execCommand(value ? 'insertText' : 'delete', false, value)) {
    input.setRangeText(value, start, end)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  input.setSelectionRange(cursor, selectionEnd)
}

function editSelection(input, id) {
  const start = input.selectionStart
  const end = input.selectionEnd
  const value = input.value
  const selection = value.slice(start, end)
  if (id === 'link') {
    nativeInsert(input, '[' + selection + '](url)', start, end, end + 3, end + 6)
    return
  }
  const token = { bold: '**', italic: '*', code: '`', strike: '~~' }[id]
  if (selection.startsWith(token) && selection.endsWith(token) && selection.length >= token.length * 2) {
    const result = selection.slice(token.length, -token.length)
    nativeInsert(input, result, start, end, start, start + result.length)
  } else if (start >= token.length && value.slice(start - token.length, start) === token && value.slice(end, end + token.length) === token) {
    nativeInsert(input, selection, start - token.length, end + token.length, start - token.length, end - token.length)
  } else nativeInsert(input, token + selection + token, start, end, start + token.length, end + token.length)
}

function indent(input, out) {
  const start = input.selectionStart
  const end = input.selectionEnd
  const value = input.value
  const from = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1
  const last = end > start && value[end - 1] === '\n' ? end - 1 : end
  const boundary = value.indexOf('\n', last)
  const to = boundary < 0 ? value.length : boundary
  const lines = value.slice(from, to).split('\n')
  let lineStart = from
  let newStart = start
  let newEnd = end
  const result = lines.map(line => {
    const removed = out ? /^ {1,2}|^\t/.exec(line)?.[0].length || 0 : 0
    const delta = position => out ? -Math.min(removed, Math.max(0, position - lineStart)) : 2
    if (lineStart <= start) newStart += delta(start)
    if (lineStart < end || start === end) newEnd += delta(end)
    lineStart += line.length + 1
    return out ? line.slice(removed) : '  ' + line
  }).join('\n')
  if (value.slice(from, to) !== result) nativeInsert(input, result, from, to, newStart, newEnd)
}

function continueLine(input, kind) {
  const at = input.selectionStart
  if (at !== input.selectionEnd) return false
  const value = input.value
  const start = at === 0 ? 0 : value.lastIndexOf('\n', at - 1) + 1
  const line = value.slice(start, value.indexOf('\n', at) < 0 ? undefined : value.indexOf('\n', at))
  const item = (kind === 'list' ? /^(\s*)([-*+]\s+(?:\[[ xX]\]\s*)?|\d+[.)]\s+)(.*)$/
    : kind === 'blockquote' ? /^(\s*)(>\s*)(.*)$/ : null)?.exec(line)
  if (!item || at < start + item[1].length + item[2].length) return false
  if (!item[3].trim()) {
    nativeInsert(input, item[1], start, start + line.length)
    return true
  }
  const mark = item[2].replace(/^\d+/, number => Number(number) + 1).replace(/\[[xX]\]/g, '[ ]')
  nativeInsert(input, '\n' + item[1] + mark)
  return true
}

function clickedOffset(event, element, raw) {
  if (event.detail === 0) return raw.length
  const position = document.caretPositionFromPoint?.(event.clientX, event.clientY)
  const legacy = position ? null : document.caretRangeFromPoint?.(event.clientX, event.clientY)
  const node = position?.offsetNode || legacy?.startContainer
  const offset = position?.offset ?? legacy?.startOffset
  if (!node || !element.contains(node)) return raw.length
  try {
    const range = document.createRange()
    range.setStart(element, 0)
    range.setEnd(node, offset)
    const displayed = range.toString()
    const needle = node.nodeType === Node.TEXT_NODE ? node.textContent : ''
    const exact = needle && raw.indexOf(needle)
    if (typeof exact === 'number' && exact >= 0) return exact + offset
    return Math.min(raw.length, displayed.length)
  } catch { return raw.length }
}

function visualLine(input, at) {
  const style = getComputedStyle(input)
  const mirror = h('div', { class: 'caret-measure' })
  for (const key of ['font', 'lineHeight', 'letterSpacing', 'padding', 'border', 'whiteSpace', 'overflowWrap', 'tabSize']) mirror.style[key] = style[key]
  mirror.style.width = input.offsetWidth + 'px'
  const point = h('span', {}, '\u200b')
  const end = h('span', {}, '\u200b')
  mirror.append(input.value.slice(0, at), point, input.value.slice(at), end)
  input.parentElement.append(mirror)
  const result = { y: point.offsetTop, x: point.offsetLeft, first: point.offsetTop <= parseFloat(style.paddingTop) + 1,
    last: point.offsetTop === end.offsetTop, lineHeight: parseFloat(style.lineHeight) || 23 }
  mirror.remove()
  return result
}

export class BlockEditor {
  constructor(path, actions) {
    this.path = path
    this.actions = actions
    this.uid = 'editor-' + ++editorSequence
    this.element = h('div', { class: 'block-canvas', tabindex: '0', 'aria-label': 'Markdown page body' })
    this.blobs = new Map()
    this.rows = new WeakMap()
    this.trailing = h('button', { class: 'trailing-block', type: 'button', 'data-chrome': '',
      onClick: () => { void this.activateNew().catch(report) } })
    this.selectionListeners = new AbortController()
    const listenerOptions = { signal: this.selectionListeners.signal }
    document.addEventListener('selectionchange', () => { this.hasFullSelection() }, listenerOptions)
    document.addEventListener('pointerdown', () => { this.fullSelection = false }, listenerOptions)
    this.element.addEventListener('copy', event => {
      if (this.doc) copySelection(event, this.element, this.doc, this.hasFullSelection())
    })
    this.element.addEventListener('cut', event => {
      if (!this.hasFullSelection() || !copySelection(event, this.element, this.doc, true)) return
      void this.clearBody().catch(report)
    })
    this.element.addEventListener('keydown', event => {
      if (event.defaultPrevented || this.session || event.isComposing) return
      if (pressed(event, 'selectPage')) { event.preventDefault(); this.selectPage(); return }
      if (['Backspace', 'Delete'].includes(event.key) && !event.altKey && !event.ctrlKey && !event.metaKey
        && !event.shiftKey && this.hasFullSelection()) {
        event.preventDefault()
        void this.clearBody().catch(report)
      }
    })
    this.element.addEventListener('paste', event => {
      if (event.defaultPrevented || this.session || !event.clipboardData || !this.doc) return
      const value = pastedMarkdown(event.clipboardData)
      if (!value) return
      event.preventDefault()
      void this.activateNew().then(() => {
        if (this.session) nativeInsert(this.session.input, value)
      }).catch(report)
    })
  }

  get dirty() {
    return Boolean(this.session && (this.session.conflict || this.session.input.value !== this.session.saved))
  }

  hasFullSelection() {
    if (!this.fullSelection) return false
    const selection = getSelection()
    const range = selection?.rangeCount && selection.getRangeAt(0)
    if (this.session || !range || range.collapsed || !this.element.contains(range.startContainer)
      || !this.element.contains(range.endContainer) || this.selectedRange !== range
      || range.startContainer !== this.selectedStart || range.endContainer !== this.selectedEnd
      || range.startOffset !== 0 || range.endOffset !== this.selectedEnd.childNodes.length) this.fullSelection = false
    return this.fullSelection
  }

  selectPage() {
    const rows = [...this.element.querySelectorAll('[data-block-content]')]
    if (!rows.length) return
    this.element.focus({ preventScroll: true })
    const range = document.createRange()
    range.setStart(rows[0], 0)
    range.setEnd(rows.at(-1), rows.at(-1).childNodes.length)
    const selection = getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    this.selectedRange = selection.getRangeAt(0)
    this.selectedStart = rows[0]
    this.selectedEnd = rows.at(-1)
    this.fullSelection = true
  }

  async clearBody() {
    const doc = this.doc
    if (!doc?.frontmatter?.body) return
    this.fullSelection = false
    getSelection()?.removeAllRanges()
    // Preserve the original delimiter, YAML, line endings, and any UTF-8 BOM.
    const prefix = doc.raw.slice(0, doc.frontmatter.offset)
    const save = (base, content) => this.actions.dispatch({ type: 'saveRawFile', path: this.path, base, content })
    const result = await save(doc.raw, prefix)
    if (result.conflict) throw new Error('The page changed on disk. Select the current body to clear it.')
    showToast('Cleared page body', { action: { label: 'Undo', run: async () => {
      if (!this.actions.sameWorkspace()) throw new Error('Switch back to this workspace before undoing the clear.')
      if (!this.destroyed && (this.dirty || !await this.flush(true))) throw new Error('Finish the current edit before undoing the clear.')
      if (!this.actions.sameWorkspace()) throw new Error('The workspace changed before the body could be restored.')
      const restored = await save(prefix, doc.raw)
      if (restored.conflict) throw new Error('Cannot undo: this page changed after it was cleared.')
      showToast('Restored page body')
    } } })
    if (!this.destroyed && !this.session) await this.activateNew()
  }

  async copy() {
    if (!this.doc) return
    if (!await this.flush(true)) return
    await copyPage(this.element, this.doc.frontmatter.body)
    showToast('Copied page as Markdown')
  }

  refresh(doc, linkVersion) {
    const previous = this.doc
    const linksChanged = this.linkVersion !== linkVersion
    this.linkVersion = linkVersion
    this.doc = doc
    if (!doc) return
    if (previous?.raw === doc.raw && previous?.error === doc.error) {
      if (linksChanged && this.element.querySelector('.wikilink')) this.render()
      return
    }
    if (!this.session) { this.render(); return }
    if (this.saving || this.session.rawMode) {
      if (this.session.rawMode && !this.saving && doc.raw !== this.session.base) this.rebase(doc.raw)
      return
    }
    this.rebase(doc.raw)
  }

  rebase(raw, quiet = false) {
    const session = this.session
    if (!session || raw === session.base) return
    if (session.rawMode) {
      if (!this.dirty) {
        const start = session.input.selectionStart
        const end = session.input.selectionEnd
        session.base = raw
        session.saved = session.input.value = normalizeLines(raw)
        session.input.setSelectionRange(start, end)
        this.actions.status('Updated from disk')
      } else this.conflict(raw, { start: 0, end: raw.length })
      return
    }
    const result = session.insertion ? findInsertion(session.base, raw, session.insertion) : rebaseRange(session.base, raw, session.range)
    if (result.conflict) {
      this.conflict(raw, session.insertion ? null : result.range)
      this.render()
      return
    }
    session.base = raw
    if (session.insertion) session.index = result.index
    else session.range = result.range
    if (session.conflict) { session.conflict = null; session.bar?.remove(); session.bar = null }
    this.render()
    if (!quiet) this.actions.status('Updated from disk')
  }

  row(block, index, headingId, key) {
    const content = h('div', { class: 'block-content', tabindex: '0', 'data-block-content': String(index),
      'aria-label': block.type === 'hr' ? 'Divider' : undefined, 'data-item': '' })
    const row = h('section', { class: 'md-block', dataset: { kind: block.type, level: block.meta.level || '', blockIndex: index } })
    const position = { key, index, startLine: block.startLine, linkVersion: this.linkVersion }
    this.rows.set(row, position)
    content.append(renderBlock(block, {
      path: this.path, highlight,
      headingId: () => headingId, navigate: this.actions.navigate,
      resolveWiki: this.actions.resolveWiki, missingWiki: this.actions.missingWiki,
      navigateAnchor: id => this.scrollToAnchor(id),
      toggle: (line, expected) => {
        track('folio_checkbox_toggled', { surface: this.actions.surface || 'page' })
        return this.actions.dispatch({ type: 'toggleCheckbox', path: this.path,
          line: line + position.startLine - block.startLine, expected })
      },
      image: async (path, image) => {
        const blob = await this.actions.image(path)
        if (!image.isConnected || !this.element.contains(image)) return
        const url = URL.createObjectURL(blob)
        this.blobs.set(image, url)
        image.src = url
      },
    }))
    const insert = iconButton('plus', 'Insert block below', () => { void this.activateNew(position.index, true).catch(report) })
    const grip = iconButton('grip', 'Move block', event => {
      const { index } = position
      this.actions.menu(event.currentTarget, [
        { label: 'Move up', disabled: index === 0, run: () => this.move(index, index - 1) },
        { label: 'Move down', disabled: index === this.doc.blocks.length - 1, run: () => this.move(index, index + 1) },
      ])
    }, { draggable: true, class: 'block-drag' })
    grip.addEventListener('dragstart', event => {
      this.drag = position.index
      event.dataTransfer.setData('application/x-folio-block', this.uid)
      event.dataTransfer.effectAllowed = 'move'
    })
    grip.addEventListener('dragend', () => { this.drag = undefined; this.clearDrop() })
    row.addEventListener('dragover', event => {
      if (this.drag == null || !event.dataTransfer.types.includes('application/x-folio-block')) return
      event.preventDefault()
      const rect = row.getBoundingClientRect()
      row.classList.toggle('drop-before', event.clientY < rect.top + rect.height / 2)
      row.classList.toggle('drop-after', !row.classList.contains('drop-before'))
    })
    row.addEventListener('dragleave', event => { if (!row.contains(event.relatedTarget)) row.classList.remove('drop-before', 'drop-after') })
    row.addEventListener('drop', event => {
      if (event.dataTransfer.getData('application/x-folio-block') !== this.uid || this.drag == null) return
      event.preventDefault()
      const after = row.classList.contains('drop-after')
      const from = this.drag
      const slot = position.index + Number(after)
      this.clearDrop()
      this.drag = undefined
      void this.move(from, slot > from ? slot - 1 : slot).catch(report)
    })
    content.addEventListener('click', event => {
      if (event.target.closest?.('a, button, input, summary')) return
      if (!getSelection()?.isCollapsed) return
      if (block.type === 'hr') { content.focus(); return }
      const offset = clickedOffset(event, content, normalizeLines(block.raw))
      void this.activate(position.index, offset).catch(report)
    })
    content.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target === content) {
        event.preventDefault(); void this.activate(position.index).catch(report)
      } else if (block.type === 'hr' && ['Backspace', 'Delete'].includes(event.key)) {
        event.preventDefault()
        void this.activate(position.index).then(() => {
          if (!this.session) return
          this.session.input.value = ''
          return this.flush(true)
        }).catch(report)
      }
    })
    row.append(h('div', { class: 'block-gutter', 'data-chrome': '' }, insert, grip), content)
    return row
  }

  clearDrop() {
    for (const row of this.element.querySelectorAll('.drop-before,.drop-after')) row.classList.remove('drop-before', 'drop-after')
  }

  placeRows(rows, next) {
    for (let index = rows.length - 1; index >= 0; index--) {
      const row = rows[index]
      if (row.parentNode !== this.element || row.nextSibling !== next) this.element.insertBefore(row, next)
      next = row
    }
  }

  render() {
    const doc = this.doc
    if (!doc) return
    if (doc.error) { if (!this.session) this.element.replaceChildren(h('p', { class: 'muted' }, doc.error)); return }
    const session = this.session
    if (session?.rawMode) return
    const oldFocus = document.activeElement
    const focusIndex = oldFocus?.dataset.blockContent
    const ids = Object.fromEntries(headingAnchors(doc.blocks).map(({ id, index }) => [index, this.uid + '-' + id]))
    const before = []
    const after = []
    // Reuse unchanged rows in document order, even when edits shift their line numbers.
    const available = new Map()
    const children = [...this.element.children]
    for (const child of [...children].reverse()) {
      const previous = this.rows.get(child)
      if (!previous || (previous.linkVersion !== this.linkVersion && child.querySelector('.wikilink'))) continue
      const matches = available.get(previous.key) || []
      matches.push(child)
      available.set(previous.key, matches)
    }
    const getRow = (block, index) => {
      const key = JSON.stringify([block.type, ids[index], block.raw])
      const row = available.get(key)?.pop()
      if (!row) return this.row(block, index, ids[index], key)
      const position = this.rows.get(row)
      if (position.index !== index) {
        row.dataset.blockIndex = index
        row.querySelector('.block-content').dataset.blockContent = index
      }
      const delta = block.startLine - position.startLine
      if (delta) {
        for (const box of row.querySelectorAll('input[data-line]')) box.dataset.line = Number(box.dataset.line) + delta
      }
      Object.assign(position, { index, startLine: block.startLine, linkVersion: this.linkVersion })
      return row
    }
    const interval = session?.conflict ? session.conflict.range : session?.range
    let activeIndex = session?.index
    doc.blocks.forEach((block, index) => {
      if (!session) { before.push(getRow(block, index)); return }
      const range = absoluteRange(doc.raw, block)
      if (interval && range.start >= interval.start && range.start < interval.end) {
        if (range.start === interval.start) activeIndex = index
        return
      }
      if (!interval && !session.insertion && index === session.index) return
      const precedes = interval ? range.end <= interval.start : session.insertion ? index <= session.index : index < session.index
      ;(precedes ? before : after).push(getRow(block, index))
    })
    const keep = new Set([...before, ...after, this.trailing, session?.row])
    for (const child of children) if (!keep.has(child)) child.remove()
    const prompt = doc.blocks.length ? 'Click to add a block' : emptyPrompt
    if (this.trailing.textContent !== prompt) this.trailing.textContent = prompt
    if (!this.trailing.parentNode) this.element.append(this.trailing)
    if (session) {
      // Leave the live textarea connected and move preview rows around it, not through it.
      if (!session.row.parentNode) {
        const next = after.find(row => row.parentNode === this.element) || this.trailing
        next.before(session.row)
      }
      this.placeRows(after, this.trailing)
      this.placeRows(before, session.row)
      if (activeIndex != null) session.index = activeIndex
    } else {
      this.placeRows(before, this.trailing)
      if (focusIndex != null && document.activeElement !== oldFocus) {
        this.element.querySelector(`[data-block-content="${focusIndex}"]`)?.focus({ preventScroll: true })
      }
    }
    for (const [image, url] of this.blobs) {
      if (!image.isConnected) { URL.revokeObjectURL(url); this.blobs.delete(image) }
    }
  }

  async activate(index, caret) {
    if (this.session?.index === index && !this.session.insertion && !this.session.rawMode) {
      this.session.input.focus(); return
    }
    if (!await this.flush(true)) return
    const block = this.doc?.blocks[index]
    if (!block) return this.activateNew()
    const existing = this.element.querySelector(`[data-block-index="${index}"]`)
    const height = existing?.querySelector('.block-content')?.getBoundingClientRect().height || 0
    this.begin({ index, base: this.doc.raw, range: absoluteRange(this.doc.raw, block), kind: block.type,
      level: block.meta.level, value: normalizeLines(block.raw), height, caret })
  }

  async activateNew(after, slash = false) {
    if (this.session?.insertion && after === undefined && !slash) { this.session.input.focus(); return }
    if (!await this.flush(true) || !this.doc || this.doc.error) return
    const anchor = this.doc.blocks[after]
    const index = anchor ? after : this.doc.blocks.length - 1
    this.begin({ index, base: this.doc.raw, insertion: { after: anchor && absoluteRange(this.doc.raw, anchor) },
      kind: 'paragraph', value: '', caret: 0 })
    if (slash) nativeInsert(this.session.input, '/')
  }

  async toggleRaw() {
    if (this.session?.rawMode) { await this.flush(true); return }
    if (!await this.flush(true) || !this.doc || this.doc.error) return
    this.begin({ index: -1, base: this.doc.raw, rawMode: true, kind: 'paragraph', value: normalizeLines(this.doc.raw), caret: 0 })
  }

  begin(options) {
    const input = h('textarea', { class: options.rawMode ? 'raw-input' : 'block-input', rows: '1',
      'aria-label': options.rawMode ? 'Raw Markdown' : 'Edit ' + options.kind + ' block',
      placeholder: options.insertion && options.kind === 'paragraph' ? emptyPrompt : null,
      spellcheck: options.kind !== 'code' && !options.rawMode ? 'true' : 'false', value: options.value })
    const row = h('section', { class: 'md-block editing', dataset: { kind: options.kind, level: options.level || '' } }, input)
    const session = { ...options, saved: options.value, input, row, conflict: null, slash: null }
    this.session = session
    if (session.rawMode) this.element.replaceChildren(row)
    else this.render()
    if (options.height) input.style.minHeight = options.height + 'px'
    const grow = () => { if (!session.rawMode) { input.style.height = '0px'; input.style.height = input.scrollHeight + 'px' } }
    grow()
    input.focus({ preventScroll: true })
    const caret = options.caret ?? input.value.length
    input.setSelectionRange(caret, caret)
    this.actions.editState(options.index, null)
    input.addEventListener('input', () => {
      grow()
      this.slashMenu(session)
      if (!session.conflict) this.arm()
    })
    input.addEventListener('keydown', event => this.keys(event, session))
    input.addEventListener('paste', event => {
      if (!event.clipboardData) return
      const plain = session.plainPasteUntil > Date.now()
      session.plainPasteUntil = 0
      const files = plain ? [] : clipboardImages(event.clipboardData)
      if (files.length) {
        event.preventDefault()
        if (!session.imageTask) this.pasteImages(session, files)
        return
      }
      const selection = input.value.slice(input.selectionStart, input.selectionEnd)
      const text = pastedMarkdown(event.clipboardData, selection, plain || session.rawMode)
      if (!text) return
      event.preventDefault()
      nativeInsert(input, text)
      if (!session.rawMode && session.kind === 'paragraph' && /\r?\n[ \t]*\r?\n/.test(text)) void this.flush(true).catch(report)
    })
    input.addEventListener('blur', () => {
      queueMicrotask(() => {
        if (this.session !== session || session.row.contains(document.activeElement) || this.destroyed) return
        void this.flush(true).catch(report)
      })
    })
  }

  pasteImages(session, files) {
    const { input } = session
    const start = input.selectionStart
    const end = input.selectionEnd
    input.readOnly = true
    session.imageTask = this.actions.saveImages(this.path, files, 'paste_image').then(images => {
      if (this.session !== session || !images.length) return
      // Preserve the selection that existed when Paste was invoked, even if
      // the native write finished after the textarea lost focus.
      input.setRangeText(images.map(imageMarkdown).join('\n\n'), start, end, 'end')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      this.actions.imagesSaved('paste_image')
    }).catch(report).finally(() => {
      input.readOnly = false
      session.imageTask = null
    })
  }

  arm() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { void this.flush(false).catch(report) }, 500)
  }

  async flush(finish = false, force) {
    clearTimeout(this.timer)
    if (this.saving) { await this.saving; return this.flush(finish, force) }
    const session = this.session
    if (!session) return true
    if (session.imageTask) { await session.imageTask; return this.flush(finish, force) }
    if (session.conflict && !force) return false
    const text = session.input.value
    if (text === session.saved && !force) {
      if (finish) this.end()
      return true
    }
    if (!finish && !session.rawMode && !text) return true
    const command = session.rawMode ? {
      type: 'saveRawFile', path: this.path, base: force?.disk || session.base,
      content: restoreEndings(session.base, text, lineEnding(session.base)),
    } : {
      type: 'saveBlock', path: this.path, base: force?.disk || session.base, range: force?.range || session.range,
      insertion: session.insertion, text, finish,
    }
    if (force && !session.rawMode && !force.range) return false
    this.actions.status('Saving…')
    const pending = this.actions.dispatch(command)
    this.saving = pending
    let result
    try { result = await pending }
    catch (error) {
      this.actions.status('Save failed')
      report(error)
      return false
    } finally { this.saving = null }
    if (this.destroyed || this.session !== session) return true
    if (result.conflict) { this.conflict(result.disk, result.range); this.render(); return false }
    session.base = result.raw
    session.saved = text
    session.range = result.range ?? session.range
    session.conflict = null
    session.bar?.remove()
    session.bar = null
    if (result.range) session.insertion = undefined
    if (!session.tracked) {
      session.tracked = true
      track('folio_block_edited', {
        block_type: session.kind || 'paragraph',
        method: session.rawMode ? 'raw_mode' : session.usedSlash ? 'slash' : 'click',
      })
    }
    this.actions.status('Saved')
    if (finish && session.input.value !== text) return this.flush(true)
    if (finish) this.end()
    else {
      this.render()
      if (session.input.value !== text) this.arm()
    }
    return true
  }

  conflict(disk, range) {
    const active = this.session
    if (!active) return
    if (active.conflict?.disk === disk) return
    active.conflict = { disk, range }
    this.actions.editState(active.index, active.conflict)
    this.actions.status('Updated on disk')
    active.bar?.remove()
    const diff = h('div', { class: 'conflict-diff', hidden: true },
      h('pre', {}, 'Disk\n' + (range ? disk.slice(range.start, range.end) : 'The original block could not be located unambiguously.')),
      h('pre', {}, 'Mine\n' + active.input.value))
    const keep = h('button', { type: 'button', disabled: !range, onClick: () => { void this.flush(true, active.conflict) } }, 'Keep mine')
    const use = h('button', { type: 'button', onClick: () => this.end(true) }, 'Use disk')
    const show = h('button', { type: 'button', 'aria-expanded': 'false', onClick: () => {
      diff.hidden = !diff.hidden
      show.setAttribute('aria-expanded', String(!diff.hidden))
    } }, 'Show diff')
    const bar = h('div', { class: 'conflict', role: 'group', 'aria-label': 'Editing conflict' }, 'Updated on disk', keep, use, show, diff)
    active.bar = bar
    active.row.prepend(bar)
  }

  end(refocus = false) {
    const current = this.session
    if (!current) return
    this.session = null
    clearTimeout(this.timer)
    this.actions.editState(null, null)
    this.render()
    if (refocus || document.activeElement === document.body) {
      const focus = this.element.querySelector(`[data-block-content="${current.index}"]`) || this.element
      focus.focus({ preventScroll: true })
    }
  }

  escape() {
    const session = this.session
    if (!session) {
      if (!this.hasFullSelection()) return false
      this.fullSelection = false
      getSelection()?.removeAllRanges()
      return true
    }
    if (session.slash) { this.closeSlash(session); return true }
    void this.flush(true).then(ok => { if (ok && !this.session) this.element.focus({ preventScroll: true }) })
    return true
  }

  keys(event, session) {
    const { input, kind } = session
    if (event.isComposing) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.escape(); return }
    if (pressed(event, 'plainPaste')) { session.plainPasteUntil = Date.now() + 1500; return }
    if (pressed(event, 'commit')) { event.preventDefault(); void this.flush(true); return }
    if (session.rawMode) return
    if (pressed(event, 'selectPage')) {
      if (input.selectionStart !== 0 || input.selectionEnd !== input.value.length) return
      event.preventDefault()
      event.stopPropagation()
      void this.flush(true).then(ok => { if (ok && !this.destroyed) this.selectPage() }).catch(report)
      return
    }
    if (session.slash && ['ArrowUp', 'ArrowDown', 'Enter'].includes(event.key) && !event.shiftKey) {
      event.preventDefault()
      const menu = session.slash
      if (event.key === 'Enter') this.chooseSlash(session, menu.active)
      else if (menu.items.length) {
        menu.active = (menu.active + (event.key === 'ArrowDown' ? 1 : -1) + menu.items.length) % menu.items.length
        this.highlightSlash(session)
      }
      return
    }
    for (const command of ['bold', 'italic', 'code', 'strike', 'link']) {
      if (pressed(event, command)) { event.preventDefault(); editSelection(input, command); return }
    }
    for (const [id, delta] of [['blockUp', -1], ['blockDown', 1]]) {
      if (!pressed(event, id)) continue
      event.preventDefault()
      const index = session.index
      const caret = input.selectionStart
      void this.move(index, index + delta).then(ok => { if (ok) void this.activate(index + delta, caret) }).catch(report)
      return
    }
    if (event.key === 'Tab' && ['code', 'list', 'table', 'blockquote'].includes(kind)) {
      event.preventDefault()
      indent(input, event.shiftKey)
      return
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      if (kind === 'paragraph' || kind === 'heading') {
        event.preventDefault()
        void this.split(session).catch(report)
      } else if (continueLine(input, kind)) event.preventDefault()
      return
    }
    if (input.selectionStart !== input.selectionEnd || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return
    if (event.key === 'Backspace' && input.selectionStart === 0) {
      const previous = this.doc.blocks[session.index - (session.insertion ? 0 : 1)]
      if (!input.value || (previous?.type === 'paragraph' && kind === 'paragraph' && !session.insertion)) {
        event.preventDefault()
        void this.joinPrevious(session, previous).catch(report)
      }
    } else if (['ArrowUp', 'ArrowDown'].includes(event.key)) {
      const visual = visualLine(input, input.selectionStart)
      const step = event.key === 'ArrowUp' ? -1 : 1
      if (step < 0 ? visual.first : visual.last) {
        const index = session.index + (session.insertion && step < 0 ? 0 : step)
        if (this.doc.blocks[index]) { event.preventDefault(); void this.activate(index, step > 0 ? 0 : undefined).catch(report) }
        else if (step > 0 && !session.insertion) { event.preventDefault(); void this.activateNew().catch(report) }
      }
    }
  }

  async split(session) {
    const { input } = session
    const before = input.value.slice(0, input.selectionStart)
    const after = input.value.slice(input.selectionEnd)
    const index = session.index + Number(Boolean(session.insertion))
    input.value = before + (after ? '\n\n' + after : '')
    if (!await this.flush(true)) return
    if (after) await this.activate(index + 1, 0)
    else await this.activateNew(index)
  }

  async joinPrevious(session, previous) {
    const beforeIndex = session.index - (session.insertion ? 0 : 1)
    if (!session.input.value || !previous) {
      if (await this.flush(true) && previous) await this.activate(beforeIndex)
      return
    }
    const first = absoluteRange(session.base, previous)
    const before = normalizeLines(previous.raw)
    session.range = { start: first.start, end: session.range.end }
    session.input.value = before + session.input.value
    if (await this.flush(true)) await this.activate(beforeIndex, before.length)
  }

  async move(from, to) {
    if (from < 0 || to < 0 || from === to || to >= this.doc.blocks.length || !await this.flush(true)) return false
    await this.actions.dispatch({ type: 'reorderBlock', path: this.path, from, to, base: this.doc.raw })
    this.actions.status('Block moved')
    return true
  }

  slashMenu(session) {
    if (session.rawMode) return
    const { input } = session
    const end = input.selectionStart
    const start = end ? input.value.lastIndexOf('\n', end - 1) + 1 : 0
    const match = /^[ \t]*\/([\w -]*)$/i.exec(input.value.slice(start, end))
    if (!match || session.dismissedSlash === input.value) { this.closeSlash(session); return }
    const query = match[1].trim().toLowerCase()
    const items = templates.filter(([label, keywords]) => (label + ' ' + keywords).toLowerCase().includes(query))
    this.closeSlash(session)
    if (!items.length) return
    const origin = visualLine(input, end)
    const popup = h('div', { class: 'popup slash-menu', role: 'listbox', id: this.uid + '-slash', 'aria-label': 'Insert a block' })
    session.slash = { items, popup, from: start + match[0].indexOf('/'), to: end, active: 0 }
    items.forEach(([name], index) => popup.append(h('button', { type: 'button', role: 'option', tabindex: '-1',
      id: this.uid + '-slash-' + index, onPointerDown: event => event.preventDefault(), onClick: () => this.chooseSlash(session, index) }, name)))
    popup.style.top = Math.min(origin.y + origin.lineHeight + 2, session.row.offsetHeight) + 'px'
    popup.style.left = Math.min(origin.x, Math.max(0, session.row.clientWidth - 180)) + 'px'
    session.row.append(popup)
    input.setAttribute('aria-controls', popup.id)
    this.highlightSlash(session)
  }

  highlightSlash(session) {
    const menu = session.slash
    for (const [index, button] of [...menu.popup.children].entries()) button.setAttribute('aria-selected', String(menu.active === index))
    session.input.setAttribute('aria-activedescendant', this.uid + '-slash-' + menu.active)
    menu.popup.children[menu.active]?.scrollIntoView({ block: 'nearest' })
  }

  closeSlash(session) {
    if (!session.slash) return
    session.slash.popup.remove()
    session.slash = null
    session.input.removeAttribute('aria-controls')
    session.input.removeAttribute('aria-activedescendant')
  }

  chooseSlash(session, index) {
    const menu = session.slash
    const [, , text, placement] = menu.items[index]
    const cursor = menu.from + (placement ?? text.length)
    const entry = menu.items[index][0]
    this.closeSlash(session)
    session.usedSlash = true
    session.kind = entry.startsWith('Heading') ? 'heading' : entry.includes('list') ? 'list' : entry === 'Code block' ? 'code'
      : entry === 'Table' ? 'table' : entry === 'Quote' || entry === 'Callout' ? 'blockquote' : 'paragraph'
    session.row.dataset.kind = session.kind
    session.row.dataset.level = session.kind === 'heading' ? text.split(' ')[0].length : ''
    nativeInsert(session.input, text, menu.from, menu.to, cursor)
  }

  scrollToAnchor(anchor) {
    let decoded
    try { decoded = decodeURIComponent(anchor) } catch { return }
    const target = document.getElementById(this.uid + '-' + decoded)
    target?.scrollIntoView({ block: 'start' })
  }

  findText(term) {
    if (!term) return
    const search = term.toLocaleLowerCase()
    const index = this.doc?.blocks.findIndex(block => block.raw.toLocaleLowerCase().includes(search))
    const target = this.element.querySelector(`[data-block-content="${index}"]`)
    if (target) {
      target.scrollIntoView({ block: 'center' })
      target.focus({ preventScroll: true })
      target.animate?.([{ backgroundColor: 'var(--accent-soft)' }, { backgroundColor: 'transparent' }], { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700 })
    }
  }

  destroy() {
    this.selectionListeners.abort()
    this.destroyed = true
    clearTimeout(this.timer)
    for (const url of this.blobs.values()) URL.revokeObjectURL(url)
    this.blobs.clear()
  }
}
