type Row = Record<string, unknown>

function optionalText(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw new Error(`JM 记录字段 ${key} 损坏`)
}

function optionalNumber(row: Row, key: string): number | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') return Number(value)
  throw new Error(`JM 记录字段 ${key} 损坏`)
}

export function storedRoundNumber(row: Row): number {
  const value = optionalNumber(row, 'roundNumber')
  if (value === null) return 1
  if (!Number.isSafeInteger(value) || value < 1) throw new Error('JM 任务轮次损坏')
  return value
}

export function storedRoundKey(row: Row): string {
  const value = optionalText(row, 'roundKey')
  if (value === null) return 'r1'
  if (value.length === 0 || value.length > 128) throw new Error('JM 任务轮次键损坏')
  return value
}
