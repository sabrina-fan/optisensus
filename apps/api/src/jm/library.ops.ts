import { randomUUID } from 'node:crypto'
import { JmError } from './errors.js'
import { activeLibrary, libraryViewOf, type JmOperationDeps, type JmScopeContext } from './ops-shared.js'
import type { JmAuthorization, JmPurpose } from './types.js'
import { libraryView, trashView, type JmLibraryTrashView, type JmLibraryView } from './views.js'

export type CreateLibraryOpInput = {
  name: string
  purpose: JmPurpose
  authorization: JmAuthorization
}

export async function listActiveLibraries(
  deps: JmOperationDeps,
  context: JmScopeContext,
): Promise<{ defaultLibraryId: string | null; libraries: JmLibraryView[] }> {
  const { store } = deps
  const libraries = await store.librariesFor(context.scope, 'active')
  const assets = await store.assetsForLibraries(
    context.scope,
    libraries.map((library) => library.id),
  )
  const settings = await store.settingsFor(context.scope)
  const configured = settings?.defaultLibraryId ?? null
  const defaultLibraryId =
    configured !== null && libraries.some((library) => library.id === configured) ? configured : null
  return {
    defaultLibraryId,
    libraries: libraries.map((library) => libraryView(library, assets)),
  }
}

export async function listDeletedLibraries(
  deps: JmOperationDeps,
  context: JmScopeContext,
): Promise<JmLibraryTrashView[]> {
  const libraries = await deps.store.librariesFor(context.scope, 'deleted')
  return libraries.map(trashView)
}

export async function createLibrary(
  deps: JmOperationDeps,
  context: JmScopeContext,
  input: CreateLibraryOpInput,
): Promise<JmLibraryView> {
  const created = await deps.store.createLibrary({
    id: `jml_${randomUUID()}`,
    scope: context.scope,
    name: input.name,
    purpose: input.purpose,
    authorization: input.authorization,
    createdByUserId: context.userId,
    now: deps.now(),
  })
  return libraryView(created, [])
}

export async function getLibrary(
  deps: JmOperationDeps,
  context: JmScopeContext,
  libraryId: string,
): Promise<JmLibraryView> {
  const library = await activeLibrary(deps.store, libraryId, context.scope)
  return libraryViewOf(deps.store, library, context.scope)
}

export async function renameLibrary(
  deps: JmOperationDeps,
  context: JmScopeContext,
  libraryId: string,
  name: string,
): Promise<JmLibraryView> {
  const library = await deps.store.renameLibrary(libraryId, name, context.scope, deps.now())
  return libraryViewOf(deps.store, library, context.scope)
}

export async function deleteLibrary(
  deps: JmOperationDeps,
  context: JmScopeContext,
  libraryId: string,
): Promise<JmLibraryTrashView> {
  const deleted = await deps.store.deleteLibrary(libraryId, context.scope, context.userId, deps.now())
  return trashView(deleted)
}

export async function restoreLibrary(
  deps: JmOperationDeps,
  context: JmScopeContext,
  libraryId: string,
): Promise<JmLibraryView> {
  const restored = await deps.store.restoreLibrary(libraryId, context.scope, deps.now())
  return libraryViewOf(deps.store, restored, context.scope)
}

export async function setDefaultLibrary(
  deps: JmOperationDeps,
  context: JmScopeContext,
  libraryId: string | null,
): Promise<string | null> {
  if (libraryId !== null) {
    const library = await activeLibrary(deps.store, libraryId, context.scope)
    const view = await libraryViewOf(deps.store, library, context.scope)
    if (!view.ready) {
      throw new JmError('JM_LIBRARY_NOT_READY', '该素材还缺少人物视频或音色音频')
    }
  }
  const setting = await deps.store.setDefaultLibrary(context.scope, libraryId, deps.now())
  return setting.defaultLibraryId
}
