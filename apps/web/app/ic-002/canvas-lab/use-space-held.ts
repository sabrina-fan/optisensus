import { useEffect, useState } from 'react'
import { isTextInputTarget } from './dom-target.ts'

const CONTROL_SELECTOR = 'button, a, input, textarea, select, [contenteditable="true"]'

function shouldIgnoreSpace(target: EventTarget | null): boolean {
  if (isTextInputTarget(target)) {
    return true
  }
  return target instanceof Element && target.closest(CONTROL_SELECTOR) !== null
}

export function useSpaceHeld(): boolean {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    const handleDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || shouldIgnoreSpace(event.target)) {
        return
      }
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) {
        return
      }
      event.preventDefault()
      setHeld(true)
    }
    const handleUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        setHeld(false)
      }
    }
    const handleBlur = () => {
      setHeld(false)
    }
    window.addEventListener('keydown', handleDown)
    window.addEventListener('keyup', handleUp)
    window.addEventListener('blur', handleBlur)
    return () => {
      window.removeEventListener('keydown', handleDown)
      window.removeEventListener('keyup', handleUp)
      window.removeEventListener('blur', handleBlur)
    }
  }, [])
  return held
}
