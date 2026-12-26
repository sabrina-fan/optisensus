import { chmod, chown, lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { renderFail } from './errors.ts'
import type { SandboxMount } from './sandbox-types.ts'

const OWNER_DIR_MODE = 0o700
const OWNER_FILE_READ = 0o400
const OWNER_FILE_WRITE = 0o200
const OWNER_MASK = 0o700

export type MountIdentity = {
  uid: number
  gid: number
}

function mountFailure(mount: SandboxMount): never {
  return renderFail('RENDER_SANDBOX_UNAVAILABLE', '沙箱挂载目录不可用', `MOUNT:${mount.hostPath}`)
}

function identityFailure(mount: SandboxMount): never {
  return renderFail(
    'RENDER_SANDBOX_UNAVAILABLE',
    '沙箱挂载属主与容器运行身份不一致',
    `MOUNT:identity:${mount.hostPath}`,
  )
}

function fileMode(mode: number, readOnly: boolean): number {
  const owner = mode & OWNER_MASK
  return readOnly ? owner | OWNER_FILE_READ : owner | OWNER_FILE_READ | OWNER_FILE_WRITE
}

async function alignIdentity(path: string, identity: MountIdentity, mount: SandboxMount): Promise<void> {
  const info = await lstat(path).catch(() => mountFailure(mount))
  if (info.isSymbolicLink()) return
  if (info.uid === identity.uid && info.gid === identity.gid) return
  await chown(path, identity.uid, identity.gid).catch(() => identityFailure(mount))
  const aligned = await lstat(path).catch(() => mountFailure(mount))
  if (aligned.uid !== identity.uid || aligned.gid !== identity.gid) identityFailure(mount)
}

async function prepareEntry(
  path: string,
  readOnly: boolean,
  mount: SandboxMount,
  identity: MountIdentity | undefined,
): Promise<void> {
  const info = await lstat(path).catch(() => {
    mountFailure(mount)
  })
  if (info.isSymbolicLink()) return
  if (info.isDirectory()) {
    if (identity !== undefined) await alignIdentity(path, identity, mount)
    await chmod(path, OWNER_DIR_MODE).catch(() => mountFailure(mount))
    const entries = await readdir(path, { withFileTypes: true }).catch(() => mountFailure(mount))
    for (const entry of entries) {
      await prepareEntry(join(path, entry.name), readOnly, mount, identity)
    }
    return
  }
  if (!info.isFile()) return
  if (identity !== undefined) await alignIdentity(path, identity, mount)
  await chmod(path, fileMode(info.mode, readOnly)).catch(() => mountFailure(mount))
}

async function prepareMount(mount: SandboxMount, identity: MountIdentity | undefined): Promise<void> {
  const info = await lstat(mount.hostPath).catch(() => undefined)
  if (info === undefined || !info.isDirectory()) mountFailure(mount)
  await prepareEntry(mount.hostPath, mount.readOnly, mount, identity)
}

export async function prepareDockerMounts(
  mounts: readonly SandboxMount[],
  identity?: MountIdentity,
): Promise<void> {
  for (const mount of mounts) await prepareMount(mount, identity)
}
