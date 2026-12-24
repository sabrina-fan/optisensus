import type { LibrarySelectionScene } from './types.ts'

const PAGE_KINDS = new Set(['page', 'focus', 'proof'])
const SCRATCH = /猫抓板|抓沙发|磨爪|挠沙发/u
const LEASH_SHOE = /鞋带|胸背带|胸围|软尺/u
const LEASH = /胸背带|牵引绳|狗绳/u
const LEASH_MEASURE = /尺码表|尺码图|量一圈|用软尺|用鞋带/u
const PACKING = /贴面?单|打包发货|一件代发|找厂家.{0,4}代发|厂家.{0,3}代发/u
const SHIPPING = /快递|传送带|物流|厂家.{0,4}(?:寄|发货)|寄给顾客/u
const SHIPPING_EXCLUDE = /查询|查物流|单号|填入|运费|费用/u
const EXPLAIN_VISUAL = /镜头|拍|原图|场景|动作|构图|口播/u
const EXCLUDED = /除味喷雾|喷头|瓶身|胸背带|量胸围|尺码表|软尺|鞋带|直尺|一件代发|平台费用|选品广场|运费/u
const DOG_SUBJECT = /小狗|狗狗|幼犬|两只狗/u
const DOG_EXCLUDE = /狗粮|猫|饮水|狗窝|玩具|拍摄/u
const CAT_SUBJECT = /小猫|猫咪|猫趴/u
const CAT_EXCLUDE = /猫粮|狗|饮水|猫窝|玩具|拍摄/u
const BOOK_HOOK = /这本书|一本书|翻开/u
const BOOK_FLIP = /翻|厚|彩色|图片|图文|印刷|两百|200|多页/u
const BOOK_COVER = /是一本|书名|带回|左下角|一本书|这本书叫|AI宠物经济/u
const BOOK_DETAIL = /照着|教|操作|详细|看书|步骤|内容|示例|流程|书里/u
const BOOK_SELL = /书给卖|卖的是书|一本书|书卖出去/u
const BOOK_AI = /AI宠物经济|书名|这本书叫/iu
const TWO_MODES = /两种卖法|两种卖货模式/u
const CATFOOD = /猫粮|喂猫/u
const DOGFOOD = /狗粮|喂狗/u
const DRINK = /饮水|喝水|水壶|出水/u
const COOL = /冰垫|凉垫|怕热/u
const BED = /猫窝|狗窝|睡觉/u
const PLAY = /玩具|猫抓|陪玩/u
const DEMO = /拍法|同样一个|演示|商品特写/u
const CAMERA = /拍摄|取景|拍视频|剪辑|镜头/u
const PHONE = /手机|发视频|下单|点击|发布|后台/u
const PETS = /猫猫狗狗|小猫|小狗|狗狗|猫咪/u
const LIFE = /普通人|上班|下班|年底|空闲|背景|生活|空余|在家|时间/u
const DOCUMENT = /操作|步骤|详细|图解|图文|提示词|划线|文字|理论|易懂|免费|工具/u
const QUESTION = /不懂|不知道|琢磨|难|简单|问题|怎么回事/u
const PRODUCT = /选品|商品|东西|产品|卖什么/u

function earlyChoices(scene: LibrarySelectionScene, kind: string, text: string): string[] | null {
  if (PAGE_KINDS.has(kind)) return []
  if (kind === 'end') return ['cover']
  if (kind === 'book' && scene.cta === 'store') return ['cover', 'flip']
  if ((kind === 'book' || kind === 'hook') && BOOK_AI.test(text)) return ['booktitle', 'bookface', 'cover']
  if (kind === 'book' && TWO_MODES.test(text)) return ['bookface', 'cover']
  return null
}

function distributionChoices(text: string): string[] | null {
  if (PACKING.test(text)) return ['packing', 'shipping']
  if (SHIPPING.test(text) && !SHIPPING_EXCLUDE.test(text)) return ['conveyor', 'shipping']
  return null
}

function physicalChoices(scene: LibrarySelectionScene, kind: string, text: string): string[] | null {
  if (SCRATCH.test(text)) return ['scratch']
  if (kind === 'hook' && scene.subject === 'dog' && LEASH_SHOE.test(text)) return ['walk', 'harness']
  if (LEASH.test(text) && !LEASH_MEASURE.test(text)) return ['buckle', 'harness']
  const distribution = distributionChoices(text)
  if (distribution) return distribution
  if (kind === 'hook' && scene.subject === 'dog') return ['dog']
  return null
}

function explainChoices(scene: LibrarySelectionScene): string[] | null {
  if (!scene.explain || scene.explain.length === 0) return null
  const third = scene.explain[2]
  if (third === 'dog' || third === 'ruler' || third === 'lace') return ['page', 'life', 'phone']
  if (EXPLAIN_VISUAL.test(scene.explain.join(' '))) return ['keys', 'camera', 'page', 'phone']
  return ['page', 'phone', 'keys', 'life']
}

function subjectChoices(text: string): string[] | null {
  if (DOG_SUBJECT.test(text) && !DOG_EXCLUDE.test(text)) return ['dog']
  if (CAT_SUBJECT.test(text) && !CAT_EXCLUDE.test(text)) return ['cat']
  return null
}

function bookTextChoices(text: string): string[] {
  if (BOOK_FLIP.test(text)) return ['flip', 'page']
  if (BOOK_COVER.test(text)) return ['cover']
  if (BOOK_DETAIL.test(text)) return ['page', 'flip', 'cover']
  return ['flip', 'cover', 'page']
}

function narrativeChoices(kind: string, text: string): string[] | null {
  if (kind === 'hook') return BOOK_HOOK.test(text) ? ['cover', 'flip'] : ['hook', 'play', 'pet']
  if (kind === 'book') return bookTextChoices(text)
  if (BOOK_SELL.test(text)) return ['cover', 'flip']
  return null
}

function foodAndPlayChoices(text: string): string[] | null {
  if (CATFOOD.test(text)) return ['catfood', 'pet']
  if (DOGFOOD.test(text)) return ['dogfood', 'pet']
  if (DRINK.test(text)) return ['drink', 'play']
  if (COOL.test(text)) return ['cool', 'bed']
  if (BED.test(text)) return ['bed', 'pet']
  if (PLAY.test(text)) return ['play', 'pet']
  return null
}

function cameraAndPhoneChoices(kind: string, text: string): string[] | null {
  if (DEMO.test(text)) return ['drink', 'play', 'camera']
  if (CAMERA.test(text)) return ['camera', 'keys', 'phone']
  if (kind === 'ai') return ['keys', 'phone', 'page']
  if (kind === 'phone' || kind === 'review' || PHONE.test(text)) return ['phone', 'keys', 'page']
  return null
}

function narrativeProductChoices(text: string): string[] | null {
  if (PETS.test(text)) return ['hook', 'play', 'pet']
  if (LIFE.test(text)) return ['life', 'phone', 'pet']
  if (DOCUMENT.test(text)) return ['page', 'flip']
  if (QUESTION.test(text)) return ['hook', 'pet']
  if (PRODUCT.test(text)) return ['play', 'drink', 'cool', 'catfood', 'dogfood']
  return null
}

function productFallback(kind: string, text: string): string[] {
  const food = foodAndPlayChoices(text)
  if (food) return food
  const camera = cameraAndPhoneChoices(kind, text)
  if (camera) return camera
  const narrative = narrativeProductChoices(text)
  if (narrative) return narrative
  return ['pet', 'hook', 'play', 'bed', 'drink', 'cool', 'catfood', 'dogfood', 'camera']
}

export function choicesFor(scene: LibrarySelectionScene): string[] {
  const kind = scene.kind.trim().toLowerCase()
  const text = scene.speechText || scene.text || ''
  const early = earlyChoices(scene, kind, text)
  if (early) return early
  const physical = physicalChoices(scene, kind, text)
  if (physical) return physical
  const explained = explainChoices(scene)
  if (explained) return explained
  if (!text) return ['phone', 'hook', 'pet']
  if (EXCLUDED.test(text)) return []
  const subject = subjectChoices(text)
  if (subject) return subject
  const narrative = narrativeChoices(kind, text)
  if (narrative) return narrative
  return productFallback(kind, text)
}
