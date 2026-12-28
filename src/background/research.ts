export interface Article {
  title: string
  text: string
}

const TIMEOUT_MS = 10_000

const topic = (question: string) =>
  question
    .replace(/[?.!]+$/, "")
    .replace(/^(?:please )?(?:look up|search(?: for)?|research|tell me about|wikipedia)\s+/i, "")
    .replace(/^(?:what|who|where|when|why|how|which)(?:'s| is| are| was| were| did| does| do)?\s+/i, "")
    .replace(/^(?:a|an|the)\s+/i, "")

/** Without line breaks and the phonetic spelling after a name, which the glasses have no room for. */
const tidy = (extract: string) =>
  extract.replace(/\s*\([^()]*[\[əɛɪʊɔæˈː][^()]*\)/g, "").replace(/\s+/g, " ").trim()

interface Page {
  title: string
  extract?: string
  /** Present on pages that only list the meanings of a word. */
  pageprops?: {disambiguation?: string}
  index: number
}

/**
 * The start of the Wikipedia article that fits the question best, or null when there is none.
 * Free, without an account or key. Throws when Wikipedia can't be reached.
 */
export async function lookUp(question: string, fetcher: typeof fetch = fetch): Promise<Article | null> {
  const params = {
    action: "query",
    generator: "search",
    gsrsearch: topic(question),
    gsrlimit: "3",
    prop: "extracts|pageprops",
    ppprop: "disambiguation",
    exintro: "1",
    explaintext: "1",
    exchars: "900",
    format: "json",
    formatversion: "2",
  }
  const query = Object.entries(params).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&")
  const abort = new AbortController()
  const timeout = setTimeout(() => abort.abort(), TIMEOUT_MS)
  try {
    const response = await fetcher(`https://en.wikipedia.org/w/api.php?${query}`, {
      headers: {"Api-User-Agent": "G2Assistant/0.3"},
      signal: abort.signal,
    })
    if (!response.ok) throw new Error(`Wikipedia answered ${response.status}`)
    const {query: result} = (await response.json()) as {query?: {pages: Page[]}}
    const best = (result?.pages ?? [])
      .sort((a, b) => a.index - b.index)
      .find(({extract, pageprops}) => extract?.trim() && pageprops?.disambiguation === undefined)
    return best ? {title: best.title, text: tidy(best.extract!)} : null
  } finally {
    clearTimeout(timeout)
  }
}
