import axios from 'axios';
import { FreeGame, REQUEST_TIMEOUT_MS, toPrice } from './types';

const PROMOTIONS_URL = 'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions';

function storeUrl(game: any) {
    const slug = game.catalogNs?.mappings?.[0]?.pageSlug
              ?? game.offerMappings?.[0]?.pageSlug
              ?? game.productSlug
              ?? game.urlSlug;
    return `https://www.epicgames.com/store/en-US/p/${slug}`;
}

export async function getEpicFreeGames(): Promise<FreeGame[]> {
    const res = await axios.get(PROMOTIONS_URL, { timeout: REQUEST_TIMEOUT_MS });
    const games: any[] = res.data.data.Catalog.searchStore.elements;
    const now = Date.now();
    const freeGames: FreeGame[] = [];
    for (const game of games) {
        const price = game?.price?.totalPrice;
        if (!(toPrice(price?.discountPrice) === 0 && toPrice(price?.originalPrice) > 0)) continue;
        const offer = game.promotions?.promotionalOffers?.[0]?.promotionalOffers
            ?.find(offer => offer.discountSetting?.discountPercentage === 0);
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
            imageUrl: game.keyImages?.find(image => image.type === 'Thumbnail')?.url ?? game.keyImages?.[0]?.url,
            endDate: isNaN(endTime) ? undefined : offer.endDate,
        });
    }
    return freeGames;
}
