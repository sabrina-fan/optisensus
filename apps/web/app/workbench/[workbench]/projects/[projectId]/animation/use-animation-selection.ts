'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  activeAnimationTemplates,
  animationAssetOptions,
  assetSelectionKey,
  createSnapshotRequest,
  defaultAnimationOutput,
  defaultTemplateId,
  findAnimationAsset,
} from '../../../../../../lib/animation-model.ts'
import type { AnimationTemplateSummary, AnimationOutputForm } from '../../../../../../lib/animation-types.ts'
import type { PreviewAssetSummary } from '../../../../../../lib/preview-model.ts'

export function useAnimationSelection(
  templates: readonly AnimationTemplateSummary[],
  assets: readonly PreviewAssetSummary[],
) {
  const [templateId, setTemplateId] = useState('')
  const [assetKey, setAssetKey] = useState('')
  const [output, setOutput] = useState<AnimationOutputForm>(defaultAnimationOutput)

  const activeTemplates = useMemo(() => activeAnimationTemplates(templates), [templates])
  const assetOptions = useMemo(() => animationAssetOptions(assets), [assets])
  const selectedTemplate = activeTemplates.find((entry) => entry.templateId === templateId)
  const selectedAsset = findAnimationAsset(assetOptions, assetKey)

  useEffect(() => {
    if (activeTemplates.length === 0) {
      if (templateId !== '') setTemplateId('')
      return
    }
    if (!activeTemplates.some((entry) => entry.templateId === templateId)) {
      setTemplateId(defaultTemplateId(activeTemplates))
    }
  }, [activeTemplates, templateId])

  useEffect(() => {
    if (assetOptions.length === 0) {
      if (assetKey !== '') setAssetKey('')
      return
    }
    const exists = assetOptions.some(
      (entry) => assetSelectionKey(entry.assetId, entry.versionId) === assetKey,
    )
    if (!exists) {
      const first = assetOptions[0]
      setAssetKey(first ? assetSelectionKey(first.assetId, first.versionId) : '')
    }
  }, [assetOptions, assetKey])

  const patchOutput = (patch: Partial<AnimationOutputForm>) => {
    setOutput((current) => ({ ...current, ...patch }))
  }

  return {
    templateId,
    assetKey,
    output,
    activeTemplates,
    assetOptions,
    selectedTemplate,
    selectedAsset,
    setTemplateId,
    setAssetKey,
    patchOutput,
    request: createSnapshotRequest(selectedTemplate, selectedAsset, output),
  }
}
