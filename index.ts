import { FreeGame, getCurrentFreeGames, Store } from "./getCurrentFreeGames"
import { loadPostedGames, pruneEndedGiveaways, savePostedGames } from "./postedGames"
import dotenv from 'dotenv';
dotenv.config();

import { ColorResolvable, EmbedBuilder, WebhookClient } from 'discord.js';

// Posts go to a channel webhook (channel settings → Integrations → Webhooks), so there's no bot to log in.
function createWebhook() {
  const url = process.env.DISCORD_WEBHOOK_URL?.trim();
  if (!url) {
    console.error('DISCORD_WEBHOOK_URL is not set');
    process.exit(1);
  }
  try {
    return new WebhookClient({ url });
  } catch {
    // The URL itself isn't logged: anyone who has it can post to the channel.
    console.error('DISCORD_WEBHOOK_URL is not a valid Discord webhook URL');
    process.exit(1);
  }
}
const webhook = createWebhook();

// An error's details without any webhook token in them: the token lets anyone post, and hosted logs can be public.
function describeError(err: any) {
  const text = err?.status ? `${err.message} (HTTP ${err.status})` : `${err?.stack ?? err}`;
  return text.replace(/webhooks\/(\d+)\/[\w-]+/g, 'webhooks/$1/[hidden]');
}

// Discord limits: 10 embeds and 6000 embed characters per message, 256 per title/author, 4096 per description.
const MAX_EMBEDS_PER_MESSAGE = 10;
const MAX_EMBED_CHARS_PER_MESSAGE = 6000;
const MAX_TITLE_LENGTH = 256;
// Well under Discord's 4096 so a full batch of embeds fits the per-message limit.
const MAX_DESCRIPTION_LENGTH = 500;

const DAY_MS = 24 * 60 * 60 * 1000;

// Ended giveaways are forgotten this long after they end, so one a store still lists for a moment
// (or that ends during a check) isn't posted again.
const ENDED_GIVEAWAY_GRACE_MS = DAY_MS;

// Used when a store doesn't say when a giveaway ends. Refreshed every check while the game is still free.
const FALLBACK_RECORD_MS = 30 * DAY_MS;

const DEFAULT_CHECK_INTERVAL_HOURS = 1;
// setInterval treats anything above 2^31-1 ms (~24.8 days) as 1 ms.
const MAX_INTERVAL_MS = 2 ** 31 - 1;

function checkIntervalMs() {
  const raw = process.env.CHECK_INTERVAL_HOURS;
  if (raw === undefined || raw.trim() === '') return DEFAULT_CHECK_INTERVAL_HOURS * 60 * 60 * 1000;
  const hours = Number(raw);
  if (!isFinite(hours) || hours <= 0) {
    console.error(`Invalid CHECK_INTERVAL_HOURS "${raw}", using ${DEFAULT_CHECK_INTERVAL_HOURS} hour(s)`);
    return DEFAULT_CHECK_INTERVAL_HOURS * 60 * 60 * 1000;
  }
  return Math.min(Math.max(hours * 60 * 60 * 1000, 60 * 1000), MAX_INTERVAL_MS);
}

function truncate(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const STORE_COLORS: Record<Store, ColorResolvable> = {
  'Epic Games Store': '#0099ff',
  'Steam': '#66c0f4',
  'GOG': '#86328a',
};

function buildEmbed(game: FreeGame) {
  const embed = new EmbedBuilder()
    .setColor(STORE_COLORS[game.store])
    .setTitle(truncate(game.title, MAX_TITLE_LENGTH))
    .setURL(game.url)
    .setAuthor({ name: `Free on ${game.store}`, url: game.url })
    .setTimestamp();
  const endTime = game.endDate ? Date.parse(game.endDate) : NaN;
  const lines = [
    // Discord shows this timestamp in each reader's own time zone.
    ...(isNaN(endTime) ? [] : [`Free to keep until <t:${Math.floor(endTime / 1000)}:f>`]),
    ...(game.description ? [game.description] : []),
  ];
  if (lines.length > 0) {
    embed.setDescription(truncate(lines.join('\n\n'), MAX_DESCRIPTION_LENGTH));
  }
  if (game.imageUrl) {
    embed.setThumbnail(game.imageUrl).setImage(game.imageUrl);
  }
  return embed;
}

// How long to remember an announced giveaway: until it ends, or a while if the store doesn't say.
// The fallback is rounded up to a whole day so refreshing it changes the saved record at most once a day.
function recordUntil(game: FreeGame, now: number) {
  const endTime = game.endDate ? Date.parse(game.endDate) : NaN;
  if (!isNaN(endTime)) return game.endDate!;
  return new Date(Math.ceil((now + FALLBACK_RECORD_MS) / DAY_MS) * DAY_MS).toISOString();
}

function embedLength(embed: EmbedBuilder) {
  const { title = '', description = '', author } = embed.data;
  return title.length + description.length + (author?.name.length ?? 0);
}

// Groups embeds into messages that stay within Discord's per-message limits.
function toMessages<T extends { embed: EmbedBuilder }>(items: T[]): T[][] {
  const messages: T[][] = [];
  let current: T[] = [];
  let chars = 0;
  for (const item of items) {
    const length = embedLength(item.embed);
    if (current.length > 0 && (current.length === MAX_EMBEDS_PER_MESSAGE || chars + length > MAX_EMBED_CHARS_PER_MESSAGE)) {
      messages.push(current);
      current = [];
      chars = 0;
    }
    current.push(item);
    chars += length;
  }
  if (current.length > 0) messages.push(current);
  return messages;
}

let checking = false;

// Posts every currently free game that hasn't been announced yet.
// Returns false if posting failed, so a one-off run can report it. A store that can't be reached doesn't count.
async function checkForFreeGames(): Promise<boolean> {
  if (checking) return true;
  checking = true;
  try {
    console.log(`Fetching Free games ${new Date().toISOString()}`)
    const freeGames = await getCurrentFreeGames();

    const now = Date.now();
    const loaded = loadPostedGames();
    const posted = pruneEndedGiveaways(loaded, now - ENDED_GIVEAWAY_GRACE_MS);
    const newGames: FreeGame[] = [];
    const seen: Record<string, boolean> = {};
    for (const game of freeGames) {
      if (seen[game.promotionKey]) continue; // listed twice by the store
      seen[game.promotionKey] = true;
      if (!(game.promotionKey in posted)) {
        newGames.push(game);
        continue;
      }
      // Still free: keep remembering it until the giveaway ends, which may now be later than recorded.
      const until = recordUntil(game, now);
      if (!(Date.parse(posted[game.promotionKey]) >= Date.parse(until))) posted[game.promotionKey] = until;
    }
    // Only write when something changed, so a hosted copy doesn't commit an unchanged record every run.
    if (JSON.stringify(posted) !== JSON.stringify(loaded)) savePostedGames(posted);

    if (newGames.length === 0) {
      console.log("No new free Games")
      return true;
    }

    // Build each embed separately so one game with bad data can't block the others.
    const toPost: { game: FreeGame, embed: EmbedBuilder }[] = [];
    for (const game of newGames) {
      try {
        toPost.push({ game, embed: buildEmbed(game) });
      } catch (err) {
        // The same data would fail again next check, so record it as handled.
        console.error(`Skipping "${game.title}" from ${game.store}, could not build its embed:`, err);
        posted[game.promotionKey] = recordUntil(game, now);
        savePostedGames(posted);
      }
    }

    let postedCount = 0;
    for (const message of toMessages(toPost)) {
      try {
        await webhook.send({ embeds: message.map(m => m.embed) });
      } catch (err) {
        // Not recorded, so these games are retried on the next check.
        console.error(`Failed to post ${message.map(m => `"${m.game.title}"`).join(', ')}:`, describeError(err));
        continue;
      }
      message.forEach(m => { posted[m.game.promotionKey] = recordUntil(m.game, now); });
      savePostedGames(posted);
      postedCount += message.length;
    }
    console.log(`Posted ${postedCount} of ${newGames.length} new free game(s)`);
    return postedCount === toPost.length;
  } catch (err) {
    console.error('Failed to post free games:', describeError(err));
    return false;
  } finally {
    checking = false;
  }
}

// RUN_ONCE=true checks once and exits (for scheduled hosting such as GitHub Actions) instead of staying online.
const runOnce = /^(true|1|yes)$/i.test(process.env.RUN_ONCE?.trim() ?? '');

if (runOnce) {
  checkForFreeGames().then(ok => {
    webhook.destroy();
    process.exit(ok ? 0 : 1);
  });
} else {
  checkForFreeGames();
  setInterval(checkForFreeGames, checkIntervalMs());
}
