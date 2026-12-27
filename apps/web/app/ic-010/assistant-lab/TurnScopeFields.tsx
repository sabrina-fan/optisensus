import type { useTurnScope } from './use-turn-scope.ts'
import styles from './AssistantLab.module.css'

export function TurnScopeFields({
  scope,
  running,
}: {
  scope: ReturnType<typeof useTurnScope>
  running: boolean
}) {
  if (!scope.visible) return null
  const { removal } = scope
  return (
    <div className={styles.turnScope}>
      <div className={styles.row}>
        <label className={styles.field}>
          本轮操作
          <select
            className={styles.select}
            data-testid="turn-scope"
            value={scope.value.mode}
            disabled={running}
            onChange={(e) => scope.choose(e.target.value)}
          >
            {scope.options.map((option) => (
              <option key={option.mode} value={option.mode}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {removal ? (
          <label className={styles.field}>
            删除目标
            <select
              className={styles.select}
              data-testid="turn-target"
              disabled={running}
              value={removal.target?.id ?? ''}
              onChange={(e) => scope.target(e.target.value)}
            >
              <option value="">请选择目标</option>
              {removal.targets.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label} · {item.id}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <span className={styles.muted}>
          {scope.hint} {scope.value.mode === 'read' ? '' : '变更须本人确认。'}
        </span>
      </div>
      {removal?.target ? (
        <p role="status" data-testid="turn-impact" className={styles.impact}>
          {removal.impact}
        </p>
      ) : null}
    </div>
  )
}
