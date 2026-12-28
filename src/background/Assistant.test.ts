import {expect, test} from "bun:test"
import {fakeSession} from "@mentra/miniapp/testing"
import type {Channels, Item} from "../shared/channels"
import {Assistant} from "./Assistant"

async function setup(items: Item[] = []) {
  const fake = fakeSession<Channels>({storage: {items: JSON.stringify(items)}})
  let now = new Date(2026, 11, 28, 15, 0)
  const assistant = new Assistant(fake.session as never, () => now)
  assistant.start()
  fake.connect()
  await fake.settled()
  return {
    fake,
    assistant,
    shown: () => (fake.called(fake.session.display.render).at(-1)?.[0][0] as {text: string} | undefined)?.text,
    stored: () => JSON.parse(fake.storage.get("items")!) as Item[],
    tap: () => fake.emit(fake.session.input.onTouch, {kind: "single_tap"} as never),
    say: async (text: string) => {
      await fake.say(text)
      await fake.settled()
      await new Promise((resolve) => setTimeout(resolve, 0))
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
