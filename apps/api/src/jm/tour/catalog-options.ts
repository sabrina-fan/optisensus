import type { TourProduct, TourSettings, TourStyle, TourWardrobe } from './types.ts'

type StyleSeed = [id: string, title: string, description: string, colors: [string, string, string]]

const STYLE_BASE: Record<string, StyleSeed[]> = {
  villa: [
    [
      'natural',
      '海边浅色别墅',
      '米白石材、浅木家具与亚麻软装，沿海绿植和自然光向一致',
      ['#f4eee3', '#c6ae88', '#70a6ad'],
    ],
    [
      'urban',
      '现代极简别墅',
      '浅灰石材、深色窗框与米灰织物，空间有少量真实生活物件',
      ['#e8ebea', '#9ca5a0', '#4b6263'],
    ],
    ['warm', '暖木庭院别墅', '米色灰泥、胡桃木与自然石材，午后光线温和', ['#eee2ce', '#9e7854', '#78825c']],
  ],
  yacht: [
    [
      'natural',
      '滨海白色游艇',
      '白色艇身、浅色织物与柚木甲板，停泊在柔和日光下的码头',
      ['#f0f0e9', '#bb9366', '#6196a4'],
    ],
    [
      'urban',
      '现代银灰游艇',
      '银灰艇身、浅灰坐垫与深色玻璃，内外不改变船型',
      ['#e9edee', '#9ba5a8', '#497383'],
    ],
    [
      'warm',
      '经典木饰游艇',
      '白色经典游艇、暖木饰面与米色皮革，不变成大型邮轮',
      ['#efe6d6', '#a77c50', '#6f9797'],
    ],
  ],
  cruise: [
    [
      'natural',
      '明亮海景游船',
      '暖白内装、浅木饰面与蓝灰座椅，公共区域尺度一致',
      ['#edf0ec', '#bdac8c', '#6b96a7'],
    ],
    [
      'urban',
      '现代城市游船',
      '灰白内装、黑色窗框与深蓝织物，港口城市远景自然',
      ['#e7ecee', '#929fa7', '#3b607a'],
    ],
    [
      'warm',
      '暖木休闲游船',
      '米色织物、胡桃木与低调铜色扶手，场地有真实接缝',
      ['#eee2d0', '#a17d58', '#728c94'],
    ],
  ],
  factory: [
    [
      'natural',
      '明亮整洁厂区',
      '暖白墙、浅灰地坪与浅色工作台，设备和货物按产品布置',
      ['#eceee8', '#bca47d', '#789184'],
    ],
    [
      'urban',
      '现代灰蓝厂区',
      '灰蓝设备外壳、金属货架与明确安全通道，材料语言一致',
      ['#e7ebed', '#98a4ab', '#537889'],
    ],
    [
      'warm',
      '暖木产品工坊',
      '暖白墙面、木质操作台与少量成品，产品与工序匹配',
      ['#eee5d7', '#b18d62', '#7d896e'],
    ],
  ],
  coast: [
    [
      'natural',
      '清新海边出行',
      '沿海街区与海岸地理关系合理，日间温和海风与自然生活痕迹',
      ['#e4eee9', '#c3ad85', '#6d9ca9'],
    ],
    [
      'urban',
      '简洁海边出行',
      '晴天遮阴处的柔和光线，灰蓝与自然中性色搭配',
      ['#e4e9e9', '#9ba8a6', '#66818c'],
    ],
    ['warm', '暖色海边出行', '温和午后日光，木色与米色自然搭配', ['#eee1d0', '#b08d68', '#879476']],
  ],
  city: [
    [
      'natural',
      '清新城市休闲日常',
      '公园树荫、滨水绿地与咖啡外摆相连，少量店铺只作远景',
      ['#e7ebe5', '#b4a18a', '#718c84'],
    ],
    [
      'urban',
      '简洁城市休闲日常',
      '晴天遮阴处的柔和光线，灰蓝与自然中性色搭配',
      ['#e4e9e9', '#9ba8a6', '#66818c'],
    ],
    ['warm', '暖色城市休闲日常', '温和午后日光，木色与米色自然搭配', ['#eee1d0', '#b08d68', '#879476']],
  ],
}

const HERITAGE: Record<string, StyleSeed> = {
  factory: [
    'heritage',
    '灰绿窗框的采光厂房',
    '统一灰绿窗框、浅灰耐磨地坪和钢制工作台，参观线始终留空',
    ['#e1e5de', '#a1aaa2', '#688678'],
  ],
  villa: [
    'heritage',
    '石院黑胡桃木别墅',
    '庭院灰米色石材，起居空间黑胡桃木与米白织物，门槛自然衔接',
    ['#e7e0d2', '#87694f', '#859086'],
  ],
  city: [
    'heritage',
    '红砖街区的滨水日常',
    '低层红砖建筑、暖灰铺地与临水绿地相连，休息区留有自然磨痕',
    ['#e4ded1', '#a58070', '#74877d'],
  ],
  coast: [
    'heritage',
    '灰石海湾与滨海步道',
    '低矮灰石岸墙与浅沙色步道相连，停车位在步道外，海面有细浪',
    ['#e3e7e3', '#b5a38c', '#7f9fa6'],
  ],
  yacht: [
    'heritage',
    '藏蓝坐垫的柚木游艇',
    '象牙白游艇、舱内柚木、藏蓝坐垫与拉丝金属，外侧柚木略有日晒色差',
    ['#eee9dc', '#a98c62', '#586e82'],
  ],
  cruise: [
    'heritage',
    '黄铜扶手的海港游船',
    '暖白舱壁、哑光黄铜扶手与海蓝座椅，宽舷窗保持大船尺度',
    ['#e6e4d8', '#a28a64', '#66818b'],
  ],
}

function toStyle([id, title, description, colors]: StyleSeed): TourStyle {
  return { id, title, description, colors }
}

export function stylesFor(theme: string): TourStyle[] {
  const base = STYLE_BASE[theme] ?? STYLE_BASE.factory!
  const heritage = HERITAGE[theme]
  return [...base, ...(heritage ? [heritage] : [])].map(toStyle)
}

export function styleOf(theme: string, id: string): TourStyle {
  const rows = stylesFor(theme)
  return rows.find((row) => row.id === id) ?? rows[0]!
}

export const WARDROBES: Record<string, TourWardrobe> = {
  base: { title: '原服装', description: '' },
  pool_water: {
    title: '池内泳装（站拍／坐拍）',
    description: '合体纯色泳装，款式自然得体，不穿日常衣服入水，浴巾留在岸边',
  },
  sport: { title: '运动休闲装', description: '简洁合体运动上衣与长裤或短裤，舒适运动鞋，不加品牌文字' },
  elegant: { title: '雅致餐叙装', description: '合体浅色质感上衣、深色长裤与整洁鞋履，不做夸张晚礼服' },
  custom: { title: '自定义本段服装', description: '' },
}

export const PRODUCTS: Record<string, TourProduct> = {
  pet_bed: {
    title: '猫窝／宠物床',
    keywords: ['猫窝', '猫垫', '宠物床', '狗窝', '宠物窝'],
    process: '布料裁片、缝制、填充、整理成型及外观检查，不使用食品加工设备',
  },
  leash: {
    title: '牵引绳／项圈',
    keywords: ['牵引', '项圈', '胸背', '织带'],
    process: '织带裁切、边缘整理、装扣缝合与成品外观检查，连接处合理',
  },
  toy: {
    title: '宠物玩具',
    keywords: ['玩具', '逗猫', '绳球', '毛球'],
    process: '同一种布艺或绳结玩具的材料整理、缝制编结和成品检查',
  },
  food: {
    title: '猫粮／狗粮',
    keywords: ['猫粮', '狗粮', '宠物食品', '零食'],
    process: '宠物食品相关的封闭加工、计量与包装区，不混入缝纫或金属加工',
  },
  bowl: {
    title: '宠物碗／喂食器',
    keywords: ['喂食', '水碗', '宠物碗', '食盆'],
    process: '成品部件装配、外观检查和包装，不凭空展示未知熔炼工序',
  },
  litter: {
    title: '猫砂／猫砂盆',
    keywords: ['猫砂'],
    process: '猫砂或猫砂盆成品检验、装袋或装箱，类别不明确时只展示成品与打包',
  },
  general: {
    title: '宠物用品综合展示',
    keywords: [],
    process: '只展示文案提到的宠物用品样品、成品检查、分类货架和打包，不臆造具体制造工序',
  },
}

export const DEFAULTS: TourSettings = {
  theme: 'factory',
  style: 'natural',
  route: 'theme',
  outfit_policy: 'base',
  product: 'auto',
  product_details: '',
  camera: 'follow',
  rhythm: 'auto',
  shot_pacing: 'adaptive',
  extras: true,
  notes: '',
}

export function outfitsAt(area: string): string[] {
  if (['pool_inside', 'pool_seated', 'pool_edge'].includes(area)) return ['pool_water', 'custom']
  const result = ['base']
  if (area === 'golf') result.push('sport')
  if (area === 'dining' || area === 'restaurant') result.push('elegant')
  return [...result, 'custom']
}

export function areaAction(area: string, posture: 'standing' | 'seated' | null = null): string {
  if (area === 'car_inside') {
    return '车辆停稳熄火，人物在主驾驶原座位自然坐稳，面对镜头连续口播。'
  }
  if (['pool_inside', 'pool_seated', 'pool_edge'].includes(area)) {
    const support =
      area === 'pool_seated' || posture === 'seated' ? '在已有浅水座位坐稳' : '在浅水区双脚着底站稳'
    return `${support}，手机高于水面，面对镜头连续口播，保持原支撑，仅有自然呼吸与肩背微动。`
  }
  if (posture === 'seated') {
    return '在本区域已有座位自然坐稳，面对镜头继续口播，肩背放松。'
  }
  return '从所选区域沿已有净空通道自然慢走，步幅自然，边走边看镜头完整说词；可在短句处短暂停步，再顺势继续慢走。'
}
