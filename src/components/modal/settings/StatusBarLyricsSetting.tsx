import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ColorField, RangeInput, Reveal, Row, Segmented, Toggle } from './kit';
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
    const colorEnabled = useVisualizerSettingsStore(state => state.wallpaperFloatingTextColorEnabled);
    const toggleColor = useVisualizerSettingsStore(state => state.handleToggleWallpaperFloatingTextColorEnabled);
    const textColor = useVisualizerSettingsStore(state => state.wallpaperFloatingTextColor);
    const setTextColor = useVisualizerSettingsStore(state => state.handleSetWallpaperFloatingTextColor);
    const textWeight = useVisualizerSettingsStore(state => state.wallpaperFloatingTextWeight);
    const setTextWeight = useVisualizerSettingsStore(state => state.handleSetWallpaperFloatingTextWeight);
    const aggressive = useVisualizerSettingsStore(state => state.aggressiveKeepAlive);
    const toggleAggressive = useVisualizerSettingsStore(state => state.handleToggleAggressiveKeepAlive);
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
                            min={8}
                            max={40}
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
                label={t('options.statusBarLyricsCustomColor', '自己选字色')}
                hint={t('options.statusBarLyricsCustomColorDesc', '关着就跟随当前主题色；打开后可以自己挑一个颜色。')}
            >
                <Toggle checked={colorEnabled} onChange={toggleColor} />
            </Row>
            <Reveal when={colorEnabled}>
                <Row label={t('options.statusBarLyricsColorPick', '歌词颜色')}>
                    <div className="flex items-center gap-2">
                        <ColorField
                            value={textColor}
                            onChange={setTextColor}
                            label={t('options.statusBarLyricsColorPick', '歌词颜色')}
                            swatches={['#ffffff', '#ffd6e0', '#a8e6ff', '#b9f6ca', '#fff3b0', '#e1bee7', '#ff8a80', '#69f0ae']}
                            swatchesLabel={t('options.statusBarLyricsColorSwatches', '常用颜色')}
                        />
                        <span className="font-mono text-xs opacity-60" style={{ color: 'var(--text-secondary)' }}>{textColor}</span>
                    </div>
                </Row>
            </Reveal>
            <Row
                label={t('options.statusBarLyricsWeight', '字重')}
                hint={t('options.statusBarLyricsWeightDesc', '细、常规、加粗三档；选了单独字体时加粗由系统模拟。')}
            >
                <Segmented
                    value={String(textWeight)}
                    options={[
                        { value: '0', label: t('options.statusBarLyricsWeightThin', '细') },
                        { value: '1', label: t('options.statusBarLyricsWeightNormal', '常规') },
                        { value: '2', label: t('options.statusBarLyricsWeightBold', '加粗') },
                    ]}
                    onChange={value => setTextWeight(Number(value) as 0 | 1 | 2)}
                />
            </Row>
            <Row
                label={t('options.aggressiveKeepAliveTitle', '更努力地留在后台')}
                hint={t('options.aggressiveKeepAliveDesc', '开着会一直留着播放通知、划掉任务后试着把自己拉回来，歌词空转一会儿也会自己收掉。关着是最省电的标准档。国产 ROM 仍可能杀掉，不保证。')}
            >
                <Toggle checked={aggressive} onChange={toggleAggressive} />
            </Row>
            <Row
                label={t('options.notificationLyricsTitle', '通知栏歌词')}
                hint={t('options.notificationLyricsDesc', '播放通知里会跟着显示当前这一句歌词，不点开 App 也能看；没有歌词时照旧显示歌手。')}
            >
                <Toggle checked disabled onChange={() => {}} />
            </Row>
            <Row
                label={t('options.widgetLyricsTitle', '桌面小组件')}
                hint={t('options.widgetLyricsDesc', '长按桌面 → 小组件 → 找到 Folia，拖上去就能看歌名和当前歌词；跟着播放自动刷新。')}
            >
                <Toggle checked disabled onChange={() => {}} />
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
