# G2 Assistant

Miniapp for the Mentra App: tasks and reminders by voice on the Even Realities G2. Tap the glasses and speak. Two seconds of silence, or another tap, end the command.

- Speech is transcribed on the iPhone only (`localOnly`). Commands are matched by rules, so there is no AI service and no API key.
- Items are stored on the phone. A due reminder stays on the glasses until a tap finishes it; a swipe brings it back in ten minutes.
- Questions go to Wikipedia, which is free and needs no account. Nothing else goes online. A question asked offline is answered once there is a connection.
- Reminders need the Mentra App running and the glasses connected. Missed ones appear on the next connection.
- The Mentra App's language must be English: the phone runs one speech model at a time. The first use downloads it (about 55 MB).

| Say | |
|---|---|
| "Buy milk" | Saves a task |
| "Remind me to call mom at five", "Remind me every weekday at eight to stand up" | Sets a reminder |
| "Move call mom to six" | Changes its time |
| "Buy milk is done", "Delete buy milk", "Undo" | |
| "Show my tasks", "Show my reminders", "What do I have today" | Lists them; swipe to page |
| "Who was Ada Lovelace", "Look up photosynthesis" | Shows the start of the Wikipedia article |
| "Help", "Cancel" | |

A swipe with nothing else on the glasses opens the list.

## Install

Search for this URL on the Mentra App's Home:

    https://raw.githubusercontent.com/3ling-dev/mentraOS4G2/release/

Installed copies update from the same URL.

## Development

- `bun install`, `bun run typecheck`, `bun test`
- `scripts/release.sh` packs the miniapp and pushes it to the `release` branch, which the install URL serves

`packageName` in `miniapp.json` must start with the reversed domain of the install URL. GitHub Pages is not an option here: package name parts can't start with a digit, so `3ling-dev.github.io` can't serve a miniapp.
