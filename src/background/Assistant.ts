import type {MiniappSession} from "@mentra/miniapp/background"
import type {Answer, AppState, Item, Repeat} from "../shared/channels"
import {findTime, parseCommand, type ListFilter} from "./command"
import {nextOccurrence} from "./repeat"
import {lookUp, type Article} from "./research"

const LANGUAGE = "en-US"
const ITEMS_KEY = "items"
const ANSWERS_KEY = "answers"
const CHECK_MS = 5_000
/** How often questions asked offline are tried again. */
const RETRY_MS = 60_000
const SNOOZE_MS = 10 * 60_000
const MAX_ANSWERS = 30
const PAGE_LINES = 6
const PAGE_CHARS = 220
const VIEW_MS = 20_000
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

const REPEAT_TEXT = {day: "daily", weekday: "weekdays", week: "weekly"}

const dueAt = ({at, snoozedTo}: Pick<Item, "at" | "snoozedTo">) => snoozedTo ?? at

const when = (item: Pick<Item, "at" | "snoozedTo" | "repeat">, now: Date) =>
  `${time(dueAt(item)!, now)}${item.repeat ? ` ${REPEAT_TEXT[item.repeat]}` : ""}`

const HELP = [
  "Remind me to call mom at 5\nRemind me every day at 9 to stretch\nBuy milk\nBuy milk is done",
  "Move call mom to 6\nDelete buy milk\nUndo\nShow my tasks\nWho was Ada Lovelace?",
]

/** Splits text into pages at word boundaries. */
function toPages(text: string): string[] {
  const pages: string[] = []
  let page = ""
  for (const word of text.split(" ")) {
    if (page && page.length + word.length >= PAGE_CHARS) {
      pages.push(page)
      page = ""
    }
    page += page ? ` ${word}` : word
  }
  return [...pages, page]
}

/** The recognizer may close each line with a full stop, which isn't the end of the sentence. */
const joinLines = (before: string, line: string) =>
  before ? `${before.replace(/[.,!?]+$/, "")} ${line.trim()}` : line.trim()

/**
 * Tasks and reminders by voice. Speech is only transcribed on the phone ("localOnly"), commands
 * are matched by rules, and items live in the miniapp's storage. Only a question goes online, to Wikipedia; one
 * asked offline waits for a connection.
 */
export class Assistant {
  private items: Item[] = []
  private answers: Answer[] = []
  /** The items before the last change. */
  private undoItems: Item[] | null = null
  /** What swipes page through, while it is on the glasses. */
  private view: {pages: string[]; page: number; until: number} | null = null
  private retrying = false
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
    private readonly research: (question: string) => Promise<Article | null> = lookUp,
  ) {}

  start(): void {
    const {session} = this
    this.ready = session.storage.getAll().then((stored) => {
      this.items = JSON.parse(stored[ITEMS_KEY] ?? "[]") as Item[]
      this.answers = JSON.parse(stored[ANSWERS_KEY] ?? "[]") as Answer[]
      this.publish()
      this.checkDue()
    })
    session.glasses.onConnection(({connected}) => {
      this.connected = connected
      if (!connected) this.due = null
      this.publish()
      this.checkDue()
    })
    session.input.onTouch(({kind}) => {
      if (kind === "single_tap") this.tap()
      else if (kind === "swipe_down") this.swipe(1)
      else if (kind === "swipe_up") this.swipe(-1)
    })
    session.ui.onOpen(() => this.publish())
    session.ui.on("listen", () => this.tap())
    session.ui.on("complete", ({id}) => void this.ready.then(() => this.finish(id)))
    session.ui.on("undo", () => void this.ready.then(() => this.undo()))
    session.ui.on("forget", ({id}) => void this.ready.then(() => this.saveAnswers(this.answers.filter((answer) => answer.id !== id))))
    session.ui.on("add", ({text}) => void this.ready.then(() => this.handle(text)))
    setInterval(() => this.checkDue(), CHECK_MS)
    setInterval(() => void this.retryQuestions(), RETRY_MS)
  }

  /** Shows the next reminder whose time has come, including ones missed while disconnected. */
  checkDue(): void {
    if (!this.connected || this.due || this.stopListening) return
    const now = this.now().getTime()
    const next = this.items
      .filter((item) => (dueAt(item) ?? Infinity) <= now)
      .sort((a, b) => dueAt(a)! - dueAt(b)!)[0]
    if (!next) return
    this.due = next
    void this.show(`Reminder ${time(next.at!, this.now())}\n${next.text}\n\nTap: done   Swipe: +10 min`, 0).then((displayed) => {
      // Something else owned the display: try again at the next check.
      if (!displayed && this.due === next) this.due = null
    })
  }

  private tap(): void {
    if (this.due) {
      const {id} = this.due
      this.due = null
      this.finish(id)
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

  private swipe(step: 1 | -1): void {
    if (this.stopListening) return
    if (this.due) {
      const {id} = this.due
      const snoozedTo = this.now().getTime() + SNOOZE_MS
      this.due = null
      this.change(this.items.map((item) => (item.id === id ? {...item, snoozedTo} : item)))
      return void this.show(`Again at ${time(snoozedTo, this.now())}`)
    }
    if (!this.view || this.view.until <= Date.now()) return void this.ready.then(() => this.showList("all"))
    const page = this.view.page + step
    if (page >= 0 && page < this.view.pages.length) this.showPages(this.view.pages, page)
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
        this.add(command.text, command.at, command.repeat)
        return void this.show(`${when(command, now)}\n${command.text}`)
      case "list":
        return this.showList(command.filter)
      case "help":
        return this.showPages(HELP)
      case "undo":
        return void this.show(this.undo() ? "Undone" : "Nothing to undo")
      case "research":
        return void this.ask(command.question)
      case "done":
        return this.withMatch(command.query, (item) => {
          this.finish(item.id)
          void this.show(`Done\n${item.text}`)
        })
      case "delete":
        return this.withMatch(command.query, (item) => {
          this.change(this.items.filter(({id}) => id !== item.id))
          void this.show(`Deleted\n${item.text}`)
        })
      case "move":
        return this.withMatch(command.query, (item) => {
          this.change(this.items.map((other) => (other.id === item.id ? {...other, at: command.at, snoozedTo: undefined} : other)))
          void this.show(`${time(command.at!, now)}\n${item.text}`)
        })
    }
  }

  /** Runs `action` on the one item that has every word of the query. Never guesses between several. */
  private withMatch(query: string, action: (item: Item) => void): void {
    const words = query.toLowerCase().split(" ").filter((word) => !["the", "my", "a"].includes(word))
    const exact = this.items.filter((item) => item.text.toLowerCase() === query.toLowerCase())
    const partial = this.items.filter((item) => words.length > 0 && words.every((word) => item.text.toLowerCase().includes(word)))
    const matches = exact.length ? exact : partial
    if (matches.length === 1) action(matches[0]!)
    else void this.show(matches.length ? "Several match. Say more of it." : `Not found: ${query}`)
  }

  private async ask(question: string): Promise<void> {
    void this.show(`Looking up …\n${question}`, 0)
    const id = Math.max(0, ...this.answers.map((answer) => answer.id)) + 1
    let article: Article | null
    try {
      article = await this.research(question)
    } catch {
      this.saveAnswers([{id, question, title: null, text: ""}, ...this.answers])
      return void this.showIdle(`Can't reach Wikipedia.\nI'll look it up later:\n${question}`)
    }
    if (!article) return void this.showIdle(`Nothing found:\n${question}`)
    this.saveAnswers([{id, question, ...article}, ...this.answers])
    if (this.idle) this.showPages(toPages(`${article.title}: ${article.text}`))
  }

  /** Answers questions asked offline. They appear on the phone, and the glasses say so. */
  async retryQuestions(): Promise<void> {
    if (this.retrying) return
    this.retrying = true
    try {
      for (const {id, question} of this.answers.filter((answer) => answer.title === null)) {
        const article = await this.research(question)
        // The question may have been deleted while it was being looked up.
        this.saveAnswers(this.answers.map((answer) =>
          answer.id === id ? {...answer, title: article?.title ?? "", text: article?.text ?? "Nothing found"} : answer))
        if (article && this.connected && this.idle && !this.view) this.showPages(toPages(`${article.title}: ${article.text}`))
      }
    } catch {
      // Still offline: the next try is a minute away.
    } finally {
      this.retrying = false
    }
  }

  private showList(filter: ListFilter): void {
    const now = this.now()
    const today = now.toDateString()
    const items = this.items.filter((item) => {
      const at = dueAt(item)
      return filter === "all" || (at !== null && (filter === "reminders" || new Date(at).toDateString() === today))
    })
    if (!items.length) return void this.show("Nothing to do")
    const lines = items.map((item) => `• ${item.at === null ? "" : `${when(item, now)} `}${item.text}`)
    const pages: string[] = []
    for (let i = 0; i < lines.length; i += PAGE_LINES) pages.push(lines.slice(i, i + PAGE_LINES).join("\n"))
    this.showPages(pages)
  }

  private showPages(pages: string[], page = 0): void {
    const position = pages.length > 1 ? `\n${page + 1}/${pages.length}  Swipe for more` : ""
    void this.show(`${pages[page]}${position}`, VIEW_MS)
    this.view = {pages, page, until: Date.now() + VIEW_MS}
  }

  private add(text: string, at: number | null, repeat?: Repeat): void {
    const id = Math.max(0, ...this.items.map((item) => item.id)) + 1
    this.change([...this.items, {id, text, at, ...(repeat && {repeat})}])
  }

  /** A repeating reminder moves to its next time; anything else is gone. */
  private finish(id: number): void {
    if (this.due?.id === id) {
      this.due = null
      void this.show("Done")
    }
    this.change(this.items.flatMap((item) => {
      if (item.id !== id) return [item]
      return item.repeat && item.at !== null ? [{...item, at: nextOccurrence(item.at, item.repeat, this.now()), snoozedTo: undefined}] : []
    }))
  }

  private undo(): boolean {
    if (!this.undoItems) return false
    this.due = null
    this.change(this.undoItems)
    this.undoItems = null
    this.publish()
    return true
  }

  private change(items: Item[]): void {
    this.undoItems = this.items
    this.items = [...items].sort((a, b) => (dueAt(a) ?? Infinity) - (dueAt(b) ?? Infinity) || a.id - b.id)
    void this.session.storage.set(ITEMS_KEY, JSON.stringify(this.items))
    this.publish()
  }

  private saveAnswers(answers: Answer[]): void {
    this.answers = answers.slice(0, MAX_ANSWERS)
    void this.session.storage.set(ANSWERS_KEY, JSON.stringify(this.answers))
    this.publish()
  }

  /** Whether a late answer may use the display: not over a reminder or while listening. */
  private get idle(): boolean {
    return !this.due && !this.stopListening
  }

  private showIdle(text: string): void {
    if (this.idle) void this.show(text)
  }

  /** Resolves to whether the glasses took the text. `durationMs` 0 keeps it on screen. */
  private async show(text: string, durationMs = MESSAGE_MS): Promise<boolean> {
    this.view = null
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
      answers: this.answers,
      canUndo: this.undoItems !== null,
    }
    this.session.ui.send("state", state)
  }
}
