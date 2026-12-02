export type AgentRun = {
  id: string
  agentId: string
  description: string
  type: string
  model: string
  effort?: string
  status: 'running' | 'done' | 'failed'
  startedAt: number
  endedAt?: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  costUsd: number
  steps: number
}

export type ToolRun = {
  id: string
  tool: string
  startedAt: number
  durationMs?: number
  isError?: boolean
}

export type SessionStats = {
  startedAt: number
  turns: number
  toolCalls: number
  totalCostUsd: number
  totalInputTokens: number
  totalOutputTokens: number
}

export type PanelState = {
  isDoneCollapsed: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'mission-control': {
      session: SessionStats
      agents: AgentRun[]
      tools: ToolRun[]
      panel: PanelState
      now: number
    }
  }
}
