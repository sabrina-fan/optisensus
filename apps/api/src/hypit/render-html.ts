import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { fail } from './errors.ts'
import { recipeEntry, type RecipeSheet } from './recipes.ts'
import type { RenderClip, RenderMotionPose, RenderProgram } from './svml-model.ts'

const MAX_IMAGE_BYTES = 16 * 1024 * 1024
const COLOR = /^#[0-9a-fA-F]{3,8}$/u
const NUMBER = /^\d+(?:\.\d+)?$/u

function colorValue(raw: string | undefined, label: string): string {
  if (raw === undefined || !COLOR.test(raw)) fail('SVML_INVALID', `${label}颜色不合法：${String(raw)}`)
  return raw
}

function numberValue(raw: string | undefined, label: string, max: number): number {
  const value = Number(raw)
  if (raw === undefined || !NUMBER.test(raw) || !Number.isFinite(value) || value > max) {
    fail('SVML_INVALID', `${label}数值不合法：${String(raw)}`)
  }
  return value
}

function paddingValue(raw: string | undefined): string {
  if (raw === undefined) return '0px'
  const parts = raw.trim().split(/\s+/u)
  if (parts.length < 1 || parts.length > 2) fail('SVML_INVALID', `padding 不合法：${raw}`)
  return parts.map((part) => `${numberValue(part, 'padding', 500)}px`).join(' ')
}

function cardStyle(sheet: RecipeSheet, clip: RenderClip): string {
  const treatment = recipeEntry(sheet, clip.treatment)
  const paint = colorValue(treatment['frame-paint'], `${clip.treatment}.frame-paint`)
  const kind = treatment.clip
  if (kind === 'rounded') {
    const radius = numberValue(treatment.radius, `${clip.treatment}.radius`, 500)
    const padding = paddingValue(treatment.padding)
    return `background:${paint};border-radius:${radius}px;padding:${padding};overflow:hidden;`
  }
  if (kind === 'frame') {
    const borderWidth = numberValue(treatment['border-width'] ?? '0', `${clip.treatment}.border-width`, 100)
    if (borderWidth === 0) return `background:${paint};border-radius:0;padding:0;overflow:hidden;`
    const borderColor = colorValue(treatment['border-color'], `${clip.treatment}.border-color`)
    return `background:${paint};border-radius:0;padding:0;border:${borderWidth}px solid ${borderColor};overflow:hidden;`
  }
  return fail('SVML_INVALID', `不支持的 clip 类型：${String(kind)}`)
}

function imageDataUrl(path: string): string {
  const extension = extname(path).toLowerCase()
  const mime =
    extension === '.png' ? 'image/png' : extension === '.jpg' || extension === '.jpeg' ? 'image/jpeg' : ''
  if (mime.length === 0) fail('SVML_UNSUPPORTED', `不支持的素材图片格式：${extension}`)
  const bytes = readFileSync(path)
  if (bytes.length > MAX_IMAGE_BYTES) fail('SVML_INVALID', '素材图片超过大小上限')
  return `data:${mime};base64,${bytes.toString('base64')}`
}

type ResolvedPose = { frame: number; y: number; opacity: number; easing: RenderMotionPose['easing'] }

function resolvePoseFrame(at: string, totalFrames: number): number {
  if (at === 'start') return 0
  if (at === 'end') return totalFrames
  if (at.startsWith('end-')) return totalFrames - Number(at.slice(4, -1))
  return Number(at.slice(0, -1))
}

function resolvePoses(poses: readonly RenderMotionPose[], totalFrames: number): ResolvedPose[] {
  return poses.map((pose) => {
    const frame = resolvePoseFrame(pose.at, totalFrames)
    if (!Number.isInteger(frame) || frame < 0 || frame > totalFrames) {
      fail('SVML_INVALID', `Pose at 超出时间线范围：${pose.at}`)
    }
    return { frame, y: pose.y, opacity: pose.opacity, easing: pose.easing }
  })
}

function orderedClips(program: RenderProgram): RenderClip[] {
  const byTrack = new Map(program.tracks.map((track) => [track.id, track]))
  const clips: RenderClip[] = []
  for (const trackId of program.film.trackIds) {
    const track = byTrack.get(trackId)
    if (track === undefined) fail('SVML_INVALID', `Film 引用了未知轨道：${trackId}`)
    clips.push(...track.clips)
  }
  return clips
}

function clipMarkup(
  clip: RenderClip,
  index: number,
  sheet: RecipeSheet,
  images: Map<string, string>,
): string {
  let dataUrl = images.get(clip.imagePath)
  if (dataUrl === undefined) {
    dataUrl = imageDataUrl(clip.imagePath)
    images.set(clip.imagePath, dataUrl)
  }
  const width = clip.frame.right - clip.frame.left
  const height = clip.frame.bottom - clip.frame.top
  const position = `left:${clip.frame.left}%;top:${clip.frame.top}%;width:${width}%;height:${height}%;z-index:${clip.z};`
  const image = `<img src="${dataUrl}" alt="" draggable="false" style="width:100%;height:100%;object-fit:${clip.fit};display:block;"/>`
  return `<div class="clip" data-clip="${index}" style="${position}"><div style="${cardStyle(sheet, clip)}">${image}</div></div>`
}

const MOTION_SCRIPT = `
function ease(t, kind) {
  if (kind === 'ease-out') return 1 - Math.pow(1 - t, 3);
  if (kind === 'ease-in') return t * t * t;
  return t;
}
function poseAt(poses, frame) {
  if (frame <= poses[0].frame) return poses[0];
  var last = poses[poses.length - 1];
  if (frame >= last.frame) return last;
  for (var i = 0; i < poses.length - 1; i += 1) {
    var a = poses[i];
    var b = poses[i + 1];
    if (frame >= a.frame && frame <= b.frame) {
      var span = b.frame - a.frame || 1;
      var t = ease((frame - a.frame) / span, a.easing);
      return { y: a.y + (b.y - a.y) * t, opacity: a.opacity + (b.opacity - a.opacity) * t };
    }
  }
  return last;
}
window.__hypitClipData = __HYPIT_CLIPS__;
window.__hypitRender = function (frame) {
  var clips = window.__hypitClipData;
  for (var i = 0; i < clips.length; i += 1) {
    var item = clips[i];
    var el = document.querySelector('[data-clip="' + item.index + '"]');
    if (!el) continue;
    if (!item.poses || item.poses.length === 0) {
      el.style.transform = 'translateY(0px)';
      el.style.opacity = '1';
      continue;
    }
    var pose = poseAt(item.poses, frame);
    el.style.transform = 'translateY(' + pose.y.toFixed(3) + 'px)';
    el.style.opacity = pose.opacity.toFixed(4);
  }
  return new Promise(function (resolve) {
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { resolve(frame); });
    });
  });
};
`

function motionScript(clips: readonly RenderClip[], program: RenderProgram): string {
  const data = clips.map((clip, index) => {
    const poses =
      clip.motionId === undefined
        ? []
        : resolvePoses(
            program.motions[clip.motionId] ?? fail('SVML_INVALID', `缺少 Motion：${clip.motionId}`),
            program.timeline.frameCount,
          )
    return { index, poses }
  })
  return MOTION_SCRIPT.replace('__HYPIT_CLIPS__', JSON.stringify(data))
}

export function buildRenderDocument(program: RenderProgram): string {
  const background = colorValue(program.film.background, 'film.background')
  const width = program.canvas.width
  const height = program.canvas.height
  const clips = orderedClips(program)
  const images = new Map<string, string>()
  const nodes = clips.map((clip, index) => clipMarkup(clip, index, program.recipes, images)).join('\n')
  const fontSize = Math.max(14, Math.round(width / 45))
  const style = [
    '*{box-sizing:border-box;}',
    `html,body{margin:0;padding:0;width:${width}px;height:${height}px;background:${background};overflow:hidden;}`,
    `#stage{position:relative;width:${width}px;height:${height}px;overflow:hidden;background:${background};}`,
    '.clip{position:absolute;}',
    `#hypit-caption{position:absolute;top:2%;left:50%;transform:translateX(-50%);z-index:1001;` +
      'font-family:"Noto Sans CJK SC","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;' +
      `font-size:${fontSize}px;color:#e8eef7;letter-spacing:1px;white-space:nowrap;` +
      'text-shadow:0 1px 3px rgba(0,0,0,0.8);}',
  ].join('')
  return (
    `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Hypit 合成渲染</title>` +
    `<style>${style}</style></head><body><div id="stage">${nodes}` +
    `<div id="hypit-caption" data-clip-caption="true">Hypit 合成渲染 · 内部验证</div></div>` +
    `<script>${motionScript(clips, program)}</script></body></html>`
  )
}
