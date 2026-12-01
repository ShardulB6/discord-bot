# discord-robot

A Discord bot that announces free games in a channel. It checks the **Epic Games Store**, **Steam** and **GOG** for paid games that are currently free to keep, and posts each new giveaway once as an embed with the game's title, store link, image, description and (when the store says) the time the giveaway ends.

## How it works

- On startup, and then every hour by default, the bot fetches the current free games from each store:
  - **Epic Games Store**: the store's free games promotions feed.
  - **Steam**: games the store search lists as discounted to free, with each price confirmed through Steam's store API. DLC and always-free games are not included.
  - **GOG**: games in GOG's catalog discounted to $0. GOG doesn't say when these end, and giveaways claimed from the banner on GOG's homepage aren't in the catalog, so they aren't announced.
- Prices are checked in the US store.
- Games it has already announced are recorded in `posted-games.json`, so restarts and repeated checks don't post them again. Each record is dropped about a day after its giveaway ends (or 30 days after the last check that saw it, when the store gives no end date).
- If one store can't be reached, the others are still posted. If sending a message fails, those games are retried on the next check.

## Setup

Requires Node.js 18.17 or newer.

1. Create an application and bot in the [Discord Developer Portal](https://discord.com/developers/applications), copy its token, and invite it to your server. No privileged intents are needed.
2. Make sure the bot can **View Channel**, **Send Messages** and **Embed Links** in the channel it should post in.
3. Copy the channel's ID (enable Developer Mode in Discord, then right-click the channel → **Copy Channel ID**).
4. Install dependencies:

   ```sh
   npm install
   ```

5. Create a `.env` file in the project root:

   ```sh
   TOKEN=your-bot-token
   CHANNEL_ID=123456789012345678
   ```

6. Start the bot:

   ```sh
   npm start
   ```

   The bot runs until stopped. Keep it running with a process manager such as pm2 or systemd to get announcements continuously.

## Configuration

| Variable               | Required | Default                              | Description                                                                 |
| ---------------------- | -------- | ------------------------------------ | --------------------------------------------------------------------------- |
| `TOKEN`                | Yes      |                                      | The Discord bot token.                                                      |
| `CHANNEL_ID`           | Yes      |                                      | ID of the channel to post free games in.                                    |
| `CHECK_INTERVAL_HOURS` | No       | `1`                                  | How often to check for new free games. Decimals are allowed; minimum 1 minute, maximum about 24 days. |
| `POSTED_GAMES_FILE`    | No       | `posted-games.json` in the project root | Where to store the record of announced games.                            |

Deleting `posted-games.json` makes the bot announce every currently free game again on its next check.

## Project layout

| File                     | Purpose                                                                |
| ------------------------ | ---------------------------------------------------------------------- |
| `index.ts`               | Discord client, check schedule, building and sending the embeds.       |
| `getCurrentFreeGames.ts` | Combines the free games from every store.                              |
| `stores/epic.ts`         | Epic Games Store free games.                                           |
| `stores/steam.ts`        | Steam free games.                                                      |
| `stores/gog.ts`          | GOG free games.                                                        |
| `stores/types.ts`        | The shared `FreeGame` type and helpers.                                |
| `postedGames.ts`         | Reading, saving and pruning the record of announced games.             |

## License

[MIT](LICENSE)
