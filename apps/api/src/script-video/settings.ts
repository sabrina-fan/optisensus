import { DEFAULT_SHOOTING_REQUIREMENTS } from './prompts.ts'
import type { ScriptSettings, ScriptVideoQuality } from './types.ts'

export const SCRIPT_VIDEO_QUALITIES: readonly ScriptVideoQuality[] = ['480p', '720p', '1080p']

const SIZE_TABLE: Readonly<Record<ScriptVideoQuality, Readonly<Record<'9:16' | '16:9', string>>>> = {
  '480p': { '9:16': '496x864', '16:9': '864x496' },
  '720p': { '9:16': '720x1280', '16:9': '1280x720' },
  '1080p': { '9:16': '1080x1920', '16:9': '1920x1080' },
}

export function defaultScriptSettings(): ScriptSettings {
  return {
    shootingRequirements: DEFAULT_SHOOTING_REQUIREMENTS,
    aiStoryboard: false,
    autoGenerate: false,
    storyboardProfileKey: null,
    videoProfileKey: null,
    videoQuality: '720p',
    videoGenerateAudio: true,
    videoWorkflowRef: null,
  }
}

export function videoSizeOf(quality: ScriptVideoQuality, ratio: '9:16' | '16:9'): string {
  return SIZE_TABLE[quality][ratio]
}

export function normalizeScriptSettings(input: Partial<ScriptSettings>): ScriptSettings {
  const base = defaultScriptSettings()
  return {
    shootingRequirements:
      input.shootingRequirements === undefined ? base.shootingRequirements : input.shootingRequirements,
    aiStoryboard: input.aiStoryboard ?? base.aiStoryboard,
    autoGenerate: input.autoGenerate ?? base.autoGenerate,
    storyboardProfileKey:
      input.storyboardProfileKey === undefined ? base.storyboardProfileKey : input.storyboardProfileKey,
    videoProfileKey: input.videoProfileKey === undefined ? base.videoProfileKey : input.videoProfileKey,
    videoQuality: input.videoQuality ?? base.videoQuality,
    videoGenerateAudio: input.videoGenerateAudio ?? base.videoGenerateAudio,
    videoWorkflowRef: input.videoWorkflowRef === undefined ? base.videoWorkflowRef : input.videoWorkflowRef,
  }
}
