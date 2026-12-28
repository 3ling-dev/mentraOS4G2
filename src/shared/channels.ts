export type Repeat = "day" | "weekday" | "week"

export interface Item {
  id: number
  text: string
  /** When to remind, in ms since the epoch. Null for a plain task. */
  at: number | null
  repeat?: Repeat
  /** Reminds at this time instead, once. `at` stays, so a repeating reminder keeps its rhythm. */
  snoozedTo?: number
}

export interface Answer {
  id: number
  question: string
  /** The Wikipedia article. Null while the question waits for a connection. */
  title: string | null
  text: string
}

export interface AppState {
  connected: boolean
  listening: boolean
  speech: string
  heard: string
  items: Item[]
  answers: Answer[]
  canUndo: boolean
}

export interface Channels {
  // WebView -> background
  "listen": Record<string, never>
  "complete": {id: number}
  "add": {text: string}
  "undo": Record<string, never>
  "forget": {id: number}
  // background -> WebView
  "state": AppState
}

declare global {
  // eslint-disable-next-line no-var
  var mentra: import("@mentra/miniapp/ui").MentraTyped<Channels>
}
