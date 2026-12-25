'use client'

import { useCallback, useRef, useState } from 'react'
import {
  pairStudioBatch,
  type CreationPairingChoice,
  type CreationPairingFile,
  type CreationPairingKind,
  type CreationPairingResult,
} from '../../../../../../lib/book-studio-creation-batch-client.ts'
import { errorText } from './book-studio-format.ts'

export type PairingChoiceOverride = { script?: string; insert?: string }

export type PairingFilesState = Record<CreationPairingKind, CreationPairingFile[]>

export type CreationPairingController = ReturnType<typeof useCreationPairing>

const EMPTY_FILES: PairingFilesState = { audio: [], script: [], insert: [] }

function choicesBodyOf(choices: Record<string, PairingChoiceOverride>): CreationPairingChoice[] {
  const result: CreationPairingChoice[] = []
  for (const [audioId, choice] of Object.entries(choices)) {
    const entry: CreationPairingChoice = { audioId }
    if (choice.script === 'none') entry.scriptId = null
    else if (typeof choice.script === 'string' && choice.script.length > 0) entry.scriptId = choice.script
    if (choice.insert === 'none') entry.insertId = null
    else if (typeof choice.insert === 'string' && choice.insert.length > 0) entry.insertId = choice.insert
    if (entry.scriptId !== undefined || entry.insertId !== undefined) result.push(entry)
  }
  return result
}

function updatedChoice(
  previous: Record<string, PairingChoiceOverride>,
  audioId: string,
  kind: 'script' | 'insert',
  value: string,
): Record<string, PairingChoiceOverride> {
  const next: Record<string, PairingChoiceOverride> = { ...previous }
  const entry: PairingChoiceOverride = { ...next[audioId] }
  if (value.length === 0) delete entry[kind]
  else entry[kind] = value
  if (Object.keys(entry).length === 0) delete next[audioId]
  else next[audioId] = entry
  return next
}

function appendedFiles(
  current: CreationPairingFile[],
  incoming: CreationPairingFile[],
): CreationPairingFile[] {
  return [...current, ...incoming]
}

function payloadOf(files: PairingFilesState, choices: Record<string, PairingChoiceOverride>) {
  return {
    audios: files.audio.map((file) => ({ ...file })),
    scripts: files.script.map((file) => ({ ...file })),
    inserts: files.insert.map((file) => ({ ...file })),
    choices: choicesBodyOf(choices),
  }
}

function useFileIds() {
  const registry = useRef(new Map<string, string>())
  const counter = useRef(0)
  const idOf = useCallback((kind: CreationPairingKind, file: File): string => {
    const key = `${kind}:${file.name}:${file.size}`
    const existing = registry.current.get(key)
    if (existing !== undefined) return existing
    counter.current += 1
    const created = `${kind}-${counter.current}`
    registry.current.set(key, created)
    return created
  }, [])
  const reset = useCallback(() => {
    registry.current.clear()
    counter.current = 0
  }, [])
  return { idOf, reset }
}

function usePairingRequest(base: string, bookId: string) {
  const [pairing, setPairing] = useState<CreationPairingResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  const requestPairing = useCallback(
    async (nextFiles: PairingFilesState, nextChoices: Record<string, PairingChoiceOverride>) => {
      if (nextFiles.audio.length === 0) {
        setPairing(null)
        setError(null)
        return
      }
      const mine = (seq.current += 1)
      setBusy(true)
      try {
        const result = await pairStudioBatch(base, bookId, payloadOf(nextFiles, nextChoices))
        if (mine !== seq.current) return
        setPairing(result)
        setError(null)
      } catch (caught) {
        if (mine === seq.current) setError(errorText(caught))
      } finally {
        if (mine === seq.current) setBusy(false)
      }
    },
    [base, bookId],
  )
  const reset = useCallback(() => {
    seq.current += 1
    setPairing(null)
    setBusy(false)
    setError(null)
  }, [])
  return { pairing, busy, error, requestPairing, reset }
}

export function useCreationPairing(base: string, bookId: string) {
  const [files, setFiles] = useState<PairingFilesState>(EMPTY_FILES)
  const [choices, setChoices] = useState<Record<string, PairingChoiceOverride>>({})
  const { pairing, busy, error, requestPairing, reset } = usePairingRequest(base, bookId)
  const { idOf, reset: resetIds } = useFileIds()

  const addFiles = useCallback(
    (kind: CreationPairingKind, selected: FileList | File[]) => {
      const incoming = Array.from(selected).map((file) => ({
        id: idOf(kind, file),
        name: file.name,
        byteSize: file.size,
      }))
      if (incoming.length === 0) return
      const nextFiles = { ...files, [kind]: appendedFiles(files[kind], incoming) }
      setFiles(nextFiles)
      void requestPairing(nextFiles, choices)
    },
    [choices, files, idOf, requestPairing],
  )

  const choose = useCallback(
    (audioId: string, kind: 'script' | 'insert', value: string) => {
      const nextChoices = updatedChoice(choices, audioId, kind, value)
      setChoices(nextChoices)
      void requestPairing(files, nextChoices)
    },
    [choices, files, requestPairing],
  )

  const removeAudio = useCallback(
    (audioId: string) => {
      const nextFiles = { ...files, audio: files.audio.filter((file) => file.id !== audioId) }
      const nextChoices = { ...choices }
      delete nextChoices[audioId]
      setFiles(nextFiles)
      setChoices(nextChoices)
      void requestPairing(nextFiles, nextChoices)
    },
    [choices, files, requestPairing],
  )

  const clear = useCallback(() => {
    reset()
    resetIds()
    setFiles(EMPTY_FILES)
    setChoices({})
  }, [reset, resetIds])

  return { files, choices, pairing, busy, error, addFiles, choose, removeAudio, clear }
}
