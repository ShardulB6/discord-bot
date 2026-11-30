// https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions
import axios from 'axios';

export interface FreeGame {
    // Identifies one giveaway: the same game made free again later gets a new key.
    promotionKey: string;
    game: any;
}

export const getCurrentFreeGames = async (): Promise<FreeGame[]> => {
    const res = await axios.get('https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions');
    const games: any[] = res.data.data.Catalog.searchStore.elements;
    const freeGames: FreeGame[] = [];
    for (const game of games) {
        if (!(game.price.totalPrice.discountPrice === 0 && game.price.totalPrice.originalPrice > 0)) continue;
        const saleStartDate = game.promotions?.promotionalOffers?.[0]?.promotionalOffers
            ?.find(offer => offer.discountSetting?.discountPercentage === 0)?.startDate;
        if (!saleStartDate) continue;
        freeGames.push({ promotionKey: `${game.id}:${saleStartDate}`, game });
    }
    return freeGames;
}
