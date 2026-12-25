import { accessFail } from '../access-policy.js'
import { CanvasError } from '../canvas/index.js'
import { TEMPLATE_FAILURES, TemplateError } from '../templates/errors.js'
import { ImageWorkflowError, type ImageWorkflowErrorCode } from './shared.js'
import type { ImageWorkflowParseResult } from './policy.js'

const FAILURES: Readonly<Record<ImageWorkflowErrorCode, number>> = {
  INVALID_IMAGE_WORKFLOW_INPUT: 400,
  IMAGE_WORKFLOW_WORKBENCH_FORBIDDEN: 403,
  IMAGE_WORKFLOW_TEMPLATE_INVALID: 422,
  IMAGE_WORKFLOW_CONFIG_INVALID: 422,
  IMAGE_WORKFLOW_CANVAS_NOT_FOUND: 404,
  IMAGE_WORKFLOW_NODE_NOT_FOUND: 404,
  IMAGE_WORKFLOW_NODE_NOT_CONFIG: 422,
  IMAGE_WORKFLOW_BINDING_NOT_FOUND: 404,
  IMAGE_WORKFLOW_RUN_NOT_FOUND: 404,
  IMAGE_WORKFLOW_ITEM_NOT_FOUND: 404,
  IMAGE_WORKFLOW_ITEM_NOT_CANCELLABLE: 409,
  IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID: 422,
  IMAGE_WORKFLOW_IDEMPOTENCY_CONFLICT: 409,
}

export function parseInput<T>(parsed: ImageWorkflowParseResult<T>): T {
  if (parsed.ok) return parsed.value
  throw new ImageWorkflowError('INVALID_IMAGE_WORKFLOW_INPUT', '请求参数不合法')
}

function mapImageWorkflowRuleError(error: ImageWorkflowError): never {
  accessFail(error.code, error.message, FAILURES[error.code], 'image_workflow_rule')
}

function mapTemplateError(error: TemplateError): never {
  const failure = TEMPLATE_FAILURES[error.code]
  accessFail(error.code, failure.message, failure.status, 'template_rule')
}

function mapCanvasError(error: CanvasError): never {
  if (error.code === 'CANVAS_PROJECT_NOT_FOUND') {
    accessFail('IMAGE_WORKFLOW_CANVAS_NOT_FOUND', '画布项目不存在或无权访问', 404, 'canvas_not_found')
  }
  if (error.code === 'CANVAS_VERSION_CONFLICT') {
    accessFail('CANVAS_VERSION_CONFLICT', '画布项目版本已变化', 412, 'canvas_version_conflict')
  }
  accessFail('IMAGE_WORKFLOW_CANVAS_INVALID', '画布文档不合法', 400, 'canvas_invalid')
}

export function mapImageWorkflowError(error: unknown): never {
  if (error instanceof ImageWorkflowError) mapImageWorkflowRuleError(error)
  if (error instanceof TemplateError) mapTemplateError(error)
  if (error instanceof CanvasError) mapCanvasError(error)
  throw error
}
