export type ShellBrand = {
  name: string
  tagline?: string | undefined
  href: string
}

export type ShellOverviewLink = {
  key: string
  label: string
  href: string
}

export type ShellWorkbenchLink = {
  key: string
  label: string
  href: string
  compactLabel?: string | undefined
  meta?: string | undefined
}

export type ShellWorkspaceGroup = {
  id: string
  name: string
  roleLabel: string
  workbenches: readonly ShellWorkbenchLink[]
}

export type ShellUser = {
  name: string
  email?: string | undefined
}
