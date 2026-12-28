import type {Repeat} from "../shared/channels"

const isWeekend = (date: Date) => date.getDay() === 0 || date.getDay() === 6

/** The first time after `now`, stepping by calendar days so the clock time survives a daylight-saving change. */
export function nextOccurrence(at: number, repeat: Repeat, now: Date): number {
  const next = new Date(at)
  while (next <= now || (repeat === "weekday" && isWeekend(next))) {
    next.setDate(next.getDate() + (repeat === "week" ? 7 : 1))
  }
  return next.getTime()
}
