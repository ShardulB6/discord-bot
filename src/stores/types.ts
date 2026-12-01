const REQUEST_TIMEOUT_MS = 30 * 1000;

export type Store = 'Epic Games Store' | 'Steam' | 'GOG';

// A paid game that a store is currently giving away to keep.
export interface FreeGame {
    store: Store;
    // Identifies one giveaway; a game whose key was already announced isn't posted again while that record lasts.
    promotionKey: string;
    title: string;
    url: string;
    description?: string;
    imageUrl?: string;
    // When the giveaway ends (ISO date), if the store says.
    endDate?: string;
}

// Parses a price from an API response. Anything but a number or a numeric string is NaN, not Number()'s 0
// (which it gives for null, '', ' ' and false), so a missing price never looks free.
export function toPrice(value: unknown): number {
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && value.trim() !== '') return Number(value);
    return NaN;
}

// GETs a store's JSON, failing on an HTTP error or after a timeout.
export async function fetchJson(url: URL | string): Promise<any> {
    const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) {
        await res.body?.cancel(); // an unread body holds one of the Worker's few connections open
        throw new Error(`${new URL(url).hostname} responded with HTTP ${res.status}`);
    }
    return res.json();
}
