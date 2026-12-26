import type { JmSegment } from '../types.ts'
import { WARDROBES } from './catalog-options.ts'
import { readTourData, type WorkSegment } from './segment-model.ts'
import type { TourPlanData } from './types.ts'

export const JM_DEFAULT_WARDROBE = '米白色西装外套，浅色内搭，简洁首饰'

export function baseWardrobe(data: TourPlanData) {
  return data.wardrobe || JM_DEFAULT_WARDROBE
}

export function outfitText(data: TourPlanData | null, fallback?: string): string {
  const base = data?.wardrobe || fallback || JM_DEFAULT_WARDROBE
  if (!data) return base
  if (data.outfit_mode === 'custom') return data.outfit_custom.trim()
  return WARDROBES[data.outfit_mode]?.description || base
}

// Keep the stored mode key for round trips. Only the resolved clothing text
// determines whether the actual garment is the same across scenes.
function sameOutfit(a: TourPlanData | null, b: TourPlanData | null, base?: string) {
  const fallback = base || a?.wardrobe || b?.wardrobe
  return outfitText(a, fallback).trim() === outfitText(b, fallback).trim()
}

export function hasSameOutfit(a: JmSegment, b: JmSegment, base?: string) {
  return sameOutfit(readTourData(a), readTourData(b), base)
}

export function usesFirstWardrobe(first: WorkSegment, item: WorkSegment) {
  return item.position > 0 && Boolean(first.raw.file) && sameOutfit(first.tour, item.tour)
}
