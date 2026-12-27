import type { ModelFile } from './model-scene.ts'
import type { FixtureModel } from './fixtures.ts'
import type { LoadedModel } from './model-loader.ts'
import { fetchModel, identify, loadModelFiles } from './model-loader.ts'
import { applyDirectorProject, projectOf } from './document.ts'
import type { DirectorAsset, LabDocument } from './model.ts'
import { addFixtureModel, addLocalModel } from './project.ts'

import type { RuntimeTable } from './capture.ts'

export type FixtureLoadOutcome = {
  document: LabDocument
  asset: DirectorAsset
  loaded: LoadedModel
}

export type LocalImportOutcome =
  | { mode: 'reimport'; asset: DirectorAsset; loaded: LoadedModel }
  | { mode: 'import'; asset: DirectorAsset; loaded: LoadedModel; document: LabDocument }

function expectedFixture(fixture: FixtureModel): { sha256: string; bytes: number } {
  return { sha256: fixture.sha256, bytes: fixture.bytes }
}

export async function fetchFixtureModel(fixture: FixtureModel): Promise<LoadedModel> {
  return fetchModel(fixture.path, fixture.kind, expectedFixture(fixture))
}

export async function loadFixtureIntoDocument(
  document: LabDocument,
  fixture: FixtureModel,
): Promise<FixtureLoadOutcome> {
  const loaded = await fetchFixtureModel(fixture)
  const current = projectOf(document)
  const added = addFixtureModel(current, fixture)
  return {
    document: applyDirectorProject(document, added.project),
    asset: added.asset,
    loaded,
  }
}

export async function importLocalModel(params: {
  document: LabDocument
  runtime: RuntimeTable
  fileName: string
  files: ModelFile[]
}): Promise<LocalImportOutcome> {
  const { fileName, files } = params
  if (!/\.(fbx|obj)$/iu.test(fileName)) throw new Error('仅支持 FBX / OBJ 模型文件')
  const current = projectOf(params.document)
  const { bytes, sha256 } = await identify(files)
  const missing = current.assets.filter(
    (asset) => asset.source === 'local' && params.runtime[asset.id]?.status === 'missing',
  )
  const match = missing.find((a) => a.sha256 === sha256)
  if (missing.length && !match) throw new Error('模型文件摘要与保存版本不一致')
  if (
    match &&
    (match.bytes !== bytes || match.mimeType !== (/\.fbx$/iu.test(fileName) ? 'model/fbx' : 'model/obj'))
  )
    throw new Error('模型字节数或格式与保存版本不一致')
  const loaded = await loadModelFiles(files, 'model', match)
  if (match) return { mode: 'reimport', asset: match, loaded }
  const added = addLocalModel(current, { fileName, bytes, sha256 })
  return {
    mode: 'import',
    asset: added.asset,
    loaded,
    document: applyDirectorProject(params.document, added.project),
  }
}
