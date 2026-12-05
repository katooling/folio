import { basename, dirname, diskChanged, exists, isMissing, join, notFound, pathParts, protectedName, sortEntries, visibleName, writableText } from './adapter.js'

const permission = { mode: 'readwrite' }
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

export const supportsDisk = () => isSecureContext && typeof globalThis.showDirectoryPicker === 'function'
export const chooseDirectory = () => globalThis.showDirectoryPicker({ id: 'folio-workspace', ...permission })
export const queryDirectory = handle => handle.queryPermission(permission)
export const requestDirectory = handle => handle.requestPermission(permission)

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('folio-db', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('handles')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function stored(db, key) {
  return new Promise((resolve, reject) => {
    const request = db.transaction('handles').objectStore('handles').get(key)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function savedDirectory() {
  const db = await openDatabase()
  try { return await stored(db, 'latest') }
  finally { db.close() }
}

export async function rememberDirectory(handle) {
  const db = await openDatabase()
  try {
    const key = 'folders:' + handle.name
    const known = await stored(db, key) || []
    const matching = await Promise.all(known.map(entry => handle.isSameEntry(entry.handle).catch(() => false)))
    const match = known[matching.indexOf(true)]
    const entry = { handle, id: match?.id || crypto.randomUUID() }
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('handles', 'readwrite')
      const store = transaction.objectStore('handles')
      if (!match) store.put([...known, entry], key)
      store.put(entry, 'latest')
      transaction.oncomplete = resolve
      transaction.onabort = () => reject(transaction.error)
    })
    return entry
  } finally { db.close() }
}

async function find(directory, name) {
  try { return await directory.getFileHandle(name) }
  catch (error) {
    if (isMissing(error)) return undefined
    if (error.name === 'TypeMismatchError') return directory.getDirectoryHandle(name)
    throw error
  }
}

async function directoryAt(root, path) {
  let directory = root
  for (const part of pathParts(path, true)) directory = await directory.getDirectoryHandle(part)
  return directory
}

async function snapshot(handle, path) {
  const file = await handle.getFile()
  return { path, content: decoder.decode(await file.arrayBuffer()), lastModified: file.lastModified }
}

async function writeAtomic(handle, content) {
  const stream = await handle.createWritable()
  try {
    await stream.write(content)
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => {})
    throw error
  }
}

async function diskInventory(handle, relative = '', files = new Map(), hashFiles = true) {
  if (relative && protectedName(handle.name)) throw new Error('The folder contains protected entries.')
  if (handle.kind === 'directory') {
    files.set(relative, { directory: true })
    for await (const child of handle.values()) await diskInventory(child, join(relative, child.name), files, hashFiles)
  } else {
    const file = await handle.getFile()
    const hash = hashFiles ? await crypto.subtle.digest('SHA-256', await file.arrayBuffer()) : new ArrayBuffer(0)
    files.set(relative, { file, hash: Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('') })
  }
  return files
}

function sameInventory(first, second) {
  return first.size === second.size && [...first].every(([path, item]) => {
    const other = second.get(path)
    return other && item.directory === other.directory && item.hash === other.hash
  })
}

export class FsAccessAdapter {
  kind = 'fs'
  #root
  #watched = new Set()
  #baseline = new Map()
  #status = () => {}
  #listener = null

  constructor(handle, id) {
    this.#root = handle
    this.workspaceId = id
    this.rootName = handle.name
  }

  async listTree() {
    const visit = async (directory, folder) => {
      const items = []
      for await (const child of directory.values()) {
        if (!visibleName(child.name, child.kind)) continue
        const path = join(folder, child.name)
        if (child.kind === 'file') items.push({ path, name: child.name, kind: child.kind })
        else items.push(visit(child, path).then(children => ({ path, name: child.name, kind: child.kind, children })))
      }
      return (await Promise.all(items)).sort(sortEntries)
    }
    return visit(this.#root, '')
  }

  async #file(path) {
    pathParts(path)
    const directory = await directoryAt(this.#root, dirname(path))
    return directory.getFileHandle(basename(path))
  }

  async readFile(path) {
    const result = await snapshot(await this.#file(path), path)
    if (this.#watched.has(path) && !this.#baseline.has(path)) this.#baseline.set(path, result)
    return result
  }

  async readBlob(path) { return (await this.#file(path)).getFile() }

  async writeFile(path, content, expectedRaw) {
    writableText(path)
    const handle = await this.#file(path)
    const current = await snapshot(handle, path)
    if (current.content === content) return current
    if (expectedRaw !== undefined && current.content !== expectedRaw) throw diskChanged()
    await writeAtomic(handle, content)
    const file = await handle.getFile()
    const result = { path, content, lastModified: file.lastModified }
    if (this.#watched.has(path)) this.#baseline.set(path, result)
    return result
  }

  async createFile(path, content) {
    writableText(path)
    const parent = await directoryAt(this.#root, dirname(path))
    const name = basename(path)
    if (await find(parent, name)) throw exists(path)
    const handle = await parent.getFileHandle(name, { create: true })
    if ((await handle.getFile()).size) throw exists(path)
    try { await writeAtomic(handle, content) }
    catch (error) {
      const owned = await find(parent, name).catch(() => undefined)
      if (owned?.kind === 'file' && await owned.isSameEntry(handle).catch(() => false) && (await owned.getFile().catch(() => null))?.size === 0) {
        await parent.removeEntry(name).catch(() => {})
      }
      throw error
    }
    return snapshot(handle, path)
  }

  async createDirectory(path) {
    pathParts(path)
    const parent = await directoryAt(this.#root, dirname(path))
    if (await find(parent, basename(path))) throw exists(path)
    await parent.getDirectoryHandle(basename(path), { create: true })
  }

  async moveEntry(from, to) {
    pathParts(from)
    pathParts(to)
    if (from === to) return
    if (to.startsWith(from + '/')) throw new Error('A folder cannot move inside itself.')
    const parent = await directoryAt(this.#root, dirname(from))
    const destinationParent = await directoryAt(this.#root, dirname(to))
    const name = basename(from)
    const destinationName = basename(to)
    const source = await find(parent, name)
    if (!source) throw notFound(from)
    if (await find(destinationParent, destinationName)) throw exists(to)
    if (source.kind === 'file') {
      writableText(from)
      writableText(to)
      if (typeof source.move === 'function') {
        try { await source.move(destinationParent, destinationName); return }
        catch (error) {
          if (!await find(parent, name) || await find(destinationParent, destinationName)) throw error
        }
      }
    }
    const before = await diskInventory(source)
    if (await find(destinationParent, destinationName)) throw exists(to)
    let destination
    try {
      if (source.kind === 'file') {
        destination = await destinationParent.getFileHandle(destinationName, { create: true })
        if ((await destination.getFile()).size) throw exists(to)
        await writeAtomic(destination, before.get('').file)
      } else {
        destination = await destinationParent.getDirectoryHandle(destinationName, { create: true })
        for await (const child of destination.values()) throw exists(join(to, child.name))
        for (const [path, item] of before) {
          if (!path) continue
          const target = await directoryAt(destination, dirname(path))
          const name = basename(path)
          if (await find(target, name)) throw exists(join(to, path))
          if (item.directory) await target.getDirectoryHandle(name, { create: true })
          else await writeAtomic(await target.getFileHandle(name, { create: true }), item.file)
        }
      }
      if (!sameInventory(before, await diskInventory(destination)) || !sameInventory(before, await diskInventory(source))) {
        throw new Error('The source or destination changed during verification.')
      }
    } catch (error) {
      throw new Error(`Move incomplete. The original was preserved. Check the destination before retrying. ${error.message}`)
    }
    await parent.removeEntry(name, { recursive: source.kind === 'directory' })
  }

  async deleteEntry(path, { recursive = false } = {}) {
    pathParts(path)
    const parent = await directoryAt(this.#root, dirname(path))
    const name = basename(path)
    const handle = await find(parent, name)
    if (!handle) throw notFound(path)
    if (handle.kind === 'file') writableText(path)
    else if (recursive) await diskInventory(handle, '', new Map(), false)
    await parent.removeEntry(name, { recursive })
  }

  watchFiles(paths) {
    this.#watched = new Set(paths)
    for (const path of this.#baseline.keys()) if (!this.#watched.has(path)) this.#baseline.delete(path)
  }
  onStatus(listener) { this.#status = listener }

  subscribeChanges(listener) {
    this.#listener?.()
    let observer
    let stopped = false
    let batch
    let polling = false
    const changed = new Set()
    const reported = new Set()
    const fallback = () => {
      observer?.disconnect()
      observer = undefined
      if (!stopped) this.#status('Polling')
    }
    this.#status('Polling')
    if (typeof globalThis.FileSystemObserver === 'function') {
      try {
        observer = new FileSystemObserver(records => {
          if (stopped) return
          for (const record of records) {
            if (record.type === 'errored' || record.type === 'unknown') { fallback(); listener(null); return }
            for (const parts of [record.relativePathComponents, record.relativePathMovedFrom]) {
              if (!parts || parts.some(protectedName)) continue
              const path = parts.join('/')
              changed.add(path)
              reported.add(path)
            }
          }
          if (!batch && changed.size) batch = setTimeout(() => {
            batch = undefined
            const paths = [...changed]
            changed.clear()
            listener(paths)
          }, 80)
        })
        const current = observer
        void current.observe(this.#root, { recursive: true }).then(() => {
          if (stopped || observer !== current) current.disconnect()
          else this.#status('Watching')
        }, fallback)
      } catch { fallback() }
    }
    const poll = async () => {
      if (stopped || polling) return
      polling = true
      const updates = []
      try {
        const paths = [...this.#watched]
        for (let index = 0; index < paths.length; index += 20) {
          const group = paths.slice(index, index + 20)
          await Promise.all(group.map(async path => {
            const before = this.#baseline.get(path)
            let after
            try { after = await this.readFile(path) }
            catch (error) {
              if (isMissing(error)) after = null
              else if (error.name === 'NotAllowedError' || error.name === 'SecurityError') throw error
              else return
            }
            if (!this.#watched.has(path) || stopped) return
            this.#baseline.set(path, after)
            if (before !== undefined && (before?.content !== after?.content || before?.lastModified !== after?.lastModified)) updates.push(path)
          }))
        }
        if (stopped) return
        if (observer && updates.some(path => !reported.has(path))) fallback()
        reported.clear()
        this.#status(observer ? 'Watching' : 'Polling')
        if (updates.length) listener(updates)
      } catch { if (!stopped) this.#status('Reconnect') }
      finally { polling = false }
    }
    const timer = setInterval(poll, 2000)
    const focus = () => { listener(null); void poll() }
    globalThis.addEventListener('focus', focus)
    const stop = () => {
      stopped = true
      clearTimeout(batch)
      clearInterval(timer)
      fallback()
      globalThis.removeEventListener('focus', focus)
    }
    this.#listener = stop
    return stop
  }
}
