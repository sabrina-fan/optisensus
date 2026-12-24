'use client'

import { useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { ImageSource, MaskMarked, MaskMode, MaskSize, Point, Probe } from './mask-drawing.ts'

export type MaskHistory = { undo: number; redo: number }

type ValueRef<T> = { current: T }

export type MaskContext = {
  imageRef: RefObject<HTMLImageElement | null>
  canvasRef: RefObject<HTMLCanvasElement | null>
  drawingRef: ValueRef<boolean>
  lastPointRef: ValueRef<Point | null>
  undoRef: ValueRef<ImageData[]>
  redoRef: ValueRef<ImageData[]>
  source: ImageSource
  imageSize: MaskSize | null
  zoom: 1 | 2
  mode: MaskMode
  brushSize: number
  pixelCount: number
  probe: Probe | null
  history: MaskHistory
  marked: MaskMarked | null
  message: string
  setSource: Dispatch<SetStateAction<ImageSource>>
  setImageSize: Dispatch<SetStateAction<MaskSize | null>>
  setZoom: Dispatch<SetStateAction<1 | 2>>
  setMode: Dispatch<SetStateAction<MaskMode>>
  setBrushSize: Dispatch<SetStateAction<number>>
  setPixelCount: Dispatch<SetStateAction<number>>
  setProbe: Dispatch<SetStateAction<Probe | null>>
  setHistory: Dispatch<SetStateAction<MaskHistory>>
  setMarked: Dispatch<SetStateAction<MaskMarked | null>>
  setMessage: Dispatch<SetStateAction<string>>
}

export function useMaskController(): MaskContext {
  const [source, setSource] = useState<ImageSource>('primary')
  const [imageSize, setImageSize] = useState<MaskSize | null>(null)
  const [zoom, setZoom] = useState<1 | 2>(1)
  const [mode, setMode] = useState<MaskMode>('paint')
  const [brushSize, setBrushSize] = useState(24)
  const [pixelCount, setPixelCount] = useState(0)
  const [probe, setProbe] = useState<Probe | null>(null)
  const [history, setHistory] = useState<MaskHistory>({ undo: 0, redo: 0 })
  const [marked, setMarked] = useState<MaskMarked | null>(null)
  const [message, setMessage] = useState('')
  const imageRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawingRef = useRef(false)
  const lastPointRef = useRef<Point | null>(null)
  const undoRef = useRef<ImageData[]>([])
  const redoRef = useRef<ImageData[]>([])
  return {
    imageRef,
    canvasRef,
    drawingRef,
    lastPointRef,
    undoRef,
    redoRef,
    source,
    imageSize,
    zoom,
    mode,
    brushSize,
    pixelCount,
    probe,
    history,
    marked,
    message,
    setSource,
    setImageSize,
    setZoom,
    setMode,
    setBrushSize,
    setPixelCount,
    setProbe,
    setHistory,
    setMarked,
    setMessage,
  }
}
