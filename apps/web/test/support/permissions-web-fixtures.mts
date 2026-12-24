import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { root } from './identity-fixtures.mts'

export const permissionEmails = {
  ic: 'web-perm-ic-owner@example.test',
  cy: 'web-perm-cy-owner@example.test',
  jm: 'web-perm-jm-owner@example.test',
  multi: 'web-perm-multi-owner@example.test',
  invitee: 'web-perm-invitee@example.test',
} as const

export const permissionNames = {
  ic: '合成 IC 网页用户',
  cy: '合成 CY 网页用户',
  jm: '合成 JM 网页用户',
  multi: '合成多工作台网页用户',
  invitee: '合成受邀网页用户',
} as const

export const permissionPasswords = {
  initial: 'initial-PermWeb-2026!',
  changed: 'changed-PermWeb-2026!',
  tampered: 'tampered-PermWeb-2026!',
} as const

export const permissionWorkspaceNames = {
  ic: 'IC 空间',
  cy: 'CY 空间',
  jm: 'JM 空间',
  multi: '多工作台空间',
} as const

export const permissionProjectNames = {
  ic: 'IC 单工作台项目',
  cy: 'CY 单工作台项目',
  jm: 'JM 单工作台项目',
  multiIc: '多工作台 IC 项目',
  multiCy: '多工作台 CY 项目',
  multiJm: '多工作台 JM 项目',
  invited: '受邀网页项目',
  cyGranted: 'CY 新开通网页项目',
} as const

export const permissionsScreenshotDir = process.env.BASE004_SCREENSHOT_DIR
  ? resolve(root, process.env.BASE004_SCREENSHOT_DIR)
  : resolve(root, '.cache/base-004')

export async function permissionScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(permissionsScreenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(permissionsScreenshotDir, name), fullPage: true })
}
