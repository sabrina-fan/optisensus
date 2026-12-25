export {
  assertBlue,
  assertGreen,
  assertNoBrowserGrantLeak,
  assertRed,
  assertRoleColor,
  createStudioFixtures,
  imagePixel,
  openStudio,
  sha256,
  type StudioFixtures,
  type StudioShared,
} from './frame-studio-web-fixtures.mts'
export { runStudioMainFlow } from './frame-studio-web-main-flow.mts'
export { runStudioVersionIsolationFlow } from './frame-studio-web-version-flow.mts'
export { runStudioNegativeFlow, runStudioUnprovenBrowserFlow } from './frame-studio-web-negative-flow.mts'
