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

// Parses a price from an API response. Missing or blank values are NaN rather than Number()'s 0, so they never look free.
export function toPrice(value: unknown): number {
    return value === null || value === undefined || value === '' ? NaN : Number(value);
}

// GETs a store's JSON, failing on an HTTP error or after a timeout.
export async function fetchJson(url: URL | string): Promise<any> {
    const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`${new URL(url).hostname} responded with HTTP ${res.status}`);
    return res.json();
}
