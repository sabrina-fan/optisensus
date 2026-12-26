import type { Aperture, FocalLength } from './camera-catalog.ts'

const wide =
  'wide-angle perspective, exaggerated depth, strong foreground/background separation, environment-forward framing'
const normal =
  'standard/normal perspective, close to natural human eye perspective, neutral spatial compression, flattering portrait framing'
const portrait =
  'short-telephoto portrait perspective, mild background compression, flattering facial rendering, subject isolation'
const telephoto =
  'telephoto perspective, moderate compression, strong subject isolation from background, cinematic close-up'

export const perspectives: Record<FocalLength, string> = {
  14: 'ultra-wide-angle perspective, strong spatial depth, pronounced edge distortion, immersive wide coverage',
  18: wide,
  24: wide,
  35: 'slight-wide cinematic perspective, natural environmental context, balanced depth, classic story-telling framing',
  40: normal,
  50: normal,
  65: portrait,
  85: portrait,
  100: telephoto,
  135: telephoto,
  200: 'long-telephoto perspective, strong background compression, highly isolated subject on compressed flat background, powerful dramatic framing',
}

const open =
  'shot wide open at f/{f}, extremely shallow depth of field, strong creamy bokeh, razor-thin focus plane, dreamy background separation'
const shallow =
  'shot at f/{f}, very shallow depth of field, smooth cinematic bokeh, clear subject-from-background separation'
const deep =
  'shot at f/{f}, very wide depth of field, extensive sharpness from foreground to background, wide-open environmental feel'

export const exposures: Record<Aperture, string> = {
  1.2: open,
  1.4: open,
  1.8: shallow,
  2: shallow,
  2.8: 'shot at f/{f}, shallow depth of field, soft bokeh, natural subject isolation',
  4: 'shot at f/{f}, moderate depth of field, gentle falloff, clean background blur without over-smoothing',
  5.6: 'shot at f/{f}, balanced depth of field, background retains context while subject remains clearly in focus',
  8: 'shot at f/{f}, wide depth of field, environment and subject both sharp, documentary / landscape style',
  11: deep,
  16: deep,
}
