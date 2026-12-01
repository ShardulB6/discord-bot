# discord-robot

A Discord bot that posts paid games being given away free to keep on the Epic Games Store, Steam and GOG.

## Settings

| Variable | Required | What it does |
| --- | --- | --- |
| `DISCORD_WEBHOOK_URL` | yes | A webhook for the channel to post in: channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL. Keep it secret: anyone with it can post there. |
| `CHECK_INTERVAL_HOURS` | no | How often to check when running continuously. Default 1. |
| `POSTED_GAMES_FILE` | no | Where to keep the record of games already posted. Default `posted-games.json` next to the code. |
| `RUN_ONCE` | no | `true` to check once and exit instead of staying online. |

## Hosting with GitHub Actions

`.github/workflows/check-free-games.yml` runs the bot every 3 hours and commits its record of posted games to `data/posted-games.json`.

1. Add the repository secret `DISCORD_WEBHOOK_URL` (Settings → Secrets and variables → Actions).
2. Merge to the default branch. Scheduled workflows only run from there.
3. Optionally, start a check right away from the Actions tab → Check for free games → Run workflow.

Stop any other copy of the bot first, or both will post every game. To carry over what an existing copy already posted, commit its `posted-games.json` as `data/posted-games.json`.

## Running it yourself

```bash
npm install
npm start
```

Put the settings in a `.env` file next to the code. It stays online and checks every hour.
