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
 * `bad_response` (an answer that isn't the API's: a proxy, a login page),
 * `no_leaderboard` (no id given and the launch option has none).
 */
export type ErrorCode =
  | 'unavailable'
  | 'network'
  | 'timeout'
  | 'bad_response'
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
  | 'storage_full'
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
  /**
   * Give up on an attempt after this long. Default 10 000 ms. A screenshot has
   * a minute.
   */
  timeoutMs?: number;
  /** Extra attempts after a network error, a timeout or a 5xx answer. Default 2. */
  retries?: number;
  /** Called with everything that failed but `unavailable` calls: a place to log. */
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
  detail?: string | null;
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
  let processEnv: SideQuestEnv = {};
  try {
    processEnv = (globalThis as { process?: { env?: SideQuestEnv } }).process?.env ?? {};
    if (processEnv.SIDEQUEST_TOKEN) return processEnv;
  } catch {
    // Deno without --allow-env.
    processEnv = {};
  }
  const fromUrl = envFromUrl();
  return fromUrl.SIDEQUEST_TOKEN ? fromUrl : processEnv;
}

/**
 * Who the token says it is for, which fills in the variables that aren't set: a
 * test token comes without the player's id, a browser game without most of them.
 * Null when it can't be read; whether it is valid is for the platform to say.
 */
function readToken(token: string): { sub?: string; name?: string; game?: string } | null {
  try {
    const payload = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
    const claims: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return isObject(claims) ? claims : null;
  } catch {
    return null;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> & object =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const fail = <T>(code: ErrorCode, message: string, status = 0): Result<T> => ({
  ok: false,
  error: new SideQuestError(code, message, status),
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function sniffContentType(bytes: Uint8Array): string | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return 'image/png';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45)
    return 'image/webp';
  return undefined;
}

interface Request {
  method: 'GET' | 'POST';
  path: string;
  body?: BodyInit;
  contentType?: string;
  retries: number;
  timeoutMs?: number;
}

/** A picture takes longer to send than the rest. */
const UPLOAD_TIMEOUT_MS = 60_000;

/** How long an achievement the platform refused isn't asked about again. */
const REFUSED_MS = 60_000;

/** A request about one achievement that is on its way. */
interface Report {
  /** The progress it brings; `Infinity` for an unlock. */
  progress: number;
  /** The most that calls made since then asked for. */
  highest: number;
  result: Promise<Result<AchievementResult>>;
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
  // What the platform answered about each achievement and what is on its way,
  // so that calls made every frame don't become a request every frame.
  readonly #achieved = new Map<string, AchievementResult>();
  readonly #refused = new Map<string, { error: SideQuestError; until: number }>();
  readonly #reports = new Map<string, Report>();

  constructor(options: SideQuestOptions = {}) {
    const env = options.env ?? defaultEnv();
    this.apiUrl = (options.apiUrl ?? env.SIDEQUEST_API_URL ?? '').replace(/\/+$/, '');
    this.#token = options.token ?? env.SIDEQUEST_TOKEN ?? '';
    this.available = this.apiUrl !== '' && this.#token !== '';
    const claims = readToken(this.#token);
    const playerId = env.SIDEQUEST_PLAYER_ID || claims?.sub;
    this.player = playerId
      ? { id: playerId, name: env.SIDEQUEST_USERNAME || claims?.name || '' }
      : null;
    this.gameId = env.SIDEQUEST_GAME_ID || claims?.game || null;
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
    return result.ok ? { ok: true, data: result.data.leaderboards ?? [] } : result;
  }

  /** One page of a leaderboard, with the player's own entry. */
  async leaderboard<Metadata = unknown>(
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
  async submitScore(
    score: number,
    options: SubmitScoreOptions = {},
  ): Promise<Result<ScoreResult>> {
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
    return result.ok ? { ok: true, data: result.data.achievements ?? [] } : result;
  }

  /**
   * Unlocks an achievement for the signed-in player. Call it whenever the
   * condition is met, every frame if that is simplest: it is sent once, then
   * answered from memory.
   */
  async unlockAchievement(
    id: string,
    options: AchievementOptions = {},
  ): Promise<Result<AchievementResult>> {
    return this.#report(id, Infinity, options.notify !== false);
  }

  /**
   * Reports progress towards an achievement with a goal: the total so far,
   * not the increase. Reaching the goal unlocks it. Call it as often as you
   * like: a value that isn't higher than the last one is answered from memory.
   */
  async setAchievementProgress(
    id: string,
    progress: number,
    options: AchievementOptions = {},
  ): Promise<Result<AchievementResult>> {
    if (!Number.isInteger(progress) || progress < 0)
      return this.#local('bad_request', 'progress must be a whole number, 0 or more.');
    return this.#report(id, progress, options.notify !== false);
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
    let contentType = options.contentType;
    let body: Blob | Uint8Array<ArrayBuffer>;
    if (image instanceof Blob) {
      body = image;
      contentType ||= image.type;
    } else {
      body = (
        ArrayBuffer.isView(image)
          ? new Uint8Array(image.buffer, image.byteOffset, image.byteLength)
          : new Uint8Array(image)
      ) as Uint8Array<ArrayBuffer>;
      contentType ||= sniffContentType(body);
    }
    if ((body instanceof Blob ? body.size : body.length) === 0)
      return this.#local('not_an_image', 'The image is empty.');
    // Never retried: a second attempt could save the picture twice.
    return this.#request({
      method: 'POST',
      path: '/screenshots',
      body,
      contentType: contentType || 'application/octet-stream',
      retries: 0,
      timeoutMs: Math.max(this.#timeoutMs, UPLOAD_TIMEOUT_MS),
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
    // Its own type: a browser that can't write the one asked for makes a PNG.
    return this.uploadScreenshot(blob);
  }

  /**
   * There is never more than one request per achievement on its way. Calls that
   * ask for no more than it does share its answer; the others wait for it, and
   * then go out as one, with the highest progress.
   */
  async #report(
    id: string,
    progress: number,
    notify: boolean,
  ): Promise<Result<AchievementResult>> {
    if (!this.available) return this.#unavailable();
    const known = this.#achieved.get(id);
    if (known && (known.unlocked || progress <= known.progress))
      return { ok: true, data: { ...known, newlyUnlocked: false } };
    const path = `/achievements/${encodeURIComponent(id)}/${progress === Infinity ? 'unlock' : 'progress'}`;
    const refused = this.#refused.get(path);
    if (refused && performance.now() < refused.until) return { ok: false, error: refused.error };

    const current = this.#reports.get(id);
    if (!current) {
      const result = this.#sendReport(id, path, progress, notify);
      this.#reports.set(id, { progress, highest: 0, result });
      return result;
    }
    if (progress <= current.progress) {
      const result = await current.result;
      return result.ok ? { ok: true, data: { ...result.data, newlyUnlocked: false } } : result;
    }
    current.highest = Math.max(current.highest, progress);
    await current.result;
    return this.#report(id, current.highest, notify);
  }

  async #sendReport(
    id: string,
    path: string,
    progress: number,
    notify: boolean,
  ): Promise<Result<AchievementResult>> {
    const result = await this.#request<AchievementResult>({
      method: 'POST',
      path,
      body: JSON.stringify({
        ...(progress !== Infinity && { progress }),
        ...(!notify && { notify }),
      }),
      contentType: 'application/json',
      retries: this.#retries,
    });
    this.#reports.delete(id);
    if (result.ok) this.#achieved.set(id, result.data);
    else {
      const { error } = result;
      // The API's own refusal, not a proxy's: asking again would change nothing.
      if (error.status >= 400 && error.status < 500 && !error.code.startsWith('http_'))
        this.#refused.set(path, { error, until: performance.now() + REFUSED_MS });
    }
    return result;
  }

  #unavailable<T>(): Result<T> {
    return fail('unavailable', 'No SideQuest token: the game was not started by a station.');
  }

  /** A failure to answer with, once it was logged. */
  #failed<T>(error: SideQuestError): Result<T> {
    try {
      this.#onError?.(error);
    } catch {
      // A logger must not break the game.
    }
    return { ok: false, error };
  }

  /** Refuses a call the platform needn't be asked about. */
  #local<T>(code: ErrorCode, message: string): Result<T> {
    return this.available ? this.#failed(new SideQuestError(code, message)) : this.#unavailable();
  }

  #noLeaderboard<T>(): Result<T> {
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
      if (!transient || attempt >= request.retries) return this.#failed(result.error);
      await sleep(400 * 3 ** attempt);
    }
  }

  async #once<T>(request: Request): Promise<Result<T>> {
    const timeoutMs = request.timeoutMs ?? this.#timeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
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
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      if (response.ok)
        return isObject(json)
          ? { ok: true, data: json as T }
          : fail('bad_response', 'The answer was not what the SDK expects.', response.status);
      const body: { statusMessage?: string; message?: string; data?: { code?: string } } =
        isObject(json) ? json : {};
      return fail(
        body.data?.code ?? `http_${response.status}`,
        body.statusMessage ?? body.message ?? `HTTP ${response.status}`,
        response.status,
      );
    } catch (cause) {
      return controller.signal.aborted
        ? fail('timeout', `No answer within ${timeoutMs} ms.`)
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

/** Kept, since making one takes many times longer than using it. */
const numberFormats = new Map<string, Intl.NumberFormat>();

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
  const key = `${locale} ${decimals}`;
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    numberFormats.set(key, format);
  }
  const n = format.format(score);
  const unit = leaderboard.unit.trim();
  return unit ? `${n} ${unit}` : n;
}

let client: SideQuest | undefined;

/**
 * A client made from the environment the first time it is used:
 * `await sidequest.submitScore(1200)`.
 */
export const sidequest: SideQuest = /* @__PURE__ */ new Proxy({} as SideQuest, {
  get(_target, property) {
    client ??= new SideQuest();
    const value = Reflect.get(client, property, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});

export default sidequest;
