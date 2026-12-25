import type { OwnedTable } from './role-types.mts'

export const BOOK_CREATION_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/books',
    schema: 'business',
    table: 'book_creation_runs',
    model: 'BookCreationRun',
    delegate: 'bookCreationRun',
    role: 'books_app',
  },
  {
    owner: 'platform/books',
    schema: 'business',
    table: 'book_creation_batches',
    model: 'BookCreationBatch',
    delegate: 'bookCreationBatch',
    role: 'books_app',
  },
]
