import { h, showToast } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { BlockEditor } from './blockEditor.js'
import { inlineInput, propertyBar } from './propertyBar.js'

export class PageView {
  constructor(path, actions) {
    this.path = path
    this.actions = actions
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
  }

  update(doc, width) {
    this.element.classList.toggle('wide', width === 'wide')
    const previous = this.doc
    this.doc = doc
    if (!doc) {
      if (!previous) this.header.replaceChildren(h('p', { class: 'muted' }, 'Opening page…'))
      return
    }
    if (previous?.title !== doc.title || previous?.icon !== doc.icon || previous?.error !== doc.error
      || previous?.frontmatter?.yaml !== doc.frontmatter?.yaml || this.header.childNodes.length === 0) {
      this.renderHeader()
    }
    this.editor.refresh(doc)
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
