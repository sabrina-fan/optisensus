import type { WorkflowAdapter } from '../contract.ts'
import { stepRecipe } from '../contract.ts'

const TAIL_PNG = stepRecipe({
  taskKind: 'narration_tail_frame',
  selection: { strategy: 'tail' },
  output: { format: 'png', sizing: { mode: 'source' } },
  maxBytes: 8192,
})

export const segmentsAdapter: WorkflowAdapter = {
  workbench: 'jm',
  kind: 'segment-review',
  label: '分段复核编排',
  title: '分段复核工作流',
  description: '逐段串行生成尾帧参考，分段全部完成后进入人工复核，确认后才提交最终合成。',
  executeActions: {
    'segment-first': TAIL_PNG,
    'segment-continue': TAIL_PNG,
    compose: stepRecipe({
      taskKind: 'narration_compose',
      selection: { strategy: 'tail' },
      output: { format: 'png', sizing: { mode: 'source' } },
      maxBytes: 8192,
    }),
  },
  confirmActions: ['review-gate'],
  sample: {
    name: '分段复核样例',
    definition: {
      kind: 'segment-review',
      inputs: [{ name: 'source', type: 'media-source' }],
      steps: [
        {
          id: 'segment-1',
          title: '生成第 1 段尾帧',
          type: 'execute',
          action: 'segment-first',
          dependsOn: [],
          requires: ['source'],
        },
        {
          id: 'segment-2',
          title: '生成第 2 段尾帧',
          type: 'execute',
          action: 'segment-continue',
          dependsOn: ['segment-1'],
          requires: ['source'],
        },
        {
          id: 'segment-3',
          title: '生成第 3 段尾帧',
          type: 'execute',
          action: 'segment-continue',
          dependsOn: ['segment-2'],
          requires: ['source'],
        },
        {
          id: 'review-gate',
          title: '分段复核确认',
          type: 'confirm',
          action: 'review-gate',
          dependsOn: ['segment-3'],
          requires: [],
        },
        {
          id: 'compose',
          title: '合成口播成片',
          type: 'execute',
          action: 'compose',
          dependsOn: ['review-gate'],
          requires: ['source'],
        },
      ],
    },
  },
}
