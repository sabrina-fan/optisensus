export const CAMERA_PROFILES = [
  {
    id: 'panavision_dxl2',
    label: 'Panavision DXL2',
    tag: 'DXL2',
    zhName: '潘纳维申 DXL2',
    description: '大画幅电影数字机身，宽动态与胶片感高光过渡。',
    useCase: '电影感剧照、人物肖像与宽银幕场景',
    prompt:
      'shot on Panavision DXL2 large-format cinema camera, wide dynamic range, gentle filmic highlight rolloff, natural skin tones, subtle fine grain',
  },
  {
    id: 'arri_alexa_mini_lf',
    label: 'ARRI ALEXA Mini LF',
    tag: 'ALEXA Mini LF',
    zhName: '阿莱 ALEXA Mini LF',
    description: '轻便大画幅电影机身，肤色自然、宽容度高。',
    useCase: '手持叙事、采访与自然光场景',
    prompt:
      'shot on ARRI ALEXA Mini LF large-format cinema camera, natural color science, wide latitude, soft highlight retention',
  },
  {
    id: 'red_komodo_6k',
    label: 'RED KOMODO 6K',
    tag: 'KOMODO 6K',
    zhName: 'RED KOMODO 6K',
    description: '紧凑 6K 电影机身，色彩扎实、锐利清晰。',
    useCase: '动作、产品细节与高分辨率画面',
    prompt: 'shot on RED KOMODO 6K compact cinema camera, crisp 6K detail, rich contrast, controlled color',
  },
  {
    id: 'red_v_raptor_8k',
    label: 'RED V-RAPTOR 8K',
    tag: 'V-RAPTOR 8K',
    zhName: 'RED V-RAPTOR 8K',
    description: '8K 大画幅机身，细节丰富、对比鲜明。',
    useCase: '宏大场景、广告与高细节画面',
    prompt: 'shot on RED V-RAPTOR 8K cinema camera, high-resolution detail, bold contrast, cinematic depth',
  },
  {
    id: 'sony_venice_2',
    label: 'Sony VENICE 2',
    tag: 'VENICE 2',
    zhName: '索尼 VENICE 2',
    description: '全画幅电影机身，低噪点与柔和肤色。',
    useCase: '夜景、低照度与情绪氛围',
    prompt:
      'shot on Sony VENICE 2 full-frame cinema camera, clean low-light rendering, soft skin tones, refined highlight rolloff',
  },
  {
    id: 'sony_fx6',
    label: 'Sony FX6',
    tag: 'FX6',
    zhName: '索尼 FX6',
    description: '轻巧全画幅电影机身，机动性强。',
    useCase: '纪实、旅行与手持跟拍',
    prompt:
      'shot on Sony FX6 full-frame cinema camera, lightweight documentary feel, natural color, flexible dynamic range',
  },
  {
    id: 'blackmagic_ursa_12k',
    label: 'Blackmagic URSA 12K',
    tag: 'URSA 12K',
    zhName: 'Blackmagic URSA 12K',
    description: '12K 大画幅机身，极致解析力。',
    useCase: '风光、建筑与纹理细节',
    prompt:
      'shot on Blackmagic URSA 12K cinema camera, ultra-high resolution, neutral color, sharp texture detail',
  },
  {
    id: 'canon_c500_mk2',
    label: 'Canon C500 Mark II',
    tag: 'C500 Mark II',
    zhName: '佳能 C500 Mark II',
    description: '电影机身，色彩温润、操作灵活。',
    useCase: '剧情、人像与商业短片',
    prompt:
      'shot on Canon C500 Mark II cinema camera, warm natural color, smooth tonal transitions, cinematic latitude',
  },
] as const

export const LENS_PROFILES = [
  {
    id: 'arri_signature_prime',
    label: 'ARRI Signature Prime',
    tag: 'Signature Prime',
    zhName: '阿莱 Signature Prime 定焦',
    description: '大画幅定焦，焦外柔和、肤色细腻。',
    useCase: '人物、特写与电影叙事',
    prompt:
      'with ARRI Signature Prime large-format prime lens, creamy bokeh, soft rounded highlights, gentle contrast',
  },
  {
    id: 'cooke_s7i',
    label: 'Cooke S7/i',
    tag: 'Cooke S7/i',
    zhName: '库克 S7/i 定焦',
    description: '经典库克成像，过渡柔和。',
    useCase: '人像、复古电影质感',
    prompt: 'with Cooke S7/i prime lens, smooth dimensionality, warm gentle contrast, organic bokeh',
  },
  {
    id: 'zeiss_supreme_prime',
    label: 'ZEISS Supreme Prime',
    tag: 'Supreme Prime',
    zhName: '蔡司 Supreme Prime 定焦',
    description: '干净锐利，现代电影感。',
    useCase: '广告、产品与商业画面',
    prompt: 'with ZEISS Supreme Prime lens, clean sharp rendering, disciplined contrast, precise detail',
  },
  {
    id: 'canon_sumire_prime',
    label: 'Canon Sumire Prime',
    tag: 'Sumire Prime',
    zhName: '佳能 Sumire Prime 定焦',
    description: '柔和暖调，低反差肤色。',
    useCase: '人物、情感场景与柔光',
    prompt: 'with Canon Sumire Prime lens, soft warm rendering, gentle low contrast, flattering skin tones',
  },
  {
    id: 'anamorphic_cooke',
    label: 'Cooke Anamorphic /i',
    tag: 'Anamorphic /i',
    zhName: '库克变形宽银幕',
    description: '经典变形宽银幕，椭圆焦外与横向眩光。',
    useCase: '宽银幕叙事、夜景与氛围',
    prompt: 'with Cooke Anamorphic /i lens, oval bokeh, horizontal flares, widescreen cinematic character',
  },
  {
    id: 'anamorphic_atlas',
    label: 'Atlas Orion Anamorphic',
    tag: 'Atlas Orion',
    zhName: 'Atlas Orion 变形镜头',
    description: '现代变形宽银幕，锐利且带蓝条眩光。',
    useCase: '科幻、夜景与时尚画面',
    prompt:
      'with Atlas Orion anamorphic lens, oval bokeh, blue streak flares, crisp cinematic widescreen look',
  },
  {
    id: 'vintage_leica_r',
    label: 'Leica R Vintage',
    tag: 'Leica R',
    zhName: '徕卡 R 老镜',
    description: '老镜头低反差，柔和边缘与温润色调。',
    useCase: '复古、文艺与怀旧题材',
    prompt:
      'with vintage Leica R lens, low contrast, soft edges, warm nostalgic color, subtle lens character',
  },
  {
    id: 'macro_100mm',
    label: '100mm Macro',
    tag: '100mm Macro',
    zhName: '100mm 微距镜头',
    description: '近摄微距，细节锐利、景深浅。',
    useCase: '产品特写、美食与自然细节',
    prompt:
      'with 100mm macro lens, extreme close focus detail, shallow depth of field, fine texture reproduction',
  },
] as const

export const FOCAL_LENGTHS = [14, 18, 24, 35, 40, 50, 65, 85, 100, 135, 200] as const
export const APERTURES = [1.2, 1.4, 1.8, 2, 2.8, 4, 5.6, 8, 11, 16] as const

export type CameraProfile = (typeof CAMERA_PROFILES)[number]
export type LensProfile = (typeof LENS_PROFILES)[number]
export type CameraId = CameraProfile['id']
export type LensId = LensProfile['id']
export type FocalLength = (typeof FOCAL_LENGTHS)[number]
export type Aperture = (typeof APERTURES)[number]

export type FocalText = {
  zhName: string
  classification: string
  perspective: string
  useCase: string
}
export type ApertureText = {
  zhName: string
  depthOfField: string
  description: string
}

export const FOCAL_TEXT: Record<FocalLength, FocalText> = {
  14: {
    zhName: '超广角',
    classification: 'ultra-wide-angle',
    perspective: 'expansive field of view with dramatic perspective',
    useCase: '宏大空间、建筑与夸张纵深',
  },
  18: {
    zhName: '超广角',
    classification: 'ultra-wide-angle',
    perspective: 'wide sweeping view with strong foreground emphasis',
    useCase: '风光、室内与动感画面',
  },
  24: {
    zhName: '广角',
    classification: 'wide-angle',
    perspective: 'broad environmental context with natural depth',
    useCase: '环境人像、旅行与街景',
  },
  35: {
    zhName: '广角',
    classification: 'wide-angle',
    perspective: 'observational framing balancing subject and surroundings',
    useCase: '纪实、人像与日常叙事',
  },
  40: {
    zhName: '标准',
    classification: 'standard',
    perspective: 'natural perspective close to human perception',
    useCase: '人文、静物与通用场景',
  },
  50: {
    zhName: '标准',
    classification: 'standard',
    perspective: 'balanced natural perspective and comfortable subject distance',
    useCase: '半身人像、静物与日常',
  },
  65: {
    zhName: '中焦',
    classification: 'short-telephoto',
    perspective: 'gentle subject compression with flattering proportions',
    useCase: '人像特写、产品与细节',
  },
  85: {
    zhName: '中焦',
    classification: 'short-telephoto',
    perspective: 'flattering portrait compression with smooth background separation',
    useCase: '人像特写与情绪画面',
  },
  100: {
    zhName: '中长焦',
    classification: 'telephoto',
    perspective: 'compressed background and focused subject isolation',
    useCase: '特写、舞台与产品细节',
  },
  135: {
    zhName: '长焦',
    classification: 'telephoto',
    perspective: 'strong compression and clear distant subject isolation',
    useCase: '远摄人像、舞台与运动',
  },
  200: {
    zhName: '超长焦',
    classification: 'super-telephoto',
    perspective: 'extreme compression isolating distant details',
    useCase: '远景、运动与野生动物',
  },
}

export const APERTURE_TEXT: Record<Aperture, ApertureText> = {
  1.2: {
    zhName: '超大光圈',
    depthOfField: 'extremely shallow depth of field',
    description: '极浅景深，柔焦虚化与梦幻光斑',
  },
  1.4: {
    zhName: '超大光圈',
    depthOfField: 'extremely shallow depth of field',
    description: '极浅景深，强主体分离',
  },
  1.8: {
    zhName: '超大光圈',
    depthOfField: 'very shallow depth of field',
    description: '很浅景深，柔和背景虚化',
  },
  2: { zhName: '大光圈', depthOfField: 'shallow depth of field', description: '浅景深，突出主体' },
  2.8: { zhName: '大光圈', depthOfField: 'shallow depth of field', description: '较浅景深，兼顾环境氛围' },
  4: { zhName: '中光圈', depthOfField: 'balanced depth of field', description: '均衡景深，主体与背景兼顾' },
  5.6: { zhName: '中光圈', depthOfField: 'balanced depth of field', description: '均衡景深，细节更清晰' },
  8: { zhName: '小光圈', depthOfField: 'deep depth of field', description: '深景深，前后景均清晰' },
  11: { zhName: '小光圈', depthOfField: 'deep depth of field', description: '更深景深，适合环境全貌' },
  16: { zhName: '小光圈', depthOfField: 'very deep depth of field', description: '极深景深，注重整体清晰' },
}
