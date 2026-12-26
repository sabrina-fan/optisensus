import { sentences } from '../balanced-segments.ts'

const tones = [
  {
    match: /点击头像|点头像|直播间|来学习|进来学习|手把手|想干|感兴趣|欢迎/u,
    words: ['一步一步', '手把手', '学习', '讲清楚'],
    title: '诚恳温和地邀请',
    note: '声调略明亮，用目光回应对方；“赶紧”“点击”等原词也不能喊成催促或命令，不规定每次邀请都笑',
  },
  {
    match:
      /不需要|不用你|不用自己|不担心|不用担心|放心|没有学历|没有门槛|也能干|新手|小白|没粉丝|没什么粉丝/u,
    words: ['不需要', '不用', '放心', '也能', '新手'],
    title: '体谅并缓解顾虑',
    note: '语气放软，有耐心地解释，眉眼放松，用目光和语气传达关心，不靠持续笑容',
  },
  {
    match: /不要|别再|误区|浪费|注意|风险|不能|不是/u,
    words: ['浪费时间', '没有结果', '误区', '注意'],
    title: '带亲和力地提醒，重点词短暂认真',
    note: '面部保持放松，只在问题或误区的重点词上短暂加重，随即回到自然交流；不整句压低语气、不皱眉、不板脸训斥、不用命令口吻，不强行笑着提醒',
  },
  {
    match: /可爱|喜欢|开心|毛孩子|休闲|享受|轻松/u,
    words: ['可爱', '毛孩子', '喜欢', '享受'],
    title: '轻松分享喜欢的事',
    note: '眼神温暖，像聊到自己喜欢的事，表情自然放松，不持续提起嘴角',
  },
  {
    match: /[?？吗]|为什么|有没有/u,
    words: ['为什么', '能吃苦', '有没有'],
    title: '好奇、亲切地抛出问题',
    note: '眉眼舒展有回应，尾音按问句自然上扬，像亲切聊天，不严肃逼问，不为问句刻意笑',
  },
  {
    match: /只要|只需|就可以|分钟|出单|到手|省|扶持|帮助|品质|质量|优势|关键|核心|重点|重要|结果|效率/u,
    words: ['20分钟', '分钟', '品质', '质量', '出单', '扶持', '关键', '重要', '帮助'],
    title: '带着分享感说清好处',
    note: '重点词亮一点、语气有小幅上扬，表情随语义自然回应，不夸张兴奋、不每个好处都露齿笑',
  },
  {
    match: /(?:)/u,
    words: [],
    title: '自然、松弛地解释具体信息',
    note: '像平常分享经验，音高与长短句有起伏，重点名词轻加重，嘴角允许自然放平，句尾放松，不平调背稿、不用笑容贯穿整句',
  },
] as const
const [invite, , , warm, , benefit, explain] = tones
function tone(text: string) {
  if (invite.match.test(text)) return invite
  if (text.includes('不要看') && /但是|只要|就可以/u.test(text)) return benefit
  return tones.find((t) => t.match.test(text)) ?? explain
}
function annotate(text: string, index: number, smile: boolean) {
  const { title, note, words } = tone(text)
  const focus = words.find((word) => text.includes(word))
  const word = ['但是', '不过', '其实', '所以'].find((cue) => text.indexOf(cue) > 0)
  const tail = word ? tone(text.slice(text.indexOf(word))).title : title
  const turn =
    tail === title
      ? ''
      : '；在原句“' + word + '”的转折处，自然由' + title + '转为' + tail + '，转折只换表达、不增加停顿或台词'
  const expression = smile
    ? '；此处可顺着句意短暂露出一点微笑，随后收回到放松表情，不整句保持笑容、不新增笑声'
    : '；自然表情随句意变化，嘴角可放平，不安排刻意微笑'
  return (
    index +
    1 +
    '. 原句“' +
    text +
    '”：' +
    title +
    '，' +
    note +
    turn +
    expression +
    (focus ? '，只轻重读原词“' + focus + '”' : '') +
    '。'
  )
}
export function delivery(text: string) {
  const parts = sentences(text)
  const styles = parts.map(tone)
  const smile = [warm, invite, benefit].map((style) => styles.indexOf(style)).find((i) => i >= 0)
  const emphasis = parts.find((part) =>
    /关键|重要|记住|注意|核心|其实|放心|真正|所以|一定|重点|品质|质量/u.test(part),
  )
  const anchor = emphasis
    ? '可稍加重的原句片段：“' +
      Array.from(emphasis.replaceAll(/\s+/gu, '')).slice(0, 45).join('') +
      '”。此处仅指语气，不增删或重复台词。'
    : '无明显重点时保持自然交流。'
  return (
    '【逐句情绪与重音】以下只给原台词标注表达方式，不是追加台词，不重复朗读标注。默认放松、亲和地正常交流，嘴角可以自然放平，不全程微笑或傻笑。按内容先理解再说：提醒只在重点词短暂认真，解释自然有耐心，好处有分享感，邀请温暖亲切；一句内重点轻重变化自然发生，不每句都提高音量。情绪在相邻句间平滑过渡，不能整段用严肃命令腔，也不能从头到尾同一个笑容或同一个音高。说到具体名词和重点时眼神与轻微表情同步，只有标为可短暂微笑的合适语义处才可偶尔微扬嘴角，其后自然收回，不把逐句语气提示都演成笑容；这是可选反应，不是每段必须完成的动作。不强加笑声，不哈哈大笑，不用激动打断发音。' +
    parts.map((part, i) => annotate(part, i, i === smile)).join('') +
    '语速仍按本段可用时长完整说完，不为情绪长停、拖字、加词或漏词。【自然口播】人物面部放松，眼神回应镜头，语气随台词有轻微起伏。' +
    anchor +
    '人声清晰，保持同一音色，轻重变化不影响完整台词和嘴型同步。'
  )
}
