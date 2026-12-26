import { isRecord } from './shared.ts'

function title(index: number) {
  return '第 ' + (index + 1) + ' 张'
}

function jsonDrafts(answer: string) {
  const object = answer.indexOf('{')
  const start = object < 0 ? answer.indexOf('[') : object
  const end = answer.lastIndexOf(object < 0 ? ']' : '}')
  if (start >= 0 && end > start) {
    try {
      const parsed: unknown = JSON.parse(answer.slice(start, end + 1))
      const items = isRecord(parsed) ? parsed.items : parsed
      if (Array.isArray(items)) {
        const drafts = items.flatMap((item: unknown, index) => {
          if (!isRecord(item) || typeof item.prompt !== 'string' || !item.prompt.trim()) return []
          return [
            {
              title: (typeof item.title === 'string' && item.title.trim()) || title(index),
              prompt: item.prompt.trim(),
            },
          ]
        })
        return drafts
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
    }
  }
  return []
}
export function parseSeries(answer: string, count: number, base: string) {
  const drafts = jsonDrafts(answer)
  if (drafts.length) return drafts.slice(0, count)
  const lines = answer
    .split('\n')
    .map((line) => line.replace(/^[-*\d.、\s]+/u, '').trim())
    .filter(Boolean)
  if (lines.length) return lines.slice(0, count).map((prompt, index) => ({ title: title(index), prompt }))
  return Array.from({ length: count }, (_, index) => ({
    title: title(index),
    prompt: base + '\n\n系列图片：' + title(index) + '，画面重点与其他图片保持差异。',
  }))
}
