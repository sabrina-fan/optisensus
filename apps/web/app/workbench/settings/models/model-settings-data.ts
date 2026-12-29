import { fetchModelCapabilities, fetchModelSelections } from '../../../../lib/model-settings-client.ts'
import type { ModelCapability, ModelWorkbenchSelection } from '../../../../lib/model-settings-model.ts'

export type ModelSettingsData = {
  capabilities: ModelCapability[]
  selections: ModelWorkbenchSelection[]
}

export async function loadModelSettingsData(base: string): Promise<ModelSettingsData> {
  const [capabilities, selections] = await Promise.all([
    fetchModelCapabilities(base),
    fetchModelSelections(base),
  ])
  return { capabilities, selections }
}
