type JmOwnedTable = {
  owner: 'platform/jm'
  schema: 'business'
  table: string
  model: string
  delegate: string
  role: 'jm_app'
}

export const JM_OWNERSHIP: readonly JmOwnedTable[] = [
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_libraries',
    model: 'JmLibrary',
    delegate: 'jmLibrary',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_library_assets',
    model: 'JmLibraryAsset',
    delegate: 'jmLibraryAsset',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_library_uploads',
    model: 'JmLibraryUpload',
    delegate: 'jmLibraryUpload',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_library_settings',
    model: 'JmLibrarySetting',
    delegate: 'jmLibrarySetting',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_tasks',
    model: 'JmTask',
    delegate: 'jmTask',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_task_media',
    model: 'JmTaskMedia',
    delegate: 'jmTaskMedia',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_task_benchmarks',
    model: 'JmTaskBenchmark',
    delegate: 'jmTaskBenchmark',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_transcriptions',
    model: 'JmTranscription',
    delegate: 'jmTranscription',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_pace_measurements',
    model: 'JmPaceMeasurement',
    delegate: 'jmPaceMeasurement',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_hold_outbox',
    model: 'JmHoldOutbox',
    delegate: 'jmHoldOutbox',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_segment_uploads',
    model: 'JmSegmentUpload',
    delegate: 'jmSegmentUpload',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_segment_versions',
    model: 'JmSegmentVersion',
    delegate: 'jmSegmentVersion',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_segment_reviews',
    model: 'JmSegmentReview',
    delegate: 'jmSegmentReview',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_segment_confirmations',
    model: 'JmSegmentConfirmation',
    delegate: 'jmSegmentConfirmation',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_tour_route_versions',
    model: 'JmTourRouteVersion',
    delegate: 'jmTourRouteVersion',
    role: 'jm_app',
  },
  {
    owner: 'platform/jm',
    schema: 'business',
    table: 'jm_tour_operations',
    model: 'JmTourOperation',
    delegate: 'jmTourOperation',
    role: 'jm_app',
  },
] as const
