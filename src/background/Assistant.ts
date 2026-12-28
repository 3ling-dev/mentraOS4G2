import type {MiniappSession} from "@mentra/miniapp/background"
import type {AppState, Item} from "../shared/channels"
import {findTime, parseCommand} from "./command"

const LANGUAGE = "en-US"
const STORAGE_KEY = "items"
const CHECK_MS = 5_000
const LISTEN_MS = 20_000
/**
 * How long a pause ends the command. The phone's recognizer already ends a line after 0.8 s of silence, which
 * cuts sentences at every breath, so lines are joined until the person is quiet for this long.
 */
const PAUSE_MS = 2_000
const MESSAGE_MS = 6_000

const SPEECH_TEXT = {
  downloading: "Downloading speech model",
  loading: "Loading speech model",
  ready: "Ready, on this iPhone",
  unavailable: "On-device speech unavailable",
}

const time = (at: number, now: Date) => {
  const date = new Date(at)
  const clock = `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`
  return date.toDateString() === now.toDateString() ? clock : `${date.getDate()}.${date.getMonth() + 1}. ${clock}`
}

/** The recognizer may close each line with a full stop, which isn't the end of the sentence. */
const joinLines = (before: string, line: string) =>
  before ? `${before.replace(/[.,!?]+$/, "")} ${line.trim()}` : line.trim()

/**
 * Tasks and reminders by voice. Everything stays on the phone: speech is only transcribed there
 * ("localOnly"), commands are matched by rules, and items live in the miniapp's storage.
 */
export class Assistant {
  private items: Item[] = []
  private connected = false
  private speech = "Off"
  private heard = ""
  private stopListening: (() => void) | null = null
  /** A reminder still missing its time: the next thing said is the time. */
  private untimed: string | null = null
  /** The due reminder on the glasses, until a tap dismisses it. */
  private due: Item | null = null
  private ready: Promise<void> = Promise.resolve()

  constructor(
    private readonly session: MiniappSession,
    private readonly now: () => Date = () => new Date(),
    private readonly pauseMs = PAUSE_MS,
  ) {}

  start(): void {
    const {session} = this
    this.ready = session.storage.get(STORAGE_KEY).then((stored) => {
      this.items = stored ? (JSON.parse(stored) as Item[]) : []
      this.publish()
    })
    session.glasses.onConnection(({connected}) => {
      this.connected = connected
      if (!connected) this.due = null
      this.publish()
      this.checkDue()
    })
    session.input.onTouch("single_tap", () => this.tap())
    session.ui.onOpen(() => this.publish())
    session.ui.on("listen", () => this.tap())
    session.ui.on("complete", ({id}) => void this.ready.then(() => this.remove(id)))
    session.ui.on("add", ({text}) => void this.ready.then(() => this.handle(text)))
    setInterval(() => this.checkDue(), CHECK_MS)
  }

  /** Shows the next reminder whose time has come, including ones missed while disconnected. */
  checkDue(): void {
    if (!this.connected || this.due || this.stopListening) return
    const now = this.now().getTime()
    const next = this.items
      .filter((item) => item.at !== null && item.at <= now)
      .sort((a, b) => a.at! - b.at!)[0]
    if (!next) return
    this.due = next
    void this.show(`Reminder ${time(next.at!, this.now())}\n${next.text}\n\nTap to finish`, 0).then((displayed) => {
      // Something else owned the display: try again at the next check.
      if (!displayed && this.due === next) this.due = null
    })
  }

  private tap(): void {
    if (this.due) {
      const {id} = this.due
      this.due = null
      this.remove(id)
      void this.show("Done")
    } else if (this.stopListening && this.heard) {
      this.finishCommand()
    } else if (this.stopListening) {
      this.endListening()
      this.untimed = null
      void this.show("Cancelled")
    } else {
      this.listen("Listening …")
    }
  }

  private listen(prompt: string): void {
    this.endListening()
    this.heard = ""
    void this.show(prompt, 0)
    const {transcription} = this.session
    let lines = ""
    let timeout = setTimeout(() => {
      this.endListening()
      this.untimed = null
      void this.show("Nothing heard")
    }, LISTEN_MS)
    const stopSpeech = transcription.forLanguage(LANGUAGE, ({text, isFinal}) => {
      if (!text.trim()) return
      this.heard = joinLines(lines, text)
      if (isFinal) lines = this.heard
      clearTimeout(timeout)
      timeout = setTimeout(() => this.finishCommand(), this.pauseMs)
      void this.show(this.heard, 0)
      this.publish()
    }, {processing: "localOnly"})
    const stopStatus = transcription.onModelStatus(({state, progress, reason}) => {
      const detail = state === "downloading" ? `${progress ?? 0}%` : state === "unavailable" ? reason : ""
      this.speech = detail ? `${SPEECH_TEXT[state]}: ${detail}` : SPEECH_TEXT[state]
      if (state !== "ready") void this.show(this.speech, 0)
      else if (!this.heard) void this.show(prompt, 0)
      this.publish()
    })
    this.stopListening = () => {
      clearTimeout(timeout)
      stopSpeech()
      stopStatus()
    }
    this.publish()
  }

  private finishCommand(): void {
    const {heard} = this
    this.endListening()
    void this.ready.then(() => this.handle(heard))
  }

  private endListening(): void {
    this.stopListening?.()
    this.stopListening = null
    this.publish()
  }

  private handle(speech: string): void {
    const now = this.now()
    const command = parseCommand(speech, now)
    const {untimed} = this
    this.untimed = null
    if (command.type === "cancel") return void this.show("Cancelled")
    if (untimed) {
      const found = findTime(speech, now)
      if (!found) {
        this.add(untimed, null)
        return void this.show(`No time understood.\nSaved as task: ${untimed}`)
      }
      this.add(untimed, found.at)
      return void this.show(`${time(found.at, now)}\n${untimed}`)
    }
    switch (command.type) {
      case "add":
        if (!command.text) return
        this.add(command.text, null)
        return void this.show(`Task saved\n${command.text}`)
      case "remind":
        if (command.at === null) {
          this.untimed = command.text
          return this.listen(`${command.text}\nWhen?`)
        }
        this.add(command.text, command.at)
        return void this.show(`${time(command.at, now)}\n${command.text}`)
      case "list":
        return void this.show(this.list(now), 15_000)
      case "done": {
        const query = command.query.toLowerCase()
        const matches = this.items.filter((item) => item.text.toLowerCase().includes(query))
        // Several matches: finishing a guess could lose the wrong one.
        if (matches.length !== 1) return void this.show(matches.length ? "Several match. Say more of it." : `Not found: ${command.query}`)
        this.remove(matches[0]!.id)
        return void this.show(`Done\n${matches[0]!.text}`)
      }
    }
  }

  private list(now: Date): string {
    if (!this.items.length) return "Nothing to do"
    const shown = this.items.slice(0, 6).map(({text, at}) => `• ${at === null ? "" : `${time(at, now)} `}${text}`)
    const more = this.items.length - shown.length
    return [...shown, ...(more ? [`+ ${more} more`] : [])].join("\n")
  }

  private add(text: string, at: number | null): void {
    const id = Math.max(0, ...this.items.map((item) => item.id)) + 1
    this.items = [...this.items, {id, text, at}].sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity) || a.id - b.id)
    this.save()
  }

  private remove(id: number): void {
    if (this.due?.id === id) {
      this.due = null
      void this.show("Done")
    }
    this.items = this.items.filter((item) => item.id !== id)
    this.save()
  }

  private save(): void {
    void this.session.storage.set(STORAGE_KEY, JSON.stringify(this.items))
    this.publish()
  }

  /** Resolves to whether the glasses took the text. `durationMs` 0 keeps it on screen. */
  private async show(text: string, durationMs = MESSAGE_MS): Promise<boolean> {
    const display = this.session.capabilities?.display
    const box = {x: 0, y: 0, w: display?.width ?? 576, h: display?.height ?? 288}
    const {status} = await this.session.display.render(
      [{type: "text", id: "main", box, text}],
      durationMs ? {durationMs} : undefined,
    )
    return status === "displayed"
  }

  private publish(): void {
    const state: AppState = {
      connected: this.connected,
      listening: this.stopListening !== null,
      speech: this.speech,
      heard: this.heard,
      items: this.items,
    }
    this.session.ui.send("state", state)
  }
}
