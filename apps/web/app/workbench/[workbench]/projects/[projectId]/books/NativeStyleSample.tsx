import type { CreationCatalog } from '../../../../../../lib/book-studio-creation-client.ts'
import creationStyles from './creation.module.css'

// 本仓 buildBookHtml 用同一份合成书稿渲染的第 96 帧，六列。配色或版式变化后不再套用旧样张。
const samples: Record<string, readonly [number, string, number]> = {
  'STY-01': [0, '手写批注', 0],
  'STY-02': [1, '终端指令', 1],
  'STY-03': [2, '瑞士网格', 2],
  'STY-04': [0, '档案索引', 3],
  'STY-05': [1, '电影胶片', 4],
  'STY-06': [2, '路线导览', 5],
  'STY-07': [0, '缤纷便签', 6],
  'STY-08': [1, '快讯播报', 7],
  'STY-09': [2, '双栏对照', 8],
  'STY-10': [0, '漫画分镜', 9],
  'STY-11': [1, '摄影取景器', 10],
  'STY-12': [2, '问答气泡', 11],
  'STY-13': [0, '动感大字', 12],
  'STY-14': [1, '霓虹灯牌', 13],
  'STY-15': [2, '蓝图制图', 14],
  'STY-16': [0, '手写批注', 15],
  'STY-17': [1, '黑板粉笔', 16],
  'STY-18': [2, '路线导览', 17],
  'STY-19': [0, '杂志封面', 18],
  'STY-20': [1, '成本小票', 19],
  'STY-21': [2, '拼贴剪报', 20],
  'STY-22': [0, '极简留白', 21],
  'STY-23': [1, '快讯播报', 22],
  'STY-24': [2, '蓝图制图', 23],
  'STY-25': [0, '缤纷便签', 24],
  'STY-26': [1, '档案索引', 25],
  'STY-27': [2, '问答气泡', 26],
  'STY-28': [0, '瑞士网格', 27],
  'STY-29': [1, '电影胶片', 28],
  'STY-30': [2, '摄影取景器', 29],
  'BOOK-LEDGER': [0, '成本小票', 30],
  'BOOK-PRISM': [2, '摄影取景器', 31],
  'BOOK-PAPER': [2, '手写批注', 32],
  'BOOK-STRIDE': [0, '问答气泡', 33],
}

const positions = Array.from({ length: Object.keys(samples).length }, (_, index) => ({
  backgroundPosition: (index % 6) * 20 + '% ' + Math.floor(index / 6) * 20 + '%',
}))

export function NativeStyleSample({ style }: { style: CreationCatalog['styles'][number] }) {
  const sample = samples[style.id]
  if (!sample || sample[0] !== style.layout || sample[1] !== style.layoutName) return null
  const index = sample[2]
  return (
    <span
      role="img"
      aria-label={style.name + ' 版式样张'}
      className={creationStyles.nativeSample}
      style={positions[index]}
    />
  )
}
