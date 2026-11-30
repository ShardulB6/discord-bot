import axios from 'axios';
import { FreeGame, REQUEST_TIMEOUT_MS, toPrice } from './types';

const SEARCH_URL = 'https://store.steampowered.com/search/results/';
const ITEMS_URL = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/';
const ASSET_BASE_URL = 'https://shared.akamai.steamstatic.com/store_item_assets/';
const GAMES_CATEGORY = 998;
// The latest time a JS Date can hold.
const MAX_DATE_MS = 8.64e15;

// App ids of games the store search lists as discounted to free. The search only returns an HTML fragment.
async function searchFreeGameAppIds(): Promise<number[]> {
    const res = await axios.get(SEARCH_URL, {
        params: { maxprice: 'free', specials: 1, category1: GAMES_CATEGORY, infinite: 1, cc: 'us', l: 'english' },
        timeout: REQUEST_TIMEOUT_MS,
    });
    const html = res.data?.results_html;
    if (typeof html !== 'string') throw new Error('Unexpected Steam search response');
    const appIds: number[] = [];
    const pattern = /data-ds-itemkey="App_(\d+)"/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(html)) !== null) {
        const appId = Number(match[1]);
        if (appIds.indexOf(appId) === -1) appIds.push(appId);
    }
    return appIds;
}

export async function getSteamFreeGames(): Promise<FreeGame[]> {
    const appIds = await searchFreeGameAppIds();
    if (appIds.length === 0) return [];

    // Search results are loose, so confirm each price (and get its details) from the store API.
    const res = await axios.get(ITEMS_URL, {
        params: {
            input_json: JSON.stringify({
                ids: appIds.map(appid => ({ appid })),
                context: { country_code: 'US', language: 'english' },
                data_request: { include_basic_info: true, include_assets: true, include_all_purchase_options: true },
            }),
        },
        timeout: REQUEST_TIMEOUT_MS,
    });
    const items = res.data?.response?.store_items;
    if (!Array.isArray(items)) throw new Error('Unexpected Steam store items response');
    const now = Date.now();
    const freeGames: FreeGame[] = [];
    for (const item of items) {
        if (item.success !== 1 || !item.appid || item.is_free) continue;
        // The game's own package; other purchase options can be add-ons or companion apps.
        const option = item.best_purchase_option;
        if (!(toPrice(option?.final_price_in_cents) === 0 && toPrice(option?.original_price_in_cents) > 0)) continue;

        // The price stops being free when the first of its discounts ends.
        const endTimes: number[] = (option.active_discounts ?? [])
            .map(discount => Number(discount.discount_end_date) * 1000)
            .filter(time => time > 0 && time <= MAX_DATE_MS);
        const endTime = endTimes.length > 0 ? Math.min.apply(null, endTimes) : undefined;
        if (endTime !== undefined && endTime <= now) continue;

        const assets = item.assets;
        const image = assets?.header ?? assets?.main_capsule;
        freeGames.push({
            store: 'Steam',
            promotionKey: `steam:${item.appid}`,
            title: `${item.name || 'Free game'}`,
            url: `https://store.steampowered.com/${item.store_url_path || `app/${item.appid}`}`,
            description: item.basic_info?.short_description,
            imageUrl: image && assets.asset_url_format
                ? ASSET_BASE_URL + assets.asset_url_format.replace('${FILENAME}', image)
                : undefined,
            endDate: endTime !== undefined ? new Date(endTime).toISOString() : undefined,
        });
    }
    return freeGames;
}
