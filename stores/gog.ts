import axios from 'axios';
import { FreeGame, REQUEST_TIMEOUT_MS, toPrice } from './types';

const CATALOG_URL = 'https://catalog.gog.com/v1/catalog';

// Games discounted to free in GOG's catalog. GOG's catalog doesn't say when a discount ends, so these have no end date.
// Giveaways claimed from the banner on GOG's homepage aren't in the catalog at $0, so they aren't found here.
export async function getGogFreeGames(): Promise<FreeGame[]> {
    const res = await axios.get(CATALOG_URL, {
        params: {
            limit: 48,
            price: 'between:0,0',
            discounted: 'eq:true',
            productType: 'in:game,pack',
            countryCode: 'US',
            currencyCode: 'USD',
            locale: 'en-US',
        },
        timeout: REQUEST_TIMEOUT_MS,
    });
    const products = res.data?.products;
    if (!Array.isArray(products)) throw new Error('Unexpected GOG catalog response');
    const freeGames: FreeGame[] = [];
    for (const product of products) {
        if (!product?.id) continue;
        const finalPrice = toPrice(product.price?.finalMoney?.amount);
        const basePrice = toPrice(product.price?.baseMoney?.amount);
        if (!(finalPrice === 0 && basePrice > 0)) continue;
        freeGames.push({
            store: 'GOG',
            promotionKey: `gog:${product.id}`,
            title: `${product.title || 'Free game'}`,
            url: product.storeLink || `https://www.gog.com/en/game/${product.slug}`,
            imageUrl: product.coverHorizontal,
        });
    }
    return freeGames;
}
