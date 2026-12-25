export type JmTailFrameCache = {
  platformVersionId: string
  holderId: string
  sourceVersionId: string
  sourceSha256: string
  imageSha256: string
  byteSize: number
  contentType: 'image/png'
  width: number
  height: number
  extractedAt: string
  executionId: string
  actualPts: number
  actualTimeBaseNumerator: number
  actualTimeBaseDenominator: number
  policyVersion: number
  policyFingerprint?: string
}
