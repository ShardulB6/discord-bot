import { fetchJson, toPrice, type FreeGame } from './types.ts';

// The region is fixed so results don't depend on which Cloudflare location runs the check.
const PROMOTIONS_URL = 'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US';
// Shown when a game's own page can't be worked out.
const FREE_GAMES_PAGE_URL = 'https://store.epicgames.com/en-US/free-games';

function storeUrl(game: any) {
    const slug = game.catalogNs?.mappings?.[0]?.pageSlug
              ?? game.offerMappings?.[0]?.pageSlug
              ?? game.productSlug
              ?? game.urlSlug;
    return slug ? `https://www.epicgames.com/store/en-US/p/${slug}` : FREE_GAMES_PAGE_URL;
}

export async function getEpicFreeGames(): Promise<FreeGame[]> {
    const data = await fetchJson(PROMOTIONS_URL);
    const games = data?.data?.Catalog?.searchStore?.elements;
    if (!Array.isArray(games)) throw new Error('Unexpected Epic promotions response');
    const now = Date.now();
    const freeGames: FreeGame[] = [];
    for (const game of games) {
        // Add-ons and DLC are skipped, as they are for Steam and GOG.
        if (!game?.id || game.offerType === 'ADD_ON') continue;
        const price = game.price?.totalPrice;
        if (!(toPrice(price?.discountPrice) === 0 && toPrice(price?.originalPrice) > 0)) continue;
        const offer = game.promotions?.promotionalOffers?.[0]?.promotionalOffers
            ?.find((offer: any) => offer.discountSetting?.discountPercentage === 0);
        if (!offer?.startDate) continue;
        const endTime = Date.parse(offer.endDate);
        if (endTime <= now) continue; // stale data for a giveaway that has already ended
        freeGames.push({
            store: 'Epic Games Store',
            // Unprefixed so giveaways recorded before other stores were added still match.
            promotionKey: `${game.id}:${offer.startDate}`,
            title: `${game.title || 'Free game'}`,
            url: storeUrl(game),
            description: game.description ? `${game.description}` : undefined,
            imageUrl: game.keyImages?.find((image: any) => image.type === 'Thumbnail')?.url ?? game.keyImages?.[0]?.url,
            endDate: isNaN(endTime) ? undefined : offer.endDate,
        });
    }
    return freeGames;
}
