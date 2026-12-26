export const MP002_CONTRACT = {
  version: '0.1.0',
  sha256: 'e0f3bfe3bc16e2db90f7eeb45342560cc8b01e9787bf4d612aaee8974b082ccd',
} as const

export const MP002_PATHS = {
  uploads: '/v1/storage/uploads',
  upload: (uploadId: string) => `/v1/storage/uploads/${encodeURIComponent(uploadId)}`,
  uploadGrant: (uploadId: string) => `/v1/storage/uploads/${encodeURIComponent(uploadId)}/grant`,
  uploadComplete: (uploadId: string) => `/v1/storage/uploads/${encodeURIComponent(uploadId)}/complete`,
  asset: (versionId: string) => `/v1/storage/assets/${encodeURIComponent(versionId)}`,
  holds: (versionId: string) => `/v1/storage/assets/${encodeURIComponent(versionId)}/holds`,
  hold: (versionId: string, holderId: string) =>
    `/v1/storage/assets/${encodeURIComponent(versionId)}/holds/${encodeURIComponent(holderId)}`,
  readGrants: (versionId: string) => `/v1/storage/assets/${encodeURIComponent(versionId)}/read-grants`,
  writeGrants: '/v1/storage/write-grants',
  writeComplete: (writeId: string) => `/v1/storage/write-grants/${encodeURIComponent(writeId)}/complete`,
  cosGrant: (grantId: string) => `/v1/cos/grants/${encodeURIComponent(grantId)}`,
} as const
