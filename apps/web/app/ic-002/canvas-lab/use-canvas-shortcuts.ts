import { useEffect, useRef } from 'react'
import { isTextInputTarget } from './dom-target.ts'

export type CanvasShortcutOptions = {
  onUndo: () => void
  onRedo: () => void
  onSelectAll: () => void
  onGroup: () => void
  onDelete: () => void
  onEscape: () => void
  onCopy: (event: ClipboardEvent) => void
  onPaste: (event: ClipboardEvent) => void
}

type NonEscapeCommand = 'undo' | 'redo' | 'select-all' | 'group' | 'delete'

type ShortcutCommand = NonEscapeCommand | 'escape'

function modifiedKeyCommand(event: KeyboardEvent, key: string): ShortcutCommand | null {
  if (key === 'z') {
    return event.shiftKey ? 'redo' : 'undo'
  }
  if (key === 'y') {
    return 'redo'
  }
  if (key === 'a') {
    return 'select-all'
  }
  if (key === 'g') {
    return 'group'
  }
  return null
}

function classifyShortcut(event: KeyboardEvent): ShortcutCommand | null {
  if (event.defaultPrevented) {
    return null
  }
  if (isTextInputTarget(event.target)) {
    return null
  }
  const key = event.key.toLowerCase()
  if (event.metaKey || event.ctrlKey) {
    return modifiedKeyCommand(event, key)
  }
  if (key === 'delete' || key === 'backspace') {
    return 'delete'
  }
  if (key === 'escape') {
    return 'escape'
  }
  return null
}

function runCommand(command: NonEscapeCommand, options: CanvasShortcutOptions): void {
  switch (command) {
    case 'undo':
      options.onUndo()
      return
    case 'redo':
      options.onRedo()
      return
    case 'select-all':
      options.onSelectAll()
      return
    case 'group':
      options.onGroup()
      return
    case 'delete':
      options.onDelete()
      return
  }
}

function handleKeydown(event: KeyboardEvent, options: CanvasShortcutOptions): void {
  const command = classifyShortcut(event)
  if (command === null) {
    return
  }
  if (command === 'escape') {
    options.onEscape()
    return
  }
  event.preventDefault()
  runCommand(command, options)
}

function handleCopyEvent(event: ClipboardEvent, options: CanvasShortcutOptions): void {
  if (isTextInputTarget(event.target) || isTextInputTarget(document.activeElement)) {
    return
  }
  if ((window.getSelection()?.toString() ?? '').length > 0) {
    return
  }
  options.onCopy(event)
}

function handlePasteEvent(event: ClipboardEvent, options: CanvasShortcutOptions): void {
  if (isTextInputTarget(event.target) || isTextInputTarget(document.activeElement)) {
    return
  }
  if (event.defaultPrevented) {
    return
  }
  options.onPaste(event)
}

export function useCanvasShortcuts(options: CanvasShortcutOptions): void {
  const optionsRef = useRef(options)
  optionsRef.current = options
  useEffect(() => {
    const handleKeydownEvent = (event: KeyboardEvent) => {
      handleKeydown(event, optionsRef.current)
    }
    const handleCopy = (event: ClipboardEvent) => {
      handleCopyEvent(event, optionsRef.current)
    }
    const handlePaste = (event: ClipboardEvent) => {
      handlePasteEvent(event, optionsRef.current)
    }
    window.addEventListener('keydown', handleKeydownEvent)
    window.addEventListener('copy', handleCopy)
    window.addEventListener('paste', handlePaste)
    return () => {
      window.removeEventListener('keydown', handleKeydownEvent)
      window.removeEventListener('copy', handleCopy)
      window.removeEventListener('paste', handlePaste)
    }
  }, [])
}
