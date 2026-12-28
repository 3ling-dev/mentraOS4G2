import {describe, expect, test} from "bun:test"
import {parseCommand} from "./command"

// Monday, 3 pm.
const now = new Date(2026, 11, 28, 15, 0)
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime()

describe("reminders", () => {
  test.each([
    ["Remind me to call mom at five pm", "Call mom", at(28, 17)],
    ["remind me to call mom at five", "Call mom", at(28, 17)],
    ["remind me to call mom at five thirty", "Call mom", at(28, 17, 30)],
    ["REMIND ME AT HALF PAST SIX TO COOK", "COOK", at(28, 18, 30)],
    ["remind me at a quarter to six to cook", "Cook", at(28, 17, 45)],
    ["remind me in ten minutes to check the oven", "Check the oven", at(28, 15, 10)],
    ["remind me in twenty five minutes to leave", "Leave", at(28, 15, 25)],
    ["remind me to stretch in two hours", "Stretch", at(28, 17)],
    ["remind me tomorrow at nine am to see the dentist", "See the dentist", at(29, 9)],
    ["remind me tomorrow at nine to see the dentist", "See the dentist", at(29, 9)],
    ["remind me tomorrow to buy milk", "Buy milk", at(29, 9)],
    ["remind me to water plants on Wednesday", "Water plants", at(30, 9)],
    ["remind me at nine o'clock to sleep", "Sleep", at(28, 21)],
    ["remind me to buy two apples at 6 p.m.", "Buy two apples", at(28, 18)],
    ["remind me to call mom at 2", "Call mom", at(29, 2)],
  ])("%s", (speech, text, time) => {
    expect(parseCommand(speech, now)).toEqual({type: "remind", text, at: time})
  })

  test("without a time", () => {
    expect(parseCommand("remind me to call mom", now)).toEqual({type: "remind", text: "Call mom", at: null})
  })
})

test.each([
  ["Add buy milk to my list", {type: "add", text: "Buy milk"}],
  ["buy milk.", {type: "add", text: "Buy milk"}],
  ["add a task to call the bank", {type: "add", text: "Call the bank"}],
  ["Show my tasks", {type: "list"}],
  ["What are my reminders?", {type: "list"}],
  ["Buy milk is done", {type: "done", query: "Buy milk"}],
  ["mark buy milk as done", {type: "done", query: "Buy milk"}],
  ["never mind", {type: "cancel"}],
] as const)("%s", (speech, command) => {
  expect(parseCommand(speech, now)).toEqual(command)
})
