import fs from 'fs';
import path from 'path';

// Giveaways already announced, so restarts and repeated checks don't re-post them.
// Maps each promotion key to when that giveaway ends (ISO date); entries are dropped once it has ended.
export type PostedGames = Record<string, string>;

const POSTED_GAMES_FILE = process.env.POSTED_GAMES_FILE || path.join(__dirname, 'posted-games.json');

export function loadPostedGames(): PostedGames {
  try {
    const data = JSON.parse(fs.readFileSync(POSTED_GAMES_FILE, 'utf8'));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
    console.error(`Unexpected contents in ${POSTED_GAMES_FILE}, starting fresh`);
  } catch (err: any) {
    if (err.code !== 'ENOENT') console.error(`Could not read ${POSTED_GAMES_FILE}, starting fresh:`, err);
  }
  return {};
}

export function savePostedGames(posted: PostedGames) {
  fs.mkdirSync(path.dirname(POSTED_GAMES_FILE), { recursive: true });
  const tmp = `${POSTED_GAMES_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(posted, null, 2));
  fs.renameSync(tmp, POSTED_GAMES_FILE);
}

// Removes giveaways that have ended. Unparseable dates are kept rather than risk a re-post.
export function pruneEndedGiveaways(posted: PostedGames, now = Date.now()): PostedGames {
  const kept: PostedGames = {};
  for (const key of Object.keys(posted)) {
    if (!(Date.parse(posted[key]) <= now)) kept[key] = posted[key];
  }
  return kept;
}
