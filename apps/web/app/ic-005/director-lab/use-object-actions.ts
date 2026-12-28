'use client'
import { editCrowd, type BatchEdit, type Appearance } from './crowd-style.ts'
import { addCrowd, type LayoutOptions } from './crowd.ts'
import { useState } from 'react'
import { addCamera, addCharacter, selectCamera } from './project.ts'
import { addPrimitive, type Shape } from './primitives.ts'
import { itemKey, selectItems, changeItems, type Item, type Operation } from './object-actions.ts'
import type { DirectorProject } from './model.ts'

type Update = (fn: (project: DirectorProject) => DirectorProject) => void

export function useObjectActions(update: Update, project: DirectorProject) {
  const [keys, setKeys] = useState<string[]>()
  const selection = keys ?? (project.objects[0] ? [itemKey(project.objects[0])] : [])
  const focusCamera = (id: string) =>
    update((current) => {
      const next = selectCamera(current, id)
      setKeys(['camera:' + id])
      return next
    })
  return {
    selection,
    selectCamera: focusCamera,
    selectObject: (id: string) => setKeys(['object:' + id]),
    pickItem: (item: Item, multiple = false) =>
      update((current) => {
        const next = selectItems(current, selection, item, multiple ? 'toggle' : 'group')
        setKeys(next)
        return 'fov' in item && next.includes(itemKey(item)) ? selectCamera(current, item.id) : current
      }),
    changeSelection: (op: Operation) =>
      update((current) => {
        const result = changeItems(current, selection, op)
        setKeys(result.selection)
        return result.project
      }),
    editCrowd: (patch: BatchEdit) => update((current) => editCrowd(current, selection, patch)),
    createCrowd: (options: LayoutOptions, style: Appearance) => {
      let added = false
      update((current) => {
        if (current.revision !== project.revision) throw new Error('工程已变化，请确认阵列预览')
        const result = addCrowd(current, options, style)
        setKeys(result.selection)
        added = true
        return result.project
      })
      return added
    },
    addShape: (shape: Shape) =>
      update((current) => {
        const id = 'shape_' + crypto.randomUUID()
        const next = addPrimitive(current, shape, id)
        setKeys(['object:' + id])
        return next
      }),
    addCharacter: () =>
      update((current) => {
        const result = addCharacter(current)
        setKeys([itemKey(result.object)])
        return result.project
      }),
    addCamera: () =>
      update((current) => {
        const result = addCamera(current)
        setKeys([itemKey(result.camera)])
        return result.project
      }),
  }
}
