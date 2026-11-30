import { FreeGame, getCurrentFreeGames } from "./getCurrentFreeGames"
import { loadPostedGames, pruneEndedGiveaways, savePostedGames } from "./postedGames"
import dotenv from 'dotenv';
dotenv.config();

import { Client, EmbedBuilder, Events, GatewayIntentBits } from 'discord.js';
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// Discord limits: 10 embeds and 6000 embed characters per message, 256 per title/author, 4096 per description.
const MAX_EMBEDS_PER_MESSAGE = 10;
const MAX_EMBED_CHARS_PER_MESSAGE = 6000;
const MAX_TITLE_LENGTH = 256;
// Well under Discord's 4096 so a full batch of embeds fits the per-message limit.
const MAX_DESCRIPTION_LENGTH = 500;

const DEFAULT_CHECK_INTERVAL_HOURS = 1;
// setInterval treats anything above 2^31-1 ms (~24.8 days) as 1 ms.
const MAX_INTERVAL_MS = 2 ** 31 - 1;

function checkIntervalMs() {
  const raw = process.env.CHECK_INTERVAL_HOURS;
  if (raw === undefined || raw.trim() === '') return DEFAULT_CHECK_INTERVAL_HOURS * 60 * 60 * 1000;
  const hours = Number(raw);
  if (!isFinite(hours) || hours <= 0) {
    console.error(`Invalid CHECK_INTERVAL_HOURS "${raw}", using ${DEFAULT_CHECK_INTERVAL_HOURS} hour(s)`);
    return DEFAULT_CHECK_INTERVAL_HOURS * 60 * 60 * 1000;
  }
  return Math.min(Math.max(hours * 60 * 60 * 1000, 60 * 1000), MAX_INTERVAL_MS);
}

function truncate(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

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

  const title = truncate(`${game.title ?? 'Free game'}`, MAX_TITLE_LENGTH);
  const embed = new EmbedBuilder()
    .setColor('#0099ff')
    .setTitle(title)
    .setURL(url)
    .setAuthor({ name: title, iconURL: thumbnail, url })
    .setTimestamp();
  if (game.description) {
    embed.setDescription(truncate(`${game.description}`, MAX_DESCRIPTION_LENGTH));
  }
  if (thumbnail) {
    embed.setThumbnail(thumbnail).setImage(thumbnail);
  }
  return embed;
}

function embedLength(embed: EmbedBuilder) {
  const { title = '', description = '', author } = embed.data;
  return title.length + description.length + (author?.name.length ?? 0);
}

// Groups embeds into messages that stay within Discord's per-message limits.
function toMessages<T extends { embed: EmbedBuilder }>(items: T[]): T[][] {
  const messages: T[][] = [];
  let current: T[] = [];
  let chars = 0;
  for (const item of items) {
    const length = embedLength(item.embed);
    if (current.length > 0 && (current.length === MAX_EMBEDS_PER_MESSAGE || chars + length > MAX_EMBED_CHARS_PER_MESSAGE)) {
      messages.push(current);
      current = [];
      chars = 0;
    }
    current.push(item);
    chars += length;
  }
  if (current.length > 0) messages.push(current);
  return messages;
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

    const posted = pruneEndedGiveaways(loadPostedGames());
    const newGames = freeGames.filter(g => !(g.promotionKey in posted));
    savePostedGames(posted);

    if (newGames.length === 0) {
      console.log("No new free Games")
      return;
    }

    // Build each embed separately so one game with bad data can't block the others.
    const toPost: { game: FreeGame, embed: EmbedBuilder }[] = [];
    for (const game of newGames) {
      try {
        toPost.push({ game, embed: buildEmbed(game.game) });
      } catch (err) {
        // The same data would fail again next check, so record it as handled.
        console.error(`Skipping "${game.game?.title}", could not build its embed:`, err);
        posted[game.promotionKey] = game.endDate;
        savePostedGames(posted);
      }
    }

    let postedCount = 0;
    for (const message of toMessages(toPost)) {
      try {
        await channel.send({ embeds: message.map(m => m.embed) });
      } catch (err) {
        // Not recorded, so these games are retried on the next check.
        console.error(`Failed to post ${message.map(m => `"${m.game.game.title}"`).join(', ')}:`, err);
        continue;
      }
      message.forEach(m => { posted[m.game.promotionKey] = m.game.endDate; });
      savePostedGames(posted);
      postedCount += message.length;
    }
    console.log(`Posted ${postedCount} of ${newGames.length} new free game(s)`);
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
  setInterval(checkForFreeGames, checkIntervalMs());
});

client.login(process.env.TOKEN);
