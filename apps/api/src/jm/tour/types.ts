export type TourThemeId = 'villa' | 'yacht' | 'cruise' | 'factory' | 'coast' | 'city'

export type TourSettings = {
  theme: TourThemeId
  style: string
  route: 'auto' | 'theme'
  outfit_policy: 'base' | 'occasional'
  product: string
  product_details: string
  camera: 'selfie' | 'follow'
  rhythm: 'auto' | 'long' | 'short'
  shot_pacing: 'continuous' | 'adaptive'
  extras: boolean
  notes: string
}

export type TourArea = {
  id: string
  title: string
  description: string
}

export type TourTheme = {
  id: TourThemeId
  title: string
  areas: TourArea[]
}

export type TourStyle = {
  id: string
  title: string
  description: string
  colors: [string, string, string]
}

export type TourWardrobe = { title: string; description: string }

export type TourProduct = { title: string; keywords: string[]; process: string }

export type TourRouteProfile = {
  id: string
  path: string[]
  titles: string[]
  min_seconds: number
  stairs: boolean
  passage: string
  candidate: boolean
}

type TourShotKind = 'presenter'

export type TourShot = {
  start: number
  end: number
  kind: TourShotKind
  text: string
  description: string
}

export type TourMovement = 'stay' | 'walk'
export type TourCutPolicy = 'continuous' | 'multi_area' | 'long_action' | 'reframe'
export type TourEndingPose = 'auto' | 'standing' | 'seated'

export type TourPlanData = {
  seed?: number
  wardrobe?: string
  theme: TourThemeId
  area: string
  title: string
  description: string
  camera: 'selfie' | 'follow'
  outfit_mode: string
  outfit_custom: string
  notes: string
  movement: TourMovement
  end_area: string
  cut_policy: TourCutPolicy
  cut_reason: string
  shot_end_area: string
  ending_pose: TourEndingPose
  action: string
  shots: TourShot[]
}

export type TourPlanRow = {
  theme?: string
  area?: string
  notes?: string
  camera?: string
  outfit_mode?: string
  outfit_custom?: string
  movement?: string
  end_area?: string
  cut_policy?: string
  cut_reason?: string
  shot_end_area?: string
  ending_pose?: string
}

export type TourPacingSummary = {
  duration: number
  target: number
  planned: number
  generation_segments: number
  note: string
  warning: string
}

export type TourProductChoice = {
  id: string
  title: string
  process: string
  details: string
}

export type TourSegmentSummary = {
  index: number
  position: number
  text: string
  duration: number
  speech_rate: number | null
  status: string
  frozen: boolean
  has_file: boolean
  theme: string
  style: string
  area: string
  area_title: string
  movement: string
  end_area: string
  route: string
  route_areas: string[]
  cut_policy: string
  cut_reason: string
  shot_end_area: string
  camera: string
  outfit_mode: string
  outfit_custom: string
  notes: string
  ending_pose: string
  action: string
  sound: string
  shots: TourShot[]
  prompt: string
}

export type TourRouteSnapshot = {
  kind: 'tour_route'
  format_version: 1
  task_id: string
  task_version: number
  route_version: number
  source: TourRouteSource
  style: string
  theme: string
  settings: TourSettings
  pacing: TourPacingSummary
  segments: TourSegmentSummary[]
  route_plan: {
    segment_count: number
    total_duration: number
    style_title: string
    product_title: string
    stops: string[]
    route_text: string
  }
  digest: string
}

export type TourRouteSource =
  | 'initial'
  | 'save_plan'
  | 'optimize_pending'
  | 'replan'
  | 'save_segments'
  | 'update_task'
