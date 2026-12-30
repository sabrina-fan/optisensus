import { supportsPatchFrames, type PatchFrames } from './edit-revision-frames.js'
import { createHash } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { authorizedModelOf, uniqueModelProfile } from './model-gateway-budget.js'
import { submitGenerationWithLookup } from './model-gateway-generation.js'
import { PlatformGatewayService, type ModelGatewayApi } from './platform-gateway.service.js'
import type { ModelGatewayCaller } from './model-gateway.client.js'
import type { ModelInvocationInput } from './mp-005-contract.js'
import { platformTraceId } from './mp-005-contract.js'
import type { ModelCapabilityView, ModelInvocationView } from './mp-005-views.js'
import { currentTraceId } from './observability-context.js'
import { RECIPE_PATCH_SCHEMA, parseRecipePatchOutput } from './edit-revision/patches.js'
import { annotationForFlow } from './edit-revision/annotations.js'
import type { revisionEditOf } from './edit-revision-patch-helpers.js'
import { EditRevisionError } from './edit-revision/errors.js'
import type {
  EditAnnotationRecord,
  EditRevisionRecord,
  EditRevisionScope,
  PatchModelTrace,
  RecipePatchOutput,
} from './edit-revision/types.js'

const RECIPE_PATCH_PURPOSE = 'recipe.patch'
const TERMINAL_WAIT_MS = 20_000
const POLL_MS = 50

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function modelIdempotencyKey(scope: EditRevisionScope, editFlowId: string, requestKey: string): string {
  const payload = [scope.workspaceId, scope.ownerNamespace, scope.projectId, editFlowId, requestKey].join('|')
  return `cyrev-${createHash('sha256').update(payload).digest('hex').slice(0, 56)}`
}

type RevisionEdit = ReturnType<typeof revisionEditOf>

function feedbackAttachments(selected: readonly EditAnnotationRecord[], attached?: PatchFrames) {
  const frames: string[] = []
  let image = 0
  const annotations = selected.map((ann) => ({
    id: ann.id,
    targetRevision: ann.targetRevision,
    historicalOnly: ann.historicalOnly,
    body: ann.body,
    attachments: ann.attachments.map((att) => {
      image += 1
      const sourceVersionId = att.sourceVersionId ?? null
      const seconds = Number(att.savedSeconds)
      // 图文请求中的序号对应实际出站顺序。未发出的帧只在批注中保留定位。
      const sentIndex = attached ? attached.positions.indexOf(image) + 1 : image
      if (att.kind !== 'static' && sourceVersionId && sentIndex) {
        // Preserve the original spaced JSON and number spelling in the locator.
        frames.push(
          `{"image": ${sentIndex}, "seconds": ${seconds}, "version": ${JSON.stringify(sourceVersionId)}}`,
        )
      }
      return {
        sequence: att.sequence,
        image: sentIndex || null,
        savedSeconds: att.savedSeconds,
        versionId: att.versionId,
        sourceVersionId,
        label: att.label,
        marker: att.marker,
        isHistorical: att.isHistorical,
      }
    }),
  }))
  return { annotations, frames }
}

function modelRecipe({ recipe }: EditRevisionRecord) {
  const look = recipe.look
  if (!look) return recipe
  const illustrations = look.illustrations
    ?.filter((i) => !i.hidden)
    .map(({ nodeId, instance, fromFrame, toFrame, versionId }) => ({
      nodeId,
      instance,
      fromFrame,
      toFrame,
      versionId,
    }))
  return {
    ...recipe,
    look: {
      palette: look.palette,
      captions: look.captions,
      subtitleCount: look.subtitles?.length ?? 0,
      motions: look.motions,
      illustrations,
    },
  }
}
function patchMessages(input: {
  frames?: PatchFrames | undefined
  edit: RevisionEdit
  revision: EditRevisionRecord
  template: { templateId: string; version: number; snapshotHash: string; name: string }
  annotations: readonly EditAnnotationRecord[]
  prompt: string
  replacementAsset: { assetId: string; versionId: string; fileName: string } | null
}): Record<string, unknown>[] {
  const { annotations, frames } = feedbackAttachments(
    input.annotations.map((ann) => annotationForFlow(ann, input.edit.flowVersion)),
    input.frames,
  )
  const feedback = frames.length
    ? `${input.prompt}\n\n播放器取帧（图片序号、所用版本和播放器时间，仅用于定位）：[${frames.join(', ')}]`
    : input.prompt.trimEnd()
  const context = {
    currentRevision: input.revision.revision,
    template: input.template,
    recipe: modelRecipe(input.revision),
    edit: input.frames?.layout
      ? { ...input.edit, slot: input.frames.layout.slot, layoutImage: input.frames.layout.image }
      : input.edit,
    annotations,
    ...(input.frames?.automatic ? { automaticFrames: input.frames.automatic } : {}),
    replacementAsset: input.replacementAsset,
  }
  const text = `请基于以下版本化模板与当前配方上下文生成结构化补丁。\n修改要求：${feedback}\n上下文：${JSON.stringify(context)}`
  return [
    {
      role: 'system',
      content:
        '你是 CY·Studio 结构化改片配方助手。仅允许输出符合 JSON Schema 的声明式补丁（set_title、set_timeline、replace_asset，或画面调整 set_palette(value=cream/white/dark，仅样片全段)、set_captions(value=larger/smaller，全段)、set_motion(value=faster/slower，at 为标记秒数或全段 null)，成片隐藏独立插画须单独使用 hide_illustration 并照录唯一目标的 nodeId、instance、fromFrame、toFrame、versionId，不得猜测目标），严禁输出任何 Shell 命令、脚本或文件路径。',
    },
    {
      role: 'user',
      content: input.frames ? [{ type: 'text', text }, ...input.frames.images] : text,
    },
  ]
}

function isTerminal(invocation: ModelInvocationView): boolean {
  return invocation.status !== 'pending' && invocation.status !== 'running'
}

async function waitTerminal(
  client: Pick<ModelGatewayApi, 'lookupInvocation'>,
  caller: ModelGatewayCaller,
  key: string,
  traceId: string,
  initial: ModelInvocationView,
): Promise<ModelInvocationView> {
  let current = initial
  const deadline = Date.now() + TERMINAL_WAIT_MS
  while (!isTerminal(current)) {
    if (Date.now() >= deadline) {
      throw new EditRevisionError('EDIT_REVISION_MODEL_PENDING', '配方补丁模型调用超时，请按原要求重试')
    }
    await sleep(POLL_MS)
    try {
      current = await client.lookupInvocation(caller, key, traceId)
    } catch {
      if (Date.now() >= deadline) {
        throw new EditRevisionError('EDIT_REVISION_MODEL_PENDING', '配方补丁模型状态不可用，请按原要求重试')
      }
    }
  }
  return current
}

function traceOf(
  invocation: ModelInvocationView,
  parameters: Record<string, unknown>,
  replayed: boolean,
): PatchModelTrace {
  return {
    status: invocation.status,
    invocationId: invocation.invocationId,
    usageId: invocation.usageId,
    purpose: invocation.purpose,
    profileKey: invocation.profileKey,
    configVersion: invocation.configVersion,
    provider: invocation.provider,
    modelId: invocation.modelId,
    parameters,
    inputDigest: invocation.inputDigest,
    providerRequestId: invocation.providerRequestId,
    usage: invocation.usage,
    error: (invocation.error ?? null) as Record<string, unknown> | null,
    replayed,
    createdAt: invocation.createdAt,
    updatedAt: invocation.updatedAt,
    completedAt: invocation.completedAt,
  }
}

@Injectable()
export class EditRevisionModelService {
  constructor(@Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService) {}

  private modelApi(scope: EditRevisionScope, userId: string): ModelGatewayApi {
    return this.gateway.forModel(
      {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: 'cy',
        projectId: scope.projectId,
      },
      userId,
    )
  }

  async listProfiles(scope: EditRevisionScope, userId: string): Promise<ModelCapabilityView[]> {
    const caller: ModelGatewayCaller = { ownerNamespace: scope.ownerNamespace, actorId: userId }
    try {
      return await this.modelApi(scope, userId).listCapabilities(
        caller,
        { purpose: RECIPE_PATCH_PURPOSE },
        platformTraceId(currentTraceId()),
      )
    } catch {
      return []
    }
  }

  private async patchProfile(scope: EditRevisionScope, userId: string, profileKey: string) {
    const profiles = await this.listProfiles(scope, userId)
    const profile = uniqueModelProfile(profiles, { purpose: RECIPE_PATCH_PURPOSE, profileKey })
    if (profile) authorizedModelOf(profile)
    return profile
  }

  async requireVision(scope: EditRevisionScope, userId: string, profileKey: string) {
    const profile = await this.patchProfile(scope, userId, profileKey)
    if (!profile || !supportsPatchFrames(profile)) {
      throw new EditRevisionError(
        'EDIT_REVISION_INVALID_INPUT',
        '所选模型无法读取画面，请选择已授权的视觉模型',
      )
    }
  }

  async generatePatch(input: {
    scope: EditRevisionScope
    editFlowId: string
    userId: string
    profileKey: string
    parameters: Record<string, unknown>
    edit: RevisionEdit
    requestKey: string
    inputVersion?: 1 | 2
    frames?: PatchFrames | undefined
    prompt: string
    revision: EditRevisionRecord
    template: { templateId: string; version: number; snapshotHash: string; name: string }
    annotations: readonly EditAnnotationRecord[]
    replacementAsset: { assetId: string; versionId: string; fileName: string } | null
  }): Promise<{ invocation: PatchModelTrace; patch: RecipePatchOutput }> {
    if (input.frames) await this.requireVision(input.scope, input.userId, input.profileKey)
    else await this.patchProfile(input.scope, input.userId, input.profileKey)
    const client = this.modelApi(input.scope, input.userId)
    const caller: ModelGatewayCaller = { ownerNamespace: input.scope.ownerNamespace, actorId: input.userId }
    const key = modelIdempotencyKey(input.scope, input.editFlowId, input.requestKey)
    const traceId = platformTraceId(currentTraceId())
    const request: ModelInvocationInput = {
      purpose: RECIPE_PATCH_PURPOSE,
      profileKey: input.profileKey,
      idempotencyKey: key,
      parameters: input.parameters,
      input: {
        messages: patchMessages(input),
        responseFormat: { type: 'json_schema', name: 'cy_recipe_patch', schema: RECIPE_PATCH_SCHEMA },
      },
    }
    // 旧客户端整包 32 KiB。新版在中台的 128 KiB 文本预算内同时计入模板和结构开销。
    const limitKiB = input.inputVersion === 2 ? 128 : 32
    if (Buffer.byteLength(JSON.stringify(request.input)) > limitKiB * 1024) {
      throw new EditRevisionError(
        'EDIT_REVISION_INVALID_INPUT',
        `改片请求超过 ${limitKiB} KiB，请缩短说明或减少引用批注`,
      )
    }
    const submitted = await submitGenerationWithLookup(client, caller, request, traceId)
    const invocation = await waitTerminal(client, caller, key, traceId, submitted.invocation)
    if (invocation.status === 'unknown') {
      throw new EditRevisionError('EDIT_REVISION_MODEL_PENDING', '模型结果尚未确认，请按原要求重试')
    }
    if (invocation.cancelRequested) {
      throw new EditRevisionError('EDIT_REVISION_MODEL_FAILED', '模型已收到取消请求，未生成补丁')
    }
    if (invocation.status !== 'succeeded') {
      const code = invocation.error?.code ?? invocation.status
      throw new EditRevisionError('EDIT_REVISION_MODEL_FAILED', `配方补丁模型调用失败：${code}`)
    }
    const patch = parseRecipePatchOutput(invocation.output)
    return { invocation: traceOf(invocation, input.parameters, submitted.replayed), patch }
  }
}
