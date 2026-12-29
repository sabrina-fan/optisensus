import { dirname } from 'node:path'
import type { CatalogFile, CatalogResult, CatalogUnit } from './catalog-types.ts'
import { candidatesOf, filesUnder, isSqlite, makeUnit, standaloneKind, zipUnit } from './catalog-classify.ts'
import { collectSources, markRejected } from './catalog-scan.ts'
import {
  assertVerifiedSourceHandleUnchanged,
  openVerifiedSourceHandle,
  readVerifiedSourceFile,
} from './catalog-source.ts'
import type { MigrationSourceKind } from './types.ts'
import { digestJson } from './util.ts'

export { assertVerifiedSourceHandleUnchanged, openVerifiedSourceHandle, readVerifiedSourceFile }

function claimCandidates(
  files: readonly CatalogFile[],
  parsed: ReadonlyMap<string, unknown>,
): { units: CatalogUnit[]; claimed: Set<string> } {
  const claimed = new Set<string>()
  const units: CatalogUnit[] = []
  for (const candidate of candidatesOf(files, parsed)) {
    const available = [
      ...new Set(candidate.directories.flatMap((directory) => filesUnder(directory, files))),
    ].filter((file) => !claimed.has(file.sourceKey))
    if (available.length === 0) continue
    for (const file of available) claimed.add(file.sourceKey)
    const manifest =
      (candidate.manifest === null
        ? undefined
        : available.find((file) => file.sourceKey === candidate.manifest?.sourceKey)) ??
      candidate.manifest ??
      available[0] ??
      null
    units.push(makeUnit(candidate.kind, available, candidate.directories[0] ?? null, manifest))
  }
  return { units, claimed }
}

async function classifyUnclaimed(file: CatalogFile): Promise<CatalogUnit> {
  if (file.rejectedCode !== null) {
    return makeUnit('raw-file', [file], dirname(file.absolutePath), file)
  }
  let data: Buffer
  try {
    data = await readVerifiedSourceFile(file)
  } catch (error) {
    const rejected = markRejected(file, error)
    return makeUnit('raw-file', [rejected], dirname(rejected.absolutePath), rejected)
  }
  if (file.extension === 'zip') return zipUnit(file, data)
  if (await isSqlite(file, data)) {
    return makeUnit('ic-sqlite', [{ ...file, kind: 'ic-sqlite' }], dirname(file.absolutePath), file)
  }
  const kind = standaloneKind(file)
  return makeUnit(kind, [{ ...file, kind }], dirname(file.absolutePath), file)
}

function kindMapsOf(units: readonly CatalogUnit[]): {
  kinds: Map<string, MigrationSourceKind>
  credentials: Map<string, boolean>
} {
  const kinds = new Map<string, MigrationSourceKind>()
  const credentials = new Map<string, boolean>()
  for (const unit of units) {
    for (const file of unit.files) {
      kinds.set(file.sourceKey, unit.kind)
      credentials.set(file.sourceKey, file.credentialBearing)
    }
  }
  return { kinds, credentials }
}

export async function catalogSources(sources: readonly string[]): Promise<CatalogResult> {
  const collected = await collectSources(sources)
  const claimedResult = claimCandidates(collected.files, collected.parsed)
  const units = [...claimedResult.units]
  for (const file of collected.files) {
    if (claimedResult.claimed.has(file.sourceKey)) continue
    units.push(await classifyUnclaimed(file))
    claimedResult.claimed.add(file.sourceKey)
  }
  const maps = kindMapsOf(units)
  const files = collected.files.map((file) => ({
    ...file,
    kind: maps.kinds.get(file.sourceKey) ?? file.kind,
    credentialBearing: maps.credentials.get(file.sourceKey) ?? file.credentialBearing,
  }))
  const sourceDigest = digestJson(
    files
      .map((file) => ({ key: file.sourceKey, digest: file.digest }))
      .sort((left, right) => left.key.localeCompare(right.key)),
  )
  return { files, units, sourceDigest }
}
