'use client'

import styles from './Library.module.css'
import { useMemo } from 'react'
import type { PersonalAssetEntryView, PersonalAssetsFilter } from '../../../lib/personal-assets-model.ts'

type FilterOption = { value: string; label: string }

const KIND_OPTIONS: readonly FilterOption[] = [
  { value: 'text', label: '文字' },
  { value: 'model', label: '三维模型' },
  { value: 'image', label: '图片' },
  { value: 'video', label: '视频' },
  { value: 'audio', label: '音频' },
]

function uniqueSorted(values: readonly (string | null)[]): string[] {
  return [...new Set(values.filter((value): value is string => value !== null && value.length > 0))].sort(
    (left, right) => left.localeCompare(right, 'zh-CN'),
  )
}

function SelectFilter({
  label,
  testId,
  value,
  allLabel,
  options,
  onChange,
}: {
  label: string
  testId: string
  value: string
  allLabel: string
  options: readonly FilterOption[]
  onChange: (value: string) => void
}) {
  return (
    <label className={`os-field ${styles.filterField}`}>
      <span>{label}</span>
      <select
        className="os-input"
        data-testid={testId}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function option(value: string) {
  return { value, label: value }
}
type FilterProps = {
  entries: readonly PersonalAssetEntryView[]
  filter: PersonalAssetsFilter
  onChange: (next: PersonalAssetsFilter) => void
}

export function PersonalAssetsFilters({ entries, filter, onChange }: FilterProps) {
  const categories = useMemo(
    () => uniqueSorted(entries.map((entry) => entry.category)).map(option),
    [entries],
  )
  const tags = useMemo(() => uniqueSorted(entries.flatMap((entry) => entry.tags)).map(option), [entries])
  return (
    <div className={styles.createRow}>
      <SelectFilter
        label="类型"
        testId="personal-kind-filter"
        value={filter.kind}
        allLabel="全部类型"
        options={KIND_OPTIONS}
        onChange={(value) => onChange({ ...filter, kind: value as PersonalAssetsFilter['kind'] })}
      />
      <SelectFilter
        label="分类"
        testId="personal-category-filter"
        value={filter.category}
        allLabel="全部分类"
        options={categories}
        onChange={(value) => onChange({ ...filter, category: value })}
      />
      <SelectFilter
        label="标签"
        testId="personal-tag-filter"
        value={filter.tag}
        allLabel="全部标签"
        options={tags}
        onChange={(value) => onChange({ ...filter, tag: value })}
      />
    </div>
  )
}
