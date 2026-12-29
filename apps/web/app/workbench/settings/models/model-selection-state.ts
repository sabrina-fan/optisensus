import {
  initialMemberValues,
  type ModelCapability,
  type ModelWorkbenchSelection,
} from '../../../../lib/model-settings-model.ts'

export type SelectionChoice = {
  purpose: string
  selectedCap: ModelCapability | undefined
  values: Record<string, string | boolean>
}

type SelectionDraft = {
  purpose: string
  profileKey: string
  values: Record<string, string | boolean>
  dirty: boolean
}

type ResolvedSelection = {
  effectivePurpose: string
  options: ModelCapability[]
  existing: ModelWorkbenchSelection | undefined
  effectiveProfileKey: string
  selectedCap: ModelCapability | undefined
}

function initialValuesFromSelection(
  capability: ModelCapability | undefined,
  selection: ModelWorkbenchSelection | undefined,
): Record<string, string | boolean> {
  if (!capability) return {}
  const baseValues = initialMemberValues(capability.parameters)
  if (!selection || selection.profileKey !== capability.profileKey) return baseValues
  for (const [key, value] of Object.entries(selection.defaultParameters)) {
    if (typeof value === 'boolean') baseValues[key] = value
    else if (typeof value === 'string' || typeof value === 'number') baseValues[key] = String(value)
  }
  return baseValues
}

export function resolveEditorState(
  purposes: readonly string[],
  capabilities: readonly ModelCapability[],
  selections: readonly ModelWorkbenchSelection[],
  purpose: string,
  profileKey: string,
): ResolvedSelection {
  const effectivePurpose = purposes.includes(purpose) ? purpose : (purposes[0] ?? '')
  const options = capabilities.filter((item) => item.purpose === effectivePurpose && item.available)
  const existing = selections.find((item) => item.purpose === effectivePurpose)
  const effectiveProfileKey = options.some((item) => item.profileKey === profileKey)
    ? profileKey
    : (options.find((item) => item.profileKey === existing?.profileKey)?.profileKey ??
      options[0]?.profileKey ??
      '')
  const selectedCap = options.find((item) => item.profileKey === effectiveProfileKey)
  return { effectivePurpose, options, existing, effectiveProfileKey, selectedCap }
}

function sameValues(
  left: Record<string, string | boolean>,
  right: Record<string, string | boolean>,
): boolean {
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length) return false
  return leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && left[key] === right[key])
}

export function createSelectionDraft(
  purposes: readonly string[],
  capabilities: readonly ModelCapability[],
  selections: readonly ModelWorkbenchSelection[],
  dirty = false,
  purpose = purposes[0] ?? '',
): SelectionDraft {
  const initial = resolveEditorState(purposes, capabilities, selections, purpose, '')
  return {
    purpose: initial.effectivePurpose,
    profileKey: initial.effectiveProfileKey,
    values: initialValuesFromSelection(initial.selectedCap, initial.existing),
    dirty,
  }
}

export function resolveDraftValues(
  draft: SelectionDraft,
  resolved: ResolvedSelection,
): Record<string, string | boolean> {
  const matchesDraft =
    draft.dirty &&
    draft.purpose === resolved.effectivePurpose &&
    draft.profileKey === resolved.effectiveProfileKey
  return matchesDraft ? draft.values : initialValuesFromSelection(resolved.selectedCap, resolved.existing)
}

export function reconcileSelectionDraft(
  current: SelectionDraft,
  purposes: readonly string[],
  capabilities: readonly ModelCapability[],
  selections: readonly ModelWorkbenchSelection[],
): SelectionDraft {
  const next = resolveEditorState(purposes, capabilities, selections, current.purpose, current.profileKey)
  const samePurpose = current.purpose === next.effectivePurpose
  const sameProfile = current.profileKey === next.effectiveProfileKey
  const baseline = initialValuesFromSelection(next.selectedCap, next.existing)
  if (current.dirty && samePurpose && sameProfile && next.selectedCap) return current
  if (!current.dirty && samePurpose && sameProfile && sameValues(current.values, baseline)) return current
  return {
    purpose: next.effectivePurpose,
    profileKey: next.effectiveProfileKey,
    values: baseline,
    dirty: false,
  }
}

export function draftForProfile(
  current: SelectionDraft,
  nextKey: string,
  resolved: ResolvedSelection,
): SelectionDraft {
  const nextCap = resolved.options.find((item) => item.profileKey === nextKey)
  return {
    ...current,
    profileKey: nextKey,
    values: initialValuesFromSelection(nextCap, resolved.existing),
    dirty: true,
  }
}

export function draftWithValues(
  current: SelectionDraft,
  resolved: ResolvedSelection,
  updater: (previous: Record<string, string | boolean>) => Record<string, string | boolean>,
): SelectionDraft {
  const currentMatches =
    current.dirty &&
    current.purpose === resolved.effectivePurpose &&
    current.profileKey === resolved.effectiveProfileKey
  const previous = currentMatches
    ? current.values
    : initialValuesFromSelection(resolved.selectedCap, resolved.existing)
  return {
    purpose: resolved.effectivePurpose,
    profileKey: resolved.effectiveProfileKey,
    values: updater(previous),
    dirty: true,
  }
}
