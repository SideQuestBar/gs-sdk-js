import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { envFromUrl, formatScore, SideQuest, SideQuestError, unwrap } from '../src/index';
import {
  BOARD,
  GOAL_ACHIEVEMENT,
  PLAIN_ACHIEVEMENT,
  startMockServer,
  TOKEN,
} from './mock-server';

const server = startMockServer();
afterAll(() => server.stop());

const env = () => ({
  SIDEQUEST_API_URL: `${server.apiUrl}/`,
  SIDEQUEST_TOKEN: TOKEN,
  SIDEQUEST_USERNAME: 'Reese',
  SIDEQUEST_PLAYER_ID: 'p1',
  SIDEQUEST_GAME_ID: 'racer',
  SIDEQUEST_LAUNCH_OPTION: '2',
  SIDEQUEST_LEADERBOARD: BOARD,
});

/** A token as the platform makes them; nobody checks the signature here. */
const jwt = (claims: object) => {
  const part = (json: object) => Buffer.from(JSON.stringify(json)).toString('base64url');
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part(claims)}.c2lnbmF0dXJl`;
};

beforeEach(() => {
  Object.assign(server.state, {
    requests: [],
    failNext: 0,
    delayMs: 0,
    best: null,
    progress: 0,
    unlocked: new Set(),
    screenshots: [],
  });
});

describe('environment', () => {
  test('reads what the station set', () => {
    const sq = new SideQuest({ env: env() });
    expect(sq.available).toBe(true);
    expect(sq.apiUrl).toBe(server.apiUrl);
    expect(sq.player).toEqual({ id: 'p1', name: 'Reese' });
    expect(sq.playerName).toBe('Reese');
    expect(sq.gameId).toBe('racer');
    expect(sq.launchOption).toBe(2);
    expect(sq.leaderboardId).toBe(BOARD);
  });

  test('a test token says who it is for, without the other variables', () => {
    const token = jwt({ sub: 'p7', name: 'Zoë 🎮', game: 'racer', knd: 'dev' });
    const sq = new SideQuest({ env: { SIDEQUEST_API_URL: server.apiUrl, SIDEQUEST_TOKEN: token } });
    expect(sq.player).toEqual({ id: 'p7', name: 'Zoë 🎮' });
    expect(sq.gameId).toBe('racer');
    // What the station set wins.
    expect(new SideQuest({ env: { ...env(), SIDEQUEST_TOKEN: token } }).playerName).toBe('Reese');
    for (const guest of [jwt({ game: 'racer', knd: 'station' }), 'test-token', 'a.b.c', 'a.bnVsbA.c'])
      expect(new SideQuest({ env: {}, token: guest }).player).toBeNull();
  });

  test('away from a station nothing is sent', async () => {
    const sq = new SideQuest({ env: {}, fetch: () => Promise.reject(new Error('called')) });
    expect(sq.available).toBe(false);
    expect(sq.player).toBeNull();
    for (const result of [
      await sq.me(),
      await sq.submitScore(10),
      await sq.unlockAchievement(PLAIN_ACHIEVEMENT),
      await sq.uploadScreenshot(new Uint8Array([0x89, 0x50, 0x4e, 0x47])),
    ]) {
      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe('unavailable');
    }
  });

  test('a browser game takes them from the URL', () => {
    expect(
      envFromUrl('https://game.test/index.html?sidequest_game_id=racer#sidequest_token=abc'),
    ).toEqual({ SIDEQUEST_GAME_ID: 'racer', SIDEQUEST_TOKEN: 'abc' });
    expect(envFromUrl('not a url at all ://')).toEqual({});
  });
});

describe('leaderboards', () => {
  test('submits to the launch option leaderboard and reads it back', async () => {
    const sq = new SideQuest({ env: env() });
    const score = unwrap(await sq.submitScore(1200, { detail: 'Skyline', metadata: { laps: 3 } }));
    expect(score).toMatchObject({ stored: true, improved: ['day', 'all'], rank: { day: 1 } });
    const page = unwrap(await sq.leaderboard({ period: 'all', limit: 5 }));
    expect(page.me?.score).toBe(1200);
    expect(page.me?.detail).toBe('Skyline');
    expect(page.me?.metadata).toEqual({ laps: 3 });
    expect(page.periodKey).toBe('all');
    expect(server.state.requests.at(-1)).toBe(`GET /leaderboards/${BOARD}?period=all&limit=5`);
    expect(unwrap(await sq.leaderboards())[0]?.id).toBe(BOARD);
  });

  test('an API error comes back with its code', async () => {
    const seen: SideQuestError[] = [];
    const sq = new SideQuest({ env: env(), onError: (e) => seen.push(e) });
    const refused = await sq.submitScore(5_000_000);
    expect(refused.ok).toBe(false);
    expect(refused.error).toBeInstanceOf(SideQuestError);
    expect(refused.error).toMatchObject({ code: 'score_refused', status: 400 });
    expect((await sq.leaderboard({ period: 'year' })).error?.code).toBe('period_not_enabled');
    expect(seen.map((e) => e.code)).toEqual(['score_refused', 'period_not_enabled']);
    expect(() => unwrap(refused)).toThrow(SideQuestError);
  });

  test('refuses locally what the API would refuse', async () => {
    const sq = new SideQuest({ env: { ...env(), SIDEQUEST_LEADERBOARD: undefined } });
    expect((await sq.submitScore(10)).error?.code).toBe('no_leaderboard');
    expect((await sq.submitScore(Number.NaN, { leaderboard: BOARD })).error?.code).toBe(
      'score_refused',
    );
    expect(server.state.requests).toEqual([]);
  });
});

describe('achievements', () => {
  test('an unlock is only sent once', async () => {
    const sq = new SideQuest({ env: env() });
    expect(unwrap(await sq.unlockAchievement(PLAIN_ACHIEVEMENT)).newlyUnlocked).toBe(true);
    const again = unwrap(await sq.unlockAchievement(PLAIN_ACHIEVEMENT));
    expect(again).toMatchObject({ unlocked: true, newlyUnlocked: false });
    expect(server.state.requests).toHaveLength(1);
  });

  test('progress is only sent when it grows', async () => {
    const sq = new SideQuest({ env: env() });
    expect(unwrap(await sq.setAchievementProgress(GOAL_ACHIEVEMENT, 37)).progress).toBe(37);
    expect(unwrap(await sq.setAchievementProgress(GOAL_ACHIEVEMENT, 20)).progress).toBe(37);
    expect(server.state.requests).toHaveLength(1);
    const done = unwrap(await sq.setAchievementProgress(GOAL_ACHIEVEMENT, 100));
    expect(done).toMatchObject({ unlocked: true, newlyUnlocked: true });
    expect(unwrap(await sq.setAchievementProgress(GOAL_ACHIEVEMENT, 150)).newlyUnlocked).toBe(false);
    expect(server.state.requests).toHaveLength(2);
    const list = unwrap(await sq.achievements());
    expect(list.find((a) => a.id === GOAL_ACHIEVEMENT)).toMatchObject({
      unlocked: true,
      progress: 100,
      goal: 100,
    });
  });

  test('a test token behaves like a station, but stores nothing', async () => {
    const dry = startMockServer({ stored: false });
    const sq = new SideQuest({ env: { ...env(), SIDEQUEST_API_URL: dry.apiUrl } });
    expect(unwrap(await sq.unlockAchievement(PLAIN_ACHIEVEMENT))).toMatchObject({
      stored: false,
      newlyUnlocked: true,
    });
    expect(unwrap(await sq.unlockAchievement(PLAIN_ACHIEVEMENT))).toMatchObject({
      stored: false,
      unlocked: true,
      newlyUnlocked: false,
    });
    expect(dry.state.requests).toHaveLength(1);
    dry.stop();
  });

  test('an unlock called every frame is one request, and one new unlock', async () => {
    const sq = new SideQuest({ env: env() });
    server.state.delayMs = 20;
    const results = await Promise.all(
      Array.from({ length: 60 }, () => sq.unlockAchievement(PLAIN_ACHIEVEMENT)),
    );
    expect(server.state.requests).toHaveLength(1);
    expect(results.every((r) => r.ok && r.data.unlocked)).toBe(true);
    expect(results.filter((r) => r.ok && r.data.newlyUnlocked)).toHaveLength(1);
  });

  test('progress reported during a request goes out once, as the highest', async () => {
    const sq = new SideQuest({ env: env() });
    server.state.delayMs = 20;
    const values = [1, 2, 60, 3, 100, 40];
    const results = await Promise.all(
      values.map((progress) => sq.setAchievementProgress(GOAL_ACHIEVEMENT, progress)),
    );
    expect(server.state.requests).toHaveLength(2);
    expect(results.map((r) => r.ok && r.data.progress)).toEqual([1, 100, 100, 100, 100, 100]);
    expect(results.filter((r) => r.ok && r.data.newlyUnlocked)).toHaveLength(1);
    // An unlock asks for more than any progress does.
    const both = new SideQuest({ env: env() });
    Object.assign(server.state, { requests: [], progress: 0, unlocked: new Set() });
    await Promise.all([
      both.setAchievementProgress(GOAL_ACHIEVEMENT, 5),
      both.unlockAchievement(GOAL_ACHIEVEMENT),
      both.setAchievementProgress(GOAL_ACHIEVEMENT, 6),
    ]);
    expect(server.state.requests).toEqual([
      `POST /achievements/${GOAL_ACHIEVEMENT}/progress`,
      `POST /achievements/${GOAL_ACHIEVEMENT}/unlock`,
    ]);
  });

  test('what the platform refused is not asked again at once', async () => {
    const seen: string[] = [];
    const sq = new SideQuest({ env: env(), onError: (e) => seen.push(e.code) });
    for (let i = 0; i < 3; i++)
      expect((await sq.unlockAchievement('nope')).error?.code).toBe('not_found');
    expect(server.state.requests).toHaveLength(1);
    expect(seen).toEqual(['not_found']);
    // No goal: progress is refused, an unlock is not.
    await sq.setAchievementProgress(PLAIN_ACHIEVEMENT, 3);
    expect((await sq.unlockAchievement(PLAIN_ACHIEVEMENT)).ok).toBe(true);
  });

  test('a failure that may pass is sent again by the next call', async () => {
    const sq = new SideQuest({ env: env(), retries: 0 });
    server.state.failNext = 1;
    expect((await sq.unlockAchievement(PLAIN_ACHIEVEMENT)).error?.code).toBe('http_503');
    // Neither is a proxy's "not found" the platform's.
    let proxied = 0;
    const behindProxy = new SideQuest({
      env: env(),
      fetch: (url, init) =>
        proxied++ ? fetch(url, init) : Promise.resolve(new Response('404 page', { status: 404 })),
    });
    expect((await behindProxy.unlockAchievement(PLAIN_ACHIEVEMENT)).error?.code).toBe('http_404');
    expect((await behindProxy.unlockAchievement(PLAIN_ACHIEVEMENT)).ok).toBe(true);
    expect((await sq.unlockAchievement(PLAIN_ACHIEVEMENT)).ok).toBe(true);
  });

  test('calls made during a request share its failure', async () => {
    const sq = new SideQuest({ env: env(), retries: 0 });
    server.state.delayMs = 20;
    server.state.failNext = 1;
    const results = await Promise.all(
      Array.from({ length: 20 }, () => sq.unlockAchievement(PLAIN_ACHIEVEMENT)),
    );
    expect(results.map((r) => r.error?.code)).toEqual(Array(20).fill('http_503'));
    expect(server.state.requests).toHaveLength(1);
  });

  test('errors', async () => {
    const sq = new SideQuest({ env: env() });
    expect((await sq.unlockAchievement('nope')).error).toMatchObject({
      code: 'not_found',
      status: 404,
    });
    expect((await sq.setAchievementProgress(PLAIN_ACHIEVEMENT, 3)).error?.code).toBe('no_goal');
    expect((await sq.setAchievementProgress(GOAL_ACHIEVEMENT, 1.5)).error?.code).toBe(
      'bad_request',
    );
  });
});

describe('screenshots', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

  test('uploads bytes with the right content type', async () => {
    const sq = new SideQuest({ env: env() });
    expect(unwrap(await sq.uploadScreenshot(png))).toEqual({
      stored: true,
      id: 'shot-1',
      format: 'png',
    });
    await sq.uploadScreenshot(new Blob([png], { type: 'image/png' }));
    await sq.uploadScreenshot(png.buffer);
    expect(server.state.screenshots).toEqual([
      { type: 'image/png', size: 11 },
      { type: 'image/png', size: 11 },
      { type: 'image/png', size: 11 },
    ]);
    expect((await sq.uploadScreenshot(new Uint8Array([1, 2, 3]))).error?.code).toBe(
      'not_an_image',
    );
  });

  test('captures a canvas', async () => {
    const sq = new SideQuest({ env: env() });
    const canvas = {
      convertToBlob: async (o?: { type?: string }) => new Blob([png], { type: o?.type }),
    };
    expect((await sq.screenshotCanvas(canvas, { type: 'image/png' })).ok).toBe(true);
    const element = {
      toBlob: (done: (b: Blob | null) => void, type?: string) => done(new Blob([png], { type })),
    };
    expect((await sq.screenshotCanvas(element)).ok).toBe(true);
    // A browser that can't write the type asked for makes a PNG, and says so.
    const pngOnly = { convertToBlob: async () => new Blob([png], { type: 'image/png' }) };
    expect((await sq.screenshotCanvas(pngOnly, { type: 'image/webp' })).ok).toBe(true);
    expect(server.state.screenshots.map((s) => s.type)).toEqual([
      'image/png',
      'image/jpeg',
      'image/png',
    ]);
    expect((await sq.screenshotCanvas({})).error?.code).toBe('not_an_image');
  });

  test('an empty image is not sent', async () => {
    const sq = new SideQuest({ env: env() });
    for (const nothing of [new Uint8Array(0), new ArrayBuffer(0), new Blob([])])
      expect((await sq.uploadScreenshot(nothing)).error?.code).toBe('not_an_image');
    expect(server.state.requests).toEqual([]);
  });
});

describe('transport', () => {
  test('retries when the platform is briefly away', async () => {
    const sq = new SideQuest({ env: env() });
    server.state.failNext = 1;
    expect((await sq.submitScore(10)).ok).toBe(true);
    expect(server.state.requests).toHaveLength(2);
  });

  test('gives up after the retries, and never retries a screenshot', async () => {
    const sq = new SideQuest({ env: env(), retries: 1 });
    server.state.failNext = 5;
    expect((await sq.me()).error).toMatchObject({ code: 'http_503', status: 503 });
    expect(server.state.requests).toHaveLength(2);
    await sq.uploadScreenshot(new Uint8Array([0xff, 0xd8, 0xff]));
    expect(server.state.requests).toHaveLength(3);
  });

  test('a dead connection and a slow one are told apart', async () => {
    const dead = new SideQuest({
      env: { ...env(), SIDEQUEST_API_URL: 'http://127.0.0.1:9/api/game/v1' },
      retries: 0,
    });
    expect((await dead.me()).error?.code).toBe('network');
    const slow = new SideQuest({
      env: env(),
      retries: 0,
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) =>
          init!.signal!.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
    });
    expect((await slow.me()).error?.code).toBe('timeout');
    // A picture takes longer than that to send.
    const uploading = new SideQuest({ env: env(), timeoutMs: 20 });
    server.state.delayMs = 60;
    expect((await uploading.uploadScreenshot(new Uint8Array([0xff, 0xd8, 0xff]))).ok).toBe(true);
  });

  test("an answer that isn't the API's never throws", async () => {
    for (const body of ['', 'null', '[]', '"ok"', '<html>Sign in to the wifi</html>']) {
      const sq = new SideQuest({ env: env(), fetch: async () => new Response(body) });
      for (const result of [
        await sq.me(),
        await sq.leaderboards(),
        await sq.leaderboard(),
        await sq.submitScore(1),
        await sq.achievements(),
        await sq.unlockAchievement(PLAIN_ACHIEVEMENT),
      ])
        expect(result.error).toMatchObject({ code: 'bad_response', status: 200 });
      const error = new SideQuest({
        env: env(),
        fetch: async () => new Response(body, { status: 404 }),
      });
      expect((await error.me()).error?.code).toBe('http_404');
    }
  });

  test('a logger that throws breaks nothing', async () => {
    const sq = new SideQuest({
      env: env(),
      onError: () => {
        throw new Error('logger');
      },
    });
    expect((await sq.submitScore(Number.NaN)).error?.code).toBe('score_refused');
    expect((await sq.unlockAchievement('nope')).error?.code).toBe('not_found');
  });

  test('a wrong token', async () => {
    const sq = new SideQuest({ env: { ...env(), SIDEQUEST_TOKEN: 'wrong' } });
    expect((await sq.me()).error).toMatchObject({ code: 'token_invalid', status: 401 });
  });
});

describe('formatScore', () => {
  test('numbers and times', () => {
    expect(formatScore(12345, { format: 'number', decimals: 0, unit: 'pts' })).toBe('12,345 pts');
    expect(formatScore(3.14159, { format: 'number', decimals: 2, unit: '' })).toBe('3.14');
    expect(formatScore(62345, { format: 'time', decimals: 3, unit: '' })).toBe('1:02.345');
    expect(formatScore(59999.6, { format: 'time', decimals: 0, unit: '' })).toBe('0:59');
    expect(formatScore(3_723_400, { format: 'time', decimals: 1, unit: '' })).toBe('1:02:03.4');
    expect(formatScore(2.5, { format: 'number', decimals: 0, unit: '' })).toBe('3');
    expect(formatScore(1234.5, { format: 'number', decimals: 1, unit: 'm' }, 'de')).toBe('1.234,5 m');
  });
});
