// src/components/login/hiddenLoginProviders.ts
// 登录相关界面共用的下架名单。
//
// 汽水音乐的上游服务已停用，不再列入任何平台选择界面；Spotify、YouTube Music、
// Apple Music 恢复显示。只在界面层过滤：底层 provider 仍注册着，老用户本机存着的
// 账号与收藏不会因为「平台没了」在启动时报错。
export const HIDDEN_LOGIN_PROVIDER_IDS: ReadonlySet<string> = new Set(['qishui']);

export const isHiddenLoginProvider = (providerId: string): boolean =>
    HIDDEN_LOGIN_PROVIDER_IDS.has(providerId);
