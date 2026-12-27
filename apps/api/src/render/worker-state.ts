import { randomBytes } from 'node:crypto'
import { constants as fsConstants, type Stats } from 'node:fs'
import { chmod, link, lstat, mkdir, open, unlink, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import { RenderError, renderFail } from './errors.ts'
import { isSandboxOwnerScope } from './sandbox-config.ts'

const WORKER_STATE_DIR_NAME = '.render-worker'
const OWNER_SCOPE_FILE = 'owner-scope'

export function workerStateDir(workRoot: string): string {
  return join(workRoot, WORKER_STATE_DIR_NAME)
}

export function workerOwnerScopePath(workRoot: string): string {
  return join(workerStateDir(workRoot), OWNER_SCOPE_FILE)
}

function scopeFail(detail: string): never {
  return renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程 owner scope 状态无效', detail)
}

function assertPrivateStateDir(info: Stats): void {
  const uid = process.getuid?.()
  if (!info.isDirectory() || info.isSymbolicLink() || (uid !== undefined && info.uid !== uid)) {
    renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程状态目录归属错误', 'WORKER_STATE_CORRUPT')
  }
}

export async function ensureWorkerStateDir(workRoot: string): Promise<void> {
  const stateDir = workerStateDir(workRoot)
  try {
    await mkdir(stateDir, { recursive: true, mode: 0o700 })
    assertPrivateStateDir(await lstat(stateDir))
    await chmod(stateDir, 0o700)
  } catch (error) {
    if (error instanceof RenderError) throw error
    renderFail('RENDER_SANDBOX_UNAVAILABLE', '无法建立渲染工作进程状态目录', 'WORKER_STATE_IO')
  }
}

async function openScopeHandle(workRoot: string, missingOk: boolean): Promise<FileHandle | undefined> {
  try {
    return await open(
      workerOwnerScopePath(workRoot),
      fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK,
    )
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code
    if (code === 'ENOENT' && missingOk) return undefined
    if (code === 'ENOENT') return scopeFail('WORKER_SCOPE_MISSING')
    if (code === 'ELOOP') return scopeFail('WORKER_SCOPE_CORRUPT')
    return scopeFail('WORKER_SCOPE_IO')
  }
}

function assertPrivateScopeFile(info: Stats): void {
  const uid = process.getuid?.()
  if (!info.isFile() || (info.mode & 0o077) !== 0 || (uid !== undefined && info.uid !== uid)) {
    scopeFail('WORKER_SCOPE_CORRUPT')
  }
}

function parseScopeContent(raw: string): string | undefined {
  if (!raw.endsWith('\n')) return undefined
  const scope = raw.slice(0, -1)
  return isSandboxOwnerScope(scope) ? scope : undefined
}

async function readOwnerScopeFile(workRoot: string, missingOk: boolean): Promise<string | undefined> {
  const handle = await openScopeHandle(workRoot, missingOk)
  if (handle === undefined) return undefined
  try {
    assertPrivateScopeFile(await handle.stat())
    const scope = parseScopeContent(await handle.readFile('utf8'))
    if (scope === undefined) return scopeFail('WORKER_SCOPE_CORRUPT')
    return scope
  } catch (error) {
    if (error instanceof RenderError) throw error
    return scopeFail('WORKER_SCOPE_IO')
  } finally {
    await handle.close().catch(() => undefined)
  }
}

export async function readWorkerOwnerScope(workRoot: string): Promise<string> {
  const scope = await readOwnerScopeFile(workRoot, false)
  if (scope === undefined) return scopeFail('WORKER_SCOPE_MISSING')
  return scope
}

async function writeOwnerScopeTemp(workRoot: string, scope: string): Promise<string> {
  const temp = join(
    workerStateDir(workRoot),
    `.owner-scope.${process.pid}.${randomBytes(4).toString('hex')}.tmp`,
  )
  let created = false
  try {
    const handle = await open(temp, 'wx', 0o600)
    created = true
    try {
      await handle.writeFile(`${scope}\n`, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    return temp
  } catch (error) {
    if (created) await unlink(temp).catch(() => undefined)
    throw error
  }
}

export async function ensureWorkerOwnerScope(workRoot: string): Promise<string> {
  const existing = await readOwnerScopeFile(workRoot, true)
  if (existing !== undefined) return existing
  await ensureWorkerStateDir(workRoot)
  const scope = randomBytes(32).toString('hex')
  let temp: string | undefined
  try {
    temp = await writeOwnerScopeTemp(workRoot, scope)
    await link(temp, workerOwnerScopePath(workRoot))
    return scope
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === 'EEXIST') {
      return readWorkerOwnerScope(workRoot)
    }
    return scopeFail('WORKER_SCOPE_IO')
  } finally {
    if (temp !== undefined) await unlink(temp).catch(() => undefined)
  }
}
