import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pipeline } from 'node:stream/promises'
import { AccessError } from './access-policy.js'
import { DepthDomainError, depthFail } from './depth/errors.js'
import { DEPTH_LIMITS, type DepthSample } from './depth/types.js'
import type { DepthDeps, DepthAccess } from './depth-service-types.js'
import type { DepthJobRecord } from './depth-store-types.js'
import type { BuiltSettlement } from './depth-settlement-build.js'
import { prepareWork, trackWork } from './depth-video-work.js'
import { videoCalibration } from './depth-calibration.js'
import { videoArtifact, type VideoWork } from './depth-media-contract.js'
import { sampleOf, traceOf, DEPTH_PURPOSE } from './depth-gateway.js'
import { uploadMediaVersion, putUploadPart } from './imports-upload.js'
import { validReadGrant } from './depth-video-source.js'
import { resolveAuthorizedSample } from './mp-005-sample.js'

export type DepthJobDraft = Omit<DepthJobRecord, 'createdAt' | 'updatedAt' | 'deadlineAt'>

async function temporary<T>(action: (dir: string) => Promise<T>) {
  const dir = await mkdtemp(join(tmpdir(), 'ic-depth-'))
  try {
    return await action(dir)
  } catch (error) {
    if (error instanceof DepthDomainError || error instanceof AccessError) throw error
    return depthFail('DEPTH_OUTPUT_INVALID', '工作视频读写失败')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function checkedBody(response: Response, mediaType: string, limit: number) {
  if (
    response.status !== 200 ||
    !response.body ||
    response.headers.get('content-type')?.split(';')[0]?.toLowerCase() !== mediaType ||
    Number(response.headers.get('content-length')) > limit
  ) {
    await response.body?.cancel()
    return depthFail('DEPTH_OUTPUT_INVALID', '受控视频读取失败或超限')
  }
  return response.body
}

async function download(
  deps: DepthDeps,
  job: DepthJobDraft,
  path: string,
  sample: DepthSample,
  bytes?: number,
) {
  const caller = { ownerNamespace: job.ownerNamespace, actorId: job.createdByUserId }
  const grant = await deps.gateway.forAssets().issueReadGrant(caller, sample.assetVersionId, 'transfer')
  if (!validReadGrant(grant, sample.assetVersionId, Date.now()))
    return depthFail('DEPTH_SAMPLE_MISMATCH', '中台读取授权无效')
  const response = await fetch(grant.url, {
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
    cache: 'no-store',
  })
  const limit = bytes ?? DEPTH_LIMITS.maxArtifactBytes
  const body = await checkedBody(response, sample.mediaType, limit)
  const hash = createHash('sha256')
  let length = 0
  async function* chunks() {
    for await (const chunk of body) {
      length += chunk.byteLength
      if (length > limit) depthFail('DEPTH_OUTPUT_INVALID', '视频超限')
      hash.update(chunk)
      yield chunk
    }
  }
  await pipeline(chunks(), createWriteStream(path, { flags: 'wx' }))
  if ((bytes !== undefined && bytes !== length) || hash.digest('hex') !== sample.digest)
    depthFail('DEPTH_SAMPLE_MISMATCH', '受控视频长度或摘要不匹配')
}

async function media(path: string) {
  if ((await stat(path)).size > DEPTH_LIMITS.maxArtifactBytes)
    return depthFail('DEPTH_OUTPUT_INVALID', '视频超限')
  const data = await readFile(path)
  return { data, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }
}

async function checkSource(deps: DepthDeps, job: DepthJobDraft) {
  const current = await resolveAuthorizedSample(
    await deps.assets.store(),
    job,
    job.sourceAssetId,
    job.sourceVersionId,
  )
  if (current.digest !== job.sourceSha256 || current.mediaType !== job.sourceMediaType)
    return depthFail('DEPTH_SAMPLE_MISMATCH', '原片版本已变化')
}

async function authorizedProfile(deps: DepthDeps, access: DepthAccess, job: DepthJobDraft) {
  const profiles = await deps.gateway
    .forModel(access.scope, access.userId)
    .listCapabilities(access.caller, { purpose: DEPTH_PURPOSE }, traceOf())
  const profile = profiles.find((p) => p.profileKey === job.profileKey && p.purpose === DEPTH_PURPOSE)
  if (
    !profile?.available ||
    profile.provider !== 'volcengine-mediakit' ||
    !profile.authorization.authorized ||
    profile.authorization.state !== 'active' ||
    (profile.authorization.expiresAt !== null && !(Date.parse(profile.authorization.expiresAt) > Date.now()))
  )
    return depthFail('INVALID_DEPTH_REQUEST', '请选择已授权的 MediaKit 深度模型')
  return profile
}

export async function prepareMediaJob(
  deps: DepthDeps,
  access: DepthAccess,
  job: DepthJobDraft,
  expectedModel?: VideoWork['expectedModel'],
): Promise<DepthJobDraft> {
  const config = videoCalibration(job.parameters, job.frameCount)
  if (!config) return job
  // 与工作片探测器允许的 MOV/MP4 容器族一致，不将不支持的来源误报为模型输出损坏。
  if (
    !['video/mp4', 'video/quicktime', 'video/x-m4v', 'video/3gpp', 'video/3gpp2', 'video/mj2'].includes(
      job.sourceMediaType,
    )
  )
    return depthFail('INVALID_DEPTH_REQUEST', '深度工作片不支持该视频格式，请使用 MP4 或 MOV 素材')
  const profile = await authorizedProfile(deps, access, job)
  if (
    expectedModel &&
    (expectedModel.modelId !== profile.modelId || expectedModel.configVersion !== profile.configVersion)
  )
    return depthFail('INVALID_DEPTH_REQUEST', '校准后模型配置已变化，请重新确认', 409)
  return temporary(async (dir) => {
    await download(deps, job, join(dir, 'source.mp4'), {
      assetVersionId: job.sourceVersionId,
      digest: job.sourceSha256,
      mediaType: job.sourceMediaType,
    })
    const timeline = await prepareWork(dir, config)
    const { frameCount } = timeline
    if (!videoCalibration(job.parameters, frameCount))
      return depthFail('INVALID_DEPTH_REQUEST', '工作片缺少逐帧校准参数', 400)
    if (job.cameraMotion.some((k) => k.frame >= frameCount))
      return depthFail('INVALID_DEPTH_REQUEST', '相机关键帧越界')
    const file = await media(join(dir, 'work.mp4'))
    const uploaded = await uploadMediaVersion(
      deps.gateway.forAssets(),
      access.caller,
      { ...file, name: 'depth-work.mp4', mimeType: 'video/mp4' },
      putUploadPart,
      { retentionClass: 'temp' },
    )
    await checkSource(deps, job)
    const current = await authorizedProfile(deps, access, job)
    if (current.modelId !== profile.modelId || current.configVersion !== profile.configVersion)
      return depthFail('INVALID_DEPTH_REQUEST', '准备工作片期间模型配置已变化，请重新确认')
    const work: VideoWork = {
      timeline,
      expectedModel: { modelId: profile.modelId, configVersion: profile.configVersion },
      sample: { assetVersionId: uploaded.platformVersionId, digest: file.sha256, mediaType: 'video/mp4' },
    }
    return workOrder(job, work)
  })
}

function workOrder(job: DepthJobDraft, work: VideoWork): DepthJobDraft {
  const { frameCount } = work.timeline
  return {
    ...job,
    frameCount,
    frameIntervalMs: 1000 / 30,
    segmentOverlapFrames: 0,
    request: { ...(job.request as object), work },
    invocations: [
      {
        segmentIndex: 0,
        startFrame: 0,
        endFrame: frameCount,
        frameCount,
        // 落库至取得中台回执之间仅允许按键查回，失联时不能推断未送达。
        status: 'unknown',
      },
    ],
  }
}

export async function mediaSettlement(
  deps: DepthDeps,
  job: DepthJobRecord,
  work: VideoWork,
  outputs: readonly unknown[],
): Promise<BuiltSettlement> {
  if (outputs.length !== 1) return depthFail('DEPTH_OUTPUT_INVALID', '预期单个工作片回执')
  const artifact = videoArtifact(work, outputs[0])
  await checkSource(deps, job)
  return temporary(async (dir) => {
    await download(deps, job, join(dir, 'work.mp4'), work.sample)
    await download(
      deps,
      job,
      join(dir, 'depth.mp4'),
      { assetVersionId: artifact.platformVersionId, digest: artifact.digest, mediaType: artifact.mediaType },
      artifact.byteSize,
    )
    const { trajectory, inverted, shots } = await trackWork(
      dir,
      work.timeline,
      videoCalibration(job.parameters, job.frameCount)!,
      job.cameraMotion,
    )
    if (job.trigger === 'remake' && trajectory.keys.length === 0)
      return depthFail('DEPTH_TRAJECTORY_INCOMPLETE', '所有分镜均缺少可靠前景轨迹，无法进行深度复刻')
    const { width, height, frameCount, durationMs } = work.timeline
    const { data, bytes, sha256 } = await media(join(dir, 'preview.avi'))
    const frameIntervalMs = 1000 / 30
    const depthVideo = {
      contentType: 'video/x-msvideo' as const,
      bytes,
      sha256,
      width,
      height,
      frameCount,
      frameIntervalMs,
      durationMs,
    }
    return {
      video: { ...depthVideo, data, timeBaseNumerator: 1, timeBaseDenominator: 30 },
      result: {
        source: sampleOf(job),
        frameCount,
        frameIntervalMs,
        dimensions: { width, height },
        segmentCount: 1,
        reorderedFrames: 0,
        seam: { segmentCount: 1, boundaryCount: 0, overlapFrames: 0, fusedFrames: 0 },
        trajectory,
        depthVideo,
        videoDepth: { timeline: work.timeline, artifact, inverted, shots, precision: 'relative-gray8' },
      },
    }
  })
}
