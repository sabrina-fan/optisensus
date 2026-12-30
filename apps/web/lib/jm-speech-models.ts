import { fetchModelCapabilities, modelSettingsBase } from './model-settings-client.ts'

export function fetchSpeechModels(workspaceId: string, purpose: 'speech.transcribe' | 'speech.analyze') {
  return fetchModelCapabilities(modelSettingsBase(workspaceId, 'jm'), purpose)
}
