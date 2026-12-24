import { addError, addUnparseableField, type ImportContext } from './context.ts'
import { tryDecodeUtf8 } from './util.ts'

export function readJsonMember(ctx: ImportContext, path: string): unknown {
  const bytes = ctx.members.get(path)
  if (bytes === undefined) {
    addError(ctx, 'MANIFEST_MISSING', `归档缺少工程清单：${path}`, path)
    return undefined
  }
  const text = tryDecodeUtf8(bytes)
  if (text === undefined) {
    addError(ctx, 'MANIFEST_INVALID_UTF8', '工程清单不是有效的 UTF-8 文本', path)
    return undefined
  }
  return parseJsonText(ctx, text, path)
}

function parseJsonText(ctx: ImportContext, text: string, location: string): unknown {
  try {
    return JSON.parse(text.replace(/^\ufeff/u, '')) as unknown
  } catch (error) {
    const detail = error instanceof Error ? error.message : '未知解析错误'
    if (location.startsWith('project/')) {
      addUnparseableField(ctx, location, `JSON 无法解析：${detail}`)
    } else {
      addError(ctx, 'MANIFEST_INVALID_JSON', `工程清单 JSON 无法解析：${detail}`, location)
    }
    return undefined
  }
}
