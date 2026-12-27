export function icPromptFixture(label: string, base: Record<string, unknown>) {
  return {
    ...base,
    id: `ic-prompts-${label}`,
    image: 'synthetic',
    video: '',
    text: '',
    workflow: '',
    workflowAgent: '',
    skills: [],
    skillsVersion: 0n,
    updatedByUserId: `user-${label}`,
  }
}
