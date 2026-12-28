import {expect, test} from "bun:test"
import {fakeSession} from "@mentra/miniapp/testing"
import type {Answer, Channels, Item} from "../shared/channels"
import {Assistant} from "./Assistant"
import type {Article} from "./research"

async function setup(items: Item[] = [], research: (question: string) => Promise<Article | null> = async () => null) {
  const fake = fakeSession<Channels>({storage: {items: JSON.stringify(items)}})
  let now = new Date(2026, 11, 28, 15, 0)
  const assistant = new Assistant(fake.session as never, () => now, 80, research)
  assistant.start()
  fake.connect()
  await fake.settled()
  return {
    fake,
    assistant,
    shown: () => (fake.called(fake.session.display.render).at(-1)?.[0][0] as {text: string} | undefined)?.text,
    stored: () => JSON.parse(fake.storage.get("items")!) as Item[],
    answers: () => JSON.parse(fake.storage.get("answers") ?? "[]") as Answer[],
    swipe: (kind = "swipe_down") => fake.emit(fake.session.input.onTouch, {kind} as never),
    tap: () => fake.emit(fake.session.input.onTouch, {kind: "single_tap"} as never),
    say: async (text: string) => {
      await fake.say(text)
      await fake.settled()
      await new Promise((resolve) => setTimeout(resolve, 100))
    },
    setTime: (hour: number, minute = 0) => {
      now = new Date(2026, 11, 28, hour, minute)
      assistant.checkDue()
    },
  }
}

test("hears nothing until tapped, and only one sentence per tap", async () => {
  const {tap, say, stored} = await setup()
  await say("buy milk")
  expect(stored()).toEqual([])
  tap()
  await say("buy milk")
  await say("private talk")
  expect(stored().map((item) => item.text)).toEqual(["Buy milk"])
})

test("transcribes on the phone only", async () => {
  const {fake, tap} = await setup()
  const calls: unknown[][] = []
  const {transcription} = fake.session
  transcription.forLanguage = (language, _handler, options) => {
    calls.push([language, options])
    return () => {}
  }
  tap()
  expect(calls).toEqual([["en-US", {processing: "localOnly"}]])
})

test("reminds at the time, until a tap finishes it", async () => {
  const {tap, say, shown, setTime, stored} = await setup()
  tap()
  await say("remind me to call mom at five")
  expect(shown()).toBe("17:00\nCall mom")
  setTime(16, 59)
  expect(shown()).toBe("17:00\nCall mom")
  setTime(17)
  expect(shown()).toContain("Reminder 17:00\nCall mom")
  tap()
  expect(shown()).toBe("Done")
  expect(stored()).toEqual([])
})

test("joins lines the recognizer splits at short pauses", async () => {
  const {fake, tap, say, stored} = await setup()
  tap()
  fake.hear("Remind me.")
  fake.hear("to call", false)
  fake.hear("To call the dentist.")
  expect(stored()).toEqual([])
  await say("Tomorrow at nine.")
  expect(stored()).toEqual([{id: 1, text: "Call the dentist", at: new Date(2026, 11, 29, 9).getTime()}])
})

test("a tap ends the command without waiting for the pause", async () => {
  const {fake, tap, stored} = await setup()
  tap()
  fake.hear("buy milk and", true)
  fake.hear("some bread", false)
  tap()
  await Promise.resolve()
  await fake.settled()
  expect(stored().map((item) => item.text)).toEqual(["Buy milk and some bread"])
})

test("a tap before any speech cancels", async () => {
  const {tap, shown, stored} = await setup()
  tap()
  tap()
  expect(shown()).toBe("Cancelled")
  expect(stored()).toEqual([])
})

test("asks for a missing time", async () => {
  const {tap, say, shown, stored} = await setup()
  tap()
  await say("remind me to call mom")
  expect(shown()).toContain("When?")
  await say("in ten minutes")
  expect(stored()).toEqual([{id: 1, text: "Call mom", at: new Date(2026, 11, 28, 15, 10).getTime()}])
})

test("shows a reminder missed while disconnected", async () => {
  const {fake, shown, setTime} = await setup([{id: 1, text: "Call mom", at: new Date(2026, 11, 28, 16).getTime()}])
  fake.connect(false)
  setTime(16, 30)
  expect(shown()).toBeUndefined()
  fake.connect()
  expect(shown()).toContain("Call mom")
})

test("retries a reminder the display did not take", async () => {
  const {fake, assistant, setTime} = await setup([{id: 1, text: "Call mom", at: new Date(2026, 11, 28, 16).getTime()}])
  fake.answer(fake.session.display.render, async () => ({status: "blocked"}) as never)
  setTime(16)
  await fake.settled()
  await new Promise((resolve) => setTimeout(resolve, 0))
  const before = fake.called(fake.session.display.render).length
  assistant.checkDue()
  expect(fake.called(fake.session.display.render).length).toBe(before + 1)
})

test("finishes a task by name, but never guesses between two", async () => {
  const {tap, say, shown, stored} = await setup([{id: 1, text: "Buy milk", at: null}, {id: 2, text: "Buy bread", at: null}])
  tap()
  await say("buy is done")
  expect(shown()).toContain("Several match")
  tap()
  await say("mark milk as done")
  expect(stored().map((item) => item.text)).toEqual(["Buy bread"])
})

test("lists tasks", async () => {
  const {tap, say, shown} = await setup([{id: 1, text: "Buy milk", at: null}])
  tap()
  await say("show my tasks")
  expect(shown()).toBe("• Buy milk")
})

const DAY = 24 * 60 * 60_000
const at = (hour: number, minute = 0) => new Date(2026, 11, 28, hour, minute).getTime()

test("a repeating reminder comes back the next day", async () => {
  const {tap, setTime, stored} = await setup([{id: 1, text: "Stretch", at: at(16), repeat: "day"}])
  setTime(16)
  tap()
  expect(stored()).toEqual([{id: 1, text: "Stretch", at: at(16) + DAY, repeat: "day"}])
})

test("a swipe snoozes a due reminder for ten minutes", async () => {
  const {swipe, tap, setTime, shown, stored} = await setup([{id: 1, text: "Stretch", at: at(16), repeat: "day"}])
  setTime(16)
  swipe()
  expect(stored()[0]!.snoozedTo).toBe(at(16, 10))
  expect(shown()).toBe("Again at 16:10")
  setTime(16, 10)
  expect(shown()).toContain("Stretch")
  tap()
  expect(stored()).toEqual([{id: 1, text: "Stretch", at: at(16) + DAY, repeat: "day"}])
})

test("moves, deletes and undoes", async () => {
  const {tap, say, stored} = await setup([{id: 1, text: "Call mom", at: at(17)}])
  tap()
  await say("move call mom to six pm")
  expect(stored()[0]!.at).toBe(at(18))
  tap()
  await say("delete call mom")
  expect(stored()).toEqual([])
  tap()
  await say("undo")
  expect(stored()).toEqual([{id: 1, text: "Call mom", at: at(18)}])
})

test("swipes open the list and page through it", async () => {
  const {swipe, shown} = await setup(Array.from({length: 8}, (_, i) => ({id: i + 1, text: `Task ${i + 1}`, at: null})))
  swipe()
  await Promise.resolve()
  expect(shown()).toContain("• Task 1\n")
  expect(shown()).toContain("1/2")
  swipe()
  expect(shown()).toContain("Task 7")
  swipe()
  expect(shown()).toContain("Task 7")
  swipe("swipe_up")
  expect(shown()).toContain("• Task 1\n")
})

test("looks a question up and keeps the answer", async () => {
  const asked: string[] = []
  const {tap, say, shown, answers} = await setup([], async (question) => {
    asked.push(question)
    return {title: "Ada Lovelace", text: "Ada Lovelace was an English mathematician."}
  })
  tap()
  await say("who was Ada Lovelace?")
  expect(asked).toEqual(["Who was Ada Lovelace"])
  expect(shown()).toContain("English mathematician")
  expect(answers()[0]).toMatchObject({title: "Ada Lovelace", question: "Who was Ada Lovelace"})
})

test("only a question goes online", async () => {
  let calls = 0
  const {tap, say} = await setup([], async () => (calls++, null))
  for (const speech of ["buy milk", "remind me to call mom at five", "show my tasks", "buy milk is done"]) {
    tap()
    await say(speech)
  }
  expect(calls).toBe(0)
})

test("a question asked offline is answered later", async () => {
  let online = false
  const {assistant, tap, say, shown, answers} = await setup([], async () => {
    if (!online) throw new Error("offline")
    return {title: "Photosynthesis", text: "Plants turn light into energy."}
  })
  tap()
  await say("look up photosynthesis")
  expect(shown()).toContain("later")
  await assistant.retryQuestions()
  expect(answers()[0]!.title).toBeNull()
  online = true
  await assistant.retryQuestions()
  expect(answers()).toHaveLength(1)
  expect(answers()[0]!.text).toBe("Plants turn light into energy.")
})

test("keeps the items of version 0.2", async () => {
  const {fake} = await setup([{id: 1, text: "Buy milk", at: null}])
  expect(fake.last("state")).toMatchObject({items: [{text: "Buy milk"}], answers: [], canUndo: false})
})
