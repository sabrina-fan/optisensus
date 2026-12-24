import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, isAbsolute, relative, resolve } from 'node:path'
import { diagnosticOf, fail, type HypitDiagnostic, type HypitResult } from './errors.ts'
import { loadRuntime, runtimePathFor } from './runtime.ts'
import { loadSvmlFile } from './svml.ts'
import { locateProjectFile, splitRef, type RenderProgram } from './svml-model.ts'
import { attrRequired, parseXml, type XmlElement } from './xml.ts'

const MAX_SVRUN_BYTES = 256 * 1024
const RUN_FRONTEND = '@hypit/markup/run@1'
const AUTHOR_FRONTEND = '@hypit/markup@1'

export type SvrunInfo = {
  runFile: string
  runPath: string
  projectDir: string
  authorSource: string
  targets: string[]
  program: RenderProgram
}

type PlanNeed = {
  component: string
  port: string
  capability: string
  endpoint: 'media.local' | 'html.local'
}

export type PlanResult = {
  format: 'hypit.cli-plan@1'
  run: string
  targetCount: number
  targets: string[]
  requestCount: number
  requestIssueCount: number
  producerFailureCount: number
  producerFailures: never[]
  choiceCount: 0
  needs: PlanNeed[]
  endpoints: string[]
  localRequestCount: number
  providerRequestCount: number
}

type AuthorCheckResult = {
  format: 'hypit.cli-check@1'
  sourceKind: 'author'
  source: string
  frontend: typeof AUTHOR_FRONTEND
  units: number
  assets: number
  modules: number
  outputCount: number
}

type RunCheckResult = {
  format: 'hypit.cli-check@1'
  sourceKind: 'run'
  run: string
  author: string
  frontend: typeof RUN_FRONTEND
  targetCount: number
  targets: string[]
  candidates: 0
  satisfactions: 0
  historicalOutputCount: 0
}

type CliFailure = {
  ok: false
  format: 'hypit.cli-error@1'
  diagnostic: HypitDiagnostic
}

type AuthorCheckOk = { ok: true } & AuthorCheckResult
type RunCheckOk = { ok: true } & RunCheckResult

export type CheckResult = AuthorCheckOk | RunCheckOk | CliFailure

function validateAuthorSource(source: string): void {
  if (!/^\.\/[\w./-]+$/u.test(source) || source.includes('..')) {
    fail('SVML_INVALID', `SVRun author 路径不合法：${source}`)
  }
}

function resolveTargets(elements: readonly XmlElement[], program: RenderProgram): string[] {
  const targets: string[] = []
  for (const element of elements) {
    const output = attrRequired(element, 'output')
    const parsed = splitRef(output)
    if (parsed.base !== program.video.id || parsed.port !== 'video') {
      fail('SVML_INVALID', `SVRun 目标不存在：${output}`)
    }
    if (targets.includes(output)) fail('SVML_INVALID', `SVRun 目标重复：${output}`)
    targets.push(output)
  }
  if (targets.length === 0) fail('SVML_INVALID', 'SVRun 至少需要一个 target')
  return targets
}

function readSvrunSource(located: { file: string }, filePath: string): string {
  if (!existsSync(located.file) || !statSync(located.file).isFile()) {
    fail('SVML_INVALID', `找不到 SVRun 文件：${filePath}`)
  }
  const source = readFileSync(located.file, 'utf8')
  if (Buffer.byteLength(source, 'utf8') > MAX_SVRUN_BYTES) fail('SVML_INVALID', 'SVRun 文件超过大小上限')
  return source
}

function parseSvrunRoot(source: string): XmlElement {
  const document = parseXml(source)
  const using = document.processing.find((entry) => entry.name === 'svml')
  if (using === undefined || using.value !== 'using="@hypit/markup/run@1"') {
    fail('SVML_INVALID', 'SVRun 缺少 @hypit/markup/run@1 头部')
  }
  if (document.root.name !== 'svrun' || attrRequired(document.root, 'version') !== '1') {
    fail('SVML_INVALID', 'SVRun 根元素必须是 <svrun version="1">')
  }
  return document.root
}

function svrunChildren(root: XmlElement): { authors: XmlElement[]; targets: XmlElement[] } {
  for (const child of root.children) {
    if (child.name !== 'author' && child.name !== 'target') {
      fail('SVML_UNSUPPORTED', `不支持的 SVRun 元素：<${child.name}>`)
    }
  }
  return {
    authors: root.children.filter((child) => child.name === 'author'),
    targets: root.children.filter((child) => child.name === 'target'),
  }
}

function resolveAuthor(authors: readonly XmlElement[], projectDir: string): { source: string; path: string } {
  const author = authors[0]
  if (author === undefined || authors.length !== 1) {
    fail('SVML_INVALID', 'SVRun 必须且只能声明一个 author')
  }
  const source = attrRequired(author, 'source')
  validateAuthorSource(source)
  const path = resolve(projectDir, source)
  const rel = relative(projectDir, path)
  if (rel.startsWith('..') || isAbsolute(rel)) fail('SVML_INVALID', `SVRun author 越出项目：${source}`)
  return { source, path }
}

export function loadSvrun(filePath: string, options: { projectDir?: string | undefined } = {}): SvrunInfo {
  const located = locateProjectFile(filePath, options.projectDir)
  const source = readSvrunSource(located, filePath)
  const root = parseSvrunRoot(source)
  const { authors, targets } = svrunChildren(root)
  const author = resolveAuthor(authors, located.projectDir)
  const program = loadSvmlFile(author.path, { projectDir: located.projectDir })
  const resolvedTargets = resolveTargets(targets, program)
  return {
    runFile: basename(located.file),
    runPath: located.file,
    projectDir: located.projectDir,
    authorSource: author.source,
    targets: resolvedTargets,
    program,
  }
}

function cliFailure(error: unknown): CliFailure {
  return { ok: false, format: 'hypit.cli-error@1', diagnostic: diagnosticOf(error) }
}

function checkAuthor(
  filePath: string,
  options: { projectDir?: string | undefined },
): AuthorCheckOk | CliFailure {
  try {
    const located = locateProjectFile(filePath, options.projectDir)
    const program = loadSvmlFile(located.file, { projectDir: located.projectDir })
    return {
      ok: true,
      format: 'hypit.cli-check@1',
      sourceKind: 'author',
      source: program.sourceFile,
      frontend: AUTHOR_FRONTEND,
      units: program.counts.units,
      assets: program.counts.assets,
      modules: program.counts.modules,
      outputCount: program.counts.outputCount,
    }
  } catch (error) {
    return cliFailure(error)
  }
}

function checkRun(filePath: string, options: { projectDir?: string | undefined }): RunCheckOk | CliFailure {
  try {
    const info = loadSvrun(filePath, options)
    return {
      ok: true,
      format: 'hypit.cli-check@1',
      sourceKind: 'run',
      run: info.runFile,
      author: info.program.sourceFile,
      frontend: RUN_FRONTEND,
      targetCount: info.targets.length,
      targets: info.targets,
      candidates: 0,
      satisfactions: 0,
      historicalOutputCount: 0,
    }
  } catch (error) {
    return cliFailure(error)
  }
}

function looksLikeRun(filePath: string): boolean {
  if (filePath.endsWith('.svrun')) return true
  if (filePath.endsWith('.svml')) return false
  try {
    return readFileSync(filePath, 'utf8').includes('<svrun')
  } catch {
    return false
  }
}

export function checkHypit(filePath: string, options: { projectDir?: string | undefined } = {}): CheckResult {
  const absoluteForRun = filePath.endsWith('.svrun')
    ? filePath
    : resolve(options.projectDir ?? process.cwd(), filePath)
  return looksLikeRun(absoluteForRun) ? checkRun(filePath, options) : checkAuthor(filePath, options)
}

function buildPlanNeeds(program: RenderProgram): PlanNeed[] {
  const stillId = program.timeline.stillId
  const normalizeId = program.timeline.normalizeId
  const videoId = program.video.id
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

export type PlanOptions = { projectDir?: string | undefined; runtimePath?: string | undefined }

export function planSvrRun(filePath: string, options: PlanOptions = {}): HypitResult<PlanResult> {
  try {
    const info = loadSvrun(filePath, options)
    if (options.runtimePath !== undefined) loadRuntime(info.projectDir, options.runtimePath)
    else if (existsSync(runtimePathFor(info.projectDir))) loadRuntime(info.projectDir)
    const needs = buildPlanNeeds(info.program)
    return {
      ok: true,
      format: 'hypit.cli-plan@1',
      run: info.runFile,
      targetCount: info.targets.length,
      targets: info.targets,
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
  } catch (error) {
    return cliFailure(error)
  }
}
