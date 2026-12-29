'use client'

import { TechnicalDetails } from '@optisensus/ui'
import { formatByteSize } from '../../../../../../lib/animation-model.ts'
import type { AnimationRecipeView } from '../../../../../../lib/animation-types.ts'
import styles from './animation.module.css'
import snapshotStyles from './animation-snapshot.module.css'

function RecipeFacts({ recipe }: { recipe: AnimationRecipeView }) {
  const limits = recipe.limits
  return (
    <dl className={snapshotStyles.inlineMeta}>
      <div>
        <dt>引擎</dt>
        <dd>{recipe.engine}</dd>
      </div>
      <div>
        <dt>渲染模板</dt>
        <dd>
          {recipe.renderTemplate.id}@{recipe.renderTemplate.version}
        </dd>
      </div>
      <div>
        <dt>动效</dt>
        <dd>
          {recipe.effect.label}（{recipe.effect.id}）
        </dd>
      </div>
      <div>
        <dt>字体</dt>
        <dd>
          {recipe.font.family} · {recipe.font.license}
        </dd>
      </div>
      <div>
        <dt>音频</dt>
        <dd>{recipe.audio.mode}</dd>
      </div>
      <div>
        <dt>图片素材</dt>
        <dd>
          {recipe.input.contentTypes.join(' / ')} · ≤ {formatByteSize(limits.maxImageBytes)}
        </dd>
      </div>
      <div>
        <dt>时间线约束</dt>
        <dd>
          {limits.minDimension}–{limits.maxWidth}×{limits.maxHeight} · {limits.minFps}–{limits.maxFps}fps
          {' · '}
          {limits.minFrames}–{limits.maxFrames} 帧 · ≤ {limits.maxDurationSeconds}s
        </dd>
      </div>
    </dl>
  )
}

export function AnimationRecipePanel({ recipes }: { recipes: readonly AnimationRecipeView[] }) {
  return (
    <section className={styles.panel} data-testid="animation-recipe-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>动画配方</h2>
          <p className={styles.note}>只有配方、动效、字体和音频均获授权，才可创建快照并渲染。</p>
        </div>
        <span className={styles.badge}>{recipes.length} 个已授权</span>
      </div>
      <div className={snapshotStyles.recipeList} data-testid="animation-recipe-list">
        {recipes.map((recipe) => (
          <article
            key={`${recipe.id}@${recipe.version}`}
            className={snapshotStyles.recipeItem}
            data-testid="animation-recipe-item"
            data-recipe-id={recipe.id}
            data-recipe-version={recipe.version}
            data-engine={recipe.engine}
            data-effect={recipe.effect.id}
            data-template={`${recipe.renderTemplate.id}@${recipe.renderTemplate.version}`}
            data-audio={recipe.audio.mode}
          >
            <div className={snapshotStyles.itemHead}>
              <h3>
                {recipe.label} <span className={snapshotStyles.versionTag}>v{recipe.version}</span>
              </h3>
              <code className={snapshotStyles.codeTag}>
                {recipe.id}@{recipe.version}
              </code>
            </div>
            <p className={styles.note}>{recipe.description}</p>
            <TechnicalDetails summary="查看配方与时间线限制">
              <RecipeFacts recipe={recipe} />
            </TechnicalDetails>
          </article>
        ))}
      </div>
    </section>
  )
}
