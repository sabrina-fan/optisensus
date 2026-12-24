import type { WorkflowAdapter } from '../contract.ts'
import { stepRecipe } from '../contract.ts'

const JPEG_LONG_EDGE = {
  format: 'jpeg' as const,
  sizing: { mode: 'long-edge' as const, maxLongEdge: 1280 },
}

export const editingAdapter: WorkflowAdapter = {
  workbench: 'cy',
  kind: 'editing-approval',
  label: '剪辑审批编排',
  title: '剪辑审批工作流',
  description: '先产出剪辑预览，审批确认门不占用计算任务；批准后才提交样片渲染，可单独退回或恢复失败步骤。',
  executeActions: {
    'draft-preview': stepRecipe({
      taskKind: 'clip_frame',
      selection: {
        strategy: 'timestamp',
        point: { pts: 500, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
      },
      output: { ...JPEG_LONG_EDGE, quality: 85 },
      maxBytes: 4096,
    }),
    'sample-render': stepRecipe({
      taskKind: 'clip_sample',
      selection: { strategy: 'head' },
      output: { ...JPEG_LONG_EDGE, quality: 90 },
      maxBytes: 4096,
    }),
  },
  confirmActions: ['approval-gate'],
  sample: {
    name: '剪辑审批样例',
    definition: {
      kind: 'editing-approval',
      inputs: [{ name: 'source', type: 'media-source' }],
      steps: [
        {
          id: 'draft-preview',
          title: '生成剪辑预览',
          type: 'execute',
          action: 'draft-preview',
          dependsOn: [],
          requires: ['source'],
        },
        {
          id: 'approval-gate',
          title: '人工审批确认',
          type: 'confirm',
          action: 'approval-gate',
          dependsOn: ['draft-preview'],
          requires: [],
        },
        {
          id: 'sample-render',
          title: '渲染审批样片',
          type: 'execute',
          action: 'sample-render',
          dependsOn: ['approval-gate'],
          requires: ['source'],
        },
      ],
    },
  },
}
