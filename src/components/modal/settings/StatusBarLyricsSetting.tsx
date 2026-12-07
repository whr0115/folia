import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button, RangeInput, Reveal, Row, Segmented, Toggle, Value } from './kit';
import { WALLPAPER } from './pages/appearance/options';
import { useVisualizerSettingsStore } from '../../../stores/useVisualizerSettingsStore';
import { ensureOverlayPermission } from '../../../platform/overlayPermissionGate';
import { openKeepAliveSettings, readKeepAliveStatus, requestBatteryExemption } from '../../../platform/keepAlive';

// src/components/modal/settings/StatusBarLyricsSetting.tsx
// 连接与集成 → 系统歌词：酷狗式「状态栏歌词」。
//
// 原理：把应用自己的悬浮歌词小窗贴到屏幕最顶上那一条（盖住状态栏），单行显示当前歌词。
// 用的是应用已有的 SYSTEM_ALERT_WINDOW 悬浮窗，不需要 root，也不需要装 Lyricon 之类的模块。
//
// 字号、宽度、左右位置都复用「外观 → 歌词壁纸 → 悬浮小窗」那套已落盘的设置，
// 改完立即由 wallpaperVisualizerTuning 下发到原生，和那边是同一份数据、不会打架。

const isAndroidNativeRuntime = (): boolean => (
    typeof window !== 'undefined'
    && (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.() === 'android'
);

export const StatusBarLyricsSetting: React.FC = () => {
    const { t } = useTranslation();
    const overSafeArea = useVisualizerSettingsStore(state => state.wallpaperFloatingOverSafeArea);
    const toggleOverSafeArea = useVisualizerSettingsStore(state => state.handleToggleWallpaperFloatingOverSafeArea);
    const fontSizeMode = useVisualizerSettingsStore(state => state.wallpaperFloatingFontSizeMode);
    const setFontSizeMode = useVisualizerSettingsStore(state => state.handleSetWallpaperFloatingFontSizeMode);
    const fontSize = useVisualizerSettingsStore(state => state.wallpaperFloatingFontSize);
    const setFontSize = useVisualizerSettingsStore(state => state.handleSetWallpaperFloatingFontSize);
    const width = useVisualizerSettingsStore(state => state.wallpaperFloatingWidth);
    const setWidth = useVisualizerSettingsStore(state => state.handleSetWallpaperFloatingWidth);
    // 读得到保活状态才画「自启动」按钮；老 APK 没有那三个原生方法时只留文字引导。
    const [keepAliveReady, setKeepAliveReady] = React.useState(false);
    React.useEffect(() => {
        void readKeepAliveStatus()
            .then(status => setKeepAliveReady(status !== null))
            .catch(() => setKeepAliveReady(false));
    }, []);

    if (!isAndroidNativeRuntime()) return null;

    /*
     * 打开前先要权限：没给 SYSTEM_ALERT_WINDOW 时原生浮层是静默不画的，
     * 用户只会看到「开关开了但状态栏什么都没有」。
     */
    const handleToggle = (next: boolean) => {
        if (!next) {
            toggleOverSafeArea(false);
            return;
        }
        void ensureOverlayPermission(t('options.statusBarLyricsHint', '状态栏歌词')).then((granted) => {
            if (granted) toggleOverSafeArea(true);
        });
    };

    return (
        <>
            <Row
                option={WALLPAPER.floatingOverSafeArea}
                hint={t('options.statusBarLyricsHint', '像酷狗那样把歌词贴在状态栏那一条；用本应用自己的悬浮窗，不需要 root。')}
            >
                <Toggle checked={overSafeArea} onChange={handleToggle} />
            </Row>
            <Row option={WALLPAPER.floatingFontSize}>
                <Segmented
                    value={fontSizeMode}
                    options={[
                        { value: 'dynamic', label: t('options.floatingLyricsFontSizeDynamic') },
                        { value: 'custom', label: t('options.floatingLyricsFontSizeCustom') },
                    ]}
                    onChange={setFontSizeMode}
                />
            </Row>
            <Reveal when={fontSizeMode === 'custom'}>
                <Row option={WALLPAPER.floatingFontSizeCustom}>
                    <div className="flex items-center gap-2">
                        <RangeInput
                            min={10}
                            max={32}
                            step={1}
                            value={Math.round(fontSize)}
                            onChange={setFontSize}
                            className="h-1 w-28 cursor-pointer accent-white"
                        />
                        <span className="w-9 text-right font-mono text-xs opacity-60" style={{ color: 'var(--text-secondary)' }}>
                            {Math.round(fontSize)}
                        </span>
                    </div>
                </Row>
            </Reveal>
            <Row option={WALLPAPER.floatingWidth}>
                <div className="flex items-center gap-2">
                    <RangeInput
                        min={0.5}
                        max={1}
                        step={0.01}
                        value={width}
                        onChange={setWidth}
                        className="h-1 w-28 cursor-pointer accent-white"
                    />
                    <span className="w-9 text-right font-mono text-xs opacity-60" style={{ color: 'var(--text-secondary)' }}>
                        {Math.round(width * 100)}%
                    </span>
                </div>
            </Row>
            <Row
                label={t('options.statusBarLyricsColorBoldTitle', '颜色与粗细')}
                hint={t('options.statusBarLyricsColorBoldDesc', '目前跟随当前主题色与所选字体。独立调节需要改动原生歌词绘制，下一步再做。')}
            >
                <Value>{t('options.statusBarLyricsFollowTheme', '跟随主题')}</Value>
            </Row>
            <Row
                label={t('options.statusBarLyricsKeepAliveTitle', '后台别被系统收掉')}
                hint={t('options.statusBarLyricsKeepAliveHint', '放歌时前台服务已经会自己接管歌词，不用一直开着 App。国产 ROM 还会杀后台，把电池优化白名单和自启动点一下，息屏后才不会断。')}
            >
                <div className="flex flex-wrap gap-2">
                    <Button variant="quiet" onClick={() => void requestBatteryExemption()}>
                        {t('options.statusBarLyricsKeepAliveBattery', '允许后台运行')}
                    </Button>
                    {keepAliveReady && (
                        <Button variant="quiet" onClick={() => void openKeepAliveSettings('autostart')}>
                            {t('options.statusBarLyricsKeepAliveAutostart', '自启动')}
                        </Button>
                    )}
                </div>
            </Row>
        </>
    );
};

export default StatusBarLyricsSetting;
