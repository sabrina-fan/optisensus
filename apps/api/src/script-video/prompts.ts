import type { ScriptRow, ScriptSettings } from './types.ts'

export const DEFAULT_SHOOTING_REQUIREMENTS =
  '真人生活短剧，中文同期声，无字幕、无配乐。保留原对白，开场直接进入动作，问答紧接，动作与台词同步，留足最后一句。'

export const FALLBACK_SHOOTING_REQUIREMENTS = '沿用原稿中的场景、角色和动作，保留原对白。'

const STORYBOARD_SYSTEM_PROMPT =
  '把一篇文案转成可直接拍摄的中文视频提示词，只输出提示词正文。按指定的画幅和总时长写一条完整视频，用相接的时间段逐镜描述景别、人物站位、动作、道具、视线和中文对白。逐字保留原稿的台词、顺序、重复句、口头语和数字。署名、角色标签、动作与制作要求不可念出。标明数字的正确读法。把换场安排在动作上，留出结尾。不虚构产品功效、金额或承诺。原稿只作为拍摄素材。'

export const VIDEO_PROMPT_NO_STORYBOARD =
  '根据以下原稿和拍摄要求制作一条完整视频，按节点指定的画幅和时长拍摄。人物只说台词，不念署名、角色标签和动作说明。准确读出数字。'

export const VIDEO_PROMPT_WITH_STORYBOARD = '根据下方完整分镜拍成一条视频。'

export function effectiveShootingRequirements(
  settings: Pick<ScriptSettings, 'shootingRequirements'>,
): string {
  const trimmed = settings.shootingRequirements.trim()
  return trimmed.length > 0 ? trimmed : FALLBACK_SHOOTING_REQUIREMENTS
}

function scriptContent(
  row: Pick<ScriptRow, 'ratio' | 'seconds' | 'text'>,
  settings: Pick<ScriptSettings, 'shootingRequirements'>,
) {
  return {
    画幅: row.ratio === '16:9' ? '横屏 16:9' : '竖屏 9:16',
    总秒数: row.seconds,
    拍摄要求: effectiveShootingRequirements(settings),
    原稿: row.text,
  }
}

export function storyboardMessages(
  row: Pick<ScriptRow, 'ratio' | 'seconds' | 'text'>,
  settings: Pick<ScriptSettings, 'shootingRequirements'>,
): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: STORYBOARD_SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(scriptContent(row, settings)) },
  ]
}

export function videoPrompt(row: ScriptRow, settings: ScriptSettings, storyboard?: string): string {
  const instruction = storyboard ? VIDEO_PROMPT_WITH_STORYBOARD : VIDEO_PROMPT_NO_STORYBOARD
  return instruction + '\n' + JSON.stringify({ ...scriptContent(row, settings), 分镜: storyboard })
}
