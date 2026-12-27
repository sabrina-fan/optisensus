import { test } from 'node:test'
import { runRealCosScenario } from './support/qa-shared-real-external-cos.mts'
import { runRealModelScenario } from './support/qa-shared-real-external-model.mts'

const REAL_COS = process.env.QA_SHARED_REAL_COS === '1'
const REAL_MODEL = process.env.QA_SHARED_REAL_MODEL === '1'

test(
  '真实 COS：三工作台隔离、权限降级、关闭回退、多版本原片保护与隔离留存或逐对象清理',
  { skip: !REAL_COS, timeout: 240_000 },
  () => runRealCosScenario(),
)

test(
  '真实模型：独立 platform-api 完成一次最小 Bailian 文本调用并记录用量',
  { skip: !REAL_MODEL, timeout: 180_000 },
  () => runRealModelScenario(),
)
