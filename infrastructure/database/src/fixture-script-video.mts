type Row = Record<string, unknown>

type ScriptVideoSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const REQUEST_HASH = 'a'.repeat(64)
const SNAPSHOT_DIGEST = 'b'.repeat(64)
const RECIPE_DIGEST = 'c'.repeat(64)
const OUTPUT_SHA = 'd'.repeat(64)

function scopeColumns(seed: ScriptVideoSeed, userId: string): Row {
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('ic'),
    workbench: 'ic',
    projectId: `project-${seed.label}-ic`,
    ownerUserId: userId,
  }
}

function snapshotJson(seed: ScriptVideoSeed, userId: string): Row {
  return {
    format: 'optisensus.script-video@1',
    name: '合成脚本副本',
    sourceExampleId: 'pet-four-scripts',
    rows: [
      {
        index: 0,
        itemKey: '1-1-1',
        text: '场景：窗台\n竖屏 8 秒\n清晨的窗台上，一只橘猫伸了个懒腰。',
        title: '窗台',
        ratio: '9:16',
        seconds: 8,
        spoken: 17,
        secondsValid: true,
        warning: null,
      },
    ],
    settings: {
      shootingRequirements: '沿用原稿中的场景、角色和动作，保留原对白。',
      aiStoryboard: false,
      autoGenerate: false,
      storyboardProfileKey: null,
      videoProfileKey: null,
      videoQuality: '720p',
      videoGenerateAudio: false,
      videoWorkflowRef: null,
    },
    createdByUserId: userId,
  }
}

function fixtureCopy(seed: ScriptVideoSeed, userId: string, copyId: string): Row {
  return {
    id: copyId,
    ...scopeColumns(seed, userId),
    requestKey: `fixture-script-video-${seed.label}`,
    requestHash: REQUEST_HASH,
    sourceExampleId: 'pet-four-scripts',
    name: '合成脚本副本',
    latestVersion: 1,
    createdByUserId: userId,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function fixtureVersion(seed: ScriptVideoSeed, userId: string, copyId: string): Row {
  return {
    id: `script-video-${seed.label}-ic-version-1`,
    ...scopeColumns(seed, userId),
    copyId,
    version: 1,
    name: '合成脚本副本',
    sourceExampleId: 'pet-four-scripts',
    snapshotJson: snapshotJson(seed, userId),
    snapshotDigest: SNAPSHOT_DIGEST,
    createdByUserId: userId,
    createdAt: CREATED_AT,
  }
}

function fixtureTask(seed: ScriptVideoSeed, userId: string, copyId: string): Row {
  return {
    id: `script-video-${seed.label}-ic-task-0`,
    ...scopeColumns(seed, userId),
    copyId,
    version: 1,
    kind: 'storyboard',
    itemKey: '1-1-1',
    status: 'failed',
    attempt: 1,
    profileKey: 'storyboard-default',
    requestKey: `fixture-script-video-${seed.label}-task-0`,
    invocationId: null,
    resultJson: {},
    errorCode: 'SCRIPT_VIDEO_TASK_FAILED',
    errorMessage: '合成失败样例',
    createdByUserId: userId,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function fixtureRender(seed: ScriptVideoSeed, userId: string, copyId: string): Row {
  return {
    id: `script-video-${seed.label}-ic-render-0`,
    ...scopeColumns(seed, userId),
    copyId,
    version: 1,
    requestKey: `fixture-script-video-${seed.label}-render-0`,
    requestHash: REQUEST_HASH,
    status: 'failed',
    attempt: 1,
    title: '合成脚本副本',
    recipeDigest: RECIPE_DIGEST,
    outputVersionId: null,
    outputSha256: OUTPUT_SHA,
    outputBytes: null,
    fileName: null,
    manifestJson: {},
    archiveId: null,
    errorCode: 'SCRIPT_VIDEO_RENDER_FAILED',
    errorMessage: '合成渲染失败样例',
    createdByUserId: userId,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function scriptVideoFixtureRows(seed: ScriptVideoSeed): {
  scriptVideoCopies: Row[]
  scriptVideoVersions: Row[]
  scriptVideoTasks: Row[]
  scriptVideoRenders: Row[]
} {
  const userId = `user-${seed.label}`
  const copyId = `script-video-${seed.label}-ic-copy-0`
  return {
    scriptVideoCopies: [fixtureCopy(seed, userId, copyId)],
    scriptVideoVersions: [fixtureVersion(seed, userId, copyId)],
    scriptVideoTasks: [fixtureTask(seed, userId, copyId)],
    scriptVideoRenders: [fixtureRender(seed, userId, copyId)],
  }
}

export function scriptVideoBatchRows(business: {
  scriptVideoCopies: Row[]
  scriptVideoVersions: Row[]
  scriptVideoTasks: Row[]
  scriptVideoRenders: Row[]
}): Record<string, Row[]> {
  return {
    'business.script_video_copies': business.scriptVideoCopies,
    'business.script_video_versions': business.scriptVideoVersions,
    'business.script_video_tasks': business.scriptVideoTasks,
    'business.script_video_renders': business.scriptVideoRenders,
  }
}
