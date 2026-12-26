import { runAdapter } from '../adapter.mts'
import {
  parseListPromptsQuery,
  searchPromptLibrary,
  parsePromptParameters,
  PromptError,
  type PromptEntry,
  type PromptCategory,
  type JsonValue,
} from '../../../apps/api/src/prompts/index.ts'
type Query = Record<string, string | string[]>
type Input =
  | ({ entries: PromptEntry[]; categories: PromptCategory[] } & ({ queries: Query[] } | { tagQuery: Query }))
  | { parameters: JsonValue }
await runAdapter((input: Input) => {
  if ('tagQuery' in input)
    return searchPromptLibrary({
      entries: input.entries,
      categories: input.categories,
      query: parseListPromptsQuery(input.tagQuery),
    }).tags
  if ('queries' in input) {
    const { entries, categories, queries } = input
    return queries.map((raw) => {
      const { items, total } = searchPromptLibrary({ entries, categories, query: parseListPromptsQuery(raw) })
      return { ids: items.map((item) => item.id), total }
    })
  }
  try {
    return parsePromptParameters(input.parameters)
  } catch (error) {
    if (error instanceof PromptError && error.code === 'INVALID_PROMPT_PARAMETERS')
      return { error: error.code }
    throw error
  }
})
