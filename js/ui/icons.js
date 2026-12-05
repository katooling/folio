import { h } from './dom.js'

const paths = {
  mark: 'M5 6h11v15H5zM8 6V4h11v15h-3M11 4V2h11v15h-3',
  folder: 'M3 7h7l2 2h9v11H3zM3 7V5h6l2 2',
  file: 'M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h5',
  board: 'M3 4h18v16H3zM9 4v16m6-16v16',
  table: 'M3 4h18v16H3zM3 9h18M3 14h18M9 4v16',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.1M4 12h.1M4 18h.1',
  search: 'm16 16 4 4m-3-9a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z',
  plus: 'M12 5v14M5 12h14',
  right: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  up: 'm6 15 6-6 6 6',
  back: 'm11 6-6 6 6 6M5 12h14',
  forward: 'm13 6 6 6-6 6M5 12h14',
  panel: 'M3 4h18v16H3zM9 4v16',
  more: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
  star: 'm12 3 2.7 5.8 6.3.8-4.6 4.5 1.1 6.4-5.5-3.1-5.5 3.1 1.1-6.4L3 9.6l6.3-.8z',
  close: 'm6 6 12 12M6 18 18 6',
  expand: 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
  settings: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM10 2h4l1 3 3 1 3-1 2 4-2 2v2l2 2-2 4-3-1-3 1-1 3h-4l-1-3-3-1-3 1-2-4 2-2v-2L1 9l2-4 3 1 3-1z',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM9 8a3 3 0 1 1 4 3l-1 1v1m0 3h.01',
  swap: 'M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4',
  grip: 'M9 6h.1M15 6h.1M9 12h.1M15 12h.1M9 18h.1M15 18h.1',
  download: 'M12 3v13m-5-5 5 5 5-5M4 18v3h16v-3',
  filter: 'M3 5h18l-7 8v6l-4 2v-8z',
  sort: 'M8 19V5m-4 4 4-4 4 4m4-4v14m-4-4 4 4 4-4',
  check: 'm5 12 4 4L19 6',
  note: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2m-3 5a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  alert: 'M12 3 2 21h20zM12 9v5m0 3h.1',
  command: 'M9 7a2 2 0 1 0-2 2h10a2 2 0 1 0-2-2v10a2 2 0 1 0 2-2H7a2 2 0 1 0 2 2z',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  link: 'm10 13 4-4m-5 6-2 2a3 3 0 1 1-4-4l4-4a3 3 0 0 1 4 0m2 0 2-2a3 3 0 1 1 4 4l-4 4a3 3 0 0 1-4 0',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2m-3 5a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
}

const namespace = 'http://www.w3.org/2000/svg'

export function icon(name, size = 17) {
  const svg = document.createElementNS(namespace, 'svg')
  for (const [key, value] of Object.entries({
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.65, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  })) svg.setAttribute(key, value)
  const path = document.createElementNS(namespace, 'path')
  path.setAttribute('d', paths[name] || paths.file)
  svg.append(path)
  return svg
}

export function iconButton(name, label, run, attrs = {}) {
  const { class: extra = '', ...rest } = attrs
  return h('button', { type: 'button', class: 'icon-button ' + extra, title: label, 'aria-label': label, onClick: run, ...rest }, icon(name))
}

export const entryIcon = (entry, size = 17) => entry?.icon ? h('span', { class: 'emoji', 'aria-hidden': 'true' }, entry.icon)
  : icon(entry?.kind === 'directory' && !entry.bundle ? entry.config?.enabled ? 'board' : 'folder' : 'file', size)

const groups = {
  'Work & Status': '✅ done check|☑️ checked|⏳ waiting hourglass|🚧 construction|🎯 target goal|🏁 finish flag|🚀 launch rocket|📌 pin|📍 location|⭐ star favorite|🔥 fire urgent|🟢 green ready|🟡 yellow waiting|🔴 red blocked|⏰ alarm deadline|📅 calendar|💼 briefcase work|🤝 handshake|📊 chart|📈 growth|🏆 trophy win',
  'Docs & Writing': '📄 page|📋 clipboard|📝 notes pencil|📚 books library|📖 open book|📓 notebook|📔 journal|🗒️ notepad|✏️ pencil|🖊️ pen|✒️ ink|🔖 bookmark|📰 news|🗞️ newspaper|💬 speech|🗨️ comment|📑 tabs|🧾 receipt|✉️ envelope|📬 mailbox|📁 folder',
  'Dev & Tech': '💻 laptop|🖥️ desktop|⌨️ keyboard|🖱️ mouse|💾 disk save|📡 satellite|🔌 plug|🔋 battery|🧮 abacus|⚙️ gear settings|🛠️ tools|🔧 wrench|🪛 screwdriver|🧪 test tube|🔬 microscope|🤖 robot|👾 pixel game|🐛 bug|🕸️ web|🗄️ file cabinet|🔒 lock',
  'Symbols & Colors': '💡 idea bulb|✨ sparkles|🌀 swirl|♻️ recycle|♾️ infinity|⚡ lightning|❓ question|❗ alert|⚠️ warning|➕ plus|❌ cross|🔵 blue circle|🟣 purple circle|🟠 orange circle|🟤 brown circle|⚪ white circle|⚫ black circle|🟥 red square|🟦 blue square|🟩 green square|🔶 diamond',
  Objects: '🧭 compass|🗺️ map|🔍 search|🔑 key|🧰 toolbox|📦 box|📻 radio|⏱️ stopwatch|🎧 headphones|📷 camera|🎨 palette|🧩 puzzle|🔗 link|🪄 wand|🎈 balloon|☕ coffee|🫖 teapot|🍊 orange fruit|🌿 herb|🍃 leaf|🌱 seedling|🌻 sunflower|🌙 moon|☀️ sun',
}

export const emojiGroups = Object.fromEntries(Object.entries(groups).map(([name, list]) => [
  name, list.split('|').map(row => { const [emoji, ...words] = row.split(' '); return { emoji, words: words.join(' ') } }),
]))
