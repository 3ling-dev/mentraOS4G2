import {expect, test} from "bun:test"
import {lookUp} from "./research"

const answering = (body: unknown, status = 200) => {
  const urls: URL[] = []
  const fetcher = (async (url: string) => {
    urls.push(new URL(url))
    return new Response(JSON.stringify(body), {status})
  }) as unknown as typeof fetch
  return {fetcher, urls}
}

test("searches for the topic and takes the best real article", async () => {
  const {fetcher, urls} = answering({query: {pages: [
    {title: "Third", index: 3, extract: "Third."},
    {title: "Mercury", index: 1, extract: "Mercury may refer to:"},
    {title: "Mercury (planet)", index: 2, extract: "Mercury is the first\nplanet from the Sun."},
  ]}})
  expect(await lookUp("What is the Mercury?", fetcher)).toEqual({
    title: "Mercury (planet)",
    text: "Mercury is the first planet from the Sun.",
  })
  expect(urls[0]!.searchParams.get("gsrsearch")).toBe("Mercury")
})

test("no article", async () => {
  expect(await lookUp("xyzzy", answering({batchcomplete: true}).fetcher)).toBeNull()
})

test("an error is not an empty answer", async () => {
  expect(lookUp("Mercury", answering({}, 503).fetcher)).rejects.toThrow("503")
})
