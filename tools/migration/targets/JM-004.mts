import type { JmTaskRecord } from '../../../apps/api/src/jm/types.ts'
import { runAdapter } from '../adapter.mts'
import type { JmOperationDeps, JmProjectContext } from '../../../apps/api/src/jm/ops-shared.ts'
// 仅提供本场景的外部端口，调用未配置的方法会直接失败。
function fixture<T>(fields: Partial<T>): T {
  return fields as T
}

const { JmError } = await import('../../../apps/api/src/jm/errors.ts')
const context: JmProjectContext = {
  userId: 'author',
  scope: { workspaceId: 'space', ownerNamespace: 'team', workbench: 'jm', projectId: 'garden' },
}
const { buildTranscriptionOutcome } = await import('../../../apps/api/src/jm/transcription-outcome.ts')
const { parseTranscribeOptions, parseTranscribeBody } =
  await import('../../../apps/api/src/jm/transcription-policy.ts')
const { previewPunctuation } = await import('../../../apps/api/src/jm/transcription.ops.ts')

type Line = { beginMs: number; endMs: number; confidence: number }
type Input =
  | { op: 'timeline'; lines: Line[]; existingScript: string }
  | { op: 'preview'; script: string }
  | { op: 'options'; keywords: string }

function outcome(lines: Line[], existingScript: string) {
  const sentences = lines.map(({ beginMs, endMs, confidence }) => {
    const timing = { beginMs, endMs, timingGap: false, timingReason: null }
    return {
      ...timing,
      text: '公園。',
      simplifiedText: '公园。',
      words: [
        {
          ...timing,
          text: '公園',
          simplifiedText: '公园',
          punctuation: '。',
          simplifiedPunctuation: '。',
          confidence,
        },
      ],
    }
  })
  const { rawText, originalText, scriptToSave, segments, backups } = buildTranscriptionOutcome({
    existingScript,
    now: new Date('2026-01-01T00:00:00Z'),
    speed: 4.2,
    timeline: {
      schemaVersion: '1.0',
      text: sentences.map((s) => s.text).join(''),
      simplifiedText: sentences.map((s) => s.simplifiedText).join(''),
      sentences,
      sentenceCount: lines.length,
      wordCount: lines.length,
      gapCount: 0,
      repeatedLinesPreserved: true,
    },
  })
  return {
    rawText,
    originalText,
    scriptToSave,
    segments: segments.map(({ text, beginMs, endMs, needsReview, uncertainWords }) => ({
      text,
      beginMs,
      endMs,
      needsReview,
      uncertainWords,
    })),
    backups: backups.map((b) => b.text),
  }
}
await runAdapter(async (input: Input | { keywordLimit: ['chars' | 'terms', number] }) => {
  if ('keywordLimit' in input) {
    const [mode, count] = input.keywordLimit
    const keywords =
      mode === 'chars' ? '甲'.repeat(count) : Array.from({ length: count }, (_, i) => '词' + i).join(',')
    const result = parseTranscribeBody({ modelProfileKey: 'speech-primary', keywords })
    if (!result.ok && result.code !== 'JM_TRANSCRIPTION_OPTIONS_INVALID') throw Error(result.code)
    return result.ok
  }
  try {
    if (input.op === 'options') return parseTranscribeOptions({ keywords: input.keywords })
    if (input.op === 'timeline') return outcome(input.lines, input.existingScript)
    const deps = fixture<JmOperationDeps>({
      store: fixture<JmOperationDeps['store']>({
        taskById: async () => fixture<JmTaskRecord>({ script: '保存的原稿。', speed: 4.2 }),
        transcriptionForTask: async () => null,
      }),
    })
    const { text, changed } = await previewPunctuation(deps, context, 'task', { script: input.script })
    return { text, changed }
  } catch (error) {
    if (
      error instanceof JmError &&
      ['JM_TRANSCRIPTION_EMPTY', 'JM_TRANSCRIPTION_OPTIONS_INVALID'].includes(error.code)
    )
      return { error: error.code }
    throw error
  }
})
