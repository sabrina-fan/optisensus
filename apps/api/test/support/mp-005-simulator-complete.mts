import { bookFreeText } from './mp-005-simulator-book-free.mts'
import type { SimInvocation, SimProfileConfig, SimUsage } from './mp-005-simulator-types.mts'
import { buildModeOutcome } from './mp-005-simulator-modes.mts'

export const SYNTHETIC_USAGE: SimUsage = {
  inputTokens: 4,
  outputTokens: 2,
  totalTokens: 6,
  providerFeeMicros: 0,
}

function syntheticBookIdeas(input: Record<string, unknown>): unknown {
  const allowed = Array.isArray(input.allowedPageRefs)
    ? input.allowedPageRefs.filter((entry): entry is number => typeof entry === 'number')
    : []
  const pages = allowed.length > 0 ? allowed : [4, 5, 6]
  const pageAt = (index: number): number => pages[Math.min(index, pages.length - 1)] ?? 4
  const script = (topic: string): string =>
    `准备做这方面的内容，可以先想清楚一个问题：${topic}。` +
    '第一步，明确读者现在最需要解决的场景，把问题写成清楚的开场，避免空泛口号。' +
    '第二步，从书页里找出可以直接执行的方法，写清楚动作、顺序和检查点。' +
    '第三步，把书中的方法改写成自己的表达，再用目录承接，让读者知道下一步该翻到哪一节。'
  return {
    text: JSON.stringify({
      ideas: [
        {
          title: '书页方法拆解',
          category: 'code',
          script: script('书页方法拆解'),
          pageRefs: [pageAt(0)],
          referenceIds: [],
        },
        {
          title: '目录承接示例',
          category: 'mixed',
          script: script('目录承接示例'),
          pageRefs: [pageAt(1)],
          referenceIds: [],
        },
        {
          title: '配音对齐检查',
          category: 'pages',
          script: script('配音对齐检查'),
          pageRefs: [pageAt(2)],
          referenceIds: [],
        },
      ],
    }),
  }
}

export function syntheticOutput(
  config: SimProfileConfig,
  configVersion: number,
  parameters: Record<string, unknown>,
  input?: Record<string, unknown>,
): unknown {
  if (config.modelId === 'synthetic-book-ideas' && input !== undefined) {
    return syntheticBookIdeas(input)
  }
  if (config.modelId === 'synthetic-book-ideas-invalid') {
    return { text: 'not json' }
  }
  const text = bookFreeText(config.modelId, input)
  if (text !== undefined) return { text }
  return {
    text: `synthetic:${config.modelId}:v${configVersion}`,
    parameters,
  }
}

export function completePendingInvocation(
  invocation: SimInvocation,
  config: SimProfileConfig,
  configVersion: number,
): SimInvocation['status'] {
  const depth = invocation.depth
  const generation = invocation.generation
  const modeInput = generation !== undefined ? { generation } : depth !== undefined ? { depth } : undefined
  const outcome =
    modeInput === undefined ? undefined : buildModeOutcome(modeInput, config.modelId, invocation.parameters)
  if (outcome === undefined) {
    invocation.status = 'succeeded'
    invocation.output = syntheticOutput(config, configVersion, invocation.parameters)
    invocation.usage = SYNTHETIC_USAGE
    return 'succeeded'
  }
  invocation.status = outcome.status
  invocation.output = outcome.output
  invocation.error = outcome.error
  invocation.usage = outcome.usage
  invocation.stream = outcome.stream
  return outcome.status
}

export function shapedUsage(config: SimProfileConfig, usage: SimUsage | null): SimUsage | null {
  if (usage && config.usageShape === 'text-detail')
    return {
      inputTokens: 43,
      outputTokens: 13,
      totalTokens: 56,
      textDetails: {
        meteredAt: '2026-12-30T05:00:00.000Z',
        cachedInputTokens: 0,
        uncachedInputTokens: 43,
        reasoningTokens: 10,
        nonReasoningOutputTokens: 3,
        tariffBand: 'off_peak',
        tariffVersion: 'text-fixture-01',
        inputRateCny: '1.000000',
        cacheRateCny: '0.020000',
        outputRateCny: '4.000000',
        calculatedFeeCny: '0.000095',
      },
    }
  if (usage === null || config.usageShape !== 'tokens-only') return usage
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.totalTokens,
  }
}
