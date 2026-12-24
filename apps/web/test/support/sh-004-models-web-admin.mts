import { expect, type Page, type Response } from '@playwright/test'
import { clickAndAwait } from './sh-004-models-web-flow.mts'

export type ConfigFormSpec = {
  provider: string
  modelId: string
  credentialAlias: string
  capabilities: string
  rateLimitMax?: string
  rateLimitWindow?: string
  providerOptions: string
  parameters: string
}

export type CreateProfileSpec = {
  profileKey: string
  purpose: string
  displayName: string
  config: ConfigFormSpec
}

function profileCard(page: Page, profileKey: string) {
  return page.locator(`[data-testid="model-profile-card"][data-profile-key="${profileKey}"]`)
}

async function fillConfigForm(form: ReturnType<Page['getByTestId']>, config: ConfigFormSpec) {
  await form.getByTestId('model-config-provider').fill(config.provider)
  await form.getByTestId('model-config-model-id').fill(config.modelId)
  await form.getByTestId('model-config-credential-alias').fill(config.credentialAlias)
  await form.getByTestId('model-config-capabilities').fill(config.capabilities)
  await form.getByTestId('model-config-rate-max').fill(config.rateLimitMax ?? '')
  await form.getByTestId('model-config-rate-window').fill(config.rateLimitWindow ?? '')
  await form.getByTestId('model-config-provider-options').fill(config.providerOptions)
  await form.getByTestId('model-config-parameters').fill(config.parameters)
}

export async function createProfile(page: Page, input: CreateProfileSpec): Promise<Response> {
  await page.getByTestId('model-profile-create-toggle').click()
  const form = page.getByTestId('model-profile-create-form')
  await expect(form).toBeVisible()
  await form.getByTestId('model-create-key').fill(input.profileKey)
  await form.getByTestId('model-create-purpose').fill(input.purpose)
  await form.getByTestId('model-create-display-name').fill(input.displayName)
  await fillConfigForm(form, input.config)
  const response = await clickAndAwait(
    page,
    form.getByTestId('model-form-submit'),
    'POST',
    '/models/admin/profiles',
    201,
  )
  await expect(profileCard(page, input.profileKey)).toBeVisible()
  await expect(form).toHaveCount(0)
  return response
}

export async function editProfile(page: Page, profileKey: string, config: ConfigFormSpec): Promise<Response> {
  await page.getByTestId(`model-profile-edit-${profileKey}`).click()
  const form = page.getByTestId(`model-profile-edit-form-${profileKey}`)
  await expect(form).toBeVisible()
  await fillConfigForm(form, config)
  const response = await clickAndAwait(
    page,
    form.getByTestId('model-form-submit'),
    'PUT',
    `/models/admin/profiles/${profileKey}`,
    200,
  )
  await expect(form).toHaveCount(0)
  return response
}

export async function publishProfile(page: Page, profileKey: string, summary: string): Promise<Response> {
  await page.getByTestId(`model-profile-summary-${profileKey}`).fill(summary)
  return clickAndAwait(
    page,
    page.getByTestId(`model-profile-publish-${profileKey}`),
    'POST',
    `/models/admin/profiles/${profileKey}/publish`,
    201,
  )
}

export async function rollbackProfile(
  page: Page,
  profileKey: string,
  targetVersion: number,
  summary: string,
): Promise<Response> {
  await page.getByTestId(`model-profile-summary-${profileKey}`).fill(summary)
  return clickAndAwait(
    page,
    page.getByTestId(`model-version-rollback-${targetVersion}`),
    'POST',
    `/models/admin/profiles/${profileKey}/rollback`,
    201,
  )
}

export async function toggleProfileEnabled(page: Page, profileKey: string): Promise<boolean> {
  const card = profileCard(page, profileKey)
  const current = (await card.getAttribute('data-enabled')) === 'true'
  const action = current ? 'disable' : 'enable'
  await clickAndAwait(
    page,
    page.getByTestId(`model-profile-toggle-${profileKey}`),
    'POST',
    `/models/admin/profiles/${profileKey}/${action}`,
    200,
  )
  const expected = !current
  await expect(card).toHaveAttribute('data-enabled', String(expected))
  return expected
}

export async function revokeProfileAuthorization(page: Page, profileKey: string): Promise<Response> {
  return clickAndAwait(
    page,
    page.getByTestId(`model-profile-authorization-${profileKey}`),
    'POST',
    `/models/admin/profiles/${profileKey}/authorization`,
    200,
  )
}

export async function openVersionHistory(page: Page, profileKey: string): Promise<Response> {
  const response = await clickAndAwait(
    page,
    page.getByTestId(`model-profile-versions-${profileKey}`),
    'GET',
    `/models/admin/profiles/${profileKey}/versions`,
    200,
  )
  await expect(page.getByTestId('model-versions-list')).toBeVisible()
  return response
}

export function profileCardLocator(page: Page, profileKey: string) {
  return profileCard(page, profileKey)
}
