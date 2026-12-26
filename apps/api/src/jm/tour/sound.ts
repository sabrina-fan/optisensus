const OUTDOOR_AREAS: Record<string, readonly string[]> = {
  villa: ['garden', 'terrace'],
  yacht: ['marina', 'deck', 'upper', 'bow'],
  cruise: ['promenade', 'sunset', 'marina'],
  factory: ['entrance', 'loading'],
  coast: ['car_exit', 'boardwalk', 'beach', 'cafe', 'marina', 'garden', 'view'],
  city: ['park', 'riverside', 'street', 'market', 'parking'],
}

function isOutdoor(theme: string, area: string): boolean {
  if (area === 'car_inside') return false
  if (['pool_inside', 'pool_seated', 'pool_edge'].includes(area)) return true
  return OUTDOOR_AREAS[theme]?.includes(area) ?? false
}

function indoorRule(): string {
  return '室内或封闭空间安静时可以没有明显背景声；以下声源仅实际存在且轻微可闻时保留，不强加底噪。'
}

function outdoorRule(): string {
  return '室外保留与地点相符、清楚可辨的自然背景声，讲话时也能正常听见，不让画面像完全消音；不需要调大播放音量才能听见。'
}

function yachtSound(theme: string, area: string): string {
  if (theme !== 'yacht' && theme !== 'cruise') return ''
  if (['deck', 'upper', 'bow', 'promenade', 'sunset', 'marina'].includes(area)) {
    return '开放甲板或码头，远近尺度真实的轻缓海浪、船边细水声与自然可闻的空气流动，风不过麦，不加发动机轰鸣、汽笛或夸张拍浪'
  }
  return '游艇或邮轮舱内柔和室内底声，外侧海水声经过实际舱壁或窗门隔挡后低而闷，不在密闭舱内播放近距离海浪或大风'
}

function waterSound(theme: string, area: string): string {
  const pool =
    ['pool_inside', 'pool_seated', 'pool_edge'].includes(area) || (theme === 'villa' && area === 'garden')
  if (!pool) return ''
  return '泳池附近轻微水面细响；有实际水循环时才有正常可辨的循环水声；不加游泳扑水、人群嬉闹或人为喷泉'
}

function factorySound(area: string): string {
  return ['production', 'inspection', 'materials'].includes(area)
    ? '与当前实际产品工序相符的正常可辨的设备运转或工作环境声，只来自真实正在运行的设备，不加不相关重工业轰鸣、冲击报警或可辨认的其他人说话'
    : '当前厂房较安静的工作底声，纸箱、包装材料或脚步只在实际接触动作发生时轻微出现，远处生产设备声更低，不凭空播放搬运撞击'
}

function citySound(area: string): string {
  if (['street', 'market', 'riverside'].includes(area)) {
    return '实际道路方向远处柔和车流底声，随车辆距离自然缓慢变化，若有近旁行走则有正常轻缓脚步；不加近距离鸣笛、急刹、警笛或可辨认的路人台词'
  }
  if (area === 'park') return '公园轻微树叶空气声；只有附近确有道路时才有更远更低的车流声，不把公园变成闹市'
  return '城市室内柔和室内底声，门窗外实际车流隔挡后低而闷；杯碟或书页声只随实际接触动作轻微发生，不加店内音乐或其他人台词'
}

function coastSound(area: string): string {
  return area === 'cafe'
    ? '海景咖啡座的轻微杯具与空气底声，实际临海才有远处轻浪；杯具只在接触动作时细响，不加店内配乐'
    : '实际海边的轻柔海浪与自然可闻的空气声，按距海远近自然变化，步道脚步只随真实走路轻微发生，不加暴风扑麦、巨浪'
}

function landSound(theme: string, area: string): string {
  if (['golf', 'billiards'].includes(area)) {
    return '安静练习室保留真实室内底声和轻缓脚步，无击球声、音乐或可辨人声。'
  }
  if (['car_inside', 'car_exit', 'parking'].includes(area)) {
    return '车辆停稳熄火，只有实际地点远处环境底声；车窗关闭时外声低而闷，敞篷或开窗时正常音量即可辨认附近空气和远处环境，不加本车发动机、行驶、鸣笛或开关车门声，除非确实发生对应动作'
  }
  if (theme === 'factory') return factorySound(area)
  if (theme === 'city') return citySound(area)
  if (theme === 'coast') return coastSound(area)
  if (['garden', 'terrace'].includes(area)) {
    return '与当前地点相符的轻微空气和已有树叶声；实际湖边才有细水声，不加入不存在的海浪、车流'
  }
  if (['kitchen', 'dining', 'restaurant', 'cafe'].includes(area)) {
    return '真实室内柔和底声，杯碟、餐具或纸巾仅在实际碰触时有很轻细响，不加做饭声、沸水、喧闹谈话或餐厅配乐'
  }
  return '当前房间安静时可以无明显环境声，不强加房间底噪或空调声；仅实际接触物件时有轻微自然声音，不加空旷大厅长回响'
}

export function setting(theme: string, area: string): string {
  const rule = isOutdoor(theme, area) ? outdoorRule() : indoorRule()
  return rule + (yachtSound(theme, area) || waterSound(theme, area) || landSound(theme, area))
}

export function ambienceOf(theme: string, area: string): string {
  return setting(theme, area)
}
