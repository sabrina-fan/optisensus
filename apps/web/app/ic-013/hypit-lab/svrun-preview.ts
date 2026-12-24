import {
  attrText,
  elementsNamed,
  markupFail,
  parseMiniXml,
  PreviewMarkupError,
  splitPreviewRef,
  type MiniElement,
} from './mini-xml.ts'
import { compilePreview } from './svml-preview.ts'
import type { PreviewDiagnostic, PreviewProject } from './svml-types.ts'

const MAX_SVRUN_BYTES = 256 * 1024
const SAFE_AUTHOR = /^\.\/[\w./-]+$/u

export type SvrunPreview = {
  runFile: string
  authorSource: string
  targets: string[]
}

export type PreviewPlanNeed = {
  component: string
  port: string
  capability: string
  endpoint: 'media.local' | 'html.local'
}

export type PreviewPlan = {
  format: 'hypit.cli-plan@1'
  run: string
  targetCount: number
  targets: string[]
  requestCount: number
  requestIssueCount: 0
  producerFailureCount: 0
  producerFailures: never[]
  choiceCount: 0
  needs: PreviewPlanNeed[]
  endpoints: ('media.local' | 'html.local')[]
  localRequestCount: number
  providerRequestCount: 0
}

export type PreviewCheck = {
  format: 'hypit.cli-check@1'
  sourceKind: 'run'
  run: string
  author: string
  frontend: '@hypit/markup/run@1'
  targetCount: number
  targets: string[]
  candidates: 0
  satisfactions: 0
  historicalOutputCount: 0
}

export type RunCompileResult =
  | {
      ok: true
      run: SvrunPreview
      project: PreviewProject
      check: PreviewCheck
      plan: PreviewPlan
    }
  | { ok: false; diagnostic: PreviewDiagnostic }

export type BuildGate =
  | { ok: true; targets: string[] }
  | {
      ok: false
      targets: string[]
      diagnostic: { code: 'SVML_BUILD_FAILED'; message: string }
      producerFailure: string
      outputCount: 0
    }

function failInvalid(message: string): never {
  return markupFail('SVML_INVALID', message)
}

function validateAuthorSource(source: string): void {
  if (!SAFE_AUTHOR.test(source) || source.includes('..')) failInvalid(`SVRun author 路径不合法：${source}`)
}

function parseRunAuthor(root: MiniElement): string {
  const authors = elementsNamed(root, 'author')
  if (authors.length !== 1) failInvalid('SVRun 必须且只能声明一个 author')
  const author = authors[0]
  if (author === undefined) return failInvalid('SVRun 必须且只能声明一个 author')
  const source = attrText(author, 'source')
  validateAuthorSource(source)
  return source
}

function parseRunTargets(root: MiniElement): string[] {
  const targets: string[] = []
  for (const element of elementsNamed(root, 'target')) {
    const output = attrText(element, 'output')
    if (targets.includes(output)) failInvalid(`SVRun 目标重复：${output}`)
    targets.push(output)
  }
  if (targets.length === 0) failInvalid('SVRun 至少需要一个 target')
  return targets
}

function parseSvrunUnsafe(runFile: string, source: string): SvrunPreview {
  if (source.length > MAX_SVRUN_BYTES) failInvalid('SVRun 文件超过大小上限')
  if (!source.includes('<?svml using="@hypit/markup/run@1"?>'))
    failInvalid('SVRun 缺少 @hypit/markup/run@1 头部')
  const root = parseMiniXml(source)
  if (root.name !== 'svrun' || attrText(root, 'version') !== '1') {
    failInvalid('SVRun 根元素必须是 <svrun version="1">')
  }
  for (const child of root.children) {
    if (child.name !== 'author' && child.name !== 'target') {
      markupFail('SVML_UNSUPPORTED', `不支持的 SVRun 元素：<${child.name}>`)
    }
  }
  return { runFile, authorSource: parseRunAuthor(root), targets: parseRunTargets(root) }
}

function resolveRunTargets(outputs: readonly string[], videoId: string): string[] {
  const resolved: string[] = []
  for (const output of outputs) {
    const ref = splitPreviewRef(output)
    if (ref.base !== videoId || ref.port !== 'video') failInvalid(`SVRun 目标不存在：${output}`)
    if (resolved.includes(output)) failInvalid(`SVRun 目标重复：${output}`)
    resolved.push(output)
  }
  return resolved
}

function buildPlanNeeds(project: PreviewProject): PreviewPlanNeed[] {
  const normalizeId = project.normalizeId
  const stillId = project.stillId
  const videoId = project.videoId
  return [
    {
      component: normalizeId,
      port: 'inspection',
      capability: '@hypit/media-operations@1#inspect-media',
      endpoint: 'media.local',
    },
    {
      component: normalizeId,
      port: 'media',
      capability: '@hypit/media-operations@1#normalize-media',
      endpoint: 'media.local',
    },
    {
      component: stillId,
      port: 'video',
      capability: '@hypit/media-operations@1#render-still-video',
      endpoint: 'media.local',
    },
    {
      component: videoId,
      port: 'audio',
      capability: '@hypit/media-operations@1#render-timeline-audio',
      endpoint: 'media.local',
    },
    {
      component: videoId,
      port: 'media',
      capability: '@hypit/media-operations@1#mux-program-media',
      endpoint: 'media.local',
    },
    {
      component: videoId,
      port: 'visual',
      capability: '@hypit/html-program@1#rasterize-visual',
      endpoint: 'html.local',
    },
  ]
}

export function buildPreviewPlan(project: PreviewProject, run: SvrunPreview): PreviewPlan {
  const needs = buildPlanNeeds(project)
  return {
    format: 'hypit.cli-plan@1',
    run: run.runFile,
    targetCount: run.targets.length,
    targets: run.targets,
    requestCount: needs.length,
    requestIssueCount: 0,
    producerFailureCount: 0,
    producerFailures: [],
    choiceCount: 0,
    needs,
    endpoints: needs.map((need) => need.endpoint),
    localRequestCount: needs.length,
    providerRequestCount: 0,
  }
}

export function buildPreviewCheck(project: PreviewProject, run: SvrunPreview): PreviewCheck {
  return {
    format: 'hypit.cli-check@1',
    sourceKind: 'run',
    run: run.runFile,
    author: project.sourceFile,
    frontend: '@hypit/markup/run@1',
    targetCount: run.targets.length,
    targets: run.targets,
    candidates: 0,
    satisfactions: 0,
    historicalOutputCount: 0,
  }
}

function diagnosticFromError(error: unknown): PreviewDiagnostic {
  if (error instanceof PreviewMarkupError) return { code: error.code, message: error.message }
  const message = error instanceof Error ? error.message : 'SVRun 解析失败'
  return { code: 'SVML_INVALID', message }
}

export function compileRun(input: {
  runFile: string
  svrun: string
  authorFile: string
  svml: string
  recipes: string
}): RunCompileResult {
  let run: SvrunPreview
  try {
    run = parseSvrunUnsafe(input.runFile, input.svrun)
  } catch (error) {
    return { ok: false, diagnostic: diagnosticFromError(error) }
  }
  const compiled = compilePreview({ svml: input.svml, recipes: input.recipes, sourceFile: input.authorFile })
  if (!compiled.ok) return compiled
  try {
    const targets = resolveRunTargets(run.targets, compiled.project.videoId)
    const resolvedRun: SvrunPreview = { ...run, targets }
    return {
      ok: true,
      run: resolvedRun,
      project: compiled.project,
      check: buildPreviewCheck(compiled.project, resolvedRun),
      plan: buildPreviewPlan(compiled.project, resolvedRun),
    }
  } catch (error) {
    return { ok: false, diagnostic: diagnosticFromError(error) }
  }
}

function duplicateSlotFailure(trackId: string, slot: string, targets: readonly string[]): BuildGate {
  const message = `Visual Track ${trackId} already contains ${slot}.`
  return {
    ok: false,
    targets: [...targets],
    diagnostic: { code: 'SVML_BUILD_FAILED', message },
    producerFailure: `Producer @hypit/visual-track@1#append-visual-clip failed: ${message}`,
    outputCount: 0,
  }
}

export function checkBuildGate(project: PreviewProject, targets: readonly string[]): BuildGate {
  for (const track of project.tracks) {
    const seen = new Set<string>()
    for (const clip of track.clips) {
      if (seen.has(clip.slot)) return duplicateSlotFailure(track.id, clip.slot, targets)
      seen.add(clip.slot)
    }
  }
  return { ok: true, targets: [...targets] }
}
