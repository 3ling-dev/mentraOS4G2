import {describe, expect, test} from "bun:test"
import {parseCommand} from "./command"
import {nextOccurrence} from "./repeat"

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
  ["Show my tasks", {type: "list", filter: "all"}],
  ["What are my reminders?", {type: "list", filter: "reminders"}],
  ["What do I have today?", {type: "list", filter: "today"}],
  ["delete buy milk", {type: "delete", query: "Buy milk"}],
  ["Undo that", {type: "undo"}],
  ["move call mom to six", {type: "move", query: "Call mom", at: at(28, 18)}],
  ["move the call to mom to tomorrow at nine", {type: "move", query: "The call to mom", at: at(29, 9)}],
  ["postpone dentist until Wednesday", {type: "move", query: "Dentist", at: at(30, 9)}],
  ["change the light bulb", {type: "add", text: "Change the light bulb"}],
  ["Who was Ada Lovelace?", {type: "research", question: "Who was Ada Lovelace"}],
  ["look up photosynthesis", {type: "research", question: "Look up photosynthesis"}],
  ["Buy milk is done", {type: "done", query: "Buy milk"}],
  ["mark buy milk as done", {type: "done", query: "Buy milk"}],
  ["never mind", {type: "cancel"}],
] as const)("%s", (speech, command) => {
  expect(parseCommand(speech, now)).toEqual(command)
})

describe("repeating reminders", () => {
  test.each([
    ["remind me every day at nine am to take my pills", "Take my pills", at(29, 9), "day"],
    ["remind me every day at five to stretch", "Stretch", at(28, 17), "day"],
    ["remind me to take out the trash every Thursday at seven pm", "Take out the trash", at(31, 19), "week"],
    ["remind me every Monday at nine am to plan the week", "Plan the week", new Date(2027, 0, 4, 9).getTime(), "week"],
    ["remind me every weekday at eight am to stand up", "Stand up", at(29, 8), "weekday"],
    ["remind me every evening to read", "Read", at(28, 18), "day"],
    ["remind me daily to drink water", "Drink water", at(29, 9), "day"],
  ] as const)("%s", (speech, text, time, repeat) => {
    expect(parseCommand(speech, now)).toEqual({type: "remind", text, at: time, repeat})
  })
})

test("a weekday reminder skips the weekend", () => {
  const friday = new Date(2027, 0, 1, 9)
  expect(nextOccurrence(friday.getTime(), "weekday", friday)).toBe(new Date(2027, 0, 4, 9).getTime())
})
