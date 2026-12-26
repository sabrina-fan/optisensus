// Only read records already associated with this book. PostgreSQL JSONB does not
// preserve insertion order, so restore the original registration field order.
const fields = [
  'id',
  'account',
  'caption',
  'query',
  'url',
  'likes',
  'shares',
  'sales',
  'observedAt',
  'category',
  'note',
  'source',
  'video',
  'created',
  'researchRun',
  'researchSource',
  'published',
  'platformScore',
  'comments',
  'favorites',
  'formatVerified',
  'product',
  'referenceType',
  'metricBasis',
]

type Reference = { id: string; content: string }

function referenceOf(value: unknown): Reference[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  const row = value as Record<string, unknown>
  if (
    typeof row.id !== 'string' ||
    !row.id ||
    typeof row.account !== 'string' ||
    !row.account.trim() ||
    typeof row.caption !== 'string' ||
    !row.caption.trim()
  )
    return []
  const pairs = registrationFields(row.researchRun).flatMap((key) => {
    const field = row[key]
    if (typeof field !== 'string' && typeof field !== 'boolean' && field !== null) return []
    return [JSON.stringify(key) + ': ' + JSON.stringify(field)]
  })
  return [{ id: row.id, content: '{' + pairs.join(', ') + '}' }]
}

export function ideaReferences(state: object) {
  const raw: unknown = 'references' in state ? state.references : undefined
  const entries: Reference[] = Array.isArray(raw) ? raw.flatMap(referenceOf) : []
  return {
    latest: entries.at(-1)?.id,
    allowed: new Set(entries.map((entry) => entry.id)),
    context: entries
      .slice(-10)
      .map((entry) => entry.content)
      .join(', '),
  }
}

function registrationFields(researchRun: unknown) {
  // Research imports add the publication time before the source, manual entries after it.
  const order = fields.slice()
  if (researchRun) order.splice(order.indexOf('researchSource'), 2, 'published', 'researchSource')
  return order
}
