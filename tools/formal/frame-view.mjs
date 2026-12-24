const labels = {
  outbox: '待投递',
  queued: '等待执行',
  unknown: '待核对',
  active: '已受理',
  cancelling: '取消中',
  succeeded: '成功并扣费',
  failed: '失败并释放',
  cancelled: '取消并释放',
}
const actions = {
  Deliver: '投递',
  Claim: '领取',
  Crash: '恢复',
  Send: '提交后回执不明',
  Lookup: '查到原单',
  Absent: '确认未收到',
  Cancel: '申请取消',
  Settle: '按最终结果结算',
  Reject: '未收到',
  Finish: '完成',
  Confirm: '确认取消',
  Revoke: '撤权',
  Authorize: '预检授权',
  LateAccept: '原单迟到并占用同一键',
  Sign: '签发',
  Replay: '重复投递',
}
export const title = 'MP-003 单笔任务与额度结算'
export const state = (v) => labels[v.phase]
export const step = (a) => actions[a] ?? a
