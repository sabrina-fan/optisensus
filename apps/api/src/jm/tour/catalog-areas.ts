import type { TourArea, TourTheme, TourThemeId } from './types.ts'

type AreaSeed = [id: string, title: string, description: string]

const BASE: Record<Exclude<TourThemeId, 'coast' | 'city'>, { title: string; areas: AreaSeed[] }> = {
  villa: {
    title: '别墅生活',
    areas: [
      ['living', '客厅', '真实别墅客厅，沙发、茶几与生活物件尺度和光线自然'],
      ['garden', '庭院与泳池边', '别墅庭院干燥步道，绿植、躺椅与泳池按正常尺度分布'],
      ['kitchen', '厨房与餐区', '正在使用的高品质厨房与餐区，台面和杯具摆放自然'],
      ['terrace', '休闲露台', '同一别墅露台，户外家具、绿植与建筑立面关系合理'],
    ],
  },
  yacht: {
    title: '豪华游艇',
    areas: [
      ['marina', '码头与登艇区', '私人游艇停稳在码头泊位，缆绳、栈道与船体关系合理'],
      ['saloon', '游艇会客舱', '同一游艇会客舱，沙发、木饰面与舷窗尺度真实'],
      ['deck', '后甲板休闲区', '停泊游艇后甲板，护栏、座椅与海平面透视一致'],
      ['upper', '上层休闲区', '同一游艇上层休闲区，遮阳结构与码头远景自然，人物不靠边'],
    ],
  },
  cruise: {
    title: '豪华游船',
    areas: [
      ['lobby', '迎宾大厅', '停泊中的大型豪华游船迎宾大厅，通道与客席尺度宽敞'],
      ['lounge', '观景休闲厅', '同一游船观景休闲厅，落地舷窗、桌椅与远处码头清晰'],
      ['promenade', '观景甲板', '同一游船安全观景甲板，护栏、救生设施与水面关系合理'],
      ['dining', '餐饮休闲区', '同一游船餐饮休闲区，餐桌、织物与窗边自然光协调'],
    ],
  },
  factory: {
    title: '产品工厂',
    areas: [
      ['production', '相关产品生产区', '与选定产品对应的真实生产工序，人物走在安全参观通道'],
      ['inspection', '产品检验区', '与产品对应的成品检验和整理桌，动作顺序合理'],
      ['display', '产品展示区', '本类产品在展示桌或货架分类摆放，相关产品作为背景'],
      ['packing', '包装与仓库', '与产品对应的打包桌、成品箱与货架，通道畅通'],
    ],
  },
}

const EXTRA: Record<string, AreaSeed[]> = {
  villa: [
    ['pool_inside', '泳池内站立自拍', '别墅泳池浅水区，人物双脚着底站稳，手机和面部始终离水'],
    ['pool_seated', '浅水区坐拍', '浅水台阶或固定水中座位，坐姿有真实支撑，不游泳'],
    ['pool_edge', '池内靠池边他拍', '人物在浅水区站稳或坐稳，摄影者在池外干燥处平视拍摄'],
    ['golf', '室内高尔夫', '别墅室内高尔夫模拟室，挥杆净空、击球垫与防护幕真实'],
    ['billiards', '台球休闲室', '真实尺寸台球桌与球杆架，桌边留出走路通道'],
    ['study', '书房与阅读角', '别墅书房，书架、书桌和舒适座椅，有日常阅读痕迹'],
    ['entry', '别墅门厅', '同一别墅门厅、鞋柜与通往客厅的真实通道'],
  ],
  yacht: [
    ['bow', '船首观景区', '停泊游艇船首观景区，栏杆与甲板布局真实，人物远离边缘'],
    ['dining', '游艇餐桌区', '同一游艇室内餐桌、小型餐具与舷窗，船舱尺度一致'],
  ],
  cruise: [
    ['cabin', '游船客舱休息区', '大型游船观景客舱，舷窗、织物座椅与小边桌，保留船舱接缝'],
    ['sunset', '船尾观景平台', '同一游船安全船尾观景区，栏杆、救生设施与水面透视正确'],
  ],
  factory: [
    ['entrance', '厂区入口', '真实厂区入口和访客通道，建筑尺度与运输通道合理'],
    ['materials', '原料与配件区', '仅本产品对应的布料、配件或确认原料分类摆放'],
    ['sample', '样品与研发桌', '本产品样品、尺寸样板与普通工具的研发工作桌'],
    ['loading', '发货交接区', '真实仓库发货口、托盘与已打包货物，通道留空'],
  ],
}

const NEW: Record<'coast' | 'city', { title: string; areas: AreaSeed[] }> = {
  coast: {
    title: '海边出行',
    areas: [
      ['car_inside', '海边跑车主驾驶', '停稳在海边合法车位的双座跑车，人物在主驾驶坐稳'],
      ['car_exit', '跑车主驾驶下车', '同一跑车停稳，人物站在驾驶侧车外的安全通道'],
      ['boardwalk', '海边散步', '真实海滨步道、栏杆与远近海浪，保留行人通道'],
      ['beach', '沙滩岸边', '干燥上岸沙滩，沙粒足迹与海水线有自然尺度'],
      ['cafe', '海景咖啡座', '海边露天咖啡座，桌椅、遮阳结构与步道不冲突'],
      ['marina', '滨海码头步道', '码头公共安全步道，停泊船只与缆绳关系合理'],
      ['garden', '海边绿地', '滨海绿地与可通行步道，当地植物与远处海面协调'],
      ['view', '海景休息座', '海滨公共观景座位，有轻微日晒痕迹，坐姿有支撑'],
    ],
  },
  city: {
    title: '城市日常',
    areas: [
      ['park', '城市绿荫公园', '城市公园可步行小径、草地和树荫，公共长椅自然'],
      ['cafe', '绿荫咖啡外摆', '安静街角咖啡外摆客席，绿荫与普通桌椅分布自然'],
      ['riverside', '城市滨水步道', '城市河岸安全休闲步道，开阔水面与绿化层次清楚'],
      ['street', '绿荫生活街巷', '生活街区树荫人行道，绿化、长椅与住宅退界尺度真实'],
      ['bookstore', '书店阅读区', '真实书架、阅读座位与窗边光线，书脊文字不可读'],
      ['market', '生活市集', '整洁真实的生活市集，摊位和通道尺度合理'],
      ['restaurant', '日常餐馆', '普通舒适餐馆，正常分量餐具与真实桌面接触'],
      ['parking', '城市停车区', '车辆完整停在指定车位，人行通道明确'],
    ],
  },
}

const ORDER: TourThemeId[] = ['villa', 'yacht', 'cruise', 'factory', 'coast', 'city']

function toAreas(rows: readonly AreaSeed[]): TourArea[] {
  return rows.map(([id, title, description]) => ({ id, title, description }))
}

function buildTheme(id: TourThemeId): TourTheme {
  if (id === 'coast' || id === 'city') {
    return { id, title: NEW[id].title, areas: toAreas(NEW[id].areas) }
  }
  return {
    id,
    title: BASE[id].title,
    areas: toAreas([...BASE[id].areas, ...EXTRA[id]!]),
  }
}

export const THEMES = Object.fromEntries(ORDER.map((id) => [id, buildTheme(id)])) as Record<
  TourThemeId,
  TourTheme
>

export const THEME_ORDER: readonly TourThemeId[] = ORDER
