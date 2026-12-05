import { h, report, showToast, typing } from '../ui/dom.js'
import { entryIcon, icon } from '../ui/icons.js'
import { clipboardImages, dirname, isImageFile } from '../storage/adapter.js'
import { imageMarkdown } from '../markdown/clipboard.js'
import { BlockEditor } from './blockEditor.js'
import { inlineInput, propertyBar } from './propertyBar.js'

export class PageView {
  constructor(path, actions, bundlePath = '') {
    this.path = path
    this.actions = actions
    this.bundlePath = bundlePath
    this.element = h('article', { class: 'page' })
    this.header = h('header', { class: 'page-header' })
    this.saveStatus = h('div', { class: 'page-status', 'aria-live': 'polite' })
    this.editor = new BlockEditor(path, {
      ...actions,
      editState: (index, conflict) => actions.editState(path, index, conflict),
      status: text => {
        clearTimeout(this.statusTimer)
        this.saveStatus.textContent = text
        if (text !== 'Save failed' && text !== 'Updated on disk') {
          this.statusTimer = setTimeout(() => { this.saveStatus.textContent = '' }, 1900)
        }
      },
    })
    this.element.append(this.header, this.editor.element)
    this.element.addEventListener('paste', event => {
      if (event.defaultPrevented || typing(event.target)) return
      const files = clipboardImages(event.clipboardData)
      if (!files.length) return
      event.preventDefault()
      this.addImages(files, 'paste_image')
    }, true)
    this.element.addEventListener('dragover', event => {
      if (!event.dataTransfer?.types.includes('Files') || !this.doc || this.doc.error) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      this.element.classList.add('page-drop-active')
    })
    this.element.addEventListener('dragleave', event => {
      if (!this.element.contains(event.relatedTarget)) this.element.classList.remove('page-drop-active')
    })
    this.element.addEventListener('drop', event => {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      this.element.classList.remove('page-drop-active')
      const files = Array.from(event.dataTransfer.files)
      const images = files.filter(isImageFile)
      if (images.length !== files.length || !files.length) showToast('Only image files can be dropped onto a page.', { error: true })
      if (images.length) this.addImages(images, 'drop_image')
    })
  }

  addImages(files, source) {
    if (this.imageTask || !this.doc || this.doc.error) return
    this.imageTask = (async () => {
      if (!await this.editor.flush(true)) { showToast('Resolve the open edit before adding images.'); return }
      const images = await this.actions.saveImages(this.path, files, source)
      if (!images.length) return
      await this.actions.dispatch({ type: 'appendBlocks', path: this.path, text: images.map(imageMarkdown).join('\n\n') })
      this.actions.imagesSaved(source)
    })().catch(report).finally(() => { this.imageTask = null })
  }

  async flush() {
    if (this.imageTask) await this.imageTask
    return this.editor.flush(true)
  }

  update(doc, width, linkVersion, wikiVersion) {
    this.element.classList.toggle('wide', width === 'wide')
    const previous = this.doc
    this.doc = doc
    this.header.classList.toggle('is-empty-page', doc?.blocks?.length === 0)
    this.header.classList.toggle('no-properties', Boolean(doc?.properties) &&
      !Object.keys(doc.properties).some(key => key !== 'title' && key !== 'icon'))
    if (!doc) {
      if (!previous) this.header.replaceChildren(h('p', { class: 'muted' }, 'Opening page…'))
      return
    }
    if (previous?.title !== doc.title || previous?.icon !== doc.icon || previous?.error !== doc.error
      || previous?.frontmatter?.yaml !== doc.frontmatter?.yaml || this.header.childNodes.length === 0) {
      this.renderHeader()
    }
    this.editor.refresh(doc, wikiVersion)
    if (this.linkVersion !== linkVersion || previous?.error !== doc.error) {
      this.linkVersion = linkVersion
      this.renderBacklinks(doc.error ? [] : this.actions.backlinks(this.path))
    }
  }

  renderBacklinks(links) {
    if (!links.length) {
      this.backlinks?.remove()
      this.backlinks = null
      return
    }
    if (!this.backlinks) {
      const details = h('details')
      this.backlinksChoice = false
      this.backlinks = h('section', { class: 'backlinks', 'aria-label': 'Backlinks' }, details)
      this.element.append(this.backlinks)
    }
    const details = this.backlinks.firstElementChild
    if (!this.backlinksChoice) details.open = links.length <= 5
    details.replaceChildren(h('summary', { onClick: () => { this.backlinksChoice = true } }, 'Linked from (' + links.length + ')'),
      h('ul', {}, links.map(item => h('li', {}, h('a', {
        href: './?path=' + encodeURIComponent(item.path),
        onClick: event => {
          event.preventDefault()
          this.actions.navigate(item.path, event.metaKey || event.ctrlKey)
        },
      }, entryIcon(item, 15),
      h('span', { class: 'backlink-text' },
        h('span', { class: 'backlink-label' }, item.title || item.name,
          h('small', {}, dirname(item.path).split('/').filter(Boolean).join(' › ') || 'Workspace root')),
        h('span', { class: 'backlink-snippet' }, item.snippet)))))))
  }

  updateSubpages(children) {
    if (!children.length) {
      this.subpages?.remove()
      this.subpages = this.subpageKey = null
      return
    }
    const key = JSON.stringify(children.map(({ path, title, icon, bundle }) => [path, title, icon, bundle]))
    if (this.subpageKey === key) return
    this.subpageKey = key
    if (!this.subpages) {
      this.subpageSummary = h('summary')
      this.subpageList = h('ul')
      this.subpages = h('section', { class: 'page-subpages', 'aria-label': 'Subpages' },
        h('details', { open: true }, this.subpageSummary, this.subpageList),
        h('button', { class: 'subpage-add', type: 'button', onClick: event => this.actions.newSubpage(this.bundlePath, event.currentTarget) },
          icon('plus', 14), 'Add subpage'))
      this.element.insertBefore(this.subpages, this.backlinks || null)
    }
    this.subpageSummary.textContent = 'Subpages (' + children.length + ')'
    this.subpageList.replaceChildren(...children.map(item => h('li', {}, h('a', {
      href: './?path=' + encodeURIComponent(item.path), onClick: event => {
        event.preventDefault()
        this.actions.navigate(item.path, event.metaKey || event.ctrlKey)
      },
    }, entryIcon(item), item.title || item.name))))
  }

  renderHeader() {
    const doc = this.doc
    if (!doc || doc.error) {
      this.header.replaceChildren(h('h1', {}, 'Page unavailable'))
      return
    }
    const heading = h('h1', {})
    const title = h('button', { class: 'title-button', type: 'button', title: 'Rename page title', onClick: () => {
      const input = inlineInput(heading, { value: doc.title, label: 'Edit page title', save: async value => {
        if (!value.trim()) return showToast('Enter a page title.', { error: true })
        await this.actions.dispatch({ type: 'setTitle', path: doc.path, title: value.trim() })
      } })
      input.className = 'title-input'
    } }, doc.title)
    heading.append(title)
    const iconTrigger = h('button', { type: 'button',
      class: doc.icon ? 'page-icon emoji' : 'page-icon unset reveal', 'aria-label': doc.icon ? 'Change page icon' : 'Add icon',
      onClick: event => this.actions.pickIcon(doc.path, false, doc.icon, event.currentTarget),
    }, doc.icon || [icon('plus', 14), 'Add icon'])
    const properties = propertyBar(doc, this.actions, this.expanded, () => {
      this.expanded = !this.expanded
      this.renderHeader()
      this.header.querySelector('.prop-more')?.focus()
    })
    this.header.replaceChildren(iconTrigger, heading, this.saveStatus, properties)
  }

  scrollTo(value, search = false) {
    if (search) this.editor.findText(value)
    else this.editor.scrollToAnchor(value)
  }

  forget() {
    clearTimeout(this.statusTimer)
    this.editor.destroy()
  }
}
