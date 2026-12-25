export const MP002_CONTRACT = {
  version: '0.1.0',
  sha256: 'a51607657283266a54e66752d4aad9a1e5744cb43e4bf99c465d33c02a8a8367',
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
  cleanupRun: '/v1/storage/cleanup/run',
} as const
