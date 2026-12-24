import { useCallback, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { AlignmentGuides } from './alignment.ts'
import type { Bounds } from './geometry.ts'
import type { CanvasInteractionOptions, CanvasTool, Interaction } from './interaction-types.ts'

export type InteractionStore = {
  surfaceRef: RefObject<HTMLDivElement | null>
  optionsRef: RefObject<CanvasInteractionOptions>
  interactionRef: RefObject<Interaction | null>
  effectiveTool: CanvasTool
  effectiveToolRef: RefObject<CanvasTool>
  selectionBox: Bounds | null
  alignmentGuides: AlignmentGuides
  dropTargetGroupId: string | null
  setSelectionBox: Dispatch<SetStateAction<Bounds | null>>
  setAlignmentGuides: Dispatch<SetStateAction<AlignmentGuides>>
  setDropTargetGroupId: Dispatch<SetStateAction<string | null>>
  clearTransient: () => void
}

function resolveEffectiveTool(tool: CanvasTool, spaceHeld: boolean): CanvasTool {
  if (!spaceHeld) {
    return tool
  }
  return tool === 'select' ? 'pan' : 'select'
}

export function useCanvasInteractionStore(options: CanvasInteractionOptions): InteractionStore {
  const surfaceRef = useRef<HTMLDivElement | null>(null)
  const optionsRef = useRef(options)
  optionsRef.current = options
  const interactionRef = useRef<Interaction | null>(null)
  const [selectionBox, setSelectionBox] = useState<Bounds | null>(null)
  const [alignmentGuides, setAlignmentGuides] = useState<AlignmentGuides>({})
  const [dropTargetGroupId, setDropTargetGroupId] = useState<string | null>(null)
  const effectiveTool = resolveEffectiveTool(options.tool, options.spaceHeld)
  const effectiveToolRef = useRef(effectiveTool)
  effectiveToolRef.current = effectiveTool

  const clearTransient = useCallback(() => {
    setSelectionBox(null)
    setAlignmentGuides({})
    setDropTargetGroupId(null)
  }, [])

  return {
    surfaceRef,
    optionsRef,
    interactionRef,
    effectiveTool,
    effectiveToolRef,
    selectionBox,
    alignmentGuides,
    dropTargetGroupId,
    setSelectionBox,
    setAlignmentGuides,
    setDropTargetGroupId,
    clearTransient,
  }
}
