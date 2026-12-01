import { buildEmbed, DiscordError, parseWebhookUrl, postEmbed } from './discord.ts';
import { getCurrentFreeGames, type FreeGame } from './freeGames.ts';
import { loadPostedGames, pruneEndedGiveaways, savePostedGames } from './postedGames.ts';

export interface Env {
  // Where the record of posted giveaways is kept.
  POSTED_GAMES: KVNamespace;
  // A webhook for the channel to post in. Secret: anyone with it can post there.
  DISCORD_WEBHOOK_URL: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Ended giveaways are forgotten this long after they end, so one a store still lists for a moment
// (or that ends during a check) isn't posted again.
const ENDED_GIVEAWAY_GRACE_MS = DAY_MS;

// At most this many games are posted per run, and the rest on the next one. Each post is a request, and the
// free plan allows 50 per run, with room left for rate-limit retries.
const MAX_POSTS_PER_RUN = 10;

// Used when a store doesn't say when a giveaway ends. Refreshed every check while the game is still free.
const FALLBACK_RECORD_MS = 30 * DAY_MS;

// How long to remember an announced giveaway: until it ends, or a while if the store doesn't say.
// The fallback is rounded up to a whole day so refreshing it changes the saved record at most once a day.
function recordUntil(game: FreeGame, now: number) {
  const endTime = game.endDate ? Date.parse(game.endDate) : NaN;
  if (!isNaN(endTime)) return game.endDate!;
  return new Date(Math.ceil((now + FALLBACK_RECORD_MS) / DAY_MS) * DAY_MS).toISOString();
}

// Posts every currently free game that hasn't been announced yet.
// Throws if posting failed, so the run shows as failed. A store that can't be reached doesn't count.
export async function checkForFreeGames(env: Env) {
  const webhook = parseWebhookUrl(env.DISCORD_WEBHOOK_URL);
  if (!webhook) throw new Error('DISCORD_WEBHOOK_URL is missing or is not a Discord webhook URL');

  console.log('Fetching free games');
  const freeGames = await getCurrentFreeGames();

  const now = Date.now();
  const loaded = await loadPostedGames(env.POSTED_GAMES);
  const posted = pruneEndedGiveaways(loaded, now - ENDED_GIVEAWAY_GRACE_MS);
  const newGames: FreeGame[] = [];
  const seen = new Set<string>();
  for (const game of freeGames) {
    if (seen.has(game.promotionKey)) continue; // listed twice by the store
    seen.add(game.promotionKey);
    if (!(game.promotionKey in posted)) {
      newGames.push(game);
      continue;
    }
    // Still free: keep remembering it until the giveaway ends, which may now be later than recorded.
    const until = recordUntil(game, now);
    if (!(Date.parse(posted[game.promotionKey]) >= Date.parse(until))) posted[game.promotionKey] = until;
  }
  if (newGames.length === 0) console.log('No new free games');
  if (newGames.length > MAX_POSTS_PER_RUN) {
    console.log(`${newGames.length} new free games; posting ${MAX_POSTS_PER_RUN} now and the rest next run`);
  }

  let postedCount = 0;
  let failure: unknown;
  for (const game of newGames.slice(0, MAX_POSTS_PER_RUN)) {
    try {
      await postEmbed(webhook, buildEmbed(game));
    } catch (err) {
      if (err instanceof DiscordError && err.status === 400) {
        // Discord rejected this game's data, which would fail the same way next time, so record it as handled.
        console.error(`Skipping "${game.title}" from ${game.store}, Discord rejected it:`, err.message);
        posted[game.promotionKey] = recordUntil(game, now);
        continue;
      }
      // Anything else (a deleted webhook, Discord being down) would fail for the rest too, so stop.
      // Unposted games aren't recorded, so they're tried again next run.
      failure = err;
      break;
    }
    posted[game.promotionKey] = recordUntil(game, now);
    postedCount++;
  }
  if (newGames.length > 0) console.log(`Posted ${postedCount} of ${newGames.length} new free game(s)`);

  // Saved once per run, and only if something changed: KV allows one write a second to a key, which a run
  // posting several games would exceed, and 1,000 writes a day on the free plan.
  if (JSON.stringify(posted) !== JSON.stringify(loaded)) {
    try {
      await savePostedGames(env.POSTED_GAMES, posted);
    } catch (err) {
      console.error(`Couldn't save the record; the ${postedCount} game(s) just posted may be posted again next run`);
      throw err;
    }
  }
  if (failure) throw failure;
}
