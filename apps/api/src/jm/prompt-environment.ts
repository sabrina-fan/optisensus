import { copy } from './prompt-copy.ts'
import type { ScenePreset } from './prompt-scenes.ts'

const themes = [
  ['factory', ['我的工厂', '工厂', '厂区', '生产线', '生产', '制造', '质检', '仓库', '发货', '供应链']],
  ['villa', ['别墅', '泳池', '台球', '书房']],
  ['yacht', ['游艇', '私人船']],
  ['cruise', ['轮船', '游船', '邮轮']],
  ['coast', ['海边', '沙滩', '海滨', '跑车', '下车', '滨海']],
  ['city', ['街角', '街区', '城市', '公园', '书店', '市集', '河边']],
] as const
type Theme = (typeof themes)[number][0] | 'ordinary'
const contextual = new Set(['生产', '制造', '质检', '发货', '供应链'])
function score(scene: string, word: string): number {
  const count = contextual.has(word)
    ? (scene.match(
        new RegExp(
          '(?:(?<!现)在|到|回到|走进|参观|看看|展示|这里是|这是|我的|从)[^，。；！？、]{0,6}' + word,
          'gu',
        ),
      )?.length ?? 0)
    : scene.split(word).length - 1
  return count * (word.length + 2)
}
function themeOf(scene: string): Theme {
  let best: Theme = 'ordinary'
  let high = 0
  for (const [theme, words] of themes) {
    const points = words.reduce((sum, word) => sum + score(scene, word), 0)
    if (points > high) {
      best = theme
      high = points
    }
  }
  return best
}

function props(theme: Theme, deck: boolean) {
  if (theme === 'yacht' || theme === 'cruise') return deck ? copy.deckProps : copy.cabinProps
  return theme === 'villa' ? copy.villaProps : copy.props
}

function location(scene: string, preset: ScenePreset | undefined, theme: Theme) {
  if (preset?.angle) return 'car'
  const key = preset?.id ?? ''
  if (/deck|flybridge/u.test(key)) return 'deck'
  if (key.includes('pool') || scene.includes('泳池')) return 'pool'
  if (key.includes('terrace') || scene.includes('露台')) return 'terrace'
  return localArea(scene, theme)
}
function localArea(scene: string, theme: Theme) {
  if (/城市街|街区|车流/u.test(scene)) return 'street'
  if (/甲板|船首/u.test(scene)) return 'deck'
  if (theme === 'city') return scene.includes('咖啡') ? 'cafe' : scene.includes('公园') ? 'park' : 'street'
  return theme === 'factory' ? 'production' : 'room'
}
function ambience(theme: Theme, area: ReturnType<typeof location>) {
  if (area === 'street') return copy.outdoor + copy.street
  if (theme === 'yacht' || theme === 'cruise')
    return area === 'deck' ? copy.outdoor + copy.deckSound : copy.indoor + copy.cabinSound
  if (area === 'car') return copy.indoor + copy.carSound
  return landSound(theme, area)
}
function landSound(theme: Theme, area: ReturnType<typeof location>) {
  if (theme === 'factory') return copy.indoor + (area === 'production' ? copy.production : copy.factorySound)
  if (theme === 'city') return area === 'park' ? copy.outdoor + copy.park : copy.indoor + copy.citySound
  if (theme === 'coast') return copy.outdoor + copy.coastSound
  return area === 'terrace' ? copy.outdoor + copy.terrace : copy.indoor + copy.room
}
function lifeDetails(theme: Theme, preset?: ScenePreset) {
  const deck = /deck|flybridge/u.test(preset?.id ?? '')
  const local = preset?.angle ? copy.carLife : deck ? copy.deckLife : ''
  return copy.life + copy[theme] + '。' + local + props(theme, deck) + copy.maintain
}

function weather(scene: string, preset?: ScenePreset) {
  const exposed =
    preset?.openAir ??
    (/户外|露台|甲板|敞篷|海边步道|公园|庭院外/u.test(scene) && !/封闭车顶|室内|会客舱/u.test(scene))
  return exposed ? copy.wind : copy.still
}

export function environment(
  scene: string,
  preset: ScenePreset | undefined,
  continuation: boolean,
  time: string,
) {
  const theme = themeOf(scene)
  const sun = continuation ? '' : copy.sun.replace('{time}', time)
  const parking = preset?.angle ? (continuation ? copy.stay : copy.parking) : ''
  const position = preset ? (continuation ? copy.position : copy.placement) : ''
  const life = continuation ? copy.continueLife : lifeDetails(theme, preset)
  return {
    visual: copy.environment + sun + parking + weather(scene, preset) + position + life,
    sound: copy.sound + ambience(theme, location(scene, preset, theme)) + copy.soundEnd,
  }
}
