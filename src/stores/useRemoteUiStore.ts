import { create } from 'zustand';

// src/stores/useRemoteUiStore.ts
// 「用哪个界面」的唯一来源：应用本体，还是同一台手机上起的网页版 Folia。
// 选网页时应用本体仍负责放歌、曲库和歌词，浏览器里那一页只是另一张脸。

export type RemoteUiMode = 'app' | 'web';

const KEY = 'folia_remote_ui_mode_v1';

const readMode = (): RemoteUiMode => {
    try {
        return window.localStorage.getItem(KEY) === 'web' ? 'web' : 'app';
    } catch {
        return 'app';
    }
};

type RemoteUiState = {
    mode: RemoteUiMode;
    /** 网页版 Folia 的局域网地址，准备就绪后由服务填进来。 */
    address: string;
    ready: boolean;
    error: string;
    setMode: (mode: RemoteUiMode) => void;
    setServer: (address: string, ready: boolean, error?: string) => void;
};

export const useRemoteUiStore = create<RemoteUiState>((set) => ({
    mode: readMode(),
    address: '',
    ready: false,
    error: '',
    setMode: (mode) => {
        try {
            window.localStorage.setItem(KEY, mode);
        } catch {
            // 隐私模式下写不进也没关系，本次会话里照样生效。
        }
        set({ mode });
    },
    setServer: (address, ready, error = '') => set({ address, ready, error }),
}));
