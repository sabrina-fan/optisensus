export {
  cropVersionOf,
  isJmReferenceRole,
  normalizeReferenceRole,
  outfitKeyFromValues,
  outfitKeyOf,
  PERSON_MIN_VIDEO_PIXELS,
  referenceContentTypeAllowed,
  REFERENCE_LOCK_MESSAGE,
  WARDROBE_LOW_QUALITY_MESSAGE,
  WARDROBE_MIN_OUTPUT_EDGE,
  wardrobeCacheKey,
  wardrobePolicyFingerprint,
} from './reference-policy-base.ts'
export type { CropRegion, JmReferenceRole, JmReferenceStatus, TrimRange } from './reference-policy-base.ts'
export {
  checkPersonTrim,
  checkReferenceCrop,
  defaultCropRegion,
  personOutputSize,
  validateWardrobeRegion,
} from './reference-policy-crop.ts'
export type { WardrobeRegionResult } from './reference-policy-crop.ts'
export {
  assertReferenceEditable,
  referencesLocked,
  planFirstSegmentWardrobe,
  planReferenceChange,
  segmentDependency,
  wardrobeUsages,
} from './reference-policy-change.ts'
export type { ReferenceChangePlan, WardrobePlan, WardrobeUsage } from './reference-policy-change.ts'
