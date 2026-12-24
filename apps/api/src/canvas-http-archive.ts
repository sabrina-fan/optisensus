import type { AccessResult } from './access-policy.ts'
import { parseCanvasArchiveProjects } from './canvas-archive-package.ts'
import type { ImportedCanvasProject } from './canvas/index.ts'
import type { ParsedImportArchive, PreflightReport } from './imports/index.ts'

export type PreparedCanvasArchive =
  | { ok: true; parsed: ParsedImportArchive; projects: ImportedCanvasProject[] }
  | { ok: false; result: AccessResult }

function rejectedReport(report: PreflightReport, message: string): AccessResult {
  return {
    status: 422,
    body: { code: 'CANVAS_ARCHIVE_REJECTED', message, report },
  }
}

export function prepareCanvasArchiveImport(parsed: ParsedImportArchive): PreparedCanvasArchive {
  if (!parsed.report.ready) {
    return { ok: false, result: rejectedReport(parsed.report, '画布归档未通过校验') }
  }
  const conversion = parseCanvasArchiveProjects(parsed)
  if (!conversion.ok) {
    const report: PreflightReport = {
      ...parsed.report,
      ready: false,
      findings: [...parsed.report.findings, conversion.finding],
    }
    return { ok: false, result: rejectedReport(report, conversion.finding.message) }
  }
  return { ok: true, parsed, projects: conversion.projects }
}
