import { runAdapter } from '../adapter.mts'
import { parseImageWorkflowConfig } from '../../../apps/api/src/image-workflows/config.ts'
import {
  parseImageWorkflowTemplate,
  renderImageWorkflowItem,
  deriveImageWorkflowProgress,
  deriveImageWorkflowStatus,
  ImageWorkflowError,
  type ImageWorkflowItemStatus,
} from '../../../apps/api/src/image-workflows/domain.ts'
type Input =
  | { items: { status: ImageWorkflowItemStatus }[] }
  | { template: unknown; config: unknown; variables: Record<string, string>; acceptsPrompt: boolean }
await runAdapter((input: Input) => {
  if ('items' in input) {
    const progress = deriveImageWorkflowProgress(input.items)
    return { progress, status: deriveImageWorkflowStatus(progress) }
  }
  try {
    return renderImageWorkflowItem(
      parseImageWorkflowTemplate(input.template),
      parseImageWorkflowConfig(input.config),
      input.variables,
      input.acceptsPrompt,
    )
  } catch (error) {
    if (error instanceof ImageWorkflowError && error.code === 'IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID')
      return { error: error.code }
    throw error
  }
})
