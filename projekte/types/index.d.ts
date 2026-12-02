export type Project = {
  name: string
  path: string
  lastCommit: string
  lastCommitDate: string
  remoteUrl: string
  bereich: string
}

export type PanelState = {
  showCompleted: boolean
}

declare module 'claude-code' {
  interface PluginState {
    projekte: {
      projects: Project[]
      panel: PanelState
      scanning: boolean
    }
  }
}
