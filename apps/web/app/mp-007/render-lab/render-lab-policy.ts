export const LAB_SANDBOX_POLICY = {
  profile: 'optisensus-render-sandbox@1',
  network: {
    mode: 'none',
    allowlist: ['data:', 'about:'],
    blockAllExternal: true,
    cdpRequestGuard: true,
  },
  env: {
    allowlist: ['PATH', 'LANG', 'LC_ALL', 'TMPDIR', 'HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'NODE_ENV'],
    inheritHost: false,
    platformCredentials: 'cleared',
  },
  filesystem: {
    rootfs: 'read-only',
    inputs: 'read-only',
    outputs: 'staging-write',
    mounts: [
      { source: 'job-input', target: '/work/input', mode: 'ro' },
      { source: 'job-output', target: '/work/output', mode: 'rw' },
    ],
    scratchCleanup: 'always',
  },
  limits: {
    cpus: 1,
    memoryBytes: 1024 * 1024 * 1024,
    pids: 64,
    tempDiskBytes: 1024 * 1024 * 1024,
    maxWallClockMs: 120_000,
  },
  tempFiles: {
    cleanupOnSuccess: true,
    cleanupOnFailure: true,
    cleanupOnTimeout: true,
    publish: 'atomic-rename',
  },
  versions: { sandbox: 'optisensus-render-sandbox@1' },
} as const
