const protectedNames = new Set(['.git', '.hg', '.svn', 'node_modules', '.ds_store', 'thumbs.db'])

export const protectedName = name => protectedNames.has(name.toLowerCase())
export const basename = path => path.split('/').at(-1) || ''
export const dirname = path => path.slice(0, Math.max(0, path.lastIndexOf('/')))
export const join = (folder, name) => folder ? folder + '/' + name : name
export const isPage = path => /\.md$/i.test(path)
export const isWithin = (path, folder) => path === folder || path.startsWith(folder + '/')
export const notFound = path => new DOMException(`Entry no longer exists: ${path}`, 'NotFoundError')
export const exists = path => new DOMException(`An entry already exists at ${path}.`, 'InvalidModificationError')
export const diskChanged = () => new DOMException('The file changed on disk while saving.', 'InvalidStateError')
export const isMissing = error => error?.name === 'NotFoundError'

export function pathParts(path, rootAllowed = false) {
  if (rootAllowed && path === '') return []
  const parts = String(path).split('/')
  if (parts.some(part => !part || part === '.' || part === '..' || /[\\\0]/.test(part))) {
    throw new Error('Choose a workspace-relative path.')
  }
  if (parts.some(protectedName)) throw new Error('This path is protected.')
  return parts
}

export function entryName(value) {
  const name = value.trim()
  if (!name || /[/\\\0\r\n]/.test(name)) throw new Error('Enter a single file or folder name.')
  pathParts(name)
  return name
}

export function writableText(path) {
  pathParts(path)
  if (!isPage(path) && basename(path) !== '_view.yaml') throw new Error('Folio edits Markdown and folder view files.')
}

export function slug(text) {
  return text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 110) || 'untitled'
}

export function prettyName(path) {
  const name = basename(path).replace(/\.md$/i, '').replace(/[-_]+/g, ' ')
  return name.charAt(0).toUpperCase() + name.slice(1)
}

export function linkTarget(page, href) {
  if (/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(href)) return
  try {
    const relative = decodeURIComponent(href.split(/[?#]/, 1)[0])
    const segments = pathParts(dirname(page), true)
    if (!relative || /[\\\0]/.test(relative) || relative.startsWith('/')) return
    for (const piece of relative.split('/')) {
      if (!piece || piece === '.') continue
      if (piece === '..') {
        if (!segments.length) return
        segments.pop()
      } else {
        if (protectedName(piece)) return
        segments.push(piece)
      }
    }
    return segments.join('/')
  } catch { return undefined }
}

export function visibleName(name, kind) {
  return !protectedName(name) && !name.startsWith('.') && (kind === 'directory' || isPage(name) || name === '_view.yaml')
}

export function sortEntries(a, b) {
  return a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    : a.kind === 'directory' ? -1 : 1
}

export function flatten(entries) {
  return entries.flatMap(entry => [entry, ...flatten(entry.children || [])])
}

/** @typedef {{path:string, name:string, kind:'file'|'directory', children?: WorkspaceEntry[]}} WorkspaceEntry */
/** @typedef {{path:string, content:string, lastModified:number}} Snapshot */
/**
 * @typedef {object} WorkspaceAdapter
 * @property {'fs'|'memory'} kind
 * @property {string} rootName
 * @property {string} workspaceId
 * @property {() => Promise<WorkspaceEntry[]>} listTree
 * @property {(path:string) => Promise<Snapshot>} readFile
 * @property {(path:string) => Promise<Blob>} readBlob
 * @property {(path:string, content:string, expectedRaw?:string) => Promise<Snapshot>} writeFile
 * @property {(path:string, content:string) => Promise<Snapshot>} createFile
 * @property {(path:string) => Promise<void>} createDirectory
 * @property {(from:string, to:string) => Promise<void>} moveEntry
 * @property {(path:string, options?:{recursive?: boolean}) => Promise<void>} deleteEntry
 * @property {(paths:string[]) => void} watchFiles
 * @property {(listener:(paths:string[]|null)=>void) => (()=>void)} subscribeChanges
 * @property {(listener:(status:string)=>void) => void} onStatus
 */
