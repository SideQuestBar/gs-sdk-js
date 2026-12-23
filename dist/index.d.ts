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
    game: {
        id: string;
        slug: string;
        title: string;
    };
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
export type ErrorCode = 'unavailable' | 'network' | 'timeout' | 'bad_response' | 'no_leaderboard' | 'bad_request' | 'score_refused' | 'period_not_enabled' | 'bad_period_key' | 'no_goal' | 'not_an_image' | 'token_missing' | 'token_invalid' | 'token_expired' | 'token_revoked' | 'player_session_ended' | 'no_player' | 'not_found' | 'too_large' | 'rate_limited' | 'storage_full' | (string & {});
export declare class SideQuestError extends Error {
    readonly code: ErrorCode;
    /** The HTTP status, or 0 when no answer came. */
    readonly status: number;
    readonly name = "SideQuestError";
    constructor(code: ErrorCode, message: string, 
    /** The HTTP status, or 0 when no answer came. */
    status?: number);
}
/** The outcome of a call: `data` when `ok`, `error` otherwise. */
export type Result<T> = {
    readonly ok: true;
    readonly data: T;
    readonly error?: undefined;
} | {
    readonly ok: false;
    readonly data?: undefined;
    readonly error: SideQuestError;
};
/** For those who prefer exceptions: the data of a result, or its error thrown. */
export declare function unwrap<T>(result: Result<T>): T;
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
    convertToBlob?: (options?: {
        type?: string;
        quality?: number;
    }) => Promise<Blob>;
}
/**
 * The variables passed in a page's URL, for browser games: the script that
 * starts the browser appends them, lower-case, to the fragment (preferred: it
 * is never sent to a server) or the query string:
 * `index.html#sidequest_api_url=…&sidequest_token=…`.
 */
export declare function envFromUrl(url?: string | URL): SideQuestEnv;
export declare class SideQuest {
    #private;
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
    constructor(options?: SideQuestOptions);
    /** The signed-in player's name, or `null` for a guest. */
    get playerName(): string | null;
    /** Who and what the token is for: a quick check that everything is set up. */
    me(): Promise<Result<Me>>;
    /** Every leaderboard of the game. */
    leaderboards(): Promise<Result<Leaderboard[]>>;
    /** One page of a leaderboard, with the player's own entry. */
    leaderboard<Metadata = unknown>(query?: LeaderboardQuery): Promise<Result<LeaderboardPage<Metadata>>>;
    /**
     * Submits a score for the signed-in player. Only their best per ranking is
     * kept, so send every score: the answer says where it improved.
     * A time is sent in milliseconds.
     */
    submitScore(score: number, options?: SubmitScoreOptions): Promise<Result<ScoreResult>>;
    /** The game's achievements with the player's progress, secret ones included. */
    achievements(): Promise<Result<Achievement[]>>;
    /**
     * Unlocks an achievement for the signed-in player. Call it whenever the
     * condition is met, every frame if that is simplest: it is sent once, then
     * answered from memory.
     */
    unlockAchievement(id: string, options?: AchievementOptions): Promise<Result<AchievementResult>>;
    /**
     * Reports progress towards an achievement with a goal: the total so far,
     * not the increase. Reaching the goal unlocks it. Call it as often as you
     * like: a value that isn't higher than the last one is answered from memory.
     */
    setAchievementProgress(id: string, progress: number, options?: AchievementOptions): Promise<Result<AchievementResult>>;
    /**
     * Saves an image (PNG, JPEG or WebP, up to 16 MiB) to the signed-in
     * player's gallery, like a screenshot taken with the controller's Share
     * button. At most 10 a minute per player.
     */
    uploadScreenshot(image: ImageData, options?: {
        contentType?: string;
    }): Promise<Result<ScreenshotResult>>;
    /**
     * Saves what a canvas shows to the player's gallery. A WebGL canvas must be
     * captured in the frame it was drawn (right after rendering), unless its
     * context was created with `preserveDrawingBuffer`.
     */
    screenshotCanvas(canvas: CanvasLike, options?: {
        type?: 'image/jpeg' | 'image/png' | 'image/webp';
        quality?: number;
    }): Promise<Result<ScreenshotResult>>;
}
/**
 * A score as SideQuest shows it: `12,345 pts` for a number, `1:02.345` for a
 * time. Pass the leaderboard it belongs to.
 */
export declare function formatScore(score: number, leaderboard: Pick<Leaderboard, 'format' | 'decimals' | 'unit'>, locale?: string): string;
/**
 * A client made from the environment the first time it is used:
 * `await sidequest.submitScore(1200)`.
 */
export declare const sidequest: SideQuest;
export default sidequest;
