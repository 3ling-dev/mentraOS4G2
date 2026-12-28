# G2 Assistant

Miniapp for the Mentra App: tasks and reminders by voice on the Even Realities G2. Tap the glasses and speak. Two seconds of silence, or another tap, end the command.

- Speech is transcribed on the iPhone only (`localOnly`). Commands are matched by rules, so there is no AI service and no API key.
- Items are stored on the phone. A due reminder stays on the glasses until a tap finishes it.
- Reminders need the Mentra App running and the glasses connected. Missed ones appear on the next connection.
- The Mentra App's language must be English: the phone runs one speech model at a time. The first use downloads it (about 55 MB).

Say: "Remind me to call mom at five", "Buy milk", "Show my tasks", "Buy milk is done", "Cancel".

## Install

Search for this URL on the Mentra App's Home:

    https://raw.githubusercontent.com/3ling-dev/mentraOS4G2/release/

Installed copies update from the same URL.

## Development

- `bun install`, `bun run typecheck`, `bun test`
- `scripts/release.sh` packs the miniapp and pushes it to the `release` branch, which the install URL serves

`packageName` in `miniapp.json` must start with the reversed domain of the install URL. GitHub Pages is not an option here: package name parts can't start with a digit, so `3ling-dev.github.io` can't serve a miniapp.
