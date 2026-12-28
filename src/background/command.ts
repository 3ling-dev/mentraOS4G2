import * as chrono from "chrono-node/en"
import type {Repeat} from "../shared/channels"
import {nextOccurrence} from "./repeat"
import {timesToDigits} from "./spokenNumbers"

export type ListFilter = "all" | "reminders" | "today"

export type Command =
  | {type: "add"; text: string}
  | {type: "remind"; text: string; at: number | null; repeat?: Repeat}
  | {type: "list"; filter: ListFilter}
  | {type: "done"; query: string}
  | {type: "delete"; query: string}
  | {type: "move"; query: string; at: number | null}
  | {type: "research"; question: string}
  | {type: "undo"}
  | {type: "help"}
  | {type: "cancel"}

/** A time in the speech, and the words around it. */
export function findTime(speech: string, now: Date): {at: number; rest: string} | null {
  const text = timesToDigits(speech)
  const [found] = chrono.parse(text, now, {forwardDate: true})
  if (!found) return null
  let at = found.start.date()
  const sameDay = at.toDateString() === now.toDateString()
  const dayNamed = found.start.isCertain("day") || found.start.isCertain("weekday")
  const hour = found.start.get("hour") ?? 0
  // "At five" said at 3 pm means 5 pm today, not 5 am.
  if (!found.start.isCertain("meridiem") && !dayNamed && hour >= 1 && hour < 12) {
    const today = new Date(now)
    today.setHours(hour + 12, found.start.get("minute") ?? 0, 0, 0)
    const morning = new Date(now)
    morning.setHours(hour, found.start.get("minute") ?? 0, 0, 0)
    at = morning > now ? morning : today > now ? today : at
  } else if (dayNamed && !found.start.isCertain("hour") && !/\b(in|minutes?|hours?)\b/i.test(found.text) && !sameDay) {
    at.setHours(9, 0, 0, 0)
  }
  if (at <= now) return null
  const rest = `${text.slice(0, found.index)} ${text.slice(found.index + found.text.length)}`
  return {at: at.getTime(), rest}
}

const DAY = "(?:mon|tues|wednes|thurs|fri|satur|sun)day"

/** "every Monday at nine": how often, and the first time. Without a clock time it is 9:00, evenings 18:00. */
function findRepeat(speech: string, now: Date): {at: number; repeat: Repeat; rest: string} | null {
  const match = new RegExp(`\\b(?:daily|every (day|morning|evening|weekday|week|${DAY})s?)\\b`, "i").exec(speech)
  if (!match) return null
  const unit = (match[1] ?? "day").toLowerCase()
  const isDay = new RegExp(`^${DAY}$`).test(unit)
  const repeat: Repeat = unit === "weekday" ? "weekday" : unit === "week" || isDay ? "week" : "day"
  const rest = speech.replace(match[0], isDay ? `on ${unit}` : "")
  const time = findTime(rest, now)
  const first = new Date(now)
  first.setHours(unit === "evening" ? 18 : 9, 0, 0, 0)
  return {at: nextOccurrence(time?.at ?? first.getTime(), repeat, now), repeat, rest: time?.rest ?? rest}
}

const tidy = (text: string) => {
  const words = text.replace(/\s+/g, " ").replace(/^[\s,.]+|[\s,.!?]+$/g, "").replace(/ (at|on|in|by|to|until)$/i, "")
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function parseCommand(speech: string, now: Date): Command {
  const text = speech.trim().replace(/[.!?]+$/, "")
  if (/^(cancel|never ?mind|stop)$/i.test(text)) return {type: "cancel"}
  if (/^undo\b/i.test(text)) return {type: "undo"}
  if (/^(help|what can (you do|i say))$/i.test(text)) return {type: "help"}
  if (/^(show|list|read|what are|what's|whats|what is|what do i have)\b.*\b(tasks?|to ?dos?|to-dos?|reminders?|my list|today)$/i.test(text)) {
    return {type: "list", filter: /\btoday$/i.test(text) ? "today" : /\breminders?$/i.test(text) ? "reminders" : "all"}
  }

  const remove = /^(?:delete|remove) (.+)$/i.exec(text)
  if (remove) return {type: "delete", query: tidy(remove[1]!)}
  const done = /^(?:(?:mark|check off|complete|finish) (.+?)(?: (?:as )?(?:done|complete|finished))?|done with (.+)|(.+) is done)$/i.exec(text)
  if (done) return {type: "done", query: tidy(done[1] ?? done[2] ?? done[3] ?? "")}

  const move = /^(?:move|reschedule|postpone|change) (.+)$/i.exec(text)
  if (move) {
    // "to six" and "until six" name the time like "at six" does.
    const time = findTime(move[1]!.replace(/^(.*) (?:to|until) (.+?)$/i, "$1 at $2"), now)
    if (time) return {type: "move", query: tidy(time.rest), at: time.at}
  }

  const remind = /^(?:please )?(?:remind me|set a reminder|reminder)\b(.*)$/i.exec(text)
  if (remind) {
    const repeat = findRepeat(remind[1]!, now)
    const time = repeat ?? findTime(remind[1]!, now)
    const about = tidy((time?.rest ?? remind[1]!).replace(/^[\s,]*(?:to|about|for|that)\b/i, ""))
    return {type: "remind", text: about || "Reminder", at: time?.at ?? null, ...(repeat && {repeat: repeat.repeat})}
  }

  if (/^(?:please )?(?:(?:what|who|where|when|why|how|which)(?:'s)?|look up|search|research|tell me about|wikipedia) ./i.test(text)) {
    return {type: "research", question: tidy(text)}
  }

  const add = /^(?:add|new task|task|note|remember)(?: a task)?(?: to)? (.+?)(?: to (?:my|the) (?:tasks?|list|to ?dos?|to-dos?|task list))?$/i.exec(text)
  return {type: "add", text: tidy(add?.[1] ?? text)}
}
