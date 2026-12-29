import { lstat, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { AdapterContext } from './adapter-types.ts'
import { fileOf } from './adapter-types.ts'

async function journalPresent(path: string): Promise<boolean> {
  try {
    const info = await lstat(path)
    return !info.isFile() || info.size > 0
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOENT'
  }
}

// SQLite 的 WAL 格式即使已完整 checkpoint，也需要文件系统提供只读快照环境。
export async function withIcSnapshot<T>(
  context: AdapterContext,
  bytes: Buffer,
  read: (db: DatabaseSync) => Promise<T>,
): Promise<T> {
  const path = fileOf(context.unit).absolutePath
  const hasJournal = context.sourceFiles.some(
    (file) =>
      (file.absolutePath === path + '-wal' || file.absolutePath === path + '-journal') &&
      (file.bytes > 0 || file.rejectedCode !== null),
  )
  if (hasJournal || (await journalPresent(path + '-wal')) || (await journalPresent(path + '-journal')))
    throw Object.assign(new Error('IC_CHECKPOINT_REQUIRED'), { code: 'IC_CHECKPOINT_REQUIRED' })
  const directory = await mkdtemp(join(context.paths.objectStoreDir, 'sqlite-'))
  const copy = join(directory, 'source.sqlite')
  try {
    await writeFile(copy, bytes, { mode: 0o600, flag: 'wx' })
    const db = new DatabaseSync(copy, { readOnly: true })
    try {
      return await read(db)
    } finally {
      db.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
