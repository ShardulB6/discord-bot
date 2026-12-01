// Giveaways already announced, so repeated checks don't re-post them.
// Maps each promotion key to when that giveaway ends (ISO date); entries are dropped once it has ended.
export type PostedGames = Record<string, string>;

// The whole record lives in one KV value. It's small, and the bot is its only writer.
const RECORD_KEY = 'posted-games';

export async function loadPostedGames(kv: KVNamespace): Promise<PostedGames> {
  // A failed read throws: starting from an empty record would re-post everything that's free.
  const text = await kv.get(RECORD_KEY);
  if (text === null) return {};
  try {
    const data = JSON.parse(text);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    // reported below
  }
  console.error(`Unexpected contents in KV key "${RECORD_KEY}", starting fresh`);
  return {};
}

export async function savePostedGames(kv: KVNamespace, posted: PostedGames) {
  await kv.put(RECORD_KEY, JSON.stringify(posted, null, 2));
}

// Removes giveaways that ended before `cutoff`. Unparseable dates are kept rather than risk a re-post.
export function pruneEndedGiveaways(posted: PostedGames, cutoff: number): PostedGames {
  const kept: PostedGames = {};
  for (const key of Object.keys(posted)) {
    if (!(Date.parse(posted[key]) <= cutoff)) kept[key] = posted[key];
  }
  return kept;
}
