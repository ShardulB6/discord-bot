import type { FreeGame, Store } from './freeGames.ts';

const REQUEST_TIMEOUT_MS = 30 * 1000;
// Discord allows 256 characters in a title and 4096 in a description; descriptions are kept short to stay readable.
const MAX_TITLE_LENGTH = 256;
const MAX_DESCRIPTION_LENGTH = 500;
// Retries when Discord says to slow down, waiting at most this long each time.
const MAX_RATE_LIMIT_RETRIES = 3;
const MAX_RATE_LIMIT_WAIT_MS = 30 * 1000;
const DEFAULT_RATE_LIMIT_WAIT_MS = 1000;

const STORE_COLORS: Record<Store, number> = {
  'Epic Games Store': 0x0099ff,
  'Steam': 0x66c0f4,
  'GOG': 0x86328a,
};

// A Discord API error. Its message never includes the webhook URL, whose token lets anyone post to the channel.
export class DiscordError extends Error {
  status: number;
  constructor(status: number, detail: string) {
    super(`Discord responded with HTTP ${status}${detail ? `: ${detail}` : ''}`);
    this.status = status;
  }
}

// Checks DISCORD_WEBHOOK_URL is a Discord webhook, so a typo fails clearly instead of sending posts elsewhere.
export function parseWebhookUrl(value: string | undefined): URL | null {
  let url: URL;
  try {
    url = new URL(value?.trim() ?? '');
  } catch {
    return null;
  }
  const isDiscordHost = /^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/.test(url.hostname);
  const isWebhookPath = /^\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+\/?$/.test(url.pathname);
  const isPlain = !url.port && !url.username && !url.password;
  return url.protocol === 'https:' && isDiscordHost && isWebhookPath && isPlain ? url : null;
}

function truncate(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Discord rejects a whole message over one bad link, so links from store data are only used if they're web URLs.
function webUrl(value: string | undefined) {
  return value && /^https?:\/\/\S+$/.test(value) ? value : undefined;
}

export function buildEmbed(game: FreeGame) {
  const url = webUrl(game.url);
  const imageUrl = webUrl(game.imageUrl);
  const endTime = game.endDate ? Date.parse(game.endDate) : NaN;
  const lines = [
    // Discord shows this timestamp in each reader's own time zone.
    ...(isNaN(endTime) ? [] : [`Free to keep until <t:${Math.floor(endTime / 1000)}:f>`]),
    ...(game.description ? [game.description] : []),
  ];
  return {
    color: STORE_COLORS[game.store],
    title: truncate(game.title, MAX_TITLE_LENGTH),
    url,
    author: { name: `Free on ${game.store}`, url },
    description: lines.length > 0 ? truncate(lines.join('\n\n'), MAX_DESCRIPTION_LENGTH) : undefined,
    thumbnail: imageUrl ? { url: imageUrl } : undefined,
    image: imageUrl ? { url: imageUrl } : undefined,
    timestamp: new Date().toISOString(),
  };
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// A wait Discord asked for, in seconds, as milliseconds within our limits.
function waitMs(seconds: unknown) {
  const ms = toSeconds(seconds) * 1000;
  return Math.min(isFinite(ms) && ms > 0 ? ms : DEFAULT_RATE_LIMIT_WAIT_MS, MAX_RATE_LIMIT_WAIT_MS);
}

function toSeconds(value: unknown) {
  return typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
}

// Error text with any webhook token taken out.
function redact(text: string) {
  return text.replace(/webhooks\/(\d+)\/[\w-]+/g, 'webhooks/$1/[hidden]');
}

// Posts one embed to the webhook as its own message.
export async function postEmbed(webhook: URL, embed: object) {
  const url = new URL(webhook);
  url.searchParams.set('wait', 'true'); // report errors instead of accepting the message blindly
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // No mentions, in case store text contains something like @everyone.
        body: JSON.stringify({ embeds: [embed], allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err: any) {
      // Network errors can quote the URL, token included, so only a cleaned-up description is kept.
      throw new Error(`Couldn't reach Discord: ${redact(`${err?.name ?? 'Error'}: ${err?.message ?? err}`)}`);
    }
    const body: any = await res.json().catch(() => null); // also frees the connection
    if (res.ok) {
      // Wait out the rate limit now if this message used it up, rather than be refused on the next one.
      if (res.headers.get('X-RateLimit-Remaining') === '0') await sleep(waitMs(res.headers.get('X-RateLimit-Reset-After')));
      return;
    }
    if (res.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
      // Discord's own 429s say how long to wait in the body; ones from in front of Discord use the header.
      await sleep(waitMs(body?.retry_after ?? res.headers.get('Retry-After')));
      continue;
    }
    throw new DiscordError(res.status, typeof body?.message === 'string' ? redact(body.message) : '');
  }
}
