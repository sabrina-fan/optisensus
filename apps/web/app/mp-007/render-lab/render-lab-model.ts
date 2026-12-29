import { checkAstPreview } from './ast-preview.ts'
import {
  LAB_FONTS,
  LAB_RECIPE_FORMAT,
  LAB_RECIPE_LIMITS,
  LAB_RECIPE_VERSION,
  recipeScenarioById,
  templateById,
  templateByIdIgnoringVersion,
  type LabEngineId,
  type RecipeSpec,
  type RecipeTemplate,
} from './recipe-scenarios.ts'
import { resolveLabEngineAccess, type LabApprovals, type LabEngineAccess } from './render-lab-access.ts'

export {
  defaultLabApprovals,
  injectedRemotionApprovals,
  listLabEngineAccess,
  resolveLabEngineAccess,
  type LabApprovals,
  type LabEngineAccess,
} from './render-lab-access.ts'
export { LAB_SANDBOX_POLICY } from './render-lab-policy.ts'

export type LabOutputSpec = {
  width: number
  height: number
  fps: number
  frames: number
  durationSeconds: number
  video: { codec: 'h264'; pixelFormat: 'yuv420p' }
  audio: { codec: 'aac'; sampleRate: 48000; channels: 2; mode: 'silent' | 'source' }
}

export type LabRecipeResult = {
  scenarioId: string
  label: string
  description: string
  state: 'allowed' | 'blocked'
  code: string | null
  message: string
  detail?: string
  engine: LabEngineId
  templateLabel: string
  executed: false
  license?: LabEngineAccess
  checks?: Record<string, boolean>
  output?: LabOutputSpec
}

type PreviewError = { code: string; message: string; detail: string }

const SAFE_RELATIVE_PATH = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/u
const FONT_FAMILY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 -]{0,79}$/u

function hasForbiddenTitleChar(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f || char === '<' || char === '>') return true
  }
  return false
}

function resolveTemplate(spec: RecipeSpec): { template?: RecipeTemplate; error?: PreviewError } {
  if (spec.format !== LAB_RECIPE_FORMAT) {
    return {
      error: {
        code: 'RENDER_VERSION_MISMATCH',
        message: '配方格式版本不匹配',
        detail: `FORMAT:${spec.format}`,
      },
    }
  }
  if (spec.version !== LAB_RECIPE_VERSION) {
    return {
      error: {
        code: 'RENDER_VERSION_MISMATCH',
        message: '配方版本不受支持',
        detail: `VERSION:${String(spec.version)}`,
      },
    }
  }
  const template = templateById(spec.template.id, spec.template.version)
  if (template === undefined) {
    if (templateByIdIgnoringVersion(spec.template.id) !== undefined) {
      return {
        error: {
          code: 'RENDER_VERSION_MISMATCH',
          message: '模板版本不受支持',
          detail: `TEMPLATE_VERSION:${spec.template.id}`,
        },
      }
    }
    return {
      error: {
        code: 'RENDER_TEMPLATE_INVALID',
        message: `未知渲染模板 ${spec.template.id}`,
        detail: `TEMPLATE:${spec.template.id}`,
      },
    }
  }
  if (template.engine !== spec.engine) {
    return {
      error: {
        code: 'RENDER_TEMPLATE_INVALID',
        message: '模板与引擎不匹配',
        detail: `TEMPLATE_ENGINE:${template.id}`,
      },
    }
  }
  return { template }
}

function pathError(spec: RecipeSpec): PreviewError | undefined {
  if (!SAFE_RELATIVE_PATH.test(spec.input.path) || spec.input.path.length > 200) {
    return {
      code: 'RENDER_PATH_FORBIDDEN',
      message: 'input.path 必须是安全的相对路径',
      detail: 'PATH:input.path',
    }
  }
  return undefined
}

function outputRangeError(detail: string): PreviewError {
  return {
    code: 'RENDER_RECIPE_INVALID',
    message: '输出规格超出固定配方允许范围',
    detail,
  }
}

function dimensionError(width: number, height: number): PreviewError | undefined {
  if (
    !Number.isInteger(width) ||
    width < LAB_RECIPE_LIMITS.minDimension ||
    width > LAB_RECIPE_LIMITS.maxWidth
  ) {
    return outputRangeError('RANGE:output.width')
  }
  if (
    !Number.isInteger(height) ||
    height < LAB_RECIPE_LIMITS.minDimension ||
    height > LAB_RECIPE_LIMITS.maxHeight
  ) {
    return outputRangeError('RANGE:output.height')
  }
  return pixelError(width, height)
}

function pixelError(width: number, height: number): PreviewError | undefined {
  if (width % 2 !== 0 || height % 2 !== 0) return outputRangeError('FIELD:output.dimensions')
  if (width * height > LAB_RECIPE_LIMITS.maxPixels) return outputRangeError('RANGE:output.pixels')
  return undefined
}

function timingError(fps: number, frames: number): PreviewError | undefined {
  if (!Number.isInteger(fps) || fps < 1 || fps > LAB_RECIPE_LIMITS.maxFps) {
    return outputRangeError('RANGE:output.fps')
  }
  if (!Number.isInteger(frames) || frames < 1 || frames > LAB_RECIPE_LIMITS.maxFrames) {
    return outputRangeError('RANGE:output.frames')
  }
  if (frames / fps > LAB_RECIPE_LIMITS.maxDurationSeconds + 1e-9) {
    return outputRangeError('RANGE:output.duration')
  }
  return undefined
}

function outputError(spec: RecipeSpec): PreviewError | undefined {
  const { width, height, fps, frames } = spec.output
  return dimensionError(width, height) ?? timingError(fps, frames)
}

function timeoutError(spec: RecipeSpec): PreviewError | undefined {
  if (
    !Number.isInteger(spec.timeoutMs) ||
    spec.timeoutMs < LAB_RECIPE_LIMITS.minTimeoutMs ||
    spec.timeoutMs > LAB_RECIPE_LIMITS.maxTimeoutMs
  ) {
    return outputRangeError('RANGE:timeoutMs')
  }
  return undefined
}

function fontError(spec: RecipeSpec, template: RecipeTemplate): PreviewError | undefined {
  if (spec.font === undefined) {
    if (template.requiresFont) {
      return {
        code: 'RENDER_RECIPE_INVALID',
        message: '模板要求声明受控字体',
        detail: 'MISSING:font',
      }
    }
    return undefined
  }
  if (!template.requiresFont) {
    return { code: 'RENDER_RECIPE_INVALID', message: '模板不接受字体字段', detail: 'UNKNOWN:font' }
  }
  if (!FONT_FAMILY_PATTERN.test(spec.font.family)) {
    return {
      code: 'RENDER_RECIPE_INVALID',
      message: 'font.family 不合法',
      detail: 'FIELD:font.family',
    }
  }
  const approved = LAB_FONTS.find((entry) => entry.family === spec.font?.family && entry.approved)
  if (approved === undefined) {
    return {
      code: 'RENDER_FONT_FORBIDDEN',
      message: `字体未获准用于渲染：${spec.font.family}`,
      detail: `FONT:${spec.font.family}`,
    }
  }
  return undefined
}

function titleError(spec: RecipeSpec, template: RecipeTemplate): PreviewError | undefined {
  if (spec.title === undefined) {
    if (template.titleRequired) {
      return { code: 'RENDER_RECIPE_INVALID', message: '模板要求标题', detail: 'MISSING:title' }
    }
    return undefined
  }
  if (!template.titleRequired) {
    return { code: 'RENDER_RECIPE_INVALID', message: '模板不接受标题字段', detail: 'UNKNOWN:title' }
  }
  const length = Array.from(spec.title).length
  if (
    spec.title.trim().length === 0 ||
    length > LAB_RECIPE_LIMITS.maxTitleChars ||
    hasForbiddenTitleChar(spec.title)
  ) {
    return { code: 'RENDER_RECIPE_INVALID', message: 'title 不合法', detail: 'FIELD:title' }
  }
  return undefined
}

function fragmentError(spec: RecipeSpec, template: RecipeTemplate): PreviewError | undefined {
  if (spec.fragment === undefined) return undefined
  if (!template.fragmentAllowed) {
    return { code: 'RENDER_RECIPE_INVALID', message: '模板不接受动态片段', detail: 'UNKNOWN:fragment' }
  }
  const ast = checkAstPreview(spec.fragment)
  if (!ast.ok) {
    return {
      code: 'RENDER_AST_REJECTED',
      message: ast.message,
      detail: ast.detail,
    }
  }
  return undefined
}

function semanticsError(spec: RecipeSpec, template: RecipeTemplate): PreviewError | undefined {
  if (spec.input.kind !== template.inputKind) {
    return {
      code: 'RENDER_RECIPE_INVALID',
      message: '输入类型与模板不匹配',
      detail: `INPUT_KIND:${template.id}`,
    }
  }
  if (!template.audioModes.includes(spec.audio.mode)) {
    return {
      code: 'RENDER_RECIPE_INVALID',
      message: '音轨模式与模板不匹配',
      detail: `AUDIO_MODE:${template.id}`,
    }
  }
  return undefined
}

function validateSpec(spec: RecipeSpec): { template?: RecipeTemplate; error?: PreviewError } {
  const resolved = resolveTemplate(spec)
  if (resolved.error !== undefined || resolved.template === undefined) return resolved
  const template = resolved.template
  const checks = [
    () => pathError(spec),
    () => outputError(spec),
    () => timeoutError(spec),
    () => fontError(spec, template),
    () => titleError(spec, template),
    () => fragmentError(spec, template),
    () => semanticsError(spec, template),
  ]
  for (const check of checks) {
    const error = check()
    if (error !== undefined) return { error }
  }
  return { template }
}

function outputView(spec: RecipeSpec): LabOutputSpec {
  return {
    width: spec.output.width,
    height: spec.output.height,
    fps: spec.output.fps,
    frames: spec.output.frames,
    durationSeconds: Math.round((spec.output.frames / spec.output.fps) * 1000) / 1000,
    video: { codec: 'h264', pixelFormat: 'yuv420p' },
    audio: { codec: 'aac', sampleRate: 48000, channels: 2, mode: spec.audio.mode },
  }
}

function baseResult(spec: RecipeSpec): Omit<LabRecipeResult, 'state' | 'code' | 'message'> {
  return {
    scenarioId: spec.id,
    label: spec.label,
    description: spec.description,
    engine: spec.engine,
    templateLabel: `${spec.template.id}@${spec.template.version}`,
    executed: false,
  }
}

function blockedResult(spec: RecipeSpec, error: PreviewError, license?: LabEngineAccess): LabRecipeResult {
  return {
    ...baseResult(spec),
    state: 'blocked',
    code: error.code,
    message: error.message,
    detail: error.detail,
    ...(license === undefined ? {} : { license }),
  }
}

const ALLOWED_CHECKS: Record<string, boolean> = {
  recipeVersion: true,
  templateVersion: true,
  inputSha256: true,
  inputBytes: true,
  inputKind: true,
  license: true,
  font: true,
  fragment: true,
  audio: true,
  frames: true,
  duration: true,
  sandboxPolicy: true,
}

function unknownScenarioResult(scenarioId: string): LabRecipeResult {
  return {
    scenarioId,
    label: scenarioId,
    description: '未知预检场景',
    state: 'blocked',
    code: 'RENDER_TEMPLATE_INVALID',
    message: `未知预检场景 ${scenarioId}`,
    detail: `SCENARIO:${scenarioId}`,
    engine: 'ffmpeg',
    templateLabel: 'unknown',
    executed: false,
  }
}

function licenseBlockedResult(spec: RecipeSpec, license: LabEngineAccess): LabRecipeResult {
  return blockedResult(
    spec,
    {
      code: 'RENDER_LICENSE_BLOCKED',
      message: `${spec.engine} 未获许可放行，禁止执行：${license.license.basis}`,
      detail: `${spec.engine}:${license.license.evidenceRef}:license-blocked`,
    },
    license,
  )
}

function engineUnavailableResult(spec: RecipeSpec, license: LabEngineAccess): LabRecipeResult {
  return blockedResult(
    spec,
    {
      code: 'RENDER_ENGINE_UNAVAILABLE',
      message: `${spec.engine} 运行时不可用，禁止执行`,
      detail: `${spec.engine}:runtime-unavailable`,
    },
    license,
  )
}

function allowedResult(spec: RecipeSpec, license: LabEngineAccess): LabRecipeResult {
  return {
    ...baseResult(spec),
    state: 'allowed',
    code: null,
    message: '固定配方预检通过；实际渲染由 CLI/API 沙箱执行，浏览器仅展示门禁与计划',
    license,
    checks: ALLOWED_CHECKS,
    output: outputView(spec),
  }
}

function evaluateResolved(spec: RecipeSpec, approvals: LabApprovals): LabRecipeResult {
  const license = resolveLabEngineAccess(spec.engine, approvals)
  if (!license.license.approved) return licenseBlockedResult(spec, license)
  if (!license.runtime.executable) return engineUnavailableResult(spec, license)
  const validated = validateSpec(spec)
  if (validated.error !== undefined) return blockedResult(spec, validated.error)
  return allowedResult(spec, license)
}

export function evaluateRecipeSpec(spec: RecipeSpec, approvals: LabApprovals): LabRecipeResult {
  return evaluateResolved(spec, approvals)
}

export function evaluateRecipeScenario(scenarioId: string, approvals: LabApprovals): LabRecipeResult {
  const spec = recipeScenarioById(scenarioId)
  if (spec === undefined) return unknownScenarioResult(scenarioId)
  return evaluateRecipeSpec(spec, approvals)
}
