// src/services/foliaCloud.ts
// 云服务地址与开关。云缓存（AI 主题 / AI 导演的结果复用）和字体市场共用同一份配置：
// 它们是同一个后端提供的两项能力，用户只需要填一次地址。
//
// 原作者提供的云服务已停用；现在由自建服务器（仓库里的 sync-server）接管。
// 开关默认关闭 —— 没填自己地址的人不会对外发任何请求；填好地址并打开开关后，
// 云缓存与字体市场共用这一份配置。

/*
 * 换过一次键名，别再换回来。
 *
 * 这个开关出厂就是开的，但老版本把它存成了「关」—— 那些值已经躺在用户的
 * localStorage 里了。沿用旧键名的话，读出来的是老版本那个 false，代码里写的
 * 「默认打开」根本轮不上生效，升级上来的用户等于没这个功能。
 *
 * 所以这里挂个 v2：读不到新键 = 第一次用这个版本 = 走默认值（开）。
 * 以后再改默认值，同理再升一位。
 */
const STORAGE_KEY = 'foliaCloudSettings.v2';
export const FOLIA_CLOUD_SETTINGS_CHANGED_EVENT = 'folia-ai-cloud-cache-settings-changed';

/**
 * 极简分支：云服务地址 ① 写死，不允许用户修改，读出来立刻生效。
 * 旧的 localStorage 值一律忽略 —— 升级上来的用户不该还连着 localhost 或自己填的地址。
 */
export const DEFAULT_CLOUD_BASE_URL = 'https://api.folia-ce.cn';

export interface FoliaCloudSettings {
    /** 云缓存开关。默认关闭，自建服务时由用户在设置里打开。 */
    enabled: boolean;
    /** 云服务地址（不含 /api）。 */
    baseUrl: string;
    /** 第二个云服务地址（不含 /api）。留空 = 只填了一个。 */
    baseUrl2: string;
}

export const DEFAULT_FOLIA_CLOUD_SETTINGS: FoliaCloudSettings = {
    enabled: false,
    baseUrl: DEFAULT_CLOUD_BASE_URL,
    baseUrl2: '',
};

let cachedSettings: FoliaCloudSettings | null = null;
let settingsVersion = 0;
const listeners = new Set<() => void>();

const normalizeBaseUrl = (value: unknown): string => {
    const trimmed = String(value ?? '').trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    // A bare host is the common hand-typed case; the API always lives under /api.
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
};

export const readFoliaCloudSettings = (): FoliaCloudSettings => {
    if (cachedSettings) return { ...cachedSettings };
    let parsed: Partial<FoliaCloudSettings> | null = null;
    if (typeof localStorage !== 'undefined') {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) parsed = JSON.parse(raw) as Partial<FoliaCloudSettings>;
        } catch {
            parsed = null;
        }
    }
    cachedSettings = {
        enabled: parsed?.enabled === undefined ? false : parsed.enabled !== false,
        // 极简分支：地址 ① 写死，用户不可改；旧版本存在 localStorage 里的地址一律忽略。
        baseUrl: DEFAULT_CLOUD_BASE_URL,
        baseUrl2: normalizeBaseUrl(parsed?.baseUrl2),
    };
    return { ...cachedSettings };
};

export const updateFoliaCloudSettings = (patch: Partial<FoliaCloudSettings>): FoliaCloudSettings => {
    const current = readFoliaCloudSettings();
    const next: FoliaCloudSettings = {
        enabled: patch.enabled === undefined ? current.enabled : patch.enabled !== false,
        // 地址 ① 写死：忽略任何写入尝试，立刻生效的永远是 api.folia-ce.cn。
        baseUrl: DEFAULT_CLOUD_BASE_URL,
        // 第二个允许清空：清空就是回到「只用一个地址」。
        baseUrl2: patch.baseUrl2 === undefined
            ? current.baseUrl2
            : normalizeBaseUrl(patch.baseUrl2),
    };
    cachedSettings = next;
    if (typeof localStorage !== 'undefined') {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
            // Quota or private mode: the session value still applies.
        }
    }
    settingsVersion += 1;
    listeners.forEach(listener => listener());
    return { ...next };
};

export const subscribeFoliaCloudSettings = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

export const getFoliaCloudSettingsVersion = (): number => settingsVersion;

// 自建服务时由用户决定：关着就一条请求都不发。
export const isFoliaCloudCacheEnabled = (): boolean => readFoliaCloudSettings().enabled;

export const resolveCloudBaseUrl = (): string => readFoliaCloudSettings().baseUrl;

/**
 * 填过的云服务地址，按「第一个、第二个」的顺序，去重。
 *
 * 大部分代码只读第一个（resolveCloudApiUrl），双写双读的那几条走这个列表：
 * 拉取按顺序问、先命中先用，推送每个都写一遍。
 */
export const resolveCloudBaseUrls = (): string[] => {
    const settings = readFoliaCloudSettings();
    const out: string[] = [];
    [settings.baseUrl, settings.baseUrl2].forEach((raw) => {
        const base = normalizeBaseUrl(raw);
        if (base && !out.includes(base)) out.push(base);
    });
    return out;
};

/** `<base>/api/<path>`，`path` 里不要带前导斜杠。 */
export const resolveCloudApiUrl = (path: string): string => (
    `${resolveCloudBaseUrl()}/api/${String(path).replace(/^\/+/, '')}`
);

/** 双写双读用：每个地址各拼一条 `<base>/api/<path>`。 */
export const resolveCloudApiUrls = (path: string): string[] => (
    resolveCloudBaseUrls().map((base) => `${base}/api/${String(path).replace(/^\/+/, '')}`)
);
