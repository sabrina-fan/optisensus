import type { TourProduct, TourSettings, TourStyle, TourWardrobe } from './types.ts'

type StyleSeed = [id: string, title: string, description: string, colors: [string, string, string]]

const STYLE_BASE: Record<string, StyleSeed[]> = {
  villa: [
    [
      'natural',
      '海边浅色别墅',
      '同一海边别墅，米白石材、浅木家具、亚麻软装和沿海绿植；明亮柔和天气，室内窗光与室外光向一致，庭院与海景位置不凭空变化',
      ['#f4eee3', '#c6ae88', '#70a6ad'],
    ],
    [
      'urban',
      '现代极简别墅',
      '同一现代别墅，浅灰石材、深色窗框、米灰织物和整齐庭院；晴天柔和日光，家具尺寸正常，空间有少量真实生活物件',
      ['#e8ebea', '#9ca5a0', '#4b6263'],
    ],
    [
      'warm',
      '暖木庭院别墅',
      '同一庭院别墅，米色灰泥、胡桃木和自然石材，低调高品质的生活陈设；温和午后日光，庭院绿植与室内木色相呼应',
      ['#eee2ce', '#9e7854', '#78825c'],
    ],
  ],
  yacht: [
    [
      'natural',
      '滨海白色游艇',
      '同一艘白色私人游艇、浅色织物、柚木甲板、深色舷窗；停在同一码头泊位，柔和日光与蓝绿色水面，舱内外材质一致',
      ['#f0f0e9', '#bb9366', '#6196a4'],
    ],
    [
      'urban',
      '现代银灰游艇',
      '同一艘现代银灰私人游艇，浅灰坐垫、深色玻璃、浅柚木与拉丝金属；停泊于现代码头，晴天柔和日光，内外不改变船型',
      ['#e9edee', '#9ba5a8', '#497383'],
    ],
    [
      'warm',
      '经典木饰游艇',
      '同一艘白色经典私人游艇，暖木饰面、米色皮革、柚木甲板和铜棕细节；同一码头温和午后光，不把私人游艇变成大型邮轮',
      ['#efe6d6', '#a77c50', '#6f9797'],
    ],
  ],
  cruise: [
    [
      'natural',
      '明亮海景游船',
      '同一艘大型豪华观光游船，暖白内装、浅木饰面、蓝灰座椅和宽阔舷窗；停泊于同一港口，柔和白天光线，公共区域尺度一致',
      ['#edf0ec', '#bdac8c', '#6b96a7'],
    ],
    [
      'urban',
      '现代城市游船',
      '同一艘现代大型游船，灰白内装、黑色窗框和深蓝织物，港口城市远景；晴天柔和日光，不混入私人小艇尺度',
      ['#e7ecee', '#929fa7', '#3b607a'],
    ],
    [
      'warm',
      '暖木休闲游船',
      '同一艘豪华休闲游船，米色织物、胡桃木、低调铜色扶手与大舷窗；同一港口温和午后光，场地有真实接缝与使用痕迹',
      ['#eee2d0', '#a17d58', '#728c94'],
    ],
  ],
  factory: [
    [
      'natural',
      '明亮整洁厂区',
      '同一真实厂区，暖白墙、浅灰地坪、浅色工作台和规范收纳架；柔和厂房窗光与普通顶灯，设备和货物按本产品布置，有合理使用痕迹',
      ['#eceee8', '#bca47d', '#789184'],
    ],
    [
      'urban',
      '现代灰蓝厂区',
      '同一现代厂区，浅灰墙地、灰蓝设备外壳、金属货架与明确安全通道；均匀顶灯搭配自然窗光，生产区、检查区和仓库材料语言一致',
      ['#e7ebed', '#98a4ab', '#537889'],
    ],
    [
      'warm',
      '暖木产品工坊',
      '同一中小型真实产品工坊，暖白墙面、木质操作台、金属货架与少量成品；柔和日间窗光，产品与工序匹配，不把食品生产套入木工或缝纫场景',
      ['#eee5d7', '#b18d62', '#7d896e'],
    ],
  ],
  coast: [
    [
      'natural',
      '清新海边出行',
      '同一沿海街区与海岸，合法停车区、步道、沙滩、咖啡座地理关系合理，车辆停稳；日间温和海风、小浪与自然生活痕迹；柔和白天自然光',
      ['#e4eee9', '#c3ad85', '#6d9ca9'],
    ],
    [
      'urban',
      '简洁海边出行',
      '同一沿海街区与海岸，合法停车区、步道、沙滩、咖啡座地理关系合理，车辆停稳；日间温和海风、小浪与自然生活痕迹；晴天遮阴处的柔和光线，灰蓝与自然中性色',
      ['#e4e9e9', '#9ba8a6', '#66818c'],
    ],
    [
      'warm',
      '暖色海边出行',
      '同一沿海街区与海岸，合法停车区、步道、沙滩、咖啡座地理关系合理，车辆停稳；日间温和海风、小浪与自然生活痕迹；温和午后日光，木色与米色自然搭配',
      ['#eee1d0', '#b08d68', '#879476'],
    ],
  ],
  city: [
    [
      'natural',
      '清新城市休闲日常',
      '同一片宜人城市生活区，公园树荫、滨水绿地与咖啡外摆形成放松行程，住宅街巷相连；少量店铺仅作远处生活背景，不以整排商铺、商业街或车流为主；普通舒适，有生活感，不强制高端酒店化；柔和白天自然光',
      ['#e7ebe5', '#b4a18a', '#718c84'],
    ],
    [
      'urban',
      '简洁城市休闲日常',
      '同一片宜人城市生活区，公园树荫、滨水绿地与咖啡外摆形成放松行程，住宅街巷相连；少量店铺仅作远处生活背景，不以整排商铺、商业街或车流为主；普通舒适，有生活感，不强制高端酒店化；晴天遮阴处的柔和光线，灰蓝与自然中性色',
      ['#e4e9e9', '#9ba8a6', '#66818c'],
    ],
    [
      'warm',
      '暖色城市休闲日常',
      '同一片宜人城市生活区，公园树荫、滨水绿地与咖啡外摆形成放松行程，住宅街巷相连；少量店铺仅作远处生活背景，不以整排商铺、商业街或车流为主；普通舒适，有生活感，不强制高端酒店化；温和午后日光，木色与米色自然搭配',
      ['#eee1d0', '#b08d68', '#879476'],
    ],
  ],
}

const HERITAGE: Record<string, StyleSeed> = {
  factory: [
    'heritage',
    '灰绿窗框的采光厂房',
    '厂区统一灰绿窗框、浅灰耐磨地坪和钢制工作台；参观线始终留空，物料只取本条业务已有品类',
    ['#e1e5de', '#a1aaa2', '#688678'],
  ],
  villa: [
    'heritage',
    '石院黑胡桃木别墅',
    '庭院使用灰米色石材，起居空间采用黑胡桃木与米白织物，窗框为暖灰色，室内外地面顺着门槛衔接',
    ['#e7e0d2', '#87694f', '#859086'],
  ],
  city: [
    'heritage',
    '红砖街区的滨水日常',
    '街区以低层红砖建筑、暖灰铺地和临水绿地相连，住宅窗框保持深绿色，休息区留有自然磨痕',
    ['#e4ded1', '#a58070', '#74877d'],
  ],
  coast: [
    'heritage',
    '灰石海湾与滨海步道',
    '同一海湾以低矮灰石岸墙和浅沙色步道相连，停车位在步道外，海面保留细小近岸浪',
    ['#e3e7e3', '#b5a38c', '#7f9fa6'],
  ],
  yacht: [
    'heritage',
    '藏蓝坐垫的柚木游艇',
    '同一泊位上的象牙白游艇，舱内与甲板沿用柚木、藏蓝坐垫和拉丝金属，外侧柚木略有日晒色差',
    ['#eee9dc', '#a98c62', '#586e82'],
  ],
  cruise: [
    'heritage',
    '黄铜扶手的海港游船',
    '同一港口的观景游船沿用暖白舱壁、哑光黄铜扶手与海蓝座椅，宽舷窗和公共通道保持大船尺度',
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
    description:
      '合体纯色游泳短裤与适合参考人物的泳装上衣，款式自然得体，无浴巾，无鞋；浴巾留在岸边，不穿原日常衣服入水',
  },
  sport: {
    title: '运动休闲装',
    description:
      '简洁合体的纯色运动上衣、运动长裤或适合活动的短裤，舒适运动鞋，款式符合参考人物，不加品牌文字',
  },
  elegant: {
    title: '雅致餐叙装',
    description:
      '合体的浅色质感衬衫或针织上衣，深色长裤，低调精致配饰与整洁鞋履；符合参考人物外形，不做夸张晚礼服',
  },
  custom: { title: '自定义本段服装', description: '' },
}

export const PRODUCTS: Record<string, TourProduct> = {
  pet_bed: {
    title: '猫窝／宠物床',
    keywords: ['猫窝', '猫垫', '宠物床', '狗窝', '宠物窝'],
    process: '布料裁片、缝制、填充、整理成型及外观检查；不使用食品加工设备',
  },
  leash: {
    title: '牵引绳／项圈',
    keywords: ['牵引', '项圈', '胸背', '织带'],
    process: '织带裁切、边缘整理、装扣缝合、成品外观与拉力检查；金属扣与织带连接合理',
  },
  toy: {
    title: '宠物玩具',
    keywords: ['玩具', '逗猫', '绳球', '毛球'],
    process: '选择同一种布艺或绳结玩具的材料整理、缝制或编结、成品检查；不混入食品生产线',
  },
  food: {
    title: '猫粮／狗粮',
    keywords: ['猫粮', '狗粮', '宠物食品', '零食'],
    process: '宠物食品相关的封闭加工、计量和包装区，人员与物料按食品用途布置；不混入缝纫机、染料或金属加工',
  },
  bowl: {
    title: '宠物碗／喂食器',
    keywords: ['喂食', '水碗', '宠物碗', '食盆'],
    process: '成品部件装配、外观检查和包装；不凭空展示未知的熔炼或注塑工序',
  },
  litter: {
    title: '猫砂／猫砂盆',
    keywords: ['猫砂'],
    process: '猫砂或猫砂盆成品检验、装袋或装箱；类别不明确时只展示成品与打包，不混用原料工序',
  },
  general: {
    title: '宠物用品综合展示',
    keywords: [],
    process: '只展示文案提到的宠物用品样品、成品检查、分类货架和打包；没有明确产品时不臆造具体制造工序',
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
