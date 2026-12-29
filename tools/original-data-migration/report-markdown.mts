import type { MigrationReport } from '../../apps/api/src/original-migration/index.ts'

function cumulativeMarkdown(report: MigrationReport): string[] {
  const summary = report.summary
  return [
    '## Batch cumulative',
    '',
    `- Files: ${summary.files}`,
    `- Units: ${summary.units}`,
    `- Mapped files: ${summary.mapped}`,
    `- Raw preserved: ${summary.rawPreserved}`,
    `- Duplicates: ${summary.duplicates}`,
    `- Rejected: ${summary.rejected}`,
    `- Credentials excluded: ${summary.credentialsExcluded}`,
    `- Missing references: ${summary.missingReferences}`,
    `- Historical targets created: ${summary.targetsCreated}`,
    `- Historical targets retained: ${summary.targetsRetained}`,
  ]
}

function thisRunMarkdown(report: MigrationReport): string[] {
  const run = report.thisRun
  return [
    '## This run',
    '',
    `- Files processed: ${run.files}`,
    `- Mapped files: ${run.mapped}`,
    `- Raw preserved: ${run.rawPreserved}`,
    `- Duplicates: ${run.duplicates}`,
    `- Rejected: ${run.rejected}`,
    `- Credentials excluded: ${run.credentialsExcluded}`,
    `- Targets created in this run: ${run.targetsCreated}`,
    `- Targets reused in this run: ${run.targetsReused}`,
    `- Candidate targets observed: ${run.targetsCandidate}`,
  ]
}

function failuresMarkdown(report: MigrationReport): string[] {
  return [
    '## Failures',
    '',
    ...(report.failures.length === 0
      ? ['None.']
      : report.failures.map((failure) => `- \`${failure.sourceKey}\`: ${failure.code}`)),
  ]
}

function retainedMarkdown(report: MigrationReport): string[] {
  return [
    '## Retained originals',
    '',
    ...(report.retainedOriginals.length === 0
      ? ['None.']
      : report.retainedOriginals.map(
          (item) =>
            `- \`${item.sourceKey}\` (${item.kind}, \`${item.digest.slice(0, 16)}\`): ${item.reasonCodes.join(', ')}`,
        )),
  ]
}

function checksMarkdown(report: MigrationReport): string[] {
  return [
    '## Checks',
    '',
    ...report.checks.map(
      (check) =>
        `- ${check.status}: \`${check.id}\` (${check.actual ?? 'n/a'}/${check.expected ?? 'n/a'}) ${check.detail}`,
    ),
  ]
}

function rollbackMarkdown(report: MigrationReport): string[] {
  if (report.rollback === undefined) return []
  return [
    '',
    '## Rollback',
    '',
    `- Removed targets: ${report.rollback.removed}`,
    `- Retained targets: ${report.rollback.retained}`,
    `- Released object holds: ${report.rollback.releasedObjects}`,
    `- Retained object holds: ${report.rollback.retainedHolds}`,
    ...report.rollback.targets
      .filter((item) => item.status === 'retained')
      .map((item) => `- Retained \`${item.kind}\`: \`${item.id}\` (${item.reasonCodes.join(', ')})`),
  ]
}

export function markdownOf(report: MigrationReport): string {
  return [
    `# Original data migration ${report.command}`,
    '',
    `- Batch: \`${report.batchId}\``,
    `- Source digest: \`${report.sourceDigest}\``,
    '',
    ...cumulativeMarkdown(report),
    '',
    ...thisRunMarkdown(report),
    '',
    ...failuresMarkdown(report),
    '',
    ...retainedMarkdown(report),
    '',
    ...checksMarkdown(report),
    ...rollbackMarkdown(report),
    '',
    'Reports contain hashes, counts, and field names only. Raw source content is stored only in the private content-addressed artifact directory.',
    '',
  ].join('\n')
}
