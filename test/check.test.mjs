// Runs the Worker's check against fake stores, a fake Discord webhook and a fake KV namespace.
// Node runs the TypeScript source directly (type stripping), so no build step is needed.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { checkForFreeGames } from '../src/check.ts';

const TOKEN = 'T'.repeat(68);
const WEBHOOK_URL = `https://discord.com/api/webhooks/123456789012345678/${TOKEN}`;
const DAY = 24 * 60 * 60 * 1000;
const future = new Date(Date.now() + 3 * DAY);
const past = new Date(Date.now() - 60 * 60 * 1000);

// --- fake store data ---------------------------------------------------------------------------

const epicGame = (id, title, extra = {}) => ({
  id, title, productSlug: id, description: `${title} description`,
  keyImages: [{ type: 'Thumbnail', url: `https://img.example/${id}.jpg` }],
  price: { totalPrice: { discountPrice: 0, originalPrice: 1999 } },
  promotions: { promotionalOffers: [{ promotionalOffers: [
    { startDate: '2026-11-26T16:00:00.000Z', endDate: future.toISOString(), discountSetting: { discountPercentage: 0 } },
  ] }] },
  ...extra,
});

const steamOption = (final, original, end = future) => ({
  packageid: 1, final_price_in_cents: final === null ? null : String(final),
  original_price_in_cents: original === null ? null : String(original),
  active_discounts: end ? [{ discount_end_date: Math.floor(end.getTime() / 1000) }] : [],
});
const steamItem = (appid, name, best, extra = {}) => ({
  success: 1, appid, name, store_url_path: `app/${appid}/${name}`,
  basic_info: { short_description: `${name} description` },
  assets: { asset_url_format: `steam/apps/${appid}/\${FILENAME}?t=1`, header: 'abc/header.jpg' },
  best_purchase_option: best, purchase_options: best ? [best] : [], ...extra,
});

const gogProduct = (id, title, final, base) => ({
  id, title, slug: title.toLowerCase(), storeLink: `https://www.gog.com/en/game/${title.toLowerCase()}`,
  coverHorizontal: `https://images.gog-statics.com/${id}.png`,
  price: { finalMoney: { amount: final }, baseMoney: { amount: base } },
});

function defaultStores() {
  return {
    epic: [
      { id: 'malformed', price: null },
      epicGame('epic1', 'EpicFree'),
      epicGame('epic2', 'EpicPaid', { price: { totalPrice: { discountPrice: 999, originalPrice: 1999 } } }),
    ],
    steamSearch: [10, 20, 30, 40, 50, 10].map(id => `<a data-ds-itemkey="App_${id}">`).join('') + '<a data-ds-itemkey="Sub_99">',
    steamItems: [
      steamItem(10, 'SteamFree', steamOption(0, 1999)),
      // The free option is a companion package, not the game itself.
      steamItem(20, 'SteamCompanionFree', steamOption(999, 1999), { purchase_options: [steamOption(999, 1999), steamOption(0, 199)] }),
      steamItem(30, 'SteamEnded', steamOption(0, 999, past)),
      steamItem(40, 'SteamFreeToPlay', undefined, { is_free: true, purchase_options: [steamOption(0, 499)] }),
      steamItem(50, 'SteamNullPrice', steamOption(null, 999)),
    ],
    gog: [
      gogProduct('1', 'GogFree', '0.00', '9.99'),
      gogProduct('1', 'GogFree', '0.00', '9.99'), // listed twice
      gogProduct('2', 'GogFreeToPlay', '0.00', '0.00'),
      gogProduct('3', 'GogBlankPrice', '', '9.99'),
    ],
  };
}

// --- fakes ---------------------------------------------------------------------------------------

let stores, discord, kv, fetchedUrls;

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input);
  fetchedUrls.push(url.href);
  if (url.hostname === 'discord.com') {
    const body = JSON.parse(init.body);
    discord.requests.push({ url, body });
    const reply = discord.replies.shift();
    if (reply?.throws) throw reply.throws;
    if (reply?.raw !== undefined) return new Response(reply.raw, { status: reply.status, headers: reply.headers });
    if (reply) return json(reply.body ?? {}, reply.status, reply.headers);
    discord.posted.push(body.embeds[0]);
    return json({ id: String(discord.posted.length) }, 200, discord.okHeaders);
  }
  if (url.hostname.endsWith('epicgames.com')) {
    if (stores.epicFails) return json({}, 503);
    return json({ data: { Catalog: { searchStore: { elements: stores.epic } } } });
  }
  if (url.hostname === 'store.steampowered.com') {
    if (stores.steamFails) throw new TypeError('fetch failed');
    return json({ results_html: stores.steamSearch });
  }
  if (url.hostname === 'api.steampowered.com') {
    const ids = JSON.parse(url.searchParams.get('input_json')).ids.map(i => i.appid);
    return json({ response: { store_items: stores.steamItems.filter(item => ids.includes(item.appid)) } });
  }
  if (url.hostname === 'catalog.gog.com') return json({ products: stores.gog });
  throw new Error(`unexpected request to ${url.href}`);
};

function fakeKv(initial) {
  const data = new Map(initial === undefined ? [] : [['posted-games', JSON.stringify(initial)]]);
  return {
    writes: 0,
    failReads: false,
    async get(key) {
      if (this.failReads) throw new Error('KV unavailable');
      return data.has(key) ? data.get(key) : null;
    },
    async put(key, value) { this.writes++; data.set(key, value); },
    record() { return data.has('posted-games') ? JSON.parse(data.get('posted-games')) : undefined; },
  };
}

const env = (overrides = {}) => ({ POSTED_GAMES: kv, DISCORD_WEBHOOK_URL: WEBHOOK_URL, ...overrides });
const postedTitles = () => discord.posted.map(e => e.title);

beforeEach(() => {
  stores = defaultStores();
  discord = { requests: [], posted: [], replies: [] };
  kv = fakeKv();
  fetchedUrls = [];
});

// --- tests -------------------------------------------------------------------------------------

test('posts each new free game once, as its own message, and records it', async () => {
  await checkForFreeGames(env());
  assert.deepEqual(postedTitles(), ['EpicFree', 'SteamFree', 'GogFree']);

  const record = kv.record();
  assert.deepEqual(Object.keys(record).sort(), ['epic1:2026-11-26T16:00:00.000Z', 'gog:1', 'steam:10']);
  // Epic keeps its original unprefixed key format; Steam's real end date is used.
  assert.equal(record['steam:10'], new Date(Math.floor(future.getTime() / 1000) * 1000).toISOString());
  // GOG has no end date: remembered for 30 days, rounded up to a whole day.
  assert.equal(Date.parse(record['gog:1']) % DAY, 0);

  for (const { url, body } of discord.requests) {
    assert.equal(url.searchParams.get('wait'), 'true');
    assert.deepEqual(body.allowed_mentions, { parse: [] });
    assert.equal(body.embeds.length, 1);
  }
});

test('builds embeds with the store, link, image and end date', async () => {
  await checkForFreeGames(env());
  const steam = discord.posted.find(e => e.title === 'SteamFree');
  assert.equal(steam.author.name, 'Free on Steam');
  assert.equal(steam.url, 'https://store.steampowered.com/app/10/SteamFree');
  assert.equal(steam.image.url, 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/10/abc/header.jpg?t=1');
  assert.match(steam.description, /^Free to keep until <t:\d+:f>\n\nSteamFree description$/);
  const gog = discord.posted.find(e => e.title === 'GogFree');
  assert.equal(gog.author.name, 'Free on GOG');
  assert.equal(gog.description, undefined);
});

test('a second run posts nothing and leaves the record untouched', async () => {
  await checkForFreeGames(env());
  const writes = kv.writes;
  const record = kv.record();
  discord.posted = [];
  await checkForFreeGames(env());
  assert.deepEqual(postedTitles(), []);
  assert.equal(kv.writes, writes);
  assert.deepEqual(kv.record(), record);
});

test('a giveaway that ended moments ago is not posted again', async () => {
  // The store still lists it, but its end has just passed; it's within the one-day grace period.
  const endedJustNow = new Date(Date.now() - 1000).toISOString();
  kv = fakeKv({ 'epic1:2026-11-26T16:00:00.000Z': endedJustNow, 'steam:10': endedJustNow, 'gog:1': endedJustNow });
  await checkForFreeGames(env());
  assert.deepEqual(postedTitles(), []);
});

test('giveaways that ended over a day ago are dropped from the record', async () => {
  kv = fakeKv({ 'old:giveaway': new Date(Date.now() - 2 * DAY).toISOString() });
  await checkForFreeGames(env());
  assert.equal('old:giveaway' in kv.record(), false);
});

test('a store that fails does not stop the others', async () => {
  stores.steamFails = true;
  stores.epicFails = true;
  await checkForFreeGames(env());
  assert.deepEqual(postedTitles(), ['GogFree']);
});

test('a game Discord rejects is skipped and recorded, and the rest still post', async () => {
  discord.replies = [{ status: 400, body: { message: 'Invalid Form Body', code: 50035 } }];
  await checkForFreeGames(env());
  assert.deepEqual(postedTitles(), ['SteamFree', 'GogFree']);
  assert.ok('epic1:2026-11-26T16:00:00.000Z' in kv.record());
});

test('a broken webhook fails the run, records nothing, and keeps the token out of the error', async () => {
  discord.replies = [{ status: 404, body: { message: 'Unknown Webhook', code: 10015 } }];
  await assert.rejects(checkForFreeGames(env()), err => {
    assert.equal(err.message, 'Discord responded with HTTP 404: Unknown Webhook');
    assert.equal(String(err.stack).includes(TOKEN), false);
    return true;
  });
  assert.equal(discord.requests.length, 1); // stopped after the first failure
  assert.equal(kv.record(), undefined); // so every game is tried again next run
});

test('waits and retries when Discord rate limits', async () => {
  discord.replies = [{ status: 429, body: { message: 'You are being rate limited.', retry_after: 0.01 } }];
  await checkForFreeGames(env());
  assert.deepEqual(postedTitles(), ['EpicFree', 'SteamFree', 'GogFree']);
});

test('a missing or wrong webhook URL fails before contacting anything', async () => {
  for (const value of [
    undefined, '', 'https://example.com/api/webhooks/1/abc', `http://discord.com/api/webhooks/1/${TOKEN}`,
    `https://user:pass@discord.com/api/webhooks/1/${TOKEN}`, `https://discord.com:8443/api/webhooks/1/${TOKEN}`,
  ]) {
    await assert.rejects(checkForFreeGames(env({ DISCORD_WEBHOOK_URL: value })), /DISCORD_WEBHOOK_URL/);
  }
  assert.deepEqual(fetchedUrls, []);
});

test('a failed KV read fails the run instead of re-posting everything', async () => {
  kv.failReads = true;
  await assert.rejects(checkForFreeGames(env()), /KV unavailable/);
  assert.deepEqual(postedTitles(), []);
});

test('a corrupt record starts fresh', async () => {
  kv = fakeKv();
  await kv.put('posted-games', 'not json');
  await checkForFreeGames(env());
  assert.deepEqual(postedTitles(), ['EpicFree', 'SteamFree', 'GogFree']);
});

test('saves the record once per run, however many games it posts', async () => {
  // KV allows one write a second to a key, and a run posts several games faster than that.
  kv = fakeKv({ 'old:giveaway': new Date(Date.now() - 2 * DAY).toISOString() });
  const writesBefore = kv.writes;
  await checkForFreeGames(env());
  assert.equal(discord.posted.length, 3);
  assert.equal(kv.writes - writesBefore, 1);
});

test('games Discord accepted are recorded even when a later post fails', async () => {
  discord.replies = [undefined, { status: 503, body: { message: 'Service Unavailable' } }];
  await assert.rejects(checkForFreeGames(env()), /HTTP 503/);
  assert.deepEqual(postedTitles(), ['EpicFree']);
  assert.deepEqual(Object.keys(kv.record()), ['epic1:2026-11-26T16:00:00.000Z']);
});

test('skips Epic add-ons and entries without an id', async () => {
  stores.epic.push(epicGame('dlc1', 'EpicFreeAddOn', { offerType: 'ADD_ON' }), epicGame(undefined, 'EpicNoId'));
  await checkForFreeGames(env());
  assert.deepEqual(postedTitles(), ['EpicFree', 'SteamFree', 'GogFree']);
});

test('posts at most 10 games per run and the rest on the next', async () => {
  for (let i = 100; i < 112; i++) stores.gog.push(gogProduct(String(i), `Gog${i}`, '0.00', '4.99'));
  await checkForFreeGames(env());
  assert.equal(discord.posted.length, 10);
  discord.posted = [];
  await checkForFreeGames(env());
  assert.equal(discord.posted.length, 5);
  discord.posted = [];
  await checkForFreeGames(env());
  assert.equal(discord.posted.length, 0);
});

test('a network error reaching Discord keeps the token out of the error', async () => {
  discord.replies = [{ throws: new TypeError(`Fetch API cannot load: ${WEBHOOK_URL}?wait=true`) }];
  await assert.rejects(checkForFreeGames(env()), err => {
    assert.match(err.message, /^Couldn't reach Discord: TypeError: Fetch API cannot load: https:\/\/discord\.com\/api\/webhooks\/123456789012345678\/\[hidden\]/);
    assert.equal(String(err.stack).includes(TOKEN), false);
    return true;
  });
});

test("follows the Retry-After header on a rate limit that isn't JSON", async () => {
  discord.replies = [{ status: 429, raw: '<html>slow down</html>', headers: { 'Retry-After': '0.05' } }];
  const started = Date.now();
  await checkForFreeGames(env());
  assert.ok(Date.now() - started >= 45);
  assert.deepEqual(postedTitles(), ['EpicFree', 'SteamFree', 'GogFree']);
});

test('waits before the next post when a post used up the rate limit', async () => {
  discord.okHeaders = { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset-After': '0.05' };
  const started = Date.now();
  await checkForFreeGames(env());
  assert.equal(discord.posted.length, 3);
  assert.ok(Date.now() - started >= 140);
});

test('prices that are blank, whitespace or not numbers never count as free', async () => {
  stores.gog.push(gogProduct('4', 'GogSpacePrice', ' ', '9.99'), gogProduct('5', 'GogFalsePrice', false, '9.99'));
  stores.steamItems.push(steamItem(60, 'SteamSpacePrice', { ...steamOption(0, 999), final_price_in_cents: ' ' }));
  stores.steamSearch += '<a data-ds-itemkey="App_60">';
  await checkForFreeGames(env());
  assert.deepEqual(postedTitles(), ['EpicFree', 'SteamFree', 'GogFree']);
});

test('links to the store when a game has no page of its own', async () => {
  stores.epic = [epicGame('epic1', 'EpicNoSlug', { productSlug: undefined })];
  stores.gog = [{ ...gogProduct('1', 'GogNoLink', '0.00', '9.99'), storeLink: undefined, slug: undefined }];
  await checkForFreeGames(env());
  assert.equal(discord.posted.find(e => e.title === 'EpicNoSlug').url, 'https://store.epicgames.com/en-US/free-games');
  assert.equal(discord.posted.find(e => e.title === 'GogNoLink').url, 'https://www.gog.com/en/');
});
