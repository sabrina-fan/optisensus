'use client'

import { useCallback } from 'react'
import {
  activateReferenceProposal,
  analyzeReference,
  createReferenceLayoutProposal,
  createReferenceProposal,
  editReferenceProposal,
  fetchReferenceOverview,
  referenceErrorText,
} from '../../../../../../lib/reference-proposal-client.ts'
import { layoutNameOf } from '../../../../../../lib/reference-proposal-model.ts'
import type { ReferenceProposalContent } from '../../../../../../lib/reference-proposal-types.ts'
import type { ReferenceDocumentsController } from './use-reference-documents.ts'
import type { ReferenceRequestControl } from './reference-request-control.ts'

type DocumentPatch = Parameters<ReferenceDocumentsController['patch']>[0]
type TaskResult = { readonly changes: DocumentPatch; readonly notice: string }
type RunTask = (
  label: string,
  task: (isCurrent: () => boolean) => Promise<TaskResult | null>,
  fallback: string,
) => Promise<void>

function useReferenceTaskRunner(
  docs: ReferenceDocumentsController,
  control: ReferenceRequestControl,
): RunTask {
  const setState = docs.patch
  return useCallback(
    async (label, task, fallback) => {
      const lease = control.begin()
      if (!lease) return
      setState({ busy: label, loading: false, error: null, notice: null })
      let settled = false
      try {
        const result = await task(() => control.isCurrent(lease))
        if (!control.isCurrent(lease) || !result) return
        settled = true
        setState({ ...result.changes, busy: null, notice: result.notice })
      } catch (cause) {
        if (!control.isCurrent(lease)) return
        settled = true
        setState({ busy: null, error: referenceErrorText(cause, fallback) })
      } finally {
        if (control.isCurrent(lease)) {
          if (!settled) setState({ busy: null })
          control.finish(lease)
        }
      }
    },
    [control, setState],
  )
}

function useReferenceAnalyzer(base: string, docs: ReferenceDocumentsController, run: RunTask) {
  const { assets, selectedAssetKey, startSeconds, endSeconds, patch } = docs
  return useCallback(
    async (sampling?: 'proposal') => {
      const asset = assets.find((entry) => `${entry.assetId}:${entry.versionId}` === selectedAssetKey)
      const start = Number(startSeconds)
      const end = Number(endSeconds)
      if (!asset) {
        patch({ error: '请先选择视频参考片素材。', notice: null })
        return
      }
      if (
        !startSeconds.trim() ||
        !endSeconds.trim() ||
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        end <= start
      ) {
        patch({ error: '分析区间起点和终点不合法。', notice: null })
        return
      }
      await run(
        'analyzing',
        async (isCurrent) => {
          const analysis = await analyzeReference(base, {
            ...(sampling ? { sampling } : {}),
            assetId: asset.assetId,
            versionId: asset.versionId,
            startSeconds: start,
            endSeconds: end,
          })
          if (!isCurrent()) return null
          const overview = await fetchReferenceOverview(base)
          if (!isCurrent()) return null
          return {
            changes: {
              overview,
              selectedAnalysis: analysis,
              selectedProposalId: null,
              startSeconds: String(analysis.interval.startSeconds),
              endSeconds: String(analysis.interval.endSeconds),
            },
            notice: `已分析 ${analysis.source.fileName} 的 ${analysis.interval.startSeconds}–${analysis.interval.endSeconds} 秒区间，提取 ${analysis.frameCount} 张关键帧。`,
          }
        },
        '参考片区间分析失败',
      )
    },
    [assets, base, endSeconds, patch, run, selectedAssetKey, startSeconds],
  )
}

function useLayoutCreator(base: string, docs: ReferenceDocumentsController, run: RunTask) {
  return useCallback(
    async (layoutKey: string) => {
      await run(
        'layout',
        async (isCurrent) => {
          const proposal = await createReferenceLayoutProposal(base, { layoutKey })
          if (!isCurrent()) return null
          const overview = await fetchReferenceOverview(base)
          if (!isCurrent()) return null
          return {
            changes: { overview, selectedProposalId: proposal.proposalId },
            notice: `已基于「${layoutNameOf(overview.layouts, layoutKey)}」生成排版提案，可编辑后启用。`,
          }
        },
        '排版提案生成失败',
      )
    },
    [base, run],
  )
}

function useProposalGenerator(base: string, docs: ReferenceDocumentsController, run: RunTask) {
  const { selectedAnalysis, selectedProfileKey, profiles, patch } = docs
  return useCallback(async () => {
    const profileKey = selectedProfileKey || profiles[0]?.profileKey
    if (!selectedAnalysis) {
      patch({ error: '请先完成参考片区间分析并提取关键帧。', notice: null })
      return
    }
    if (!profileKey) {
      patch({ error: '暂无可用风格提案模型配置，请先在模型设置中启用风格提案模型。', notice: null })
      return
    }
    await run(
      'proposal',
      async (isCurrent) => {
        const proposal = await createReferenceProposal(base, selectedAnalysis.analysisId, { profileKey })
        if (!isCurrent()) return null
        const overview = await fetchReferenceOverview(base)
        if (!isCurrent()) return null
        return {
          changes: { overview, selectedProposalId: proposal.proposalId },
          notice: '已通过统一模型网关生成风格提案，可编辑后启用。',
        }
      },
      '参考片风格提案生成失败',
    )
  }, [base, patch, profiles, run, selectedAnalysis, selectedProfileKey])
}

function useProposalEditor(base: string, docs: ReferenceDocumentsController, run: RunTask) {
  return useCallback(
    async (proposalId: string, expectedRevision: number, changes: Partial<ReferenceProposalContent>) =>
      run(
        'saving',
        async (isCurrent) => {
          const updated = await editReferenceProposal(base, proposalId, { expectedRevision, changes })
          if (!isCurrent()) return null
          const overview = await fetchReferenceOverview(base)
          if (!isCurrent()) return null
          return {
            changes: { overview, selectedProposalId: updated.proposalId },
            notice: `已保存风格提案修订 v${updated.revision}，原始提案与历史版本保留。`,
          }
        },
        '风格提案保存失败',
      ),
    [base, run],
  )
}

function useProposalActivator(base: string, docs: ReferenceDocumentsController, run: RunTask) {
  return useCallback(
    async (proposalId: string) =>
      run(
        'activating',
        async (isCurrent) => {
          const updated = await activateReferenceProposal(base, proposalId)
          if (!isCurrent()) return null
          const overview = await fetchReferenceOverview(base)
          if (!isCurrent()) return null
          return {
            changes: { overview, selectedProposalId: updated.proposalId },
            notice: `已启用「${updated.content.title}」。`,
          }
        },
        '风格提案启用失败',
      ),
    [base, run],
  )
}

export function useReferenceActions(
  base: string,
  docs: ReferenceDocumentsController,
  control: ReferenceRequestControl,
) {
  const run = useReferenceTaskRunner(docs, control)
  const analyze = useReferenceAnalyzer(base, docs, run)
  const createLayout = useLayoutCreator(base, docs, run)
  const generateProposal = useProposalGenerator(base, docs, run)
  const saveProposal = useProposalEditor(base, docs, run)
  const activateProposal = useProposalActivator(base, docs, run)
  return { analyze, createLayout, generateProposal, saveProposal, activateProposal }
}
