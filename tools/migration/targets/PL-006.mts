import { runAdapter } from '../adapter.mts'
import { buildZip, type ZipEntrySpec } from '../../../apps/api/test/support/imports-zip-builder.mts'
import { parseImportArchive } from '../../../apps/api/src/imports/index.ts'

type Input = {
  task: Record<string, unknown>
  entries: ZipEntrySpec[]
  options: Parameters<typeof parseImportArchive>[1]
}

await runAdapter(({ task, entries, options }: Input) => {
  const archive = buildZip([{ name: 'task.json', data: JSON.stringify(task) }, ...entries])
  const original = Buffer.from(archive)
  const { report, projects } = parseImportArchive(archive, options)
  return {
    ready: report.ready,
    unchanged: archive.equals(original),
    version: report.format.version,
    errors: report.findings
      .filter((item) => item.severity === 'error')
      .map((item) => [item.code, item.location]),
    missing: report.missingMedia.map((item) => [item.field, item.expectedPath]),
    ...(report.ready
      ? {
          uploads: report.expectedWrites.uploads,
          references: report.expectedWrites.assetReferences,
          snapshots: projects.map((project) => project.snapshot),
        }
      : {}),
  }
})
