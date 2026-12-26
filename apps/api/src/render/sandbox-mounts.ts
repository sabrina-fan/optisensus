import { chmod, lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { renderFail } from './errors.ts'
import type { SandboxMount } from './sandbox-types.ts'

const OWNER_DIR_MODE = 0o700
const OWNER_FILE_READ = 0o400
const OWNER_FILE_WRITE = 0o200
const OWNER_MASK = 0o700

function mountFailure(mount: SandboxMount): never {
  return renderFail('RENDER_SANDBOX_UNAVAILABLE', '沙箱挂载目录不可用', `MOUNT:${mount.hostPath}`)
}

function fileMode(mode: number, readOnly: boolean): number {
  const owner = mode & OWNER_MASK
  return readOnly ? owner | OWNER_FILE_READ : owner | OWNER_FILE_READ | OWNER_FILE_WRITE
}

async function prepareEntry(path: string, readOnly: boolean, mount: SandboxMount): Promise<void> {
  const info = await lstat(path).catch(() => {
    mountFailure(mount)
  })
  if (info.isSymbolicLink()) return
  if (info.isDirectory()) {
    await chmod(path, OWNER_DIR_MODE).catch(() => mountFailure(mount))
    const entries = await readdir(path, { withFileTypes: true }).catch(() => mountFailure(mount))
    for (const entry of entries) {
      await prepareEntry(join(path, entry.name), readOnly, mount)
    }
    return
  }
  if (!info.isFile()) return
  await chmod(path, fileMode(info.mode, readOnly)).catch(() => mountFailure(mount))
}

async function prepareMount(mount: SandboxMount): Promise<void> {
  const info = await lstat(mount.hostPath).catch(() => undefined)
  if (info === undefined || !info.isDirectory()) mountFailure(mount)
  await prepareEntry(mount.hostPath, mount.readOnly, mount)
}

export async function prepareDockerMounts(mounts: readonly SandboxMount[]): Promise<void> {
  for (const mount of mounts) await prepareMount(mount)
}
