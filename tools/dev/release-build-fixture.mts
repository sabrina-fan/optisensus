import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function write(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

export function fakePnpm(root: string, options: { failWeb?: boolean; failCopy?: boolean } = {}) {
  const bin = join(root, 'bin')
  const pnpm = join(bin, 'pnpm')
  const git = join(bin, 'git')
  write(
    pnpm,
    `#!/bin/sh
tag=$(cat build-tag 2>/dev/null || printf v2)
case "$*" in
  *@optisensus/database*)
    mkdir -p infrastructure/database/dist/src
    printf "database-%s" "$tag" > infrastructure/database/dist/src/index.mjs
    mkdir -p infrastructure/database/dist/generated/auth infrastructure/database/dist/generated/business
    printf "database-auth-%s" "$tag" > infrastructure/database/dist/generated/auth/client.js
    printf "database-business-%s" "$tag" > infrastructure/database/dist/generated/business/client.js
    ;;
  *@optisensus/api*) mkdir -p apps/api/dist && printf "api-%s" "$tag" > apps/api/dist/main.js ;;
  *@optisensus/web*)
    mkdir -p apps/web/.next
    if [ -f fail-web-build ]; then
      printf broken > apps/web/.next/BUILD_ID
      exit 1
    fi
    printf "web-%s" "$tag" > apps/web/.next/BUILD_ID
    if [ -f fail-copy ]; then
      printf secret > apps/web/.next/secret
      chmod 000 apps/web/.next/secret
    fi
    ;;
esac
exit 0
`,
  )
  write(
    git,
    `#!/bin/sh
if [ "$1" = "rev-parse" ]; then echo 0123456789abcdef0123456789abcdef01234567; fi
exit 0
`,
  )
  chmodSync(pnpm, 0o755)
  chmodSync(git, 0o755)
  if (options.failWeb) write(join(root, 'fail-web-build'), '1')
  if (options.failCopy) write(join(root, 'fail-copy'), '1')
  return { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` }
}
