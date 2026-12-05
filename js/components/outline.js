import { headingAnchors } from '../markdown/links.js'
import { h } from '../ui/dom.js'

export const outlineHeadings = view => view?.doc?.blocks
  ? headingAnchors(view.doc.blocks).filter(heading => heading.level <= 3)
  : []

export class Outline {
  constructor() {
    this.list = h('ol')
    this.element = h('nav', { id: 'page-outline', class: 'outline', hidden: true, 'aria-label': 'Page outline' },
      h('div', { class: 'outline-label' }, 'On this page'), this.list)
    this.mutations = new MutationObserver(() => this.watch())
  }

  update(view, headings, root, floating, select) {
    this.element.hidden = headings.length < 2
    this.element.classList.toggle('outline-popover', floating)
    this.element.classList.toggle('outline-rail', !floating)
    const signature = JSON.stringify(headings.map(({ id, label, level }) => [id, label, level]))
    if (this.view !== view || this.signature !== signature) {
      this.list.replaceChildren(...headings.map(({ id, label, level }) => h('li', {},
        h('button', { type: 'button', dataset: { anchor: id, level }, onClick: () => select(id) }, label || 'Untitled heading'))))
      this.signature = signature
      this.active = null
    }
    if (this.view !== view || this.root !== root) {
      this.mutations.disconnect()
      this.view = view
      this.root = root
      if (view && root) this.mutations.observe(view.editor.element, { childList: true })
    }
    this.watch()
  }

  watch() {
    const elements = this.view && this.root
      ? [...this.list.querySelectorAll('button')].map(button => document.getElementById(this.view.editor.uid + '-' + button.dataset.anchor)).filter(Boolean)
      : []
    if (this.observerRoot === this.root && this.elements?.length === elements.length
      && elements.every((element, index) => element === this.elements[index])) return
    this.observer?.disconnect()
    this.elements = elements
    this.observerRoot = this.root
    if (!elements.length) return
    const highlight = () => {
      const top = this.root.getBoundingClientRect().top + 30
      const current = elements.findLast(element => element.getBoundingClientRect().top <= top) || elements[0]
      const id = current.id.slice(this.view.editor.uid.length + 1)
      if (this.active === id) return
      this.active = id
      for (const button of this.list.querySelectorAll('button')) {
        if (button.dataset.anchor === id) button.setAttribute('aria-current', 'location')
        else button.removeAttribute('aria-current')
      }
    }
    this.observer = new IntersectionObserver(highlight, { root: this.root, rootMargin: '-30px 0px -55% 0px' })
    for (const element of elements) this.observer.observe(element)
    highlight()
  }

  close() {
    this.mutations.disconnect()
    this.observer?.disconnect()
    this.element.remove()
    this.view = this.root = this.elements = this.observerRoot = this.active = null
  }
}
