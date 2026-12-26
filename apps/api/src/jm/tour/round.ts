import { createHash } from 'node:crypto'

export function roundStyle({
  id,
  roundKey,
  wardrobe,
}: {
  id?: string | undefined
  roundKey?: string | undefined
  wardrobe?: string | undefined
}) {
  if (!id) return wardrobe ? { wardrobe } : {}
  const seed = createHash('sha256')
    .update(id + (roundKey ?? ''))
    .digest()
    .readUInt32BE()
  return { seed, wardrobe: wardrobe ?? '' }
}
