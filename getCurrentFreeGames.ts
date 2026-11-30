// https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions
import axios from 'axios';

const REQUEST_TIMEOUT_MS = 30 * 1000;
// Used when Epic doesn't say when a giveaway ends, so its record entry still expires eventually.
const FALLBACK_GIVEAWAY_LENGTH_MS = 30 * 24 * 60 * 60 * 1000;

export interface FreeGame {
    // Identifies one giveaway: the same game made free again later gets a new key.
    promotionKey: string;
    // When the giveaway ends (ISO date).
    endDate: string;
    game: any;
}

export const getCurrentFreeGames = async (): Promise<FreeGame[]> => {
    const res = await axios.get('https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions', { timeout: REQUEST_TIMEOUT_MS });
    const games: any[] = res.data.data.Catalog.searchStore.elements;
    const now = Date.now();
    const freeGames: FreeGame[] = [];
    for (const game of games) {
        if (!(game.price.totalPrice.discountPrice === 0 && game.price.totalPrice.originalPrice > 0)) continue;
        const offer = game.promotions?.promotionalOffers?.[0]?.promotionalOffers
            ?.find(offer => offer.discountSetting?.discountPercentage === 0);
        if (!offer?.startDate) continue;
        const endTime = Date.parse(offer.endDate);
        if (endTime <= now) continue; // stale data for a giveaway that has already ended
        const endDate = isNaN(endTime) ? new Date(now + FALLBACK_GIVEAWAY_LENGTH_MS).toISOString() : offer.endDate;
        freeGames.push({ promotionKey: `${game.id}:${offer.startDate}`, endDate, game });
    }
    return freeGames;
}
