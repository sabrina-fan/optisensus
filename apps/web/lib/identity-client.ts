export type JsonRecord = Record<string, unknown>

export function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined
}

export async function readJsonRecord(response: Response): Promise<JsonRecord | undefined> {
  try {
    return asRecord(await response.json())
  } catch {
    return undefined
  }
}

export function safeErrorMessage(payload: JsonRecord | undefined, fallback: string): string {
  const message = payload?.message
  if (typeof message === 'string' && message.trim().length > 0 && message.length <= 200) {
    return message
  }
  return fallback
}
