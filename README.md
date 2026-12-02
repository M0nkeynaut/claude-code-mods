# Claude Code Mods

> **Dieses Projekt ist vibe-codet.** Der gesamte Code wurde von der KI Claudet (Anthropic) geschrieben.

## Mods

### Git-Guard

Blockiert `git push` zu einem konfigurierten Git-Server (z. B. Forgejo), bis der Benutzer den Zielbereich bestätigt hat. Verhindert versehentliche Pushes in den falschen Bereich.

- Fängt alle `git push`-Befehle ab und prüft das Remote
- Fordert eine Bestätigung des Zielbereichs an, bevor der Push durchgelassen wird
- Slash-Command: `/git-bereich` — Bereich setzen oder anzeigen
- Statuszeile zeigt den aktuell gewählten Bereich

### Mission Control

Cyberpunk-Session-Dashboard, das in Echtzeit die laufende Session überwacht. Null Konfiguration nötig.

- **Band** über dem Prompt: Laufzeit, Turns, Tool-Calls, aktive Agents, geschätzte Kosten
- **Pane** mit Details: Session-Statistiken, laufende/abgeschlossene Agents (Modell, Tokens, Dauer, Kosten), letzte Tool-Calls
- Öffnet sich automatisch, wenn ein Agent gespawnt wird
- Nutzt `$.session.usage()` für echte Kosten, fällt auf eigene Schätzung zurück
- Slash-Command: `/mission-control`

### Projekte

Projektverwaltung für alle Git-Projekte in `~/Projekte`.

- Scannt automatisch `~/Projekte` nach Git-Repositories
- Zeigt pro Projekt: Name, Bereich-Tag, letzter Commit, Datum, Remote
- **Abgeschlossen** — Projekt aus der aktiven Liste entfernen (wiederherstellbar)
- **Merken** — Projekt in Claudes Gedächtnis speichern
- **Öffnen** — In das Projektverzeichnis wechseln
- Slash-Command: `/projekte`

## Installation

Jede Mod einzeln installieren:

```bash
claude plugin install git-guard --marketplace M0nkeynaut/claude-code-mods
claude plugin install mission-control --marketplace M0nkeynaut/claude-code-mods
claude plugin install projekte --marketplace M0nkeynaut/claude-code-mods
```

## Anpassung

- **Git-Guard:** Die IP/Hostname des Git-Servers in `hooks/register.ts` anpassen (`KOM_DK_PATTERNS`)
- **Projekte:** Den Projektordner in `hooks/register.tsx` anpassen (`PROJECTS_DIR`)

## Mitwirkende

- [M0nkeynaut](https://github.com/M0nkeynaut): Idee, Anforderungen, Tests
- [Claudet](https://claude.ai) (Anthropic): Code und Dokumentation

## Lizenz

MIT

---

*Vibe-codet mit [Claudet](https://claude.ai) (Anthropic).*
