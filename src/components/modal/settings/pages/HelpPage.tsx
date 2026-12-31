import React from 'react';
import { useTranslation } from 'react-i18next';
import { Group, Row, type SettingsGroupDef } from '../kit';

// src/components/modal/settings/pages/HelpPage.tsx
// 帮助页只保留捐赠入口（支付宝 / 微信收款码与说明），其余内容已移除。

const SPONSOR: SettingsGroupDef = { id: 'helpSponsor', titleKey: 'help.sponsorTitle' };

type HelpPageProps = {
    onOpenReleaseNotes: () => void;
    onOpenAiHelp: () => void;
    onProjectLabelClick: () => void;
};

const HelpPage: React.FC<HelpPageProps> = () => {
    const { t } = useTranslation();

    return (
        <Group def={SPONSOR} bare>
            <div className="flex flex-wrap items-start justify-center gap-4 px-4 py-3">
                <figure className="w-[min(42%,220px)]">
                    <img src="/sponsor/alipay.png" alt={t('help.sponsorAlipay')} className="w-full rounded-lg" />
                    <figcaption className="mt-1 text-center text-xs text-[color:var(--st-t2)]">{t('help.sponsorAlipay')}</figcaption>
                </figure>
                <figure className="w-[min(42%,220px)]">
                    <img src="/sponsor/wechat.png" alt={t('help.sponsorWechat')} className="w-full rounded-lg" />
                    <figcaption className="mt-1 text-center text-xs text-[color:var(--st-t2)]">{t('help.sponsorWechat')}</figcaption>
                </figure>
            </div>
            <Row sub notice={t('help.sponsorHint')} />
        </Group>
    );
};

export default HelpPage;
