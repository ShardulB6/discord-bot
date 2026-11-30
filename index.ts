import { getCurrentFreeGames } from "./getCurrentFreeGames"
import { loadPostedGames, savePostedGames } from "./postedGames"
import dotenv from 'dotenv';
dotenv.config();

import { Client, EmbedBuilder, Events, GatewayIntentBits } from 'discord.js';
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// Discord allows at most 10 embeds per message.
const MAX_EMBEDS_PER_MESSAGE = 10;

const CHECK_INTERVAL_MS = Number(process.env.CHECK_INTERVAL_HOURS ?? 1) * 60 * 60 * 1000;

function storeUrl(game: any) {
  const slug = game.catalogNs?.mappings?.[0]?.pageSlug
            ?? game.offerMappings?.[0]?.pageSlug
            ?? game.productSlug
            ?? game.urlSlug;
  return `https://www.epicgames.com/store/en-US/p/${slug}`;
}

function buildEmbed(game: any) {
  const url = storeUrl(game);
  const thumbnail = game.keyImages?.find(image => image.type === 'Thumbnail')?.url
                 ?? game.keyImages?.[0]?.url;

  const embed = new EmbedBuilder()
    .setColor('#0099ff')
    .setTitle(`${game.title}`)
    .setURL(url)
    .setAuthor({ name: `${game.title}`, iconURL: thumbnail, url })
    .setDescription(`${game.description}`)
    .setTimestamp();
  if (thumbnail) {
    embed.setThumbnail(thumbnail).setImage(thumbnail);
  }
  return embed;
}

let checking = false;

// Posts every currently free game that hasn't been announced yet.
async function checkForFreeGames() {
  if (checking) return;
  checking = true;
  try {
    const channel = await client.channels.fetch(process.env.CHANNEL_ID!);
    if (!channel?.isSendable()) {
      console.error(`Channel ${process.env.CHANNEL_ID} not found or not sendable`);
      return;
    }

    console.log(`Fetching Free games ${new Date().toISOString()}`)
    const freeGames = await getCurrentFreeGames();

    // Keep only giveaways that are still running, so the record doesn't grow forever.
    const previouslyPosted = loadPostedGames();
    const posted = new Set(freeGames.map(g => g.promotionKey).filter(key => previouslyPosted.has(key)));
    const newGames = freeGames.filter(g => !posted.has(g.promotionKey));
    savePostedGames(posted);

    if (newGames.length === 0) {
      console.log("No new free Games")
      return;
    }

    for (let i = 0; i < newGames.length; i += MAX_EMBEDS_PER_MESSAGE) {
      const batch = newGames.slice(i, i + MAX_EMBEDS_PER_MESSAGE);
      await channel.send({ embeds: batch.map(g => buildEmbed(g.game)) });
      batch.forEach(g => posted.add(g.promotionKey));
      savePostedGames(posted);
    }
    console.log(`Posted ${newGames.length} new free game(s)`);
  } catch (err) {
    console.error('Failed to post free games:', err);
  } finally {
    checking = false;
  }
}

client.on(Events.Error, console.error);
client.once(Events.ClientReady, () => {
  console.log(`Logged in as ${client.user?.tag}!`);
  checkForFreeGames();
  setInterval(checkForFreeGames, CHECK_INTERVAL_MS);
});

client.login(process.env.TOKEN);
