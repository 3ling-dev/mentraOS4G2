import {useEffect, useState, type FormEvent} from "react"
import type {AppState} from "../shared/channels"

export function App() {
  const [state, setState] = useState<AppState | null>(null)
  const [text, setText] = useState("")
  useEffect(() => mentra.on("state", setState), [])
  if (!state) return <main>Connecting …</main>

  const add = (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim()) return
    mentra.send("add", {text})
    setText("")
  }

  return (
    <main>
      <h1>G2 Assistant</h1>
      <p className="status">
        Glasses: {state.connected ? "connected" : "not connected"}
        <br />
        Speech: {state.speech}
      </p>
      <button type="button" onClick={() => mentra.send("listen", {})}>
        {!state.listening ? "Speak" : state.heard ? "Finish" : "Cancel"}
      </button>
      {state.listening && <p aria-live="polite">{state.heard || "Listening …"}</p>}
      <form onSubmit={add}>
        <input value={text} onChange={(event) => setText(event.target.value)} aria-label="Task or reminder" placeholder="Remind me to call mom at 5" />
        <button type="submit">Add</button>
      </form>
      {state.items.length === 0 && <p>Nothing to do</p>}
      <ul>
        {state.items.map((item) => (
          <li key={item.id}>
            <span>
              {item.text}
              {item.at !== null && <small>{new Date(item.at).toLocaleString([], {dateStyle: "medium", timeStyle: "short"})}</small>}
            </span>
            <button type="button" className="secondary" aria-label={`Finish ${item.text}`} onClick={() => mentra.send("complete", {id: item.id})}>
              Done
            </button>
          </li>
        ))}
      </ul>
    </main>
  )
}
