/**
 * SideQuest game SDK for JavaScript and TypeScript.
 *
 * Talks to the SideQuest game API from a game running on a SideQuest game
 * station: leaderboards, achievements, screenshots and the signed-in player.
 * Works wherever `fetch` does: Bun, Node 18+, Deno, Electron, NW.js, browsers.
 *
 * No call ever throws or rejects: each one resolves to a {@link Result}.
 * Away from a station (no token) every call resolves to an `unavailable`
 * error without touching the network, so the same build runs anywhere.
 *
 * @packageDocumentation
 */

/** A ranking a leaderboard can keep. */
export type Period = 'day' | 'month' | 'year' | 'all';

/** `desc`: the highest score wins. `asc`: the lowest (a lap time). */
export type LeaderboardOrder = 'desc' | 'asc';

/** `number`: shown as is. `time`: the score is milliseconds, shown as `1:02.345`. */
export type LeaderboardFormat = 'number' | 'time';

export interface Leaderboard {
  id: string;
  name: string;
  description: string;
  order: LeaderboardOrder;
  format: LeaderboardFormat;
  /** Fraction digits shown: of the number, or of the seconds of a time. */
  decimals: number;
  unit: string;
  /** The rankings this leaderboard keeps, in order. */
  periods: Period[];
  /** Scores outside `minScore`..`maxScore` are refused. */
  minScore: number | null;
  maxScore: number | null;
}

export interface LeaderboardEntry<Metadata = unknown> {
  rank: number;
  playerId: string;
  name: string;
  score: number;
  /** ISO 8601. */
  achievedAt: string;
  /** The short text shown next to the score, if the game sent one. */
  detail: string | null;
  /** What the game sent with the score. */
  metadata: Metadata | null;
  /** Whether this is the signed-in player's entry. */
  me: boolean;
}

export interface LeaderboardPage<Metadata = unknown> {
  leaderboard: Leaderboard;
  period: Period;
  /** `2026-12-17`, `2026-12`, `2026` or `all`. */
  periodKey: string;
  /** How many players are ranked. */
  total: number;
  entries: LeaderboardEntry<Metadata>[];
  /** The signed-in player's entry wherever it ranks; `null` for a guest or without a score. */
  me: LeaderboardEntry<Metadata> | null;
}

export interface ScoreResult {
  /** `false` with a test token or in a preview: checked and ranked, not kept. */
  stored: boolean;
  score: number;
  /** The rankings where this score is the player's new best. */
  improved: Period[];
  /** The player's best in each ranking, this score included. */
  best: Partial<Record<Period, number>>;
  /** The place of that best in each ranking. */
  rank: Partial<Record<Period, number>>;
}

export interface Achievement {
  id: string;
  name: string;
  description: string;
  /** Secret until unlocked. The game always gets the real name and description. */
  hidden: boolean;
  /** The progress that unlocks it, or `null` when it is unlocked directly. */
  goal: number | null;
  /** URL of its 256 × 256 icon. */
  icon: string | null;
  unlocked: boolean;
  unlockedAt: string | null;
  progress: number;
}

export interface AchievementResult {
  /** `false` with a test token or in a preview. */
  stored: boolean;
  unlocked: boolean;
  /** Unlocked by this call (`false` when it already was). */
  newlyUnlocked: boolean;
  unlockedAt: string | null;
  progress: number;
  goal: number | null;
}

export interface ScreenshotResult {
  /** `false` with a test token or in a preview. */
  stored: boolean;
  id: string | null;
  format: 'jpg' | 'png' | 'webp';
}

export interface Player {
  id: string;
  name: string;
}

/** Who and what the token is for, as the platform sees it. */
export interface Me {
  game: { id: string; slug: string; title: string };
  /** `null` for a guest, or once the player signed out. */
  player: Player | null;
  /** Why the token no longer acts for its player, when they signed out. */
  playerSessionEnded: string | null;
  launchOption: number | null;
  /** Test tokens and previews: nothing is stored. */
  testMode: boolean;
  expiresAt: string;
}

/**
 * What went wrong. `code` is the API's `data.code`, or one of the SDK's own:
 * `unavailable` (no token: not on a station), `network`, `timeout`,
 * `no_leaderboard` (no id given and the launch option has none).
 */
export type ErrorCode =
  | 'unavailable'
  | 'network'
  | 'timeout'
  | 'no_leaderboard'
  | 'bad_request'
  | 'score_refused'
  | 'period_not_enabled'
  | 'bad_period_key'
  | 'no_goal'
  | 'not_an_image'
  | 'token_missing'
  | 'token_invalid'
  | 'token_expired'
  | 'token_revoked'
  | 'player_session_ended'
  | 'no_player'
  | 'not_found'
  | 'too_large'
  | 'rate_limited'
  | (string & {});

export class SideQuestError extends Error {
  override readonly name = 'SideQuestError';
  constructor(
    readonly code: ErrorCode,
    message: string,
    /** The HTTP status, or 0 when no answer came. */
    readonly status = 0,
  ) {
    super(message);
  }
}

/** The outcome of a call: `data` when `ok`, `error` otherwise. */
export type Result<T> =
  | { readonly ok: true; readonly data: T; readonly error?: undefined }
  | { readonly ok: false; readonly data?: undefined; readonly error: SideQuestError };

/** For those who prefer exceptions: the data of a result, or its error thrown. */
export function unwrap<T>(result: Result<T>): T {
  if (result.ok) return result.data;
  throw result.error;
}

/** The `SIDEQUEST_*` variables a station starts the game with. */
export interface SideQuestEnv {
  SIDEQUEST_API_URL?: string;
  SIDEQUEST_TOKEN?: string;
  SIDEQUEST_USERNAME?: string;
  SIDEQUEST_PLAYER_ID?: string;
  SIDEQUEST_GAME_ID?: string;
  SIDEQUEST_LAUNCH_OPTION?: string;
  SIDEQUEST_LEADERBOARD?: string;
}

/** The part of `fetch` the SDK uses. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface SideQuestOptions {
  /** Where the variables come from. Default: `process.env`, then the page's URL in a browser. */
  env?: SideQuestEnv;
  /** Overrides `SIDEQUEST_API_URL`. */
  apiUrl?: string;
  /** Overrides `SIDEQUEST_TOKEN`. */
  token?: string;
  /** Give up on a request after this long. Default 10 000 ms. */
  timeoutMs?: number;
  /** Extra attempts after a network error, a timeout or a 5xx answer. Default 2. */
  retries?: number;
  /** Called with every failed call but `unavailable` ones: a place to log. */
  onError?: (error: SideQuestError) => void;
  /** Default: the global `fetch`. */
  fetch?: FetchLike;
}

export interface LeaderboardQuery {
  /** Default: the launch option's leaderboard (`SIDEQUEST_LEADERBOARD`). */
  leaderboard?: string;
  /** Default: the leaderboard's first ranking. */
  period?: Period;
  /** An earlier day, month or year: `2026-12-16`, `2026-11`, `2025`. */
  key?: string;
  /** 1 to 100, default 10. */
  limit?: number;
  offset?: number;
}

export interface SubmitScoreOptions {
  /** Default: the launch option's leaderboard (`SIDEQUEST_LEADERBOARD`). */
  leaderboard?: string;
  /**
   * A short text about the run (the car, the character), shown in parentheses
   * next to the score. Cut to 64 characters.
   */
  detail?: string;
  /** Any JSON up to 1 KiB, kept with the player's best and returned with it. */
  metadata?: unknown;
}

export interface AchievementOptions {
  /** `false` when the game shows its own "unlocked" message. Default `true`. */
  notify?: boolean;
}

export type ImageData = Blob | ArrayBuffer | ArrayBufferView;

/** Anything with `toBlob` (a canvas element) or `convertToBlob` (an OffscreenCanvas). */
export interface CanvasLike {
  toBlob?: (callback: (blob: Blob | null) => void, type?: string, quality?: number) => void;
  convertToBlob?: (options?: { type?: string; quality?: number }) => Promise<Blob>;
}

const ENV_KEYS = [
  'SIDEQUEST_API_URL',
  'SIDEQUEST_TOKEN',
  'SIDEQUEST_USERNAME',
  'SIDEQUEST_PLAYER_ID',
  'SIDEQUEST_GAME_ID',
  'SIDEQUEST_LAUNCH_OPTION',
  'SIDEQUEST_LEADERBOARD',
] as const;

/**
 * The variables passed in a page's URL, for browser games: the script that
 * starts the browser appends them, lower-case, to the fragment (preferred: it
 * is never sent to a server) or the query string:
 * `index.html#sidequest_api_url=…&sidequest_token=…`.
 */
export function envFromUrl(url?: string | URL): SideQuestEnv {
  const env: SideQuestEnv = {};
  let parsed: URL;
  try {
    const href = url ?? (globalThis as { location?: { href?: string } }).location?.href;
    if (!href) return env;
    parsed = new URL(String(href), 'http://localhost');
  } catch {
    return env;
  }
  for (const params of [
    parsed.searchParams,
    new URLSearchParams(parsed.hash.replace(/^#/, '')),
  ]) {
    for (const key of ENV_KEYS) {
      const value = params.get(key.toLowerCase()) ?? params.get(key);
      if (value) env[key] = value;
    }
  }
  return env;
}

function defaultEnv(): SideQuestEnv {
  const processEnv = (globalThis as { process?: { env?: SideQuestEnv } }).process?.env;
  if (processEnv?.SIDEQUEST_TOKEN) return processEnv;
  const fromUrl = envFromUrl();
  return fromUrl.SIDEQUEST_TOKEN ? fromUrl : (processEnv ?? {});
}

const fail = <T>(code: ErrorCode, message: string, status = 0): Result<T> => ({
  ok: false,
  error: new SideQuestError(code, message, status),
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function sniffContentType(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return 'image/png';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45)
    return 'image/webp';
  return null;
}

interface Request {
  method: 'GET' | 'POST';
  path: string;
  body?: BodyInit;
  contentType?: string;
  retries: number;
}

export class SideQuest {
  /** `SIDEQUEST_API_URL` without a trailing slash, or `''`. */
  readonly apiUrl: string;
  /** Whether the game has a token: `false` away from a station. */
  readonly available: boolean;
  /** The signed-in player, or `null` for a guest (and away from a station). */
  readonly player: Player | null;
  /** The game's id (its package folder name), or `null`. */
  readonly gameId: string | null;
  /** The launch option the player picked (1, 2, …), or `null`. */
  readonly launchOption: number | null;
  /** The id of the leaderboard the launch option shows, or `null`. */
  readonly leaderboardId: string | null;

  readonly #token: string;
  readonly #timeoutMs: number;
  readonly #retries: number;
  readonly #onError?: (error: SideQuestError) => void;
  readonly #fetch: FetchLike;
  /** What the platform already has, so that repeating an unlock costs nothing. */
  readonly #achieved = new Map<string, AchievementResult>();

  constructor(options: SideQuestOptions = {}) {
    const env = options.env ?? defaultEnv();
    this.apiUrl = (options.apiUrl ?? env.SIDEQUEST_API_URL ?? '').replace(/\/+$/, '');
    this.#token = options.token ?? env.SIDEQUEST_TOKEN ?? '';
    this.available = this.apiUrl !== '' && this.#token !== '';
    this.player =
      env.SIDEQUEST_PLAYER_ID && env.SIDEQUEST_USERNAME
        ? { id: env.SIDEQUEST_PLAYER_ID, name: env.SIDEQUEST_USERNAME }
        : null;
    this.gameId = env.SIDEQUEST_GAME_ID || null;
    const option = Number.parseInt(env.SIDEQUEST_LAUNCH_OPTION ?? '', 10);
    this.launchOption = Number.isInteger(option) ? option : null;
    this.leaderboardId = env.SIDEQUEST_LEADERBOARD || null;
    this.#timeoutMs = options.timeoutMs ?? 10_000;
    this.#retries = Math.max(0, options.retries ?? 2);
    this.#onError = options.onError;
    this.#fetch = options.fetch ?? ((url, init) => fetch(url, init));
  }

  /** The signed-in player's name, or `null` for a guest. */
  get playerName(): string | null {
    return this.player?.name ?? null;
  }

  /** Who and what the token is for: a quick check that everything is set up. */
  me(): Promise<Result<Me>> {
    return this.#request({ method: 'GET', path: '/me', retries: this.#retries });
  }

  /** Every leaderboard of the game. */
  async leaderboards(): Promise<Result<Leaderboard[]>> {
    const result = await this.#request<{ leaderboards: Leaderboard[] }>({
      method: 'GET',
      path: '/leaderboards',
      retries: this.#retries,
    });
    return result.ok ? { ok: true, data: result.data.leaderboards } : result;
  }

  /** One page of a leaderboard, with the player's own entry. */
  leaderboard<Metadata = unknown>(
    query: LeaderboardQuery = {},
  ): Promise<Result<LeaderboardPage<Metadata>>> {
    const id = query.leaderboard ?? this.leaderboardId;
    if (!id) return this.#noLeaderboard();
    const params = new URLSearchParams();
    if (query.period) params.set('period', query.period);
    if (query.key) params.set('key', query.key);
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    if (query.offset) params.set('offset', String(query.offset));
    const search = params.toString();
    return this.#request({
      method: 'GET',
      path: `/leaderboards/${encodeURIComponent(id)}${search && `?${search}`}`,
      retries: this.#retries,
    });
  }

  /**
   * Submits a score for the signed-in player. Only their best per ranking is
   * kept, so send every score: the answer says where it improved.
   * A time is sent in milliseconds.
   */
  submitScore(score: number, options: SubmitScoreOptions = {}): Promise<Result<ScoreResult>> {
    const id = options.leaderboard ?? this.leaderboardId;
    if (!id) return this.#noLeaderboard();
    if (typeof score !== 'number' || !Number.isFinite(score))
      return this.#local('score_refused', 'The score must be a finite number.');
    let body: string;
    try {
      body = JSON.stringify({ score, detail: options.detail, metadata: options.metadata });
    } catch {
      return this.#local('score_refused', 'metadata must be JSON.');
    }
    return this.#request({
      method: 'POST',
      path: `/leaderboards/${encodeURIComponent(id)}/scores`,
      body,
      contentType: 'application/json',
      retries: this.#retries,
    });
  }

  /** The game's achievements with the player's progress, secret ones included. */
  async achievements(): Promise<Result<Achievement[]>> {
    const result = await this.#request<{ achievements: Achievement[] }>({
      method: 'GET',
      path: '/achievements',
      retries: this.#retries,
    });
    return result.ok ? { ok: true, data: result.data.achievements } : result;
  }

  /**
   * Unlocks an achievement for the signed-in player. Call it whenever the
   * condition is met: once the platform has it, repeating the call answers
   * from memory without a request.
   */
  async unlockAchievement(
    id: string,
    options: AchievementOptions = {},
  ): Promise<Result<AchievementResult>> {
    const known = this.#achieved.get(id);
    if (known?.unlocked) return { ok: true, data: { ...known, newlyUnlocked: false } };
    return this.#achievement(id, 'unlock', options.notify === false ? { notify: false } : {});
  }

  /**
   * Reports progress towards an achievement with a goal: the total so far,
   * not the increase. Reaching the goal unlocks it. A value that isn't higher
   * than the last one sent is answered from memory without a request.
   */
  async setAchievementProgress(
    id: string,
    progress: number,
    options: AchievementOptions = {},
  ): Promise<Result<AchievementResult>> {
    if (!Number.isInteger(progress) || progress < 0)
      return this.#local('bad_request', 'progress must be a whole number, 0 or more.');
    const known = this.#achieved.get(id);
    if (known && (known.unlocked || progress <= known.progress))
      return { ok: true, data: { ...known, newlyUnlocked: false } };
    return this.#achievement(id, 'progress', {
      progress,
      ...(options.notify === false && { notify: false }),
    });
  }

  /**
   * Saves an image (PNG, JPEG or WebP, up to 16 MiB) to the signed-in
   * player's gallery, like a screenshot taken with the controller's Share
   * button. At most 10 a minute per player.
   */
  async uploadScreenshot(
    image: ImageData,
    options: { contentType?: string } = {},
  ): Promise<Result<ScreenshotResult>> {
    let contentType = options.contentType ?? (image instanceof Blob ? image.type : '');
    let body: BodyInit;
    if (image instanceof Blob) body = image;
    else {
      const bytes = ArrayBuffer.isView(image)
        ? new Uint8Array(image.buffer, image.byteOffset, image.byteLength)
        : new Uint8Array(image);
      contentType ||= sniffContentType(bytes) ?? '';
      body = bytes as unknown as BodyInit;
    }
    // Never retried: a second attempt could save the picture twice.
    return this.#request({
      method: 'POST',
      path: '/screenshots',
      body,
      contentType: contentType || 'application/octet-stream',
      retries: 0,
    });
  }

  /**
   * Saves what a canvas shows to the player's gallery. A WebGL canvas must be
   * captured in the frame it was drawn (right after rendering), unless its
   * context was created with `preserveDrawingBuffer`.
   */
  async screenshotCanvas(
    canvas: CanvasLike,
    options: { type?: 'image/jpeg' | 'image/png' | 'image/webp'; quality?: number } = {},
  ): Promise<Result<ScreenshotResult>> {
    if (!this.available) return this.#unavailable();
    const type = options.type ?? 'image/jpeg';
    const quality = options.quality ?? 0.9;
    let blob: Blob | null = null;
    try {
      if (canvas.convertToBlob) blob = await canvas.convertToBlob({ type, quality });
      else if (canvas.toBlob)
        blob = await new Promise<Blob | null>((resolve) => canvas.toBlob!(resolve, type, quality));
    } catch {
      blob = null;
    }
    if (!blob) return this.#local('not_an_image', 'The canvas could not be captured.');
    return this.uploadScreenshot(blob, { contentType: type });
  }

  async #achievement(
    id: string,
    action: 'unlock' | 'progress',
    body: object,
  ): Promise<Result<AchievementResult>> {
    const result = await this.#request<AchievementResult>({
      method: 'POST',
      path: `/achievements/${encodeURIComponent(id)}/${action}`,
      body: JSON.stringify(body),
      contentType: 'application/json',
      retries: this.#retries,
    });
    // A test token stores nothing, so there is nothing to remember.
    if (result.ok && result.data.stored) this.#achieved.set(id, result.data);
    return result;
  }

  #unavailable<T>(): Result<T> {
    return fail('unavailable', 'No SideQuest token: the game was not started by a station.');
  }

  #local<T>(code: ErrorCode, message: string): Promise<Result<T>> {
    const result = this.available ? fail<T>(code, message) : this.#unavailable<T>();
    if (!result.ok && this.available) this.#onError?.(result.error);
    return Promise.resolve(result);
  }

  #noLeaderboard<T>(): Promise<Result<T>> {
    return this.#local(
      'no_leaderboard',
      'No leaderboard id given, and this launch option has none (SIDEQUEST_LEADERBOARD).',
    );
  }

  async #request<T>(request: Request): Promise<Result<T>> {
    if (!this.available) return this.#unavailable();
    for (let attempt = 0; ; attempt++) {
      const result = await this.#once<T>(request);
      if (result.ok) return result;
      const { code, status } = result.error;
      const transient = code === 'network' || code === 'timeout' || status >= 500;
      if (!transient || attempt >= request.retries) {
        try {
          this.#onError?.(result.error);
        } catch {
          // A logger must not break the game.
        }
        return result;
      }
      await sleep(400 * 3 ** attempt);
    }
  }

  async #once<T>(request: Request): Promise<Result<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);
    try {
      const response = await this.#fetch(this.apiUrl + request.path, {
        method: request.method,
        headers: {
          Authorization: `Bearer ${this.#token}`,
          Accept: 'application/json',
          ...(request.contentType && { 'Content-Type': request.contentType }),
        },
        body: request.body,
        signal: controller.signal,
      });
      const text = await response.text();
      let json: unknown;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = undefined;
      }
      if (response.ok && json !== undefined) return { ok: true, data: json as T };
      const body = (json ?? {}) as {
        statusMessage?: string;
        message?: string;
        data?: { code?: string };
      };
      return fail(
        body.data?.code ?? `http_${response.status}`,
        body.statusMessage ?? body.message ?? `HTTP ${response.status}`,
        response.status,
      );
    } catch (cause) {
      return controller.signal.aborted
        ? fail('timeout', `No answer within ${this.#timeoutMs} ms.`)
        : fail('network', cause instanceof Error ? cause.message : 'The request failed.');
    } finally {
      clearTimeout(timer);
    }
  }
}

function formatTime(ms: number, decimals: number): string {
  const sign = ms < 0 ? '-' : '';
  const abs = Math.abs(ms);
  // Truncated, like a stopwatch: 59.9996 s never shows as 1:00.000.
  const units = Math.floor(abs / 10 ** (3 - decimals));
  const fraction = decimals > 0 ? units % 10 ** decimals : 0;
  const totalSecs = Math.floor(abs / 1000);
  const h = Math.floor(totalSecs / 3600);
  const m = Math.floor((totalSecs % 3600) / 60);
  const ss = String(totalSecs % 60).padStart(2, '0');
  const frac = decimals > 0 ? `.${String(fraction).padStart(decimals, '0')}` : '';
  return h > 0 ? `${sign}${h}:${String(m).padStart(2, '0')}:${ss}${frac}` : `${sign}${m}:${ss}${frac}`;
}

/**
 * A score as SideQuest shows it: `12,345 pts` for a number, `1:02.345` for a
 * time. Pass the leaderboard it belongs to.
 */
export function formatScore(
  score: number,
  leaderboard: Pick<Leaderboard, 'format' | 'decimals' | 'unit'>,
  locale = 'en',
): string {
  const decimals = Math.min(Math.max(Math.trunc(leaderboard.decimals), 0), 3);
  if (leaderboard.format === 'time') return formatTime(score, decimals);
  const n = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(score);
  const unit = leaderboard.unit.trim();
  return unit ? `${n} ${unit}` : n;
}

let shared: SideQuest | undefined;

/**
 * A client made from the environment the first time it is used:
 * `await sidequest.submitScore(1200)`.
 */
export const sidequest: SideQuest = new Proxy({} as SideQuest, {
  get(_target, property) {
    shared ??= new SideQuest();
    const value = Reflect.get(shared, property, shared);
    return typeof value === 'function' ? value.bind(shared) : value;
  },
});

export default sidequest;
