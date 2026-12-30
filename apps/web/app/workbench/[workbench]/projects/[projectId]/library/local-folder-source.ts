type Directory = FileSystemDirectoryHandle & {
  requestPermission(): Promise<PermissionState>
}

export const pickDirectory = (windowObject: Window) =>
  (windowObject as Window & { showDirectoryPicker?: () => Promise<Directory> }).showDirectoryPicker?.bind(
    windowObject,
  )

export async function scan(
  directory: FileSystemDirectoryHandle,
  signal: AbortSignal,
  path = directory.name,
): Promise<File[]> {
  const files: File[] = []
  for await (const entry of directory.values()) {
    signal.throwIfAborted()
    const relative = path + '/' + entry.name
    if (entry.kind === 'directory') {
      files.push(...(await scan(entry, signal, relative)))
    } else {
      const file = await entry.getFile()
      Object.defineProperty(file, 'webkitRelativePath', { value: relative })
      files.push(file)
    }
  }
  return files
}

// Only the handle is stored, scoped to this account and project. Restoration never scans.
export async function directoryStore(key: string, value?: Directory | null): Promise<Directory | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('cy-local-folders', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('handles')
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('handles', value === undefined ? 'readonly' : 'readwrite')
      const store = tx.objectStore('handles')
      const request = value === undefined ? store.get(key) : value ? store.put(value, key) : store.delete(key)
      tx.oncomplete = () => resolve(value === undefined ? request.result : undefined)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

export type FolderHandle = Directory
