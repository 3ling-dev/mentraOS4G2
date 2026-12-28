import * as chrono from "chrono-node/en"
import {timesToDigits} from "./spokenNumbers"

export type Command =
  | {type: "add"; text: string}
  | {type: "remind"; text: string; at: number | null}
  | {type: "list"}
  | {type: "done"; query: string}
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

const tidy = (text: string) => {
  const words = text.replace(/\s+/g, " ").replace(/^[\s,.]+|[\s,.!?]+$/g, "").replace(/ (at|on|in|by)$/i, "")
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function parseCommand(speech: string, now: Date): Command {
  const text = speech.trim().replace(/[.!?]+$/, "")
  if (/^(cancel|never ?mind|stop)$/i.test(text)) return {type: "cancel"}
  if (/^(show|list|read|what are|what's on|whats on)\b.*\b(tasks?|to ?dos?|to-dos?|reminders?|list)$/i.test(text)) return {type: "list"}

  const done = /^(?:(?:mark|check off|complete|finish|delete|remove) (.+?)(?: (?:as )?(?:done|complete|finished))?|done with (.+)|(.+) is done)$/i.exec(text)
  if (done) return {type: "done", query: tidy(done[1] ?? done[2] ?? done[3] ?? "")}

  const remind = /^(?:please )?(?:remind me|set a reminder|reminder)\b(.*)$/i.exec(text)
  if (remind) {
    const time = findTime(remind[1]!, now)
    const about = tidy((time?.rest ?? remind[1]!).replace(/^[\s,]*(?:to|about|for|that)\b/i, ""))
    return {type: "remind", text: about || "Reminder", at: time?.at ?? null}
  }

  const add = /^(?:add|new task|task|note|remember)(?: a task)?(?: to)? (.+?)(?: to (?:my|the) (?:tasks?|list|to ?dos?|to-dos?|task list))?$/i.exec(text)
  return {type: "add", text: tidy(add?.[1] ?? text)}
}
