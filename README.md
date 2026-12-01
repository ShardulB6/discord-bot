# discord-robot

Announces free games in a Discord channel. It checks the **Epic Games Store**, **Steam** and **GOG** for paid games that are currently free to keep. Each new giveaway is posted once, as an embed with the game's title, store link, image and description, plus the time the giveaway ends when the store says.

It runs as a [Cloudflare Worker](https://developers.cloudflare.com/workers/) on a schedule, every 3 hours, and fits in Cloudflare's free plan. Posts go to a channel webhook, so there's no bot account to manage.

## How it works

- Every 3 hours (17 minutes past the hour, UTC), the Worker fetches the current free games from each store:
  - **Epic Games Store**: the store's free games promotions feed. Add-ons and DLC are not included.
  - **Steam**: games the store search lists as discounted to free, with each price confirmed through Steam's store API. DLC and always-free games are not included.
  - **GOG**: games in GOG's catalog discounted to $0. GOG doesn't say when these end. Giveaways claimed from the banner on GOG's homepage aren't in the catalog, so they aren't announced.
- Prices are checked in the US store.
- Each new game is posted as its own message, at most 10 per run; any more go out on the next run.
- Games already announced are recorded in Workers KV, so later runs don't post them again. A record is dropped about a day after its giveaway ends, or 30 days after the last run that saw it if the store gives no end date.
- If one store can't be reached, the others are still posted. If a post fails, that game is tried again on the next run, and the run shows as failed in Cloudflare.

## Setup

You need a free Cloudflare account and Node.js 22.18 or newer.

1. **Create the webhook.** In Discord, open the channel's settings → Integrations → Webhooks → New Webhook. Set the name and avatar the posts should appear under, then copy its URL. Keep the URL private: anyone who has it can post to the channel.
2. **Install and sign in:**
   ```bash
   npm install
   npx wrangler login
   ```
3. **Deploy:**
   ```bash
   npm run deploy
   ```
   The first deploy also creates the KV namespace for the record.
4. **Optional: carry over the record from an older copy of the bot,** so games it already posted aren't posted again. Copy its `posted-games.json` into this folder, then run:
   ```bash
   npx wrangler kv key put posted-games --path ./posted-games.json --binding POSTED_GAMES --remote
   ```
5. **Add the webhook URL as a secret.** Paste it when asked:
   ```bash
   npx wrangler secret put DISCORD_WEBHOOK_URL
   ```
   Do this step last. Until the secret exists, runs fail without posting anything.

The next run posts whatever is currently free. If you were running the older, always-on version of the bot, stop it, or both will post every game.

## Checking on it

- `npx wrangler tail` streams logs from runs as they happen.
- In the Cloudflare dashboard, the Worker's **Logs** tab keeps past runs, and **Settings → Triggers** shows past cron events.
- To announce everything currently free again, delete the record with `npx wrangler kv key delete posted-games --binding POSTED_GAMES --remote`.

## Configuration

| Setting | Where | Description |
| --- | --- | --- |
| `DISCORD_WEBHOOK_URL` | Secret, set with `wrangler secret put` | Webhook for the channel to post in. |
| Schedule | `triggers.crons` in `wrangler.jsonc` | When runs happen, as a cron expression in UTC. Default `17 */3 * * *`. |
| `POSTED_GAMES` | `kv_namespaces` in `wrangler.jsonc` | The KV namespace holding the record of announced games. |

## Development

```bash
npm test           # runs the checks against fake stores, a fake webhook and fake KV
npm run typecheck
npm run dev        # runs the Worker locally
```

To run a check locally against the real stores, put `DISCORD_WEBHOOK_URL=...` in a `.dev.vars` file (git ignores it), then run `npm run dev`. With that running, open `http://localhost:8787/cdn-cgi/handler/scheduled`. Local runs use their own empty KV record, so they post everything that's currently free. Point `.dev.vars` at a webhook for a test channel, not the real one.

## Project layout

| File | Purpose |
| --- | --- |
| `src/worker.ts` | The Worker's entry point: runs a check on each scheduled event. |
| `src/check.ts` | One run: finds new giveaways, posts them, and updates the record. |
| `src/discord.ts` | Building embeds and posting them to the webhook. |
| `src/freeGames.ts` | Combines the free games from every store. |
| `src/stores/epic.ts` | Epic Games Store free games. |
| `src/stores/steam.ts` | Steam free games. |
| `src/stores/gog.ts` | GOG free games. |
| `src/stores/types.ts` | The shared `FreeGame` type and helpers. |
| `src/postedGames.ts` | Reading, saving and pruning the record of announced games in KV. |
| `test/check.test.mjs` | Tests for a run, with fake stores, Discord and KV. |
| `wrangler.jsonc` | Worker configuration: schedule, KV binding, logs. |

## License

[MIT](LICENSE)
