import { importFbx } from './fbx-import.ts'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { LEGACY_FIXTURE, MANNEQUIN_FIXTURE, PROP_FIXTURE, BROKEN_FIXTURE } from './fixtures.ts'
import { MAX_STAGE_FILE_BYTES, type AssetKind } from './model.ts'
import { type ModelFile, parseExternal, prepareScene } from './model-scene.ts'

type ExpectedModel = { sha256?: string; bytes?: number }
export type LoadedModel = Awaited<ReturnType<typeof loadModelFiles>>

async function hash(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))
  return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('')
}
export async function identify(files: ModelFile[], expected: ExpectedModel = {}) {
  const bytes = validateFiles(files)
  const entries = await Promise.all(files.map(async (f) => [f.name, await hash(f.bytes)] as const))
  const sha256 =
    entries.length === 1
      ? entries[0]![1]
      : await hash(new TextEncoder().encode(JSON.stringify(entries.sort(([a], [b]) => (a < b ? -1 : 1)))))
  if (expected.sha256 !== undefined && expected.sha256 !== sha256)
    throw new Error('模型文件摘要与保存版本不一致')
  if (expected.bytes !== undefined && expected.bytes !== bytes)
    throw new Error('模型文件字节数与保存版本不一致')
  return { sha256, bytes }
}
function validateFiles(files: ModelFile[]) {
  const bytes = files.reduce((sum, f) => sum + f.bytes.length, 0)
  if (!bytes || files.some((f) => !f.bytes.length)) throw new Error('模型文件为空')
  if (bytes > MAX_STAGE_FILE_BYTES || files.length > 32)
    throw new Error('模型文件超过 512 KB 上限或超过 32 个文件')
  const names = new Set(files.map((f) => f.name.toLowerCase()))
  if (names.size !== files.length) throw new Error('文件名重复')
  return bytes
}
export async function loadModelFiles(files: ModelFile[], kind: AssetKind, expected: ExpectedModel = {}) {
  const identity = await identify(files, expected)
  const models = files.filter((f) => /\.(obj|fbx|glb)$/iu.test(f.name))
  const file = models[0]
  if (!file || models.length !== 1) throw new Error('请选择一个 FBX 或 OBJ 模型和配套文件')
  const known = [LEGACY_FIXTURE, PROP_FIXTURE].some((f) => f.sha256 === identity.sha256)
  const scene =
    identity.sha256 === MANNEQUIN_FIXTURE.sha256 && kind === 'character'
      ? (await new GLTFLoader().parseAsync(new Uint8Array(file.bytes).buffer, '')).scene
      : typeof Worker !== 'undefined' && /\.fbx$/iu.test(file.name)
        ? await importFbx(file, files)
        : await parseExternal(file, files, known)
  return { ...identity, ...prepareScene(scene, kind) }
}

export async function loadModelText(text: string, kind: AssetKind, expected: ExpectedModel = {}) {
  return loadModelFiles([{ name: 'input.obj', bytes: new TextEncoder().encode(text) }], kind, expected)
}
export async function fetchModel(sourceRef: string, kind: AssetKind, expected: ExpectedModel = {}) {
  const entry = [LEGACY_FIXTURE, MANNEQUIN_FIXTURE, PROP_FIXTURE, BROKEN_FIXTURE].find(
    (f) => f.path === sourceRef && f.kind === kind,
  )
  if (!entry || expected.sha256 !== entry.sha256 || expected.bytes !== entry.bytes)
    throw new Error('模型来源、字节数或摘要与保存版本不一致')
  const response = await fetch(sourceRef, { cache: 'no-store', redirect: 'error' })
  if (!response.ok) throw new Error(`模型文件请求失败（HTTP ${response.status}）`)
  return loadModelFiles(
    [{ name: sourceRef, bytes: new Uint8Array(await response.arrayBuffer()) }],
    kind,
    expected,
  )
}
