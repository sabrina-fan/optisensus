import type { OwnedTable } from './role-types.mts'

export const LIBRARY_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/library',
    schema: 'business',
    table: 'library_items',
    model: 'LibraryItem',
    delegate: 'libraryItem',
    role: 'library_app',
  },
  {
    owner: 'platform/library',
    schema: 'business',
    table: 'library_jobs',
    model: 'LibraryJob',
    delegate: 'libraryJob',
    role: 'library_app',
  },
]
