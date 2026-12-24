import type { WorkflowAdapter } from '../contract.ts'
import { stepRecipe } from '../contract.ts'

const PNG_BOX = {
  format: 'png' as const,
  sizing: { mode: 'box' as const, maxWidth: 1920, maxHeight: 1080 },
}
const FRAME_OUTPUT = stepRecipe({
  taskKind: 'node_frame',
  selection: { strategy: 'head' },
  output: PNG_BOX,
  maxBytes: 8192,
})

export const canvasAdapter: WorkflowAdapter = {
  workbench: 'ic',
  kind: 'canvas-nodes',
  label: '画布节点编排',
  title: '画布节点工作流',
  description: '节点连线构成有向无环图，独立节点并行执行，汇合节点等待全部上游完成后才推进。',
  executeActions: {
    'node-source': FRAME_OUTPUT,
    'node-style': stepRecipe({
      taskKind: 'node_frame',
      selection: {
        strategy: 'timestamp',
        point: { pts: 1500, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
      },
      output: PNG_BOX,
      maxBytes: 8192,
    }),
    'node-merge': stepRecipe({
      taskKind: 'node_frame',
      selection: { strategy: 'tail' },
      output: PNG_BOX,
      maxBytes: 8192,
    }),
  },
  confirmActions: [],
  sample: {
    name: '画布节点样例',
    definition: {
      kind: 'canvas-nodes',
      inputs: [{ name: 'source', type: 'media-source' }],
      steps: [
        {
          id: 'node-source',
          title: '取源片首帧节点',
          type: 'execute',
          action: 'node-source',
          dependsOn: [],
          requires: ['source'],
        },
        {
          id: 'node-style',
          title: '取风格参考帧节点',
          type: 'execute',
          action: 'node-style',
          dependsOn: [],
          requires: ['source'],
        },
        {
          id: 'node-merge',
          title: '汇合输出节点',
          type: 'execute',
          action: 'node-merge',
          dependsOn: ['node-source', 'node-style'],
          requires: ['source'],
        },
      ],
    },
  },
}
