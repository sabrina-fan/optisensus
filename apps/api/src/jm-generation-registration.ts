import { JmGenerationController } from './jm-generation.controller.js'
import { JmGenerationRecoveryService } from './jm-generation-recovery.service.js'
import { JmGenerationService } from './jm-generation.service.js'

export const JM_GENERATION_CONTROLLERS = [JmGenerationController]
export const JM_GENERATION_PROVIDERS = [JmGenerationService, JmGenerationRecoveryService]
