export interface Item {
  id: number
  text: string
  /** When to remind, in ms since the epoch. Null for a plain task. */
  at: number | null
}

export interface AppState {
  connected: boolean
  listening: boolean
  speech: string
  heard: string
  items: Item[]
}

export interface Channels {
  // WebView -> background
  "listen": Record<string, never>
  "complete": {id: number}
  "add": {text: string}
  // background -> WebView
  "state": AppState
}

declare global {
  // eslint-disable-next-line no-var
  var mentra: import("@mentra/miniapp/ui").MentraTyped<Channels>
}
