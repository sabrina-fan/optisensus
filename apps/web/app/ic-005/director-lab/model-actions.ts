import type { FixtureModel } from './fixtures.ts'
import type { LoadedModel } from './model-loader.ts'
import { fetchModel, loadModelText } from './model-loader.ts'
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

export async function importLocalModelText(params: {
  document: LabDocument
  runtime: RuntimeTable
  fileName: string
  text: string
}): Promise<LocalImportOutcome> {
  const current = projectOf(params.document)
  const missing = current.assets.find(
    (asset) => asset.source === 'local' && params.runtime[asset.id]?.status === 'missing',
  )
  if (missing) {
    const loaded = await loadModelText(params.text, missing.kind, {
      ...(missing.sha256 === undefined ? {} : { sha256: missing.sha256 }),
      ...(missing.bytes === undefined ? {} : { bytes: missing.bytes }),
    })
    return { mode: 'reimport', asset: missing, loaded }
  }
  const loaded = await loadModelText(params.text, 'model')
  const added = addLocalModel(current, {
    fileName: params.fileName,
    bytes: loaded.bytes,
    sha256: loaded.sha256,
  })
  return {
    mode: 'import',
    asset: added.asset,
    loaded,
    document: applyDirectorProject(params.document, added.project),
  }
}
