import { readdir, stat } from 'node:fs/promises'
import { connect } from 'node:net'
import { join } from 'node:path'
import type { DrillState } from './state.mts'

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

export async function findFileByName(root: string, name: string): Promise<string | undefined> {
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return undefined
  }
  for (const entry of entries) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) {
      const found = await findFileByName(path, name)
      if (found !== undefined) return found
    } else if (entry.name === name) {
      return path
    }
  }
  return undefined
}

export async function objectPathBySha(state: DrillState, sha256: string): Promise<string | undefined> {
  return findFileByName(state.env.storageRoot, sha256)
}

export async function countFilesRecursive(root: string): Promise<number> {
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return 0
  }
  let count = 0
  for (const entry of entries) {
    if (entry.isDirectory()) count += await countFilesRecursive(join(root, entry.name))
    else count += 1
  }
  return count
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export async function portOpen(port: number): Promise<boolean> {
  return new Promise((resolvePort) => {
    const socket = connect({ host: '127.0.0.1', port })
    let settled = false
    const finish = (open: boolean): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolvePort(open)
    }
    socket.setTimeout(400)
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
    socket.once('timeout', () => finish(false))
  })
}
