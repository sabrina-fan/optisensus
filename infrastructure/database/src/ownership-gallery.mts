import type { OwnedTable } from './role-types.mts'

export const GALLERY_OBSERVABILITY_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/gallery',
    schema: 'business',
    table: 'gallery_entries',
    model: 'GalleryEntry',
    delegate: 'galleryEntry',
    role: 'gallery_app',
  },
  {
    owner: 'platform/gallery',
    schema: 'business',
    table: 'gallery_history_clips',
    model: 'GalleryHistoryClip',
    delegate: 'galleryHistoryClip',
    role: 'gallery_app',
  },
  {
    owner: 'platform/gallery',
    schema: 'business',
    table: 'gallery_tasks',
    model: 'GalleryTask',
    delegate: 'galleryTask',
    role: 'gallery_app',
  },
  {
    owner: 'platform/gallery',
    schema: 'business',
    table: 'gallery_task_items',
    model: 'GalleryTaskItem',
    delegate: 'galleryTaskItem',
    role: 'gallery_app',
  },
  {
    owner: 'platform/observability',
    schema: 'business',
    table: 'observability_records',
    model: 'ObservabilityRecord',
    delegate: 'observabilityRecord',
    role: 'observability_app',
  },
]
