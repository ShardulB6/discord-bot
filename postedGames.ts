import fs from 'fs';
import path from 'path';

// Promotion keys of giveaways already announced, so restarts and repeated checks don't re-post them.
const POSTED_GAMES_FILE = process.env.POSTED_GAMES_FILE ?? path.join(__dirname, 'posted-games.json');

export function loadPostedGames(): Set<string> {
  try {
    return new Set(JSON.parse(fs.readFileSync(POSTED_GAMES_FILE, 'utf8')));
  } catch (err: any) {
    if (err.code !== 'ENOENT') console.error(`Could not read ${POSTED_GAMES_FILE}, starting fresh:`, err);
    return new Set();
  }
}

export function savePostedGames(keys: Set<string>) {
  const tmp = `${POSTED_GAMES_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(Array.from(keys), null, 2));
  fs.renameSync(tmp, POSTED_GAMES_FILE);
}
