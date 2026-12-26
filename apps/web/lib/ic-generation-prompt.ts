import { fetchIcSystemPrompts, modelSettingsBase } from './model-settings-client.ts'

export function prefixedPrompt(prompt: string, system: string) {
  const prefix = system.trim()
  return prefix ? prefix + '\n\n' + prompt : prompt
}

export async function readGenerationPrompt(workspaceId: string, kind: string) {
  if (kind === 'audio') return ''
  if (kind !== 'image' && kind !== 'text' && kind !== 'video') throw new Error('不支持的生成模式')
  try {
    const prompts = await fetchIcSystemPrompts(modelSettingsBase(workspaceId, 'ic'))
    return prompts[kind].trim()
  } catch {
    throw new Error('系统提示词读取失败，请刷新并核对工作空间权限')
  }
}

export async function verifyGenerationPrompt(workspaceId: string, kind: string, expected: string) {
  if ((await readGenerationPrompt(workspaceId, kind)) !== expected)
    throw new Error('系统提示词已变化，请刷新并重新核对预览')
}
