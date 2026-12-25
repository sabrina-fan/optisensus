import { test } from 'node:test'
import {
  assertComposeBodyRules,
  assertCurrentCompositionView,
  assertHistoricalView,
  assertInputValidation,
  assertOutputValidation,
  assertPolicyContract,
  assertReadGrantRules,
  assertReplacedHistory,
  assertSupersededHistory,
} from './support/jm-014-composition-domain-support.mts'

test('合成策略声明官方无水印许可、默认不擦除与计费限制，参数与读授权门禁严格', () => {
  assertPolicyContract()
  assertComposeBodyRules()
  assertReadGrantRules()
})

test('合成输入与输出校验覆盖顺序时长、帧数、分辨率、编码与音轨参数', () => {
  assertInputValidation()
  assertOutputValidation()
})

test('历史版本按当前分段版本判定：换片标记历史，重叠成片仅最新当前，恢复旧片段后旧成片重新当前', () => {
  assertReplacedHistory()
  assertSupersededHistory()
})

test('成片视图区分当前与历史、保留片段版本来源且不泄露内部字段', () => {
  assertCurrentCompositionView()
  assertHistoricalView()
})
