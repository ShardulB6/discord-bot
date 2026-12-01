import { checkForFreeGames, type Env } from './check.ts';

// Runs on the schedule in wrangler.jsonc. There's no fetch handler: the Worker has nothing to serve.
export default {
  async scheduled(_controller, env) {
    await checkForFreeGames(env);
  },
} satisfies ExportedHandler<Env>;
