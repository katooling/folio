const protectedNames = new Set(['.git', '.hg', '.svn', 'node_modules', '.ds_store', 'thumbs.db'])

export const protectedName = name => protectedNames.has(name.toLowerCase())
export const basename = path => path.split('/').at(-1) || ''
export const dirname = path => path.slice(0, Math.max(0, path.lastIndexOf('/')))
export const join = (folder, name) => folder ? folder + '/' + name : name
export const isPage = path => /\.md$/i.test(path)
export const indexPath = folder => join(folder, 'index.md')
export const isBundleIndex = path => Boolean(dirname(path)) && /^index\.md$/i.test(basename(path))
export const canPromote = path => isPage(path) && !/^index\.md$/i.test(basename(path)) && !/^readme\.md$/i.test(path)
export const folderForPage = path => path.replace(/\.md$/i, '')
export const isSystemFile = name => /^(?:\.ds_store|thumbs\.db)$/i.test(name)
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

const imageTypes = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml',
}
const imageExtensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' }
const extensionOf = name => (name || '').split('.').length > 1 ? name.split('.').at(-1).toLowerCase() : ''

export function isImageFile(file) {
  return file.type.startsWith('image/') || Object.hasOwn(imageTypes, extensionOf(file.name))
}

export function clipboardImages(data) {
  if (!data) return []
  const files = Array.from(data.files || []).filter(isImageFile)
  return files.length ? files : Array.from(data.items || []).filter(item => item.kind === 'file')
    .map(item => item.getAsFile()).filter(file => file && isImageFile(file))
}

export function checkedImage(blob, extension = extensionOf(blob.name)) {
  const mime = blob.type.toLowerCase()
  const type = mime && mime !== 'application/octet-stream' ? mime : imageTypes[extension]
  if (!Object.hasOwn(imageExtensions, type) || (Object.hasOwn(imageTypes, extension) && imageTypes[extension] !== type)) {
    throw new Error('Choose a PNG, JPEG, WebP, GIF, or SVG image.')
  }
  if (!blob.size) throw new Error('This image file is empty.')
  if (blob.size > 15 * 1024 * 1024) throw new Error('Images must be 15 MB or smaller.')
  return { blob: blob.type === type ? blob : blob.slice(0, blob.size, type), extension: imageExtensions[type] }
}

export function writableAsset(path, blob) {
  const parts = pathParts(path)
  const extension = extensionOf(basename(path))
  if (parts.at(-2) !== 'assets' || !Object.hasOwn(imageTypes, extension)) throw new Error('Choose an image path inside assets/.')
  return checkedImage(blob, extension).blob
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
 * @property {(path:string, blob:Blob) => Promise<void>} writeBinary
 * @property {(path:string, content:string, expectedRaw?:string) => Promise<Snapshot>} writeFile
 * @property {(path:string, content:string) => Promise<Snapshot>} createFile
 * @property {(path:string) => Promise<void>} createDirectory
 * @property {(from:string, to:string) => Promise<void>} moveEntry
 * @property {(path:string, options?:{recursive?: boolean}) => Promise<void>} deleteEntry
 * @property {(paths:string[]) => void} watchFiles
 * @property {(listener:(paths:string[]|null)=>void) => (()=>void)} subscribeChanges
 * @property {(listener:(status:string)=>void) => void} onStatus
 */
