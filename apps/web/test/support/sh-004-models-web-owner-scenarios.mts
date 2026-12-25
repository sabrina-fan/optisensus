import {} from './sh-004-models-web-member.mts'
import { type ModelWebServices } from './sh-004-models-web-services.mts'

export function injectHiddenFields(services: ModelWebServices): void {
  services.simulator.setAdminExtra({
    profile: {
      secret: 'SYNTHETIC_SH004_SECRET_MARKER',
      token: 'SYNTHETIC_SH004_TOKEN_MARKER',
    },
    draft: {
      providerOptions: {
        apiKey: 'SYNTHETIC_SH004_API_KEY_MARKER',
        token: 'SYNTHETIC_SH004_TOKEN_MARKER',
        nested: { keep: 'safe-option', secret: 'SYNTHETIC_SH004_NESTED_SECRET' },
      },
    },
    credential: {
      secret: 'SYNTHETIC_SH004_SECRET_MARKER',
      apiKey: 'SYNTHETIC_SH004_API_KEY_MARKER',
    },
  })
}
