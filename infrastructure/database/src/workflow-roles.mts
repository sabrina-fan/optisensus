export const WORKFLOW_OWNED_TABLES = [
  {
    owner: 'platform/workflows',
    schema: 'business',
    table: 'workflows',
    model: 'Workflow',
    delegate: 'workflow',
    role: 'workflows_app',
  },
  {
    owner: 'platform/workflows',
    schema: 'business',
    table: 'workflow_versions',
    model: 'WorkflowVersion',
    delegate: 'workflowVersion',
    role: 'workflows_app',
  },
  {
    owner: 'platform/workflows',
    schema: 'business',
    table: 'workflow_runs',
    model: 'WorkflowRun',
    delegate: 'workflowRun',
    role: 'workflows_app',
  },
  {
    owner: 'platform/workflows',
    schema: 'business',
    table: 'workflow_step_runs',
    model: 'WorkflowStepRun',
    delegate: 'workflowStepRun',
    role: 'workflows_app',
  },
] as const
