import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDesktopSettingsStore } from '../../../../stores/useDesktopSettingsStore';
import { Group, Row, Status, Tabs, Toggle, option, type SettingsGroupDef, type SettingsOptionDef } from '../kit';
import { SettingsAnchor } from '../navigation/SettingsAnchorContext';
import ModsInstalledPanel from './mods/ModsInstalledPanel';
import ModMarketPanel from './mods/ModMarketPanel';

// src/components/modal/settings/pages/ModsPage.tsx
// 模组页重做版：一颗总开关 + 两屏（已安装 / 模组市场）。
//
// 原来这页直接把上游那个又长又绕的 ModManager 塞进来，签名、权限、安装、导出、
// 日志全挤在一张卡片里，手机上翻起来费劲。现在按「我这台装了什么」和「还能装什么」
// 分成两屏，都用设置 kit 的同一套颜色与控件，不再另起一套视觉。
//
// 运行时一点没动：清单读 useModsStore（原生桥），市场读内置目录，启停 / 导入 / 卸载
// 仍是原来那些真调用。模组市场整屏离线可看，下载带词直达官方站。

const SYSTEM: SettingsGroupDef = { id: 'modSystem', titleKey: 'options.enableModSystem' };
const MANAGER: SettingsGroupDef = { id: 'modList', titleKey: 'mods.title' };

const O = {
    enabled: option(SYSTEM, 'enableModSystem', 'options.enableModSystem'),
    installed: option(MANAGER, 'modInstalled', 'mods.tabInstalled'),
    market: option(MANAGER, 'modMarket', 'mods.market'),
};

export const OPTIONS: SettingsOptionDef[] = Object.values(O);

const ModsPage: React.FC = () => {
    const { t } = useTranslation();
    const enabled = useDesktopSettingsStore(state => state.modSystemEnabled);
    const setEnabled = useDesktopSettingsStore(state => state.handleToggleModSystem);
    const [tab, setTab] = useState<string>('installed');
    const tabs = [
        { id: 'installed', label: t('mods.tabInstalled') },
        { id: 'market', label: t('mods.tabMarket') },
    ];

    return (
        <>
            <Group def={SYSTEM} bare>
                <Row option={O.enabled} hint={t('options.enableModSystemDesc')} note={t('options.enableModSystemDescSub')}>
                    <Status tone="warn">{t('mods.experimental')}</Status>
                    <Toggle checked={enabled} onChange={setEnabled} />
                </Row>
            </Group>

            <SettingsAnchor anchorId={MANAGER.id} label={t(MANAGER.titleKey)} className="mt-7">
                <div className="px-1 pb-2">
                    <Tabs tabs={tabs} activeId={tab} onSelect={setTab} label={t(MANAGER.titleKey)} />
                </div>
                {tab === 'installed'
                    ? <ModsInstalledPanel systemOn={enabled} />
                    : <ModMarketPanel />}
            </SettingsAnchor>
        </>
    );
};

export default ModsPage;
