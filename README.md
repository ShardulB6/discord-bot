# discord-robot

Posts paid games being given away free to keep on the Epic Games Store, Steam and GOG to a Discord channel.

It runs as a [Cloudflare Worker](https://developers.cloudflare.com/workers/) on a schedule, every 3 hours, and fits in Cloudflare's free plan. Each run checks the three stores and posts any new giveaways to a channel webhook. The record of what's already been posted is kept in Workers KV, so nothing is posted twice.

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

The next run posts whatever is currently free. Runs happen at 17 minutes past every third hour, UTC.

## Checking on it

- `npx wrangler tail` streams logs from runs as they happen.
- In the Cloudflare dashboard, the Worker's **Logs** tab keeps past runs, and **Settings → Triggers** shows past cron events.
- A run that couldn't post (for example, because the webhook was deleted) shows as failed. The games it couldn't post are tried again on the next run.
- A store that can't be reached is logged and skipped, and the other stores still post.

## Development

```bash
npm test           # runs the checks against fake stores, a fake webhook and fake KV
npm run typecheck
npm run dev        # runs the Worker locally
```

To run a check locally against the real stores, put `DISCORD_WEBHOOK_URL=...` in a `.dev.vars` file (git ignores it), then run `npm run dev`. With that running, open `http://localhost:8787/cdn-cgi/handler/scheduled`. Local runs use their own empty KV record, so they post everything that's currently free. Point `.dev.vars` at a webhook for a test channel, not the real one.

Known gap: GOG giveaways claimed from the banner on GOG's homepage aren't found. Only games discounted to $0 in GOG's catalog are.
