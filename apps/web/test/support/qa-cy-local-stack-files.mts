import { createHash } from 'node:crypto'
import { lstat, readdir, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import type { RuntimeManifest } from '../../../../tools/dev/integration/runtime-files.mts'

export function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
}

export async function waitHealthy(
  url: string,
  accept: (response: Response) => Promise<boolean> | boolean,
  timeoutMs: number,
  headers?: Record<string, string>,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let last = 'no-response'
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {
        ...(headers === undefined ? {} : { headers }),
        signal: AbortSignal.timeout(2000),
      })
      const text = await response.text()
      if (
        response.ok &&
        (await accept(new Response(text, { status: response.status, headers: response.headers })))
      ) {
        return
      }
      last = `${response.status} ${text.slice(0, 200)}`
    } catch (error) {
      last = error instanceof Error ? error.message : String(error)
    }
    await sleep(200)
  }
  throw new Error(`本地栈服务未就绪 ${url}: ${last}`)
}

export async function walkFiles(baseDir: string): Promise<{ path: string; size: number; sha256: string }[]> {
  const out: { path: string; size: number; sha256: string }[] = []
  async function walk(dir: string): Promise<void> {
    let entries: string[] = []
    try {
      entries = await readdir(dir)
    } catch {
      return
    }
    for (const name of entries.sort()) {
      const full = join(dir, name)
      const info = await lstat(full)
      if (info.isDirectory()) {
        await walk(full)
      } else if (info.isFile()) {
        const bytes = await readFile(full)
        out.push({
          path: relative(baseDir, full),
          size: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        })
      }
    }
  }
  await walk(baseDir)
  return out
}

export async function storageFactsFor(
  workspace: string,
  manifest: RuntimeManifest,
  expectedDigests: readonly string[] = [],
): Promise<Record<string, unknown>> {
  const storageRoot = resolve(workspace, manifest.storageRoot)
  const files = await walkFiles(storageRoot)
  const shaSet = new Set(files.map((file) => file.sha256))
  const matched = expectedDigests.filter((digest) => shaSet.has(digest))
  const tmpRoot = resolve(workspace, manifest.tmpDir)
  const tmpFiles = await walkFiles(tmpRoot)
  return {
    storageRootRelative: manifest.storageRoot,
    storageObjectFiles: files.length,
    storageBytes: files.reduce((sum, file) => sum + file.size, 0),
    storageFileDigests: files
      .slice(0, 12)
      .map((file) => ({ path: file.path.slice(0, 80), size: file.size, sha256: file.sha256 })),
    expectedDigestCount: expectedDigests.length,
    expectedDigestMatched: matched.length,
    expectedDigestMissing: expectedDigests.filter((digest) => !shaSet.has(digest)),
    runtimeTmpFiles: tmpFiles.length,
  }
}

export async function cleanupFactsFor(
  root: string,
  workspace: string,
  manifest: RuntimeManifest,
): Promise<Record<string, unknown>> {
  const storageRoot = resolve(workspace, manifest.storageRoot)
  const files = await walkFiles(storageRoot)
  return {
    workspaceRelative: relative(root, workspace),
    storageObjectFilesBeforeClose: files.length,
    tempFilesBeforeClose: (await walkFiles(resolve(workspace, manifest.tmpDir))).length,
  }
}
