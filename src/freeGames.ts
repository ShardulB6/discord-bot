import { getEpicFreeGames } from './stores/epic.ts';
import { getGogFreeGames } from './stores/gog.ts';
import { getSteamFreeGames } from './stores/steam.ts';
import type { FreeGame, Store } from './stores/types.ts';

export type { FreeGame, Store } from './stores/types.ts';

const STORES: { store: Store, fetch: () => Promise<FreeGame[]> }[] = [
    { store: 'Epic Games Store', fetch: getEpicFreeGames },
    { store: 'Steam', fetch: getSteamFreeGames },
    { store: 'GOG', fetch: getGogFreeGames },
];

// Free games from every store. A store that can't be reached is skipped so the others still get posted.
export async function getCurrentFreeGames(): Promise<FreeGame[]> {
    const results = await Promise.all(STORES.map(({ store, fetch }) => fetch().catch(err => {
        console.error(`Failed to fetch free games from ${store}:`, err);
        return [] as FreeGame[];
    })));
    return results.flat();
}
