const UNITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"]
const TENS = ["twenty", "thirty", "forty", "fifty"]
const unit = UNITS.slice(1).join("|")
const digit = UNITS.slice(1, 10).join("|")
const NUMBER = `(?:(?:${TENS.join("|")})(?:[ -](?:${digit}))?|${unit})`

function value(words: string): number {
  return words.toLowerCase().split(/[ -]/).reduce((sum, word) => {
    const tens = TENS.indexOf(word)
    return sum + (tens >= 0 ? (tens + 2) * 10 : UNITS.indexOf(word))
  }, 0)
}

/** Speech models write times as words ("at five thirty p m"); the date parser needs digits. */
export function timesToDigits(text: string): string {
  return text
    .replace(/\b([ap])\.? ?m\b\.?/gi, "$1m")
    .replace(/\bhalf past\b/gi, "thirty past")
    .replace(/\b(?:a )?quarter (past|to)\b/gi, "fifteen $1")
    .replace(new RegExp(`\\b(${NUMBER}) (past|to) (${NUMBER})\\b`, "gi"), (_, minutes, direction, hour) => {
      const total = value(hour) * 60 + (direction.toLowerCase() === "past" ? value(minutes) : -value(minutes))
      return `${Math.floor(total / 60) || 12}:${String(total % 60).padStart(2, "0")}`
    })
    .replace(new RegExp(`\\bin (${NUMBER}) (minutes?|hours?|days?|weeks?)\\b`, "gi"), (_, n, u) => `in ${value(n)} ${u}`)
    .replace(
      new RegExp(`\\b(at|by|around) (${unit})(?: (?:oh[ -](${digit})|((?:${TENS.join("|")})(?:[ -](?:${digit}))?|ten|eleven|twelve|fifteen)))?\\b`, "gi"),
      (_, at, hour, oh, minutes) => {
        const m = oh ? value(oh) : minutes ? value(minutes) : 0
        return `${at} ${value(hour)}${m ? `:${String(m).padStart(2, "0")}` : ""}`
      },
    )
    .replace(new RegExp(`\\b(${unit})(?: (${TENS.join("|")}|ten|fifteen))? ?(am|pm|o'?clock)\\b`, "gi"), (_, hour, minutes, suffix) =>
      `${value(hour)}${minutes ? `:${value(minutes)}` : ""}${/^o/i.test(suffix) ? ":00" : suffix}`)
}
