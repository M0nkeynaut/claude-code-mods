import type { Register } from 'claude-code'

const KOM_DK_HOSTS = ['172.16.21.23', 'kom-dk-git']
const GIT_PUSH_RE = /\bgit\s+push\b/
const GIT_REMOTE_ADD_RE = /\bgit\s+remote\s+add\b/

type Stored = { bereich: string }

function isKomDk(text: string): boolean {
  return KOM_DK_HOSTS.some(h => text.includes(h))
}

function storeKey(root: string): string {
  return `git-guard:${root}`
}

function pushRemote(cmd: string): string {
  const after = cmd.match(/\bgit\s+push\s+(.*)/)?.[1]?.trim() ?? ''
  for (const t of after.split(/\s+/)) {
    if (!t.startsWith('-')) return t || 'origin'
  }
  return 'origin'
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'git-bereich',
      description: 'Git-Bereich (badb/DCU) für KOM_DK Git setzen oder anzeigen',
      argumentHint: '[badb|DCU]',
    })

    try {
      const { exitCode, stdout } = await $.process.run(
        ['git', 'rev-parse', '--show-toplevel'],
      )
      if (exitCode === 0) {
        const v = (await $.store.get(storeKey(stdout.trim()))) as Stored | undefined
        if (v) $.ui.status(`KOM_DK: ${v.bereich}`)
      }
    } catch {}

    return next(e)
  })

  on('command.run', { command: 'git-bereich' }, async ($, e) => {
    const { exitCode, stdout } = await $.process.run(
      ['git', 'rev-parse', '--show-toplevel'],
    )
    if (exitCode !== 0) {
      return { text: 'Kein Git-Repository im aktuellen Verzeichnis.' }
    }

    const root = stdout.trim()
    const arg = e.args.trim().toLowerCase()

    if (!arg) {
      const v = (await $.store.get(storeKey(root))) as Stored | undefined
      return v
        ? { text: `Bereich für dieses Projekt: ${v.bereich}` }
        : { text: 'Kein Bereich gesetzt.\nVerwendung: /git-bereich badb  oder  /git-bereich DCU' }
    }

    const bereich = arg === 'dcu' ? 'DCU' : arg === 'badb' ? 'badb' : null
    if (!bereich) {
      return { text: `"${e.args.trim()}" ist ungültig. Erlaubt: badb oder DCU` }
    }

    await $.store.set(storeKey(root), { bereich })
    $.ui.status(`KOM_DK: ${bereich}`)
    return { text: `Bereich auf "${bereich}" gesetzt. Push zu KOM_DK Git ist freigegeben.` }
  })

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const cmd = e.command ?? ''
    if (!GIT_PUSH_RE.test(cmd)) return next(e)

    let targetsKomDk = isKomDk(cmd)

    if (!targetsKomDk) {
      try {
        const { exitCode, stdout } = await $.process.run(
          ['git', 'remote', 'get-url', pushRemote(cmd)],
        )
        targetsKomDk = exitCode === 0 && isKomDk(stdout)
      } catch {
        return next(e)
      }
    }

    if (!targetsKomDk) return next(e)

    const { exitCode, stdout } = await $.process.run(
      ['git', 'rev-parse', '--show-toplevel'],
    )
    if (exitCode !== 0) return next(e)

    const v = (await $.store.get(storeKey(stdout.trim()))) as Stored | undefined
    if (v) return next(e)

    return {
      deny: 'Git-Guard: Push zu KOM_DK Git blockiert – Bereich noch nicht bestätigt.\n'
        + 'Bitte den Benutzer fragen: Soll das Projekt nach "badb" (persönlich) oder "DCU" (Team)?\n'
        + 'Dann /git-bereich badb  oder  /git-bereich DCU ausführen.',
    }
  }).catch(($, e, next) =>
    next.called
      ? next(e)
      : { deny: 'Git-Guard: Prüfung fehlgeschlagen, Push vorsorglich blockiert.' },
  )

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const cmd = e.command ?? ''
    if (!GIT_REMOTE_ADD_RE.test(cmd) || !isKomDk(cmd)) return next(e)

    const ran = await next(e)
    if (!ran.isError) {
      $.ui.toast('KOM_DK Remote erkannt – /git-bereich setzen vor dem Push')
    }
    return ran
  })
}
