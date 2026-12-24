import { CLEAN_ROOM_IMPLEMENTATION, LICENSE_NOTICE, TOOL_COMPATIBILITY } from './hypit-license.ts'
import { sha256Hex } from './source-policy.ts'
import type { PreviewProject } from './svml-types.ts'

const FIXTURE_BASE = '/ic-013/fixtures/project/'

type ExportFileEntry = {
  path: string
  bytes: number
  sha256: string
}

export type ExportPreview = {
  format: 'hypit.export.preview@1'
  app: 'infinite-canvas'
  tool: {
    compatibility: typeof TOOL_COMPATIBILITY
    implementation: typeof CLEAN_ROOM_IMPLEMENTATION
    licenseNotice: string
    internalUseOnly: true
  }
  scenario: string
  targets: string[]
  project: ExportFileEntry[]
  output: {
    path: 'output/final.mp4'
    producedBy: 'API/CLI Linux engine (Chromium + FFmpeg)'
    publishedInBrowser: false
  }
}

export type ExportPreviewResult =
  | { ok: true; manifest: ExportPreview; downloadName: string }
  | { ok: false; diagnostic: { code: string; message: string } }

function projectSourceNames(scenario: string, project: PreviewProject): string[] {
  const names = new Set<string>()
  names.add(`${scenario}.svrun`)
  names.add(project.sourceFile)
  names.add('recipes.svs')
  names.add('hypit.runtime.json')
  for (const image of project.images) names.add(image.src.replace(/^\.\//u, ''))
  return [...names].sort()
}

async function digestEntry(
  name: string,
  fetchImpl: typeof fetch,
): Promise<ExportFileEntry | { ok: false; diagnostic: { code: string; message: string } }> {
  const url = `${FIXTURE_BASE}${name}`
  const response = await fetchImpl(url)
  if (!response.ok)
    return { ok: false, diagnostic: { code: 'SVML_ASSET_MISSING', message: `导出缺少项目文件：${name}` } }
  const bytes = new Uint8Array(await response.arrayBuffer())
  return { path: `project/${name}`, bytes: bytes.length, sha256: await sha256Hex(bytes) }
}

export async function buildExportPreview(input: {
  scenario: string
  project: PreviewProject
  targets: readonly string[]
  fetchImpl?: typeof fetch
}): Promise<ExportPreviewResult> {
  const fetchImpl = input.fetchImpl ?? ((resource, init) => fetch(resource, init))
  const entries: ExportFileEntry[] = []
  for (const name of projectSourceNames(input.scenario, input.project)) {
    try {
      const entry = await digestEntry(name, fetchImpl)
      if ('ok' in entry) return entry
      entries.push(entry)
    } catch (error) {
      const detail = error instanceof Error ? error.message : '导出项目源读取失败'
      return { ok: false, diagnostic: { code: 'SVML_ASSET_MISSING', message: detail } }
    }
  }
  const manifest: ExportPreview = {
    format: 'hypit.export.preview@1',
    app: 'infinite-canvas',
    tool: {
      compatibility: TOOL_COMPATIBILITY,
      implementation: CLEAN_ROOM_IMPLEMENTATION,
      licenseNotice: LICENSE_NOTICE,
      internalUseOnly: true,
    },
    scenario: input.scenario,
    targets: [...input.targets],
    project: entries,
    output: {
      path: 'output/final.mp4',
      producedBy: 'API/CLI Linux engine (Chromium + FFmpeg)',
      publishedInBrowser: false,
    },
  }
  return { ok: true, manifest, downloadName: `hypit-export-preview-${input.scenario}.json` }
}

export function exportPreviewJson(manifest: ExportPreview): string {
  return JSON.stringify(manifest, null, 2)
}
