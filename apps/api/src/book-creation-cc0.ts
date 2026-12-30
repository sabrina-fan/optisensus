import type { SoundCueRecord } from './sound/types.ts'
import type { CreationSound } from './books/studio-types.ts'

// 当前没有授权的外部服务。离线适配器只接收固定动作词，不接触文案、文件或用户地址。
const terms = { tap: 'mouse', swipe: 'swish', pop: 'interface', chime: 'interface' } as const
type Term = (typeof terms)[keyof typeof terms]
type Search = (query: readonly Term[]) => Promise<string[]>

function configuredSearch(): Search | undefined {
  if (process.env.NODE_ENV !== 'test') return
  switch (process.env.OPTISENSUS_CY_CC0_SEARCH) {
    case 'fixture':
      return async (words) => words.map((word) => 'https://opengameart.org/content/qa-' + word)
    case 'fixture-offline':
      return async () => {
        throw new Error('offline')
      }
    default:
      return undefined
  }
}

export function cc0PreviewEnabled() {
  return !!configuredSearch()
}

export async function searchActions(
  enabled: boolean,
  cues: readonly Pick<SoundCueRecord, 'kind'>[],
  lookup = configuredSearch(),
): Promise<{ search: CreationSound['search']; hits: Set<string> }> {
  const hits = new Set<string>()
  if (!enabled || !cues.length) return { search: 'disabled', hits }
  if (!lookup) return { search: 'unavailable', hits }
  try {
    const words = [...new Set(cues.map((c) => terms[c.kind]))]
    const urls = await lookup(words)
    for (const url of urls)
      if (/^https:\/\/opengameart\.org\/content\/[a-z0-9-]{1,128}$/u.test(url)) hits.add(url)
    return { search: 'fixture', hits }
  } catch {
    return { search: 'offline', hits }
  }
}
