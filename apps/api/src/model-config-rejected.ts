import { AccessError } from './access-policy.js'

// 对外与配置暂不可用共用脱敏响应，内部只标记受理前明确拒绝的提交。
export class ModelConfigRejected extends AccessError {
  constructor() {
    super('MODEL_CONFIG_UNAVAILABLE', '模型配置暂不可用', 503, 'model_config_rejected')
  }
}
