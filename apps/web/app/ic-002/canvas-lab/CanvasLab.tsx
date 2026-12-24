'use client'

import { CanvasLabView } from './CanvasLabView.tsx'
import { useCanvasLabController } from './use-canvas-lab-controller.ts'

export function CanvasLab() {
  const controller = useCanvasLabController()
  return <CanvasLabView controller={controller} />
}
