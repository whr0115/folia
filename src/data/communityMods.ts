// src/data/communityMods.ts
// 上游 QQ 交流群自制模组：清单与 zip 都放在 whr0115/folia-mod 仓库，运行时联网检索。
// 不随 APK 打包——群里作者加模组只需往仓库加一条 catalog.json 记录 + 一个 zip，
// App 下次进模组市场就能检索到，不必重新出包。
//
// 先取 raw.githubusercontent.com（最新），失败回退 jsDelivr CDN（国内更快、抗抖动）。

import type { FoliumCatalogEntry } from './foliumCatalog';
import { officialDownloadUrl, type OfficialDownload } from './officialDownloads';

const RAW_BASE = 'https://raw.githubusercontent.com/whr0115/folia-mod/main';
const CDN_BASE = 'https://cdn.jsdelivr.net/gh/whr0115/folia-mod@main';

export const COMMUNITY_CATALOG_SOURCE = 'whr0115/folia-mod · main';

/** 逐源尝试 fetch，任一成功即返回；全失败抛最后一个错误。 */
const fetchFirst = async (urls: string[], init?: RequestInit): Promise<Response> => {
    let lastError: unknown;
    for (const url of urls) {
        try {
            const response = await fetch(url, init);
            if (response.ok) return response;
            lastError = new Error(`HTTP ${response.status} @ ${url}`);
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError instanceof Error ? lastError : new Error('fetch-failed');
};

interface CommunityModRecord {
    id: string;
    name: string;
    author: string;
    version: string;
    description: string;
    category: string;
    tags?: string[];
    signed?: boolean;
    sizeKb?: number | null;
    zip: string;
    updatedAt?: string | null;
}

/** 把仓库里的文件名解析成可下载的直链（带 raw → CDN 备源，安装时逐个尝试）。 */
export const communityZipUrls = (zip: string): string[] => {
    const safe = encodeURIComponent(zip);
    return [`${RAW_BASE}/${safe}`, `${CDN_BASE}/${safe}`];
};

/**
 * 拉取 folia-mod 仓库的 catalog.json，映射成市场条目。
 * 联网失败时返回空数组——市场里的内置清单照常可用，只是这一来源暂时为空。
 */
export const fetchCommunityCatalog = async (): Promise<FoliumCatalogEntry[]> => {
    try {
        const response = await fetchFirst([`${RAW_BASE}/catalog.json`, `${CDN_BASE}/catalog.json`], { cache: 'no-store' });
        const data: unknown = await response.json();
        const mods = (data as { mods?: CommunityModRecord[] })?.mods;
        if (!Array.isArray(mods)) return [];
        return mods.filter(mod => mod && typeof mod.id === 'string' && typeof mod.zip === 'string').map(mod => ({
            id: `group-${mod.id}`,
            name: String(mod.name ?? mod.id),
            author: String(mod.author ?? ''),
            version: String(mod.version ?? ''),
            description: String(mod.description ?? ''),
            origin: 'qqgroup',
            category: String(mod.category ?? '其他'),
            tags: Array.isArray(mod.tags) ? mod.tags.map(String) : [],
            signed: Boolean(mod.signed),
            sizeKb: typeof mod.sizeKb === 'number' ? mod.sizeKb : null,
            path: null,
            sourceUrl: `${RAW_BASE}/${encodeURIComponent(mod.zip)}`,
            updatedAt: mod.updatedAt ? String(mod.updatedAt) : null,
            digest: null,
            downloadUrl: mod.zip,
        }));
    } catch {
        return [];
    }
};

/** 把 zip 字节读成 base64，交给原生桥安装；raw 失败自动回退 CDN。 */
export const fetchCommunityZipBase64 = async (zip: string): Promise<string> => {
    const response = await fetchFirst(communityZipUrls(zip));
    const blob = await response.blob();
    return await blobToBase64(blob);
};

/** Blob -> base64（去掉 data URL 前缀）。 */
const blobToBase64 = (blob: Blob): Promise<string> => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('read-failed'));
    reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        resolve(text.slice(text.indexOf(',') + 1));
    };
    reader.readAsDataURL(blob);
});

/** 计算字节的 SHA-256（小写十六进制）；WebCrypto 不可用时返回 null。 */
const sha256Hex = async (bytes: ArrayBuffer): Promise<string | null> => {
    try {
        if (!globalThis.crypto?.subtle) return null;
        const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
    } catch {
        return null;
    }
};

/**
 * 从 folium-compound 官方站下载官方模组的 zip，核对 SHA-256 后转成 base64。
 * 哈希对不上直接拒绝（防止源站被篡改），WebCrypto 不可用时退化为不校验但不阻断下载。
 */
export const fetchOfficialZipBase64 = async (download: OfficialDownload): Promise<string> => {
    const response = await fetch(officialDownloadUrl(download.fileName), {
        cache: 'no-store',
        headers: { accept: 'application/zip,application/octet-stream' },
    });
    if (!response.ok) throw new Error(`download-http-${response.status}`);
    const bytes = await response.arrayBuffer();
    if (!bytes || bytes.byteLength === 0) throw new Error('download-empty');
    const actual = await sha256Hex(bytes);
    if (actual && actual !== download.sha256.toLowerCase()) {
        throw new Error('download-checksum-mismatch');
    }
    return await blobToBase64(new Blob([bytes], { type: 'application/zip' }));
};
