import type { OwnedTable } from './role-types.mts'

export const AGENT_EVALUATION_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/observability',
    schema: 'business',
    table: 'agent_evaluation_batches',
    model: 'AgentEvaluationBatch',
    delegate: 'agentEvaluationBatch',
    role: 'observability_app',
  },
  {
    owner: 'platform/observability',
    schema: 'business',
    table: 'agent_evaluation_cases',
    model: 'AgentEvaluationCase',
    delegate: 'agentEvaluationCase',
    role: 'observability_app',
  },
  {
    owner: 'platform/observability',
    schema: 'business',
    table: 'agent_evaluation_records',
    model: 'AgentEvaluationRecord',
    delegate: 'agentEvaluationRecord',
    role: 'observability_app',
  },
]
