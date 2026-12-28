export type StudioReferenceVideo = { projectId: string; assetId: string; versionId: string }

export type StudioReferenceInput = {
  account: string
  caption: string
  category?: string
  note?: string
  query?: string
  url?: string
  likes?: string
  shares?: string
  sales?: string
  observedAt?: string
  referenceVideo?: StudioReferenceVideo
}

export type StudioReference = Required<Omit<StudioReferenceInput, 'referenceVideo'>> & {
  id: string
  researchRun?: string
  source: string
  created: string
  video: string | null
  referenceVideo?: StudioReferenceVideo
}
