import { fetchJson, toPrice, type FreeGame } from './types.ts';

const CATALOG_URL = 'https://catalog.gog.com/v1/catalog';

// Games discounted to free in GOG's catalog. GOG's catalog doesn't say when a discount ends, so these have no end date.
// Giveaways claimed from the banner on GOG's homepage aren't in the catalog at $0, so they aren't found here.
export async function getGogFreeGames(): Promise<FreeGame[]> {
    const url = new URL(CATALOG_URL);
    url.search = new URLSearchParams({
        limit: '48',
        price: 'between:0,0',
        discounted: 'eq:true',
        productType: 'in:game,pack',
        countryCode: 'US',
        currencyCode: 'USD',
        locale: 'en-US',
    }).toString();
    const products = (await fetchJson(url))?.products;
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
            url: product.storeLink || (product.slug ? `https://www.gog.com/en/game/${product.slug}` : 'https://www.gog.com/en/'),
            imageUrl: product.coverHorizontal,
        });
    }
    return freeGames;
}
