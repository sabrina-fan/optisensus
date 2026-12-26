'use client'

import {
  approveStudioDraft,
  finalizeStudioDraft,
  generateStudioLayouts,
  lockStudioDraft,
  oneClickStudioDraft,
  updateStudioDraft,
  uploadStudioAudio,
  type StudioDraft,
} from '../../../../../../lib/book-studio-client.ts'
import { layoutLabel } from './book-studio-format.ts'
import type { StudioRun } from './useBookStudio.ts'

type EditingInput = {
  base: string
  bookId: string
  draft: StudioDraft
  run: StudioRun
  script: string
  category: string
}

export function editingActionsFor(input: EditingInput) {
  const { base, bookId, draft, run, script, category } = input
  const save = (): void => {
    void run(
      'save',
      () =>
        updateStudioDraft(base, bookId, draft.id, {
          revision: draft.revision,
          script,
          category,
        }),
      '文案已保存。',
    )
  }
  const uploadAudio = (file: File): void => {
    void run(
      'audio',
      async () =>
        uploadStudioAudio(base, bookId, draft.id, {
          revision: draft.revision,
          bytes: file,
          fileName: file.name,
          contentType: file.type || 'audio/wav',
        }),
      '配音已绑定到当前文案版本，请重新对齐字幕并确认排版。',
    )
  }
  return { save, uploadAudio }
}

type ProductionInput = {
  base: string
  bookId: string
  draft: StudioDraft
  run: StudioRun
}

export function productionActionsFor(input: ProductionInput) {
  const { base, bookId, draft, run } = input
  const lock = (): void => {
    void run(
      'lock',
      () => lockStudioDraft(base, bookId, draft.id),
      '已锁定文案与配音快照，并生成逐词字幕时间。',
    )
  }
  const generateLayouts = (): void => {
    void run(
      'layouts',
      () => generateStudioLayouts(base, bookId, draft.id),
      draft.referenceVideo
        ? '已生成三张文案节点预览，请确认镜头规划。'
        : '三套排版预览已生成，请选择一套并确认。',
    )
  }
  const approve = (option: number): void => {
    void run(
      'approve',
      () => approveStudioDraft(base, bookId, draft.id, draft.revision, option),
      `已确认当前版本排版：${draft.layouts[option]?.label ?? layoutLabel(option)}。`,
    )
  }
  const finalize = (): void => {
    void run('final', () => finalizeStudioDraft(base, bookId, draft.id), '成片已渲染并生成字幕与工程压缩包。')
  }
  const oneClick = (): void => {
    void run('one-click', () => oneClickStudioDraft(base, bookId, draft.id), '一键出片完成。')
  }
  return { lock, generateLayouts, approve, finalize, oneClick }
}
