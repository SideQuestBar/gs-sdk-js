// A stand-in for the SideQuest game API, close enough to test the SDK against.
import type { Achievement, AchievementResult, Leaderboard } from '../src/index';

export const TOKEN = 'test-token';
export const BOARD = 'b3177276-dd67-406d-aa14-94e7e814ed2a';
export const GOAL_ACHIEVEMENT = '5f0c5b0e-6f3a-4a52-9d53-0b9e5f1b7a11';
export const PLAIN_ACHIEVEMENT = '9d2f8a44-1c0b-4f0e-8a67-3f1d2c4b5e66';

const board: Leaderboard = {
  id: BOARD,
  name: 'High score',
  description: '',
  order: 'desc',
  format: 'number',
  decimals: 0,
  unit: 'pts',
  periods: ['day', 'all'],
  minScore: 0,
  maxScore: 1_000_000,
};

const error = (status: number, code: string, statusMessage: string) =>
  Response.json(
    { error: true, statusCode: status, statusMessage, message: statusMessage, data: { code } },
    { status },
  );

export function startMockServer(options: { stored?: boolean } = {}) {
  const stored = options.stored ?? true;
  const state = {
    requests: [] as string[],
    /** Answer this many requests with a 503 first. */
    failNext: 0,
    /** Wait this long before answering. */
    delayMs: 0,
    best: null as number | null,
    detail: null as string | null,
    metadata: null as unknown,
    progress: 0,
    unlocked: new Set<string>(),
    screenshots: [] as { type: string; size: number }[],
  };

  const achievement = (id: string, goal: number | null): AchievementResult => ({
    stored,
    unlocked: state.unlocked.has(id),
    newlyUnlocked: false,
    unlockedAt: state.unlocked.has(id) ? '2026-12-17T15:10:21.146Z' : null,
    progress: goal === null ? 0 : state.progress,
    goal,
  });

  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const path = url.pathname.replace(/^\/api\/game\/v1/, '');
      state.requests.push(`${request.method} ${path}${url.search}`);
      if (state.delayMs > 0) await Bun.sleep(state.delayMs);
      if (state.failNext > 0) {
        state.failNext--;
        return new Response('Service unavailable', { status: 503 });
      }
      if (request.headers.get('authorization') !== `Bearer ${TOKEN}`)
        return error(401, 'token_invalid', 'Invalid game token');

      if (request.method === 'GET' && path === '/me')
        return Response.json({
          game: { id: 'g1', slug: 'racer', title: 'Racer' },
          player: { id: 'p1', name: 'Reese' },
          playerSessionEnded: null,
          launchOption: 1,
          testMode: !stored,
          expiresAt: '2027-01-01T00:00:00.000Z',
        });
      if (request.method === 'GET' && path === '/leaderboards')
        return Response.json({ leaderboards: [board] });
      if (request.method === 'GET' && path === `/leaderboards/${BOARD}`) {
        const period = url.searchParams.get('period') ?? 'day';
        if (!board.periods.includes(period as 'day'))
          return error(400, 'period_not_enabled', 'This leaderboard does not keep that period');
        const me =
          state.best === null
            ? null
            : {
                rank: 1,
                playerId: 'p1',
                name: 'Reese',
                score: state.best,
                achievedAt: '2026-12-17T15:10:07.195Z',
                detail: state.detail,
                metadata: state.metadata,
                me: true,
              };
        return Response.json({
          leaderboard: board,
          period,
          periodKey: url.searchParams.get('key') ?? (period === 'all' ? 'all' : '2026-12-17'),
          total: me ? 1 : 0,
          entries: me ? [me] : [],
          me,
        });
      }
      if (request.method === 'POST' && path === `/leaderboards/${BOARD}/scores`) {
        const body = (await request.json()) as { score: number; detail?: string; metadata?: unknown };
        if (body.score > board.maxScore!)
          return error(400, 'score_refused', "The score is above this leaderboard's maximum.");
        const improved = state.best === null || body.score > state.best;
        if (improved && stored) {
          state.best = body.score;
          state.detail = body.detail ?? null;
          state.metadata = body.metadata ?? null;
        }
        const best = improved ? body.score : state.best!;
        return Response.json({
          stored,
          score: body.score,
          improved: improved ? ['day', 'all'] : [],
          best: { day: best, all: best },
          rank: { day: 1, all: 1 },
        });
      }
      if (request.method === 'GET' && path === '/achievements') {
        const list: Achievement[] = [
          {
            id: PLAIN_ACHIEVEMENT,
            name: 'First win',
            description: 'Win a race.',
            hidden: false,
            icon: null,
            ...achievement(PLAIN_ACHIEVEMENT, null),
          },
          {
            id: GOAL_ACHIEVEMENT,
            name: 'Collector',
            description: 'Collect 100 coins.',
            hidden: true,
            icon: 'https://example.test/icon.png',
            ...achievement(GOAL_ACHIEVEMENT, 100),
          },
        ];
        return Response.json({ achievements: list });
      }
      const unlock = /^\/achievements\/([^/]+)\/(unlock|progress)$/.exec(path);
      if (request.method === 'POST' && unlock) {
        const [, id, action] = unlock as unknown as [string, string, string];
        if (id !== PLAIN_ACHIEVEMENT && id !== GOAL_ACHIEVEMENT)
          return error(404, 'not_found', 'Achievement not found');
        const goal = id === GOAL_ACHIEVEMENT ? 100 : null;
        const was = state.unlocked.has(id);
        if (action === 'progress') {
          if (goal === null) return error(400, 'no_goal', 'This achievement has no goal');
          const body = (await request.json()) as { progress: number };
          const progress = Math.max(state.progress, body.progress);
          if (stored) state.progress = progress;
          if (progress >= goal && stored) state.unlocked.add(id);
          return Response.json({
            ...achievement(id, goal),
            progress,
            unlocked: was || progress >= goal,
            newlyUnlocked: !was && progress >= goal,
          });
        }
        if (stored) state.unlocked.add(id);
        return Response.json({
          ...achievement(id, goal),
          unlocked: true,
          newlyUnlocked: !was,
          unlockedAt: '2026-12-17T15:10:21.146Z',
        });
      }
      if (request.method === 'POST' && path === '/screenshots') {
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (bytes[0] !== 0x89 && bytes[0] !== 0xff && bytes[0] !== 0x52)
          return error(400, 'not_an_image', 'Not a PNG, JPEG or WebP image');
        state.screenshots.push({
          type: request.headers.get('content-type') ?? '',
          size: bytes.length,
        });
        return Response.json({ stored, id: stored ? 'shot-1' : null, format: 'png' });
      }
      return error(404, 'not_found', 'Not found');
    },
  });

  return {
    state,
    apiUrl: `http://localhost:${server.port}/api/game/v1`,
    stop: () => server.stop(true),
  };
}
