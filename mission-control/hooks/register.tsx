import { atom, read, update } from 'claude-code'
import type { Register, ModelUsage } from 'claude-code'
import type { AgentRun, ToolRun, SessionStats, PanelState } from '../types'

// ── Atoms ──────────────────────────────────────────────────────────────

const session = atom(
  { plugin: 'mission-control', key: 'session' } as const,
  { startedAt: 0, turns: 0, toolCalls: 0, totalCostUsd: 0, totalInputTokens: 0, totalOutputTokens: 0 } satisfies SessionStats,
)
const agents = atom({ plugin: 'mission-control', key: 'agents' } as const, [] as AgentRun[])
const tools = atom({ plugin: 'mission-control', key: 'tools' } as const, [] as ToolRun[])
const panel = atom(
  { plugin: 'mission-control', key: 'panel' } as const,
  { isDoneCollapsed: false } satisfies PanelState,
)
const now = atom({ plugin: 'mission-control', key: 'now' } as const, 0)

// ── Pricing (USD per 1M tokens) ────────────────────────────────────────

type Price = { input: number; output: number; cacheRead: number; cacheWrite: number }

const PRICES: [RegExp, Price][] = [
  [/haiku/i,   { input: 0.80,  output: 4.00,  cacheRead: 0.08,  cacheWrite: 1.00  }],
  [/sonnet/i,  { input: 3.00,  output: 15.00, cacheRead: 0.30,  cacheWrite: 3.75  }],
  [/opus/i,    { input: 15.00, output: 75.00, cacheRead: 1.50,  cacheWrite: 18.75 }],
  [/fable/i,   { input: 15.00, output: 75.00, cacheRead: 1.50,  cacheWrite: 18.75 }],
]

const DEFAULT_PRICE: Price = { input: 15.00, output: 75.00, cacheRead: 1.50, cacheWrite: 18.75 }

function priceFor(model: string): Price {
  for (const [re, p] of PRICES) {
    if (re.test(model)) return p
  }
  return DEFAULT_PRICE
}

function estimateCost(usage: ModelUsage, model: string): number {
  const p = priceFor(model)
  return (
    usage.input_tokens * p.input +
    usage.output_tokens * p.output +
    usage.cache_read_input_tokens * p.cacheRead +
    usage.cache_creation_input_tokens * p.cacheWrite
  ) / 1_000_000
}

// ── Helpers ─────────────────────────────────────────────────────────────

const PANE = 'mission-control'

function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  const rs = s % 60
  if (m < 60) return `${m}m ${String(rs).padStart(2, '0')}s`
  const h = Math.floor(m / 60)
  const rm = m % 60
  return `${h}h ${String(rm).padStart(2, '0')}m`
}

function formatCost(usd: number): string {
  if (usd < 0.01) return '<$0.01'
  if (usd < 1) return `$${usd.toFixed(2)}`
  return `$${usd.toFixed(2)}`
}

function formatTokens(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`
  return `${(n / 1_000_000).toFixed(2)}M`
}

function shortModel(model: string): string {
  if (/haiku/i.test(model)) return 'haiku'
  if (/sonnet/i.test(model)) return 'sonnet'
  if (/opus/i.test(model)) return 'opus'
  if (/fable/i.test(model)) return 'fable'
  return model.slice(0, 16)
}

function shortType(type: string): string {
  return type.replace(/^general-purpose$/, 'general')
}

// ── Register ────────────────────────────────────────────────────────────

export const register: Register = on => {
  // ── Session start ───────────────────────────────────────────────────

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'mission-control',
      description: 'Toggle Mission Control pane',
    })

    const t = await $.clock.now()
    await update($, session, s => ({ ...s, startedAt: s.startedAt || t }))
    await update($, now, () => t)

    $.clock.every(1000, async () => {
      const t = await $.clock.now()
      await update($, now, () => t)
    })

    return next(e)
  })

  // ── Command ─────────────────────────────────────────────────────────

  on('command.run', { command: 'mission-control' }, async ($) => {
    await $.ui.open({ id: PANE, title: 'MISSION CONTROL' })
    return { text: 'Mission Control toggled.' }
  })

  // ── Track turns ─────────────────────────────────────────────────────

  on('prompt.submit', async ($, e, next) => {
    await update($, session, s => ({ ...s, turns: s.turns + 1 }))
    return next(e)
  })

  // ── Track tool calls ────────────────────────────────────────────────

  on('tool.call', async ($, e, next) => {
    const t = await $.clock.now()
    const run: ToolRun = { id: e.tool_use_id, tool: String(e.tool), startedAt: t }

    await update($, session, s => ({ ...s, toolCalls: s.toolCalls + 1 }))
    await update($, tools, list => [run, ...list].slice(0, 50))

    const ran = await next(e)

    const end = await $.clock.now()
    await update($, tools, list =>
      list.map(r =>
        r.id === run.id
          ? { ...r, durationMs: end - r.startedAt, isError: ran.isError === true }
          : r,
      ),
    )

    return ran
  })

  // ── Track agent spawns ──────────────────────────────────────────────

  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)

    if (result.deny !== undefined || !result.agentId) return result

    const agentId = result.agentId
    const t = await $.clock.now()
    const run: AgentRun = {
      id: agentId,
      agentId,
      description: e.description.slice(0, 120),
      type: e.subagentType,
      model: e.model ?? e.parentModel ?? 'unknown',
      status: 'running',
      startedAt: t,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd: 0,
      steps: 0,
    }

    await update($, agents, list => [run, ...list].slice(0, 100))

    void $.ui.open({ id: PANE, title: 'MISSION CONTROL' })

    return result
  })

  // ── Track turn steps (tokens/cost per request) ──────────────────────

  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)

    if (result.usage) {
      const model = result.usage.model
      const cost = estimateCost(result.usage, model)

      if (e.agentId) {
        await update($, agents, list =>
          list.map(a =>
            a.agentId === e.agentId
              ? {
                  ...a,
                  model,
                  inputTokens: a.inputTokens + result.usage!.input_tokens,
                  outputTokens: a.outputTokens + result.usage!.output_tokens,
                  cacheReadTokens: a.cacheReadTokens + result.usage!.cache_read_input_tokens,
                  cacheWriteTokens: a.cacheWriteTokens + result.usage!.cache_creation_input_tokens,
                  costUsd: a.costUsd + cost,
                  steps: a.steps + 1,
                }
              : a,
          ),
        )
      }

      await update($, session, s => ({
        ...s,
        totalCostUsd: s.totalCostUsd + cost,
        totalInputTokens: s.totalInputTokens + result.usage!.input_tokens + result.usage!.cache_read_input_tokens,
        totalOutputTokens: s.totalOutputTokens + result.usage!.output_tokens,
      }))
    }

    return result
  })

  // ── Track turn complete (agent status) ──────────────────────────────

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) {
      const t = await $.clock.now()
      const status = e.reason === 'answer' ? 'done' as const : 'failed' as const
      await update($, agents, list =>
        list.map(a =>
          a.agentId === e.agentId ? { ...a, status, endedAt: t } : a,
        ),
      )
    }

    return next(e)
  })

  // ── Band (above prompt) ─────────────────────────────────────────────

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const { Box, Text, Button } = $.ui.resolve(e)
    const s = await read($, session)
    const t = await read($, now)
    const agentList = await read($, agents)
    const running = agentList.filter(a => a.status === 'running').length

    const elapsed = s.startedAt ? formatDuration(t - s.startedAt) : '0s'

    // Try to use real cost from session.usage, fall back to our estimate
    let costDisplay: string
    try {
      const usage = await $.session.usage()
      costDisplay = usage.cost ? `~${formatCost(usage.cost.usd)}` : `~${formatCost(s.totalCostUsd)}`
    } catch {
      costDisplay = `~${formatCost(s.totalCostUsd)}`
    }

    return (
      <Box>
        <Text bold color="cyan">{'◆ '}</Text>
        <Text dimColor>{elapsed}</Text>
        <Text dimColor>{' │ '}</Text>
        <Text>{s.turns}</Text>
        <Text dimColor>{' turns'}</Text>
        <Text dimColor>{' │ '}</Text>
        <Text>{s.toolCalls}</Text>
        <Text dimColor>{' tools'}</Text>
        <Text dimColor>{' │ '}</Text>
        <Text color={running > 0 ? 'magenta' : undefined}>{running}</Text>
        <Text dimColor color={running > 0 ? 'magenta' : undefined}>{'▸ agents'}</Text>
        <Text dimColor>{' │ '}</Text>
        <Text color="yellow">{costDisplay}</Text>
        <Text>{'  '}</Text>
        <Button
          key="toggle-pane"
          label="[MC]"
          plain
          onPress={() => $.ui.open({ id: PANE, title: 'MISSION CONTROL' })}
        />
      </Box>
    )
  })

  // ── Pane ────────────────────────────────────────────────────────────

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const s = await read($, session)
    const t = await read($, now)
    const agentList = await read($, agents)
    const toolList = await read($, tools)
    const p = await read($, panel)

    const elapsed = s.startedAt ? formatDuration(t - s.startedAt) : '0s'
    const cols = e.props.bodyColumns ?? e.viewport?.columns ?? 60

    // Try to use real cost
    let costDisplay: string
    try {
      const usage = await $.session.usage()
      costDisplay = usage.cost ? `~${formatCost(usage.cost.usd)}` : `~${formatCost(s.totalCostUsd)}`
    } catch {
      costDisplay = `~${formatCost(s.totalCostUsd)}`
    }

    const sep = '─'.repeat(Math.min(cols, 50))

    const runningAgents = agentList.filter(a => a.status === 'running')
    const doneAgents = agentList.filter(a => a.status !== 'running')
    const recentTools = toolList.slice(0, 15)

    return (
      <Box flexDirection="column">
        {/* Header */}
        <Box>
          <Text bold color="cyan">{'◆ SESSION'}</Text>
        </Box>
        <Box>
          <Text dimColor>{'  Duration  '}</Text>
          <Text>{elapsed}</Text>
        </Box>
        <Box>
          <Text dimColor>{'  Turns     '}</Text>
          <Text>{s.turns}</Text>
          <Text dimColor>{'  Tools  '}</Text>
          <Text>{s.toolCalls}</Text>
        </Box>
        <Box>
          <Text dimColor>{'  Tokens    '}</Text>
          <Text>{formatTokens(s.totalInputTokens)}</Text>
          <Text dimColor>{' in  '}</Text>
          <Text>{formatTokens(s.totalOutputTokens)}</Text>
          <Text dimColor>{' out'}</Text>
        </Box>
        <Box>
          <Text dimColor>{'  Cost      '}</Text>
          <Text color="yellow">{costDisplay}</Text>
          <Text dimColor>{' (estimate)'}</Text>
        </Box>

        <Text dimColor>{sep}</Text>

        {/* Running agents */}
        <Box>
          <Text bold color="magenta">{'▸ AGENTS'}</Text>
          <Text dimColor>{` (${runningAgents.length} running, ${doneAgents.length} done)`}</Text>
        </Box>

        {runningAgents.length === 0 && doneAgents.length === 0 && (
          <Text dimColor>{'  No agents spawned.'}</Text>
        )}

        {runningAgents.map(a => (
          <Box key={a.id} flexDirection="column">
            <Box>
              <Text color="magenta">{'  ▸ '}</Text>
              <Text bold>{a.description}</Text>
            </Box>
            <Box>
              <Text dimColor>{'    '}</Text>
              <Text color="cyan">{shortModel(a.model)}</Text>
              <Text dimColor>{' · '}</Text>
              <Text>{shortType(a.type)}</Text>
              <Text dimColor>{' · '}</Text>
              <Text>{formatDuration(t - a.startedAt)}</Text>
              <Text dimColor>{' · '}</Text>
              <Text>{formatTokens(a.outputTokens)}</Text>
              <Text dimColor>{' out'}</Text>
            </Box>
          </Box>
        ))}

        {doneAgents.length > 0 && (
          <Box>
            <Button
              key="toggle-done"
              plain
              label={p.isDoneCollapsed ? `  ▶ ${doneAgents.length} done` : `  ▼ ${doneAgents.length} done`}
              onPress={() => update($, panel, p => ({ ...p, isDoneCollapsed: !p.isDoneCollapsed }))}
            />
          </Box>
        )}

        {!p.isDoneCollapsed && doneAgents.slice(0, 20).map(a => (
          <Box key={a.id} flexDirection="column">
            <Box>
              <Text color={a.status === 'done' ? 'green' : 'red'}>
                {a.status === 'done' ? '  ✓ ' : '  ✗ '}
              </Text>
              <Text dimColor>{a.description}</Text>
            </Box>
            <Box>
              <Text dimColor>{'    '}</Text>
              <Text dimColor>{shortModel(a.model)}</Text>
              <Text dimColor>{' · '}</Text>
              <Text dimColor>{a.endedAt ? formatDuration(a.endedAt - a.startedAt) : '?'}</Text>
              <Text dimColor>{' · '}</Text>
              <Text dimColor>{formatCost(a.costUsd)}</Text>
            </Box>
          </Box>
        ))}

        <Text dimColor>{sep}</Text>

        {/* Recent tools */}
        <Box>
          <Text bold color="green">{'⚡ RECENT TOOLS'}</Text>
        </Box>

        {recentTools.length === 0 && (
          <Text dimColor>{'  No tool calls yet.'}</Text>
        )}

        {recentTools.map(r => (
          <Box key={r.id}>
            <Text dimColor>{'  '}</Text>
            <Text color={r.isError ? 'red' : undefined}>
              {r.tool.length > 28 ? r.tool.slice(0, 25) + '...' : r.tool}
            </Text>
            <Text dimColor>
              {r.durationMs !== undefined ? ` (${r.durationMs}ms)` : ' ...'}
            </Text>
          </Box>
        ))}
      </Box>
    )
  })
}
