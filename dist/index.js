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
export class SideQuestError extends Error {
    code;
    status;
    name = 'SideQuestError';
    constructor(code, message, 
    /** The HTTP status, or 0 when no answer came. */
    status = 0) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
/** For those who prefer exceptions: the data of a result, or its error thrown. */
export function unwrap(result) {
    if (result.ok)
        return result.data;
    throw result.error;
}
const ENV_KEYS = [
    'SIDEQUEST_API_URL',
    'SIDEQUEST_TOKEN',
    'SIDEQUEST_USERNAME',
    'SIDEQUEST_PLAYER_ID',
    'SIDEQUEST_GAME_ID',
    'SIDEQUEST_LAUNCH_OPTION',
    'SIDEQUEST_LEADERBOARD',
];
/**
 * The variables passed in a page's URL, for browser games: the script that
 * starts the browser appends them, lower-case, to the fragment (preferred: it
 * is never sent to a server) or the query string:
 * `index.html#sidequest_api_url=…&sidequest_token=…`.
 */
export function envFromUrl(url) {
    const env = {};
    let parsed;
    try {
        const href = url ?? globalThis.location?.href;
        if (!href)
            return env;
        parsed = new URL(String(href), 'http://localhost');
    }
    catch {
        return env;
    }
    for (const params of [
        parsed.searchParams,
        new URLSearchParams(parsed.hash.replace(/^#/, '')),
    ]) {
        for (const key of ENV_KEYS) {
            const value = params.get(key.toLowerCase()) ?? params.get(key);
            if (value)
                env[key] = value;
        }
    }
    return env;
}
function defaultEnv() {
    const processEnv = globalThis.process?.env;
    if (processEnv?.SIDEQUEST_TOKEN)
        return processEnv;
    const fromUrl = envFromUrl();
    return fromUrl.SIDEQUEST_TOKEN ? fromUrl : (processEnv ?? {});
}
const fail = (code, message, status = 0) => ({
    ok: false,
    error: new SideQuestError(code, message, status),
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function sniffContentType(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
        return 'image/jpeg';
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
        return 'image/png';
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45)
        return 'image/webp';
    return null;
}
export class SideQuest {
    /** `SIDEQUEST_API_URL` without a trailing slash, or `''`. */
    apiUrl;
    /** Whether the game has a token: `false` away from a station. */
    available;
    /** The signed-in player, or `null` for a guest (and away from a station). */
    player;
    /** The game's id (its package folder name), or `null`. */
    gameId;
    /** The launch option the player picked (1, 2, …), or `null`. */
    launchOption;
    /** The id of the leaderboard the launch option shows, or `null`. */
    leaderboardId;
    #token;
    #timeoutMs;
    #retries;
    #onError;
    #fetch;
    /** What the platform already has, so that repeating an unlock costs nothing. */
    #achieved = new Map();
    constructor(options = {}) {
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
    get playerName() {
        return this.player?.name ?? null;
    }
    /** Who and what the token is for: a quick check that everything is set up. */
    me() {
        return this.#request({ method: 'GET', path: '/me', retries: this.#retries });
    }
    /** Every leaderboard of the game. */
    async leaderboards() {
        const result = await this.#request({
            method: 'GET',
            path: '/leaderboards',
            retries: this.#retries,
        });
        return result.ok ? { ok: true, data: result.data.leaderboards } : result;
    }
    /** One page of a leaderboard, with the player's own entry. */
    leaderboard(query = {}) {
        const id = query.leaderboard ?? this.leaderboardId;
        if (!id)
            return this.#noLeaderboard();
        const params = new URLSearchParams();
        if (query.period)
            params.set('period', query.period);
        if (query.key)
            params.set('key', query.key);
        if (query.limit !== undefined)
            params.set('limit', String(query.limit));
        if (query.offset)
            params.set('offset', String(query.offset));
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
    submitScore(score, options = {}) {
        const id = options.leaderboard ?? this.leaderboardId;
        if (!id)
            return this.#noLeaderboard();
        if (typeof score !== 'number' || !Number.isFinite(score))
            return this.#local('score_refused', 'The score must be a finite number.');
        let body;
        try {
            body = JSON.stringify({ score, detail: options.detail, metadata: options.metadata });
        }
        catch {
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
    async achievements() {
        const result = await this.#request({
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
    async unlockAchievement(id, options = {}) {
        const known = this.#achieved.get(id);
        if (known?.unlocked)
            return { ok: true, data: { ...known, newlyUnlocked: false } };
        return this.#achievement(id, 'unlock', options.notify === false ? { notify: false } : {});
    }
    /**
     * Reports progress towards an achievement with a goal: the total so far,
     * not the increase. Reaching the goal unlocks it. A value that isn't higher
     * than the last one sent is answered from memory without a request.
     */
    async setAchievementProgress(id, progress, options = {}) {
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
    async uploadScreenshot(image, options = {}) {
        let contentType = options.contentType ?? (image instanceof Blob ? image.type : '');
        let body;
        if (image instanceof Blob)
            body = image;
        else {
            const bytes = ArrayBuffer.isView(image)
                ? new Uint8Array(image.buffer, image.byteOffset, image.byteLength)
                : new Uint8Array(image);
            contentType ||= sniffContentType(bytes) ?? '';
            body = bytes;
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
    async screenshotCanvas(canvas, options = {}) {
        if (!this.available)
            return this.#unavailable();
        const type = options.type ?? 'image/jpeg';
        const quality = options.quality ?? 0.9;
        let blob = null;
        try {
            if (canvas.convertToBlob)
                blob = await canvas.convertToBlob({ type, quality });
            else if (canvas.toBlob)
                blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
        }
        catch {
            blob = null;
        }
        if (!blob)
            return this.#local('not_an_image', 'The canvas could not be captured.');
        return this.uploadScreenshot(blob, { contentType: type });
    }
    async #achievement(id, action, body) {
        const result = await this.#request({
            method: 'POST',
            path: `/achievements/${encodeURIComponent(id)}/${action}`,
            body: JSON.stringify(body),
            contentType: 'application/json',
            retries: this.#retries,
        });
        // A test token stores nothing, so there is nothing to remember.
        if (result.ok && result.data.stored)
            this.#achieved.set(id, result.data);
        return result;
    }
    #unavailable() {
        return fail('unavailable', 'No SideQuest token: the game was not started by a station.');
    }
    #local(code, message) {
        const result = this.available ? fail(code, message) : this.#unavailable();
        if (!result.ok && this.available)
            this.#onError?.(result.error);
        return Promise.resolve(result);
    }
    #noLeaderboard() {
        return this.#local('no_leaderboard', 'No leaderboard id given, and this launch option has none (SIDEQUEST_LEADERBOARD).');
    }
    async #request(request) {
        if (!this.available)
            return this.#unavailable();
        for (let attempt = 0;; attempt++) {
            const result = await this.#once(request);
            if (result.ok)
                return result;
            const { code, status } = result.error;
            const transient = code === 'network' || code === 'timeout' || status >= 500;
            if (!transient || attempt >= request.retries) {
                try {
                    this.#onError?.(result.error);
                }
                catch {
                    // A logger must not break the game.
                }
                return result;
            }
            await sleep(400 * 3 ** attempt);
        }
    }
    async #once(request) {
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
            let json;
            try {
                json = text ? JSON.parse(text) : null;
            }
            catch {
                json = undefined;
            }
            if (response.ok && json !== undefined)
                return { ok: true, data: json };
            const body = (json ?? {});
            return fail(body.data?.code ?? `http_${response.status}`, body.statusMessage ?? body.message ?? `HTTP ${response.status}`, response.status);
        }
        catch (cause) {
            return controller.signal.aborted
                ? fail('timeout', `No answer within ${this.#timeoutMs} ms.`)
                : fail('network', cause instanceof Error ? cause.message : 'The request failed.');
        }
        finally {
            clearTimeout(timer);
        }
    }
}
function formatTime(ms, decimals) {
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
export function formatScore(score, leaderboard, locale = 'en') {
    const decimals = Math.min(Math.max(Math.trunc(leaderboard.decimals), 0), 3);
    if (leaderboard.format === 'time')
        return formatTime(score, decimals);
    const n = new Intl.NumberFormat(locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    }).format(score);
    const unit = leaderboard.unit.trim();
    return unit ? `${n} ${unit}` : n;
}
let shared;
/**
 * A client made from the environment the first time it is used:
 * `await sidequest.submitScore(1200)`.
 */
export const sidequest = new Proxy({}, {
    get(_target, property) {
        shared ??= new SideQuest();
        const value = Reflect.get(shared, property, shared);
        return typeof value === 'function' ? value.bind(shared) : value;
    },
});
export default sidequest;
//# sourceMappingURL=index.js.map