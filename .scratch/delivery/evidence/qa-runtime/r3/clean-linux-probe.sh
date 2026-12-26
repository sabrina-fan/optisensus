#!/bin/sh
# QA-RUNTIME R3 洁净 Linux 探针证据脚本
# 在 optisensus-qa-runtime-r3:a6b264aa 镜像内以 --network none 运行。
# 只使用合成素材（apps/web/public/ic-013/fixtures），不访问网络、不读取真实凭据。
set -eu

# 隔离容器已在 --network none 下运行，显式选本机驱动仅用于该洁净验证。
export NODE_ENV="${NODE_ENV:-test}"
export OPTISENSUS_RENDER_SANDBOX_DRIVER="${OPTISENSUS_RENDER_SANDBOX_DRIVER:-local}"
EVID="${EVID:-/tmp/r3-evidence}"
# 镜像内受控 Chromium headless shell 路径（随 CI 镜像安装）。
CHROMIUM="${HYPIT_CHROMIUM_PATH:-/opt/playwright/chromium_headless_shell-1260/chrome-headless-shell-linux-arm64/chrome-headless-shell}"
export HYPIT_CHROMIUM_PATH="$CHROMIUM"

rm -rf "$EVID"
mkdir -p "$EVID/inputs" "$EVID/out" "$EVID/scratch"
cp -R /work/apps/web/public/ic-013/fixtures/project "$EVID/inputs/project"
cp /work/apps/web/public/ic-013/fixtures/cuts.mp4 "$EVID/inputs/cuts.mp4"

INPUT_SHA_BEFORE="$(sha256sum "$EVID/inputs/project/rounded.png" | cut -d' ' -f1)"
TRANSCODE_SHA_BEFORE="$(sha256sum "$EVID/inputs/cuts.mp4" | cut -d' ' -f1)"

node - "$EVID" <<'NODE'
const fs = require('node:fs')
const crypto = require('node:crypto')
const path = require('node:path')
const dir = process.argv[2]
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
const spec = (rel, kind) => {
  const full = path.join(dir, 'inputs', rel)
  return { path: rel, sha256: sha256(full), bytes: fs.statSync(full).size, kind }
}
const VALID_FRAGMENT = [
  "import React from 'react';",
  "import {AbsoluteFill, Easing, interpolate, spring} from 'remotion';",
  "export const Creative = ({ media, f }) => <AbsoluteFill>{media}<div>{String(f)}</div></AbsoluteFill>;",
  "export const CaptionArt = ({ children, t }) => <AbsoluteFill>{children}<div>{String(t)}</div></AbsoluteFill>;",
  "",
].join('\n')
const card = {
  format: 'optisensus.render-recipe@1',
  version: 1,
  engine: 'chromium-static',
  template: { id: 'card', version: 1 },
  input: spec('project/rounded.png', 'image'),
  output: { width: 320, height: 180, fps: 10, frames: 3 },
  audio: { mode: 'silent' },
  timeoutMs: 45000,
  font: { family: 'Noto Sans CJK SC' },
  title: '合成卡片',
  fragment: VALID_FRAGMENT,
}
const transcode = {
  format: 'optisensus.render-recipe@1',
  version: 1,
  engine: 'ffmpeg',
  template: { id: 'transcode', version: 1 },
  input: spec('cuts.mp4', 'video'),
  output: { width: 320, height: 180, fps: 15, frames: 8 },
  audio: { mode: 'source' },
  timeoutMs: 30000,
}
const remotion = {
  format: 'optisensus.render-recipe@1',
  version: 1,
  engine: 'remotion',
  template: { id: 'remotion-card', version: 1 },
  input: spec('project/rounded.png', 'image'),
  output: { width: 320, height: 180, fps: 10, frames: 3 },
  audio: { mode: 'silent' },
  timeoutMs: 30000,
  font: { family: 'Noto Sans CJK SC' },
  title: 'Remotion 门禁',
  fragment: VALID_FRAGMENT,
}
const illegal = { ...card }
delete illegal.title
fs.writeFileSync(path.join(dir, 'card.json'), JSON.stringify(card))
fs.writeFileSync(path.join(dir, 'transcode.json'), JSON.stringify(transcode))
fs.writeFileSync(path.join(dir, 'remotion.json'), JSON.stringify(remotion))
fs.writeFileSync(path.join(dir, 'illegal.json'), JSON.stringify(illegal))
NODE

run_cli() {
  node /work/apps/api/dist/render/run.js \
    --inputs "$EVID/inputs" \
    --scratch "$EVID/scratch" \
    --chromium "$CHROMIUM" \
    --ffmpeg "$(command -v ffmpeg)" \
    --ffprobe "$(command -v ffprobe)" \
    "$@"
}

echo "== environment =="
echo "uname: $(uname -srm)"
grep -E '^(PRETTY_NAME|VERSION_ID|ID)=' /etc/os-release | tr '\n' ' '; echo
echo "node: $(node --version)"
echo "ffmpeg: $(ffmpeg -version | head -1)"
echo "ffprobe: $(ffprobe -version | head -1)"
echo "font: $(fc-match 'Noto Sans CJK SC' | head -1)"
echo "chromium: $CHROMIUM"
echo "chromium_version: $("$CHROMIUM" --version 2>/dev/null || true)"
echo "network: $(ip route 2>/dev/null || true)"

echo "== card render (chromium-static + FFmpeg) =="
run_cli --recipe "$EVID/card.json" --output "$EVID/out/card.mp4" --manifest "$EVID/out/card.json" > "$EVID/out/card.stdout.json"
ffprobe -v error -show_entries format=duration:stream=codec_type,codec_name,width,height,pix_fmt,nb_frames,r_frame_rate,sample_rate,channels -of json "$EVID/out/card.mp4" > "$EVID/out/card.probe.json"
ffmpeg -y -v error -i "$EVID/out/card.mp4" -vf 'select=eq(n\,1)' -frames:v 1 "$EVID/out/card-frame.png"
echo "card stdout manifest bytes: $(wc -c < "$EVID/out/card.stdout.json")"

echo "== transcode render (FFmpeg, source audio) =="
run_cli --recipe "$EVID/transcode.json" --output "$EVID/out/transcode.mp4" --manifest "$EVID/out/transcode.json" > "$EVID/out/transcode.stdout.json"
ffprobe -v error -show_entries format=duration:stream=codec_type,codec_name,width,height,pix_fmt,nb_frames,r_frame_rate,sample_rate,channels -of json "$EVID/out/transcode.mp4" > "$EVID/out/transcode.probe.json"
ffmpeg -y -v error -i "$EVID/out/transcode.mp4" -vf 'select=eq(n\,1)' -frames:v 1 "$EVID/out/transcode-frame.png"
echo "transcode stdout manifest bytes: $(wc -c < "$EVID/out/transcode.stdout.json")"

echo "== blocked remotion (expect failure without output) =="
set +e
run_cli --recipe "$EVID/remotion.json" --output "$EVID/out/remotion.mp4" --manifest "$EVID/out/remotion.json" > "$EVID/out/remotion.stdout.json" 2> "$EVID/out/remotion.stderr.json"
REMOTION_STATUS=$?
set -e
echo "remotion exit: $REMOTION_STATUS"
echo "remotion stderr: $(cat "$EVID/out/remotion.stderr.json")"
test "$REMOTION_STATUS" -eq 1
test ! -e "$EVID/out/remotion.mp4"
test ! -e "$EVID/out/remotion.json"

echo "== illegal recipe (expect rejection without output) =="
set +e
run_cli --recipe "$EVID/illegal.json" --output "$EVID/out/illegal.mp4" --manifest "$EVID/out/illegal.json" > "$EVID/out/illegal.stdout.json" 2> "$EVID/out/illegal.stderr.json"
ILLEGAL_STATUS=$?
set -e
echo "illegal exit: $ILLEGAL_STATUS"
echo "illegal stderr: $(cat "$EVID/out/illegal.stderr.json")"
test "$ILLEGAL_STATUS" -eq 1
test ! -e "$EVID/out/illegal.mp4"
test ! -e "$EVID/out/illegal.json"

INPUT_SHA_AFTER="$(sha256sum "$EVID/inputs/project/rounded.png" | cut -d' ' -f1)"
TRANSCODE_SHA_AFTER="$(sha256sum "$EVID/inputs/cuts.mp4" | cut -d' ' -f1)"

node - "$EVID" "$INPUT_SHA_BEFORE" "$INPUT_SHA_AFTER" "$TRANSCODE_SHA_BEFORE" "$TRANSCODE_SHA_AFTER" "$REMOTION_STATUS" "$ILLEGAL_STATUS" <<'NODE'
const fs = require('node:fs')
const path = require('node:path')
const [dir, roundedBefore, roundedAfter, cutsBefore, cutsAfter, remotionStatus, illegalStatus] = process.argv.slice(2)
const card = JSON.parse(fs.readFileSync(path.join(dir, 'out/card.json'), 'utf8'))
const cardProbe = JSON.parse(fs.readFileSync(path.join(dir, 'out/card.probe.json'), 'utf8'))
const transcode = JSON.parse(fs.readFileSync(path.join(dir, 'out/transcode.json'), 'utf8'))
const transcodeProbe = JSON.parse(fs.readFileSync(path.join(dir, 'out/transcode.probe.json'), 'utf8'))
const remotionErr = JSON.parse(fs.readFileSync(path.join(dir, 'out/remotion.stderr.json'), 'utf8'))
const illegalErr = JSON.parse(fs.readFileSync(path.join(dir, 'out/illegal.stderr.json'), 'utf8'))
const scratchLeft = fs.readdirSync(path.join(dir, 'scratch'))
const outLeft = fs.readdirSync(path.join(dir, 'out')).filter((n) => n.startsWith('.render-stage-'))
const checks = {
  cardOutput: card.output.frames === 3 && Math.abs(card.output.durationSeconds - 0.3) < 0.05,
  cardAudio: card.output.audio.codec === 'aac' && card.output.audio.sampleRate === 48000 && card.output.audio.channels === 2,
  cardFont: card.font && card.font.approved === true && card.font.license === 'OFL-1.1' && card.font.rendered.length > 0,
  transcodeOutput: transcode.output.frames === 8 && transcode.output.audio.mode === 'source',
  inputsUnchanged: roundedBefore === roundedAfter && cutsBefore === cutsAfter,
  scratchCleaned: scratchLeft.length === 0 && outLeft.length === 0,
  sandboxNoNetwork: card.sandbox.plan.network.mode === 'none' && card.sandbox.plan.network.cdpRequestGuard === true && card.sandbox.runtime.networkBlocked.length === 0,
  sandboxEnvAllowlist: card.sandbox.runtime.envKeys.every((k) => ['PATH','LANG','LC_ALL','TMPDIR','HOME','XDG_CONFIG_HOME','XDG_CACHE_HOME','NODE_ENV'].includes(k)) && card.sandbox.runtime.envKeys.includes('PATH'),
  remotionBlocked: remotionStatus === '1' && remotionErr.error.code === 'RENDER_LICENSE_BLOCKED',
  illegalRecipeRejected: illegalStatus === '1' && illegalErr.error.code === 'RENDER_RECIPE_INVALID',
}
const summary = {
  format: 'optisensus.qa-runtime-r3.clean-linux-evidence@1',
  platform: (fs.readFileSync('/etc/os-release', 'utf8').match(/^PRETTY_NAME="?([^"\n]+)/m) || [])[1],
  checks,
  allChecksPassed: Object.values(checks).every(Boolean),
  card: {
    engine: card.engine,
    versions: card.versions,
    font: card.font,
    output: card.output,
    input: card.input,
    sandbox: card.sandbox,
    checks: card.checks,
    ffprobe: cardProbe,
  },
  transcode: {
    engine: transcode.engine,
    versions: transcode.versions,
    output: transcode.output,
    input: transcode.input,
    sandbox: transcode.sandbox,
    ffprobe: transcodeProbe,
  },
  remotion: { exit: Number(remotionStatus), error: remotionErr.error },
  illegalRecipe: { exit: Number(illegalStatus), error: illegalErr.error },
  inputHashes: { roundedBefore, roundedAfter, cutsBefore, cutsAfter },
  cleanup: { scratchLeft, outStagingLeft: outLeft },
}
fs.writeFileSync(path.join(dir, 'out/summary.json'), JSON.stringify(summary, null, 2) + '\n')
console.log('== summary checks ==')
for (const [k, v] of Object.entries(checks)) console.log(`${k}: ${v}`)
console.log(`allChecksPassed: ${summary.allChecksPassed}`)
if (!summary.allChecksPassed) process.exit(1)
NODE
