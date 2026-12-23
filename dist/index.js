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
    let processEnv = {};
    try {
        processEnv = globalThis.process?.env ?? {};
        if (processEnv.SIDEQUEST_TOKEN)
            return processEnv;
    }
    catch {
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
function readToken(token) {
    try {
        const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
        const claims = JSON.parse(new TextDecoder().decode(bytes));
        return isObject(claims) ? claims : null;
    }
    catch {
        return null;
    }
}
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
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
    return undefined;
}
/** A picture takes longer to send than the rest. */
const UPLOAD_TIMEOUT_MS = 60_000;
/** How long an achievement the platform refused isn't asked about again. */
const REFUSED_MS = 60_000;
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
    // What the platform answered about each achievement and what is on its way,
    // so that calls made every frame don't become a request every frame.
    #achieved = new Map();
    #refused = new Map();
    #reports = new Map();
    constructor(options = {}) {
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
        return result.ok ? { ok: true, data: result.data.leaderboards ?? [] } : result;
    }
    /** One page of a leaderboard, with the player's own entry. */
    async leaderboard(query = {}) {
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
    async submitScore(score, options = {}) {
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
        return result.ok ? { ok: true, data: result.data.achievements ?? [] } : result;
    }
    /**
     * Unlocks an achievement for the signed-in player. Call it whenever the
     * condition is met, every frame if that is simplest: it is sent once, then
     * answered from memory.
     */
    async unlockAchievement(id, options = {}) {
        return this.#report(id, Infinity, options.notify !== false);
    }
    /**
     * Reports progress towards an achievement with a goal: the total so far,
     * not the increase. Reaching the goal unlocks it. Call it as often as you
     * like: a value that isn't higher than the last one is answered from memory.
     */
    async setAchievementProgress(id, progress, options = {}) {
        if (!Number.isInteger(progress) || progress < 0)
            return this.#local('bad_request', 'progress must be a whole number, 0 or more.');
        return this.#report(id, progress, options.notify !== false);
    }
    /**
     * Saves an image (PNG, JPEG or WebP, up to 16 MiB) to the signed-in
     * player's gallery, like a screenshot taken with the controller's Share
     * button. At most 10 a minute per player.
     */
    async uploadScreenshot(image, options = {}) {
        let contentType = options.contentType;
        let body;
        if (image instanceof Blob) {
            body = image;
            contentType ||= image.type;
        }
        else {
            body = (ArrayBuffer.isView(image)
                ? new Uint8Array(image.buffer, image.byteOffset, image.byteLength)
                : new Uint8Array(image));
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
        // Its own type: a browser that can't write the one asked for makes a PNG.
        return this.uploadScreenshot(blob);
    }
    /**
     * There is never more than one request per achievement on its way. Calls that
     * ask for no more than it does share its answer; the others wait for it, and
     * then go out as one, with the highest progress.
     */
    async #report(id, progress, notify) {
        if (!this.available)
            return this.#unavailable();
        const known = this.#achieved.get(id);
        if (known && (known.unlocked || progress <= known.progress))
            return { ok: true, data: { ...known, newlyUnlocked: false } };
        const path = `/achievements/${encodeURIComponent(id)}/${progress === Infinity ? 'unlock' : 'progress'}`;
        const refused = this.#refused.get(path);
        if (refused && performance.now() < refused.until)
            return { ok: false, error: refused.error };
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
    async #sendReport(id, path, progress, notify) {
        const result = await this.#request({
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
        if (result.ok)
            this.#achieved.set(id, result.data);
        else {
            const { error } = result;
            // The API's own refusal, not a proxy's: asking again would change nothing.
            if (error.status >= 400 && error.status < 500 && !error.code.startsWith('http_'))
                this.#refused.set(path, { error, until: performance.now() + REFUSED_MS });
        }
        return result;
    }
    #unavailable() {
        return fail('unavailable', 'No SideQuest token: the game was not started by a station.');
    }
    /** A failure to answer with, once it was logged. */
    #failed(error) {
        try {
            this.#onError?.(error);
        }
        catch {
            // A logger must not break the game.
        }
        return { ok: false, error };
    }
    /** Refuses a call the platform needn't be asked about. */
    #local(code, message) {
        return this.available ? this.#failed(new SideQuestError(code, message)) : this.#unavailable();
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
            if (!transient || attempt >= request.retries)
                return this.#failed(result.error);
            await sleep(400 * 3 ** attempt);
        }
    }
    async #once(request) {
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
            let json;
            try {
                json = JSON.parse(text);
            }
            catch {
                json = null;
            }
            if (response.ok)
                return isObject(json)
                    ? { ok: true, data: json }
                    : fail('bad_response', 'The answer was not what the SDK expects.', response.status);
            const body = isObject(json) ? json : {};
            return fail(body.data?.code ?? `http_${response.status}`, body.statusMessage ?? body.message ?? `HTTP ${response.status}`, response.status);
        }
        catch (cause) {
            return controller.signal.aborted
                ? fail('timeout', `No answer within ${timeoutMs} ms.`)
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
/** Kept, since making one takes many times longer than using it. */
const numberFormats = new Map();
/**
 * A score as SideQuest shows it: `12,345 pts` for a number, `1:02.345` for a
 * time. Pass the leaderboard it belongs to.
 */
export function formatScore(score, leaderboard, locale = 'en') {
    const decimals = Math.min(Math.max(Math.trunc(leaderboard.decimals), 0), 3);
    if (leaderboard.format === 'time')
        return formatTime(score, decimals);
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
let client;
/**
 * A client made from the environment the first time it is used:
 * `await sidequest.submitScore(1200)`.
 */
export const sidequest = /* @__PURE__ */ new Proxy({}, {
    get(_target, property) {
        client ??= new SideQuest();
        const value = Reflect.get(client, property, client);
        return typeof value === 'function' ? value.bind(client) : value;
    },
});
export default sidequest;
//# sourceMappingURL=index.js.map