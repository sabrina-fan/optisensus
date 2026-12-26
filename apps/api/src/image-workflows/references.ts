import { modelTrace } from '../model-gateway-budget.js'
import type { PlatformGatewayService } from '../platform-gateway.service.js'
import type { ImageWorkflowRuntime } from './runtime.js'
import { exactRecord, fail, validText } from './shared.js'

function reference(value: unknown) {
  const { assetId, versionId } = exactRecord(
    value,
    ['assetId', 'versionId'],
    [],
    'INVALID_IMAGE_WORKFLOW_INPUT',
    '请选择项目图片版本',
  )
  if (!validText(assetId, 1, 128) || !validText(versionId, 1, 128))
    fail('INVALID_IMAGE_WORKFLOW_INPUT', '图片版本不合法')
  return { assetId, versionId }
}

export async function planningReferences(
  gateway: PlatformGatewayService,
  runtime: ImageWorkflowRuntime,
  input: Record<string, unknown>,
) {
  const raw = input.references
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > 8) fail('INVALID_IMAGE_WORKFLOW_INPUT', '最多选择 8 张参考图')
  if (!raw.length) return []
  const refs = raw.map(reference)
  const caller = { ownerNamespace: runtime.scope.ownerNamespace, actorId: runtime.userId }
  const profiles = await gateway
    .forModel({ ...runtime.scope, workbench: 'ic' }, runtime.userId)
    .listCapabilities(caller, { purpose: 'text.generate' }, modelTrace())
  const model = profiles.find((p) => p.profileKey === input.profileKey)
  if (!model?.available || !model.capabilities.includes('vision.analyze'))
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '请选择已授权且支持图片理解的文本模型')
  return refs
}
