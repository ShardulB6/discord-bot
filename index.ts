import { getCurrentFreeGames } from "./getCurrentFreeGames"
import dotenv from 'dotenv';
dotenv.config();

import { Client, EmbedBuilder, Events, GatewayIntentBits } from 'discord.js';
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// Discord allows at most 10 embeds per message.
const MAX_EMBEDS_PER_MESSAGE = 10;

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

async function run() {
  console.log(`Logged in as ${client.user?.tag}!`);
  try {
    const channel = await client.channels.fetch(process.env.CHANNEL_ID!);
    if (!channel?.isSendable()) {
      console.error(`Channel ${process.env.CHANNEL_ID} not found or not sendable`);
      return;
    }

    console.log(`Fetching Free games ${Date.now()}`)
    const freeGames = await getCurrentFreeGames();
    if (freeGames.length === 0) {
      console.log("No new free Games")
      return;
    }

    const embeds = freeGames.map(buildEmbed);
    for (let i = 0; i < embeds.length; i += MAX_EMBEDS_PER_MESSAGE) {
      await channel.send({ embeds: embeds.slice(i, i + MAX_EMBEDS_PER_MESSAGE) });
    }
  } catch (err) {
    console.error('Failed to post free games:', err);
  }
}

client.on(Events.Error, console.error);
client.once(Events.ClientReady, run);

client.login(process.env.TOKEN);
