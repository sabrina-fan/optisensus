import { dirname } from 'node:path'
import { isIdentifier } from '../access-policy.ts'
import type { AdapterContext } from './adapter-types.ts'
import { validateMigrationProjectMappings } from './guardrails-projects.ts'
import { readVerifiedSourceFile } from './catalog.ts'
import type { CatalogFile } from './catalog-types.ts'
import { filesUnder } from './catalog-classify.ts'
import { jsonObject } from './jm-snapshots.ts'
import { jmLibraryId, jmScope, jmTaskId, jmTaskScope } from './jm-ids.ts'
import { deterministicId, digestJson } from './util.ts'

export function needsProjectMapping(context: AdapterContext) {
  return context.deps.access !== undefined || context.projectMappings.length > 0
}

export async function jmProjectTarget(context: AdapterContext, sourceTaskId: string) {
  if (!needsProjectMapping(context)) {
    return { id: jmTaskId(sourceTaskId), scope: jmTaskScope(context, sourceTaskId) }
  }
  const { unit, projectMappings, deps } = context
  const matches = projectMappings.filter(
    (m) => m.workbench === 'jm' && m.sourceKind === unit.kind && m.sourceProjectId === unit.id,
  )
  const mapping = matches[0]
  if (!mapping) return null
  if (matches.length !== 1) throw new Error('MIGRATION_PROJECT_MAPPING_CONFLICT')
  if (!isIdentifier(mapping.projectId)) throw new Error('MIGRATION_PROJECT_MAPPING_INVALID')
  await validateMigrationProjectMappings({ access: deps.access, scope: context.scope, mappings: matches })
  const scope = { ...jmScope(context), projectId: mapping.projectId }
  const files = sourceFiles(unit.files)
  const id = deterministicId('jmt', digestJson({ scope, sourceTaskId, files }), 24)
  return { id, scope }
}

function sourceFiles(files: readonly CatalogFile[]) {
  return files
    .map(({ sourceKey, digest }) => ({ sourceKey, digest }))
    .sort((a, b) => a.sourceKey.localeCompare(b.sourceKey))
}

// 同一原库编号可以出现在不同来源，只有唯一对应的清单才能用于任务。
export function importedLibraryId(context: AdapterContext, sourceId: string, manifest: CatalogFile) {
  if (!needsProjectMapping(context)) return jmLibraryId(sourceId)
  const files = filesUnder(dirname(manifest.absolutePath), context.sourceFiles).filter(
    (f) => f.kind === 'jm-library',
  )
  return deterministicId(
    'jml',
    digestJson({ scope: jmScope(context), sourceId, files: sourceFiles(files) }),
    24,
  )
}

export async function referencedLibraryId(context: AdapterContext, sourceId: string) {
  if (!needsProjectMapping(context)) return jmLibraryId(sourceId)
  let match: CatalogFile | undefined
  const manifests = context.sourceFiles.filter(
    (file) =>
      file.kind === 'jm-library' &&
      file.name === 'template.json' &&
      !file.credentialBearing &&
      file.rejectedCode === null,
  )
  for (const file of manifests) {
    const data = jsonObject(await readVerifiedSourceFile(file))
    if (data?.id !== sourceId) continue
    if (match) return null
    match = file
  }
  return match ? importedLibraryId(context, sourceId, match) : null
}
