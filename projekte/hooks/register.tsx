import { atom, read, update } from 'claude-code'
import type { Register, EngineInterface } from 'claude-code'
import type { Project, PanelState } from '../types'

// ── Atoms ──────────────────────────────────────────────────────────────

const projects = atom({ plugin: 'projekte', key: 'projects' } as const, [] as Project[])
const panel = atom(
  { plugin: 'projekte', key: 'panel' } as const,
  { showCompleted: false } satisfies PanelState,
)
const scanning = atom({ plugin: 'projekte', key: 'scanning' } as const, false)

// ── Constants ──────────────────────────────────────────────────────────

const PANE = 'projekte'
const PROJECTS_DIR = '~/Projekte'
const STORE_COMPLETED = 'projekte:completed'

// ── Helpers ────────────────────────────────────────────────────────────

function detectBereich(remoteUrl: string): string {
  if (!remoteUrl) return ''
  const match = remoteUrl.match(/:([^/]+)\//) ?? remoteUrl.match(/:\d+\/([^/]+)\//)
  if (!match?.[1]) return ''
  const area = match[1]
  if (area.toLowerCase() === 'dcu') return 'DCU'
  if (area.toLowerCase() === 'badb') return 'badb'
  return area
}

function formatDate(dateStr: string): string {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return dateStr.slice(0, 10)
  const day = String(d.getDate()).padStart(2, '0')
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const year = d.getFullYear()
  return `${day}.${month}.${year}`
}

async function scanProjects($: EngineInterface): Promise<Project[]> {
  const script = [
    'sh', '-c',
    `for d in ${PROJECTS_DIR}/*/; do ` +
    `  if [ -d "$d/.git" ]; then ` +
    `    name=$(basename "$d"); ` +
    `    commit=$(git -C "$d" log -1 --format="%s" 2>/dev/null); ` +
    `    cdate=$(git -C "$d" log -1 --format="%ci" 2>/dev/null); ` +
    `    remote=$(git -C "$d" remote get-url origin 2>/dev/null); ` +
    `    echo "$name|$d|$commit|$cdate|$remote"; ` +
    `  fi; ` +
    `done`,
  ]

  const { exitCode, stdout } = await $.process.run(script, { timeoutMs: 10_000 })
  if (exitCode !== 0 || !stdout.trim()) return []

  return stdout.trim().split('\n').filter(Boolean).map((line: string) => {
    const [name = '', path = '', lastCommit = '', lastCommitDate = '', remoteUrl = ''] = line.split('|')
    return {
      name,
      path: path.replace(/\/$/, ''),
      lastCommit,
      lastCommitDate,
      remoteUrl,
      bereich: detectBereich(remoteUrl),
    }
  }).sort((a: Project, b: Project) => {
    if (!a.lastCommitDate && !b.lastCommitDate) return 0
    if (!a.lastCommitDate) return 1
    if (!b.lastCommitDate) return -1
    return new Date(b.lastCommitDate).getTime() - new Date(a.lastCommitDate).getTime()
  })
}

// ── Register ────────────────────────────────────────────────────────────

export const register: Register = on => {

  // ── Session start ───────────────────────────────────────────────────

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'projekte',
      description: 'Projektverwaltung öffnen',
    })

    // Scan in background
    void (async () => {
      await update($, scanning, () => true)
      const list = await scanProjects($)
      const completed = ((await $.store.get(STORE_COMPLETED)) ?? []) as string[]
      const active = list.filter(p => !completed.includes(p.path))
      await update($, projects, () => active)
      await update($, scanning, () => false)
    })()

    return next(e)
  })

  // ── Command ─────────────────────────────────────────────────────────

  on('command.run', { command: 'projekte' }, async ($) => {
    await $.ui.open({ id: PANE, title: 'PROJEKTE' })
    return { text: 'Projektverwaltung geöffnet.' }
  })

  // ── Pane ────────────────────────────────────────────────────────────

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const list = await read($, projects)
    const isScanning = await read($, scanning)
    const p = await read($, panel)
    const completed = ((await $.store.get(STORE_COMPLETED)) ?? []) as string[]

    return (
      <Box flexDirection="column">
        {/* Header */}
        <Box>
          <Text bold color="cyan">{'◆ PROJEKTE'}</Text>
          <Text dimColor>{` (${list.length} aktiv)`}</Text>
          <Text>{'  '}</Text>
          <Button
            key="refresh"
            plain
            label="⟳ Scan"
            onPress={async () => {
              await update($, scanning, () => true)
              const fresh = await scanProjects($)
              const comp = ((await $.store.get(STORE_COMPLETED)) ?? []) as string[]
              await update($, projects, () => fresh.filter(pr => !comp.includes(pr.path)))
              await update($, scanning, () => false)
            }}
          />
        </Box>

        {isScanning && <Text dimColor>{'  Scanne ~/Projekte ...'}</Text>}

        {/* Active projects */}
        {list.map(proj => (
          <Box key={proj.path} flexDirection="column">
            <Box>
              <Text bold>{`  ${proj.name}`}</Text>
              {proj.bereich ? (
                <Text color="yellow">{` [${proj.bereich}]`}</Text>
              ) : null}
            </Box>
            <Box>
              <Text dimColor>{`    ${proj.lastCommit.slice(0, 60)}`}</Text>
            </Box>
            <Box>
              <Text dimColor>{`    ${formatDate(proj.lastCommitDate)}`}</Text>
              {proj.remoteUrl ? (
                <Text dimColor>{` · ${proj.remoteUrl.slice(0, 40)}`}</Text>
              ) : null}
            </Box>
            <Box>
              <Text>{'    '}</Text>
              <Button
                key={`done-${proj.name}`}
                plain
                label="✓ Abgeschlossen"
                onPress={async () => {
                  const comp = ((await $.store.get(STORE_COMPLETED)) ?? []) as string[]
                  if (!comp.includes(proj.path)) {
                    await $.store.set(STORE_COMPLETED, [...comp, proj.path])
                  }
                  await update($, projects, ps => ps.filter(x => x.path !== proj.path))
                }}
              />
              <Text>{'  '}</Text>
              <Button
                key={`remember-${proj.name}`}
                plain
                label="💾 Merken"
                onPress={() => {
                  const info = [
                    `Speichere folgendes Projekt in dein Gedächtnis (als project-Memory):`,
                    `Name: ${proj.name}`,
                    `Pfad: ${proj.path}`,
                    `Letzter Commit: ${proj.lastCommit}`,
                    `Datum: ${formatDate(proj.lastCommitDate)}`,
                    proj.remoteUrl ? `Remote: ${proj.remoteUrl}` : '',
                    proj.bereich ? `Bereich: ${proj.bereich}` : '',
                    `Status: aktiv`,
                  ].filter(Boolean).join('\n')
                  void $.prompt.submit({ text: info })
                }}
              />
              <Text>{'  '}</Text>
              <Button
                key={`open-${proj.name}`}
                plain
                label="→ Öffnen"
                onPress={() => {
                  void $.prompt.submit({ text: `Wechsle in das Projekt ${proj.path}` })
                }}
              />
            </Box>
            <Text>{''}</Text>
          </Box>
        ))}

        {list.length === 0 && !isScanning && (
          <Text dimColor>{'  Keine aktiven Projekte.'}</Text>
        )}

        {/* Completed toggle */}
        {completed.length > 0 && (
          <Box flexDirection="column">
            <Text dimColor>{'─'.repeat(Math.min(e.props.bodyColumns ?? 50, 50))}</Text>
            <Button
              key="toggle-completed"
              plain
              label={p.showCompleted
                ? `▼ ${completed.length} abgeschlossen`
                : `▶ ${completed.length} abgeschlossen`}
              onPress={() => update($, panel, s => ({ ...s, showCompleted: !s.showCompleted }))}
            />
            {p.showCompleted && completed.map(path => {
              const name = path.split('/').pop() ?? path
              return (
                <Box key={path}>
                  <Text dimColor>{`  ✓ ${name}`}</Text>
                  <Text>{'  '}</Text>
                  <Button
                    key={`restore-${name}`}
                    plain
                    label="↩ Wiederherstellen"
                    onPress={async () => {
                      const comp = ((await $.store.get(STORE_COMPLETED)) ?? []) as string[]
                      await $.store.set(STORE_COMPLETED, comp.filter(p => p !== path))
                      // Re-scan to get the project back
                      const fresh = await scanProjects($)
                      const newComp = ((await $.store.get(STORE_COMPLETED)) ?? []) as string[]
                      await update($, projects, () => fresh.filter(pr => !newComp.includes(pr.path)))
                    }}
                  />
                </Box>
              )
            })}
          </Box>
        )}
      </Box>
    )
  })
}
