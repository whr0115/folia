import React, { useCallback } from 'react';
import { ChevronRight, CircleHelp, ExternalLink, Lightbulb, Sparkles, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { openPonderNavigation } from '../../../../services/ponder/pagePonderTarget';
import { BUILD_KIND_TAGS, getBuildKind } from '../../../../utils/buildProvenance';
import { PRIMARY_MODIFIER_LABEL } from '../../../../utils/platform';
import { HELP_TAB_PLAYER_CONTROLS, HELP_TAB_PRIMARY_SHORTCUTS } from '../../userGuideContent';
import { Button, CopyButton, Group, Keys, Row, type SettingsGroupDef } from '../kit';
import { openOutsideLink } from '../../../../utils/system/outsideLink';
import { isCapacitorAndroid } from '../../../../platform/runtime';
import AndroidUpdatePanel from '../AndroidUpdatePanel';
import { FoundUpdateRow } from './FoundUpdateRow';
import { iconLabel } from './iconLabel';
import { Button as UiButton } from '@/components/ui';
import { useUpdateCenter } from '../../../../hooks/useUpdateCenter';
import { refreshUpdateCheck } from '../../../../services/appUpdateCenter';

// src/components/modal/settings/pages/HelpPage.tsx
// The 帮助 page, reached from the foot of the side list: two entry cards (the release notes, the
// Ponder tutorials), the keyboard shortcuts and the player's keys side by side, where to get help
// (the help dialog), and the version with a found update and the
// project link. A build that is not this repository's own says so under its version. It is not a settings category, so it
// is not in pages/index.ts and the search does not list it; the settings window mounts it itself
// and hands it the two dialogs it opens.

// 本仓库维护者的地址，不是上游 上游原版仓库 —— 同步上游时被带回原版过，别再让它落回去。
const REPOSITORY_URL = 'https://github.com/whr0115/folia';
const REPOSITORY_NAME = 'whr0115/folia';
const BUILD_KIND = getBuildKind();
const VERSION_INFO = (__DOCKER_STACK_VERSION__
    ? `${__APP_VERSION_LABEL__} v${__APP_VERSION__} · Stack ${__DOCKER_STACK_VERSION__} · ${__COMMIT_HASH__}`
    : `${__APP_VERSION_LABEL__} v${__APP_VERSION__} - ${__GIT_BRANCH__} - ${__COMMIT_HASH__}`)
    // Self-hosted and unofficial builds always carry a tag, in English, so a line pasted into an
    // issue says where the build came from.
    + (BUILD_KIND === 'official' ? '' : ` · ${BUILD_KIND_TAGS[BUILD_KIND]}`);

const SHORTCUTS: SettingsGroupDef = { id: 'helpShortcuts', titleKey: 'help.keyboardShortcuts' };
const PLAYER_KEYS: SettingsGroupDef = { id: 'helpPlayerControls', titleKey: 'help.playerControls' };
const SUPPORT: SettingsGroupDef = { id: 'helpSupport', titleKey: 'aiHelp.title' };
const ABOUT: SettingsGroupDef = { id: 'helpAbout', titleKey: 'help.version' };
const SPONSOR: SettingsGroupDef = { id: 'helpSponsor', titleKey: 'help.sponsorTitle' };

/** Two columns that become one where a column would be narrower than 280px. */
const COLUMNS_CLASS = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-x-3';

type TileProps = {
    testId: string;
    icon: LucideIcon;
    title: string;
    line: string;
    onClick: () => void;
};

/** An entry card: an icon, a title, one line, and an arrow. The whole card opens what it names. */
const Tile: React.FC<TileProps> = ({ testId, icon: Icon, title, line, onClick }) => (
    <UiButton
        data-testid={testId}
        onClick={onClick}
        className="group st-t-fast flex min-h-[72px] items-center gap-3.5 rounded-xl bg-[var(--st-card)] px-4 py-3.5 text-left shadow-[0_0_0_1px_var(--st-line)] transition-colors hover:bg-[color-mix(in_srgb,var(--st-card)_93%,var(--st-t1))]"
    >
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[var(--st-fill)] text-[color:var(--st-t1)]">
            <Icon size={18} />
        </span>
        <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold leading-5 text-[color:var(--st-t1)]">{title}</span>
            <span className="mt-0.5 block text-xs leading-[18px] text-[color:var(--st-t2)]">{line}</span>
        </span>
        <ChevronRight size={16} className="st-t-fast shrink-0 text-[color:var(--st-t3)] transition-transform group-hover:translate-x-0.5" />
    </UiButton>
);

type KeyRowProps = {
    label: string;
    /** The keys are held with the primary modifier. */
    withPrimaryModifier?: boolean;
    /** One key, or two that do a pair of things: shown with a slash between them. */
    keys: ReadonlyArray<string>;
};

/** A compact row of a card: what a shortcut does, and its key caps. */
const KeyRow: React.FC<KeyRowProps> = ({ label, withPrimaryModifier, keys }) => (
    <div className="relative flex min-h-11 items-center justify-between gap-4 px-4 py-2 text-sm leading-5 text-[color:var(--st-t1)] before:absolute before:left-4 before:right-0 before:top-0 before:h-px before:bg-[var(--st-line)] first:before:hidden">
        <span className="min-w-0">{label}</span>
        <span className="inline-flex shrink-0 items-center gap-1">
            {keys.map((key, index) => (
                <React.Fragment key={key}>
                    {index > 0 && <span aria-hidden className="text-[11px] text-[color:var(--st-t3)]">/</span>}
                    <Keys keys={withPrimaryModifier && index === 0 ? [PRIMARY_MODIFIER_LABEL, key] : [key]} />
                </React.Fragment>
            ))}
        </span>
    </div>
);

type HelpPageProps = {
    onOpenReleaseNotes: () => void;
    /** Opens the 遇到问题？ dialog. */
    onOpenAiHelp: () => void;
    /** A click on the "Project:" label; the settings window counts them. */
    onProjectLabelClick: () => void;
};

const HelpPage: React.FC<HelpPageProps> = ({ onOpenReleaseNotes, onOpenAiHelp, onProjectLabelClick }) => {
    const { t } = useTranslation();
    const { result: updateResult, isChecking: isCheckingUpdate } = useUpdateCenter();

    /** 「检查更新」这一行的副标题：把检查结果直接说给人听，不丢一句看不懂的报错。 */
    const checkUpdateHint = (() => {
        if (isCheckingUpdate) return t('options.checkUpdateChecking');
        if (!updateResult) return t('options.checkUpdateIdle');
        if (updateResult.status === 'up-to-date') {
            return t('options.checkUpdateLatest', { version: updateResult.currentVersion });
        }
        if (updateResult.status === 'update-available') {
            return t('options.checkUpdateFound', { version: updateResult.release.version });
        }
        if (updateResult.message === 'manifest-missing') return t('options.checkUpdateNoRelease');
        return t('options.checkUpdateFailed');
    })();

    const handleCheckUpdate = useCallback(() => {
        void refreshUpdateCheck().catch(() => {
            // 主动取消才会走到这里；其余失败已经翻成 result，上面那行会说清楚。
        });
    }, []);

    return (
        <>
            <div className={`${COLUMNS_CLASS} mt-5 gap-y-3`}>
                <Tile
                    testId="help-release-notes"
                    icon={Sparkles}
                    title={t('help.releaseNotes')}
                    line={t('help.releaseNotesDescription')}
                    onClick={onOpenReleaseNotes}
                />
                <Tile
                    testId="help-page-ponder"
                    icon={Lightbulb}
                    title={t('help.ponder')}
                    line={t('help.ponderDescription')}
                    onClick={openPonderNavigation}
                />
            </div>

            {/* Each group is the first in a cell of its own, so the two headings stand level; the
                cells then sit as far under the cards above as any group does. */}
            <div className={`${COLUMNS_CLASS} mt-2 gap-y-2`}>
                <div>
                    <Group def={SHORTCUTS}>
                        {HELP_TAB_PRIMARY_SHORTCUTS.map(shortcut => (
                            <KeyRow key={shortcut.id} label={t(shortcut.titleKey, shortcut.fallback)} withPrimaryModifier keys={[shortcut.key]} />
                        ))}
                    </Group>
                </div>
                <div>
                    <Group def={PLAYER_KEYS}>
                        {HELP_TAB_PLAYER_CONTROLS.map(control => (
                            <KeyRow
                                key={control.id}
                                label={control.titleKeys.map(titleKey => t(titleKey)).join(' / ')}
                                withPrimaryModifier={control.withPrimaryModifier}
                                keys={control.keys}
                            />
                        ))}
                    </Group>
                </div>
            </div>

            <Group def={SUPPORT} bare>
                <Row label={iconLabel(CircleHelp, t('aiHelp.openButton'))} onClick={onOpenAiHelp} />
                {/* 上游作者的 QQ 群已移除：本仓库只在 GitHub 上发布。 */}
            </Group>

            <Group def={ABOUT} bare>
                <Row label={t('help.version')}>
                    {/* One piece of the row: a version too long for its line breaks inside itself and keeps the button beside it. */}
                    <span className="flex min-w-0 items-center gap-2">
                        <span className="min-w-0 select-text text-right font-mono text-xs text-[color:var(--st-t2)] [overflow-wrap:anywhere]">{VERSION_INFO}</span>
                        <CopyButton text={VERSION_INFO} />
                    </span>
                </Row>
                {/* 检查更新放在「版本」正下方第一眼能看见的地方：下面那块完整面板管下载/安装，
                    这一行只负责「现在有没有新包」和手动查一次。 */}
                {isCapacitorAndroid() && (
                    <Row label={t('options.checkUpdateTitle')} hint={checkUpdateHint}>
                        <Button onClick={handleCheckUpdate} disabled={isCheckingUpdate}>
                            {isCheckingUpdate
                                ? t('options.updateChecking')
                                : t('options.checkUpdateButton')}
                        </Button>
                    </Row>
                )}
                {BUILD_KIND !== 'official' && (
                    <Row sub notice={t(BUILD_KIND === 'unofficial' ? 'options.unofficialBuildNotice' : 'options.selfHostedBuildNotice')} />
                )}
                <FoundUpdateRow sub />
                {/*
                    安卓端单独一条：上面那块读的是 electron-updater 的状态，在 WebView 里恒为空。
                    手机上没有静默安装这条路 —— 检查、下载进度、下载 / 安装全在这张卡片里。
                */}
                {isCapacitorAndroid() && <AndroidUpdatePanel />}
                {/* 日志平时收在后台；这里随时能把面板叫回来。 */}
                <Row
                    sub
                    label="运行日志"
                    hint="确认过正式页面后日志按钮会收起来；只有界面真的没起来时才会自动出现。点这里随时打开。"
                >
                    <Button
                        onClick={() => {
                            const diag = (window as unknown as {
                                __foliaDiag?: { showButton?: () => void };
                            }).__foliaDiag;
                            diag?.showButton?.();
                        }}
                    >
                        查看日志
                    </Button>
                </Row>
                <Row
                    label={(
                        // The settings window counts the clicks and shows the cat at the seventh.
                        <UiButton onClick={onProjectLabelClick} className="cursor-default">{t('help.madeBy')}</UiButton>
                    )}
                >
                    {/*
                     * 这颗就是「跳仓库」的那颗按钮 —— 它没被删过，但以前用的是 quiet 那一档
                     * （24px 高、次级文字色、没有底），手机上再乘一遍界面缩放就只剩指甲盖那么
                     * 一点，而它的行标题写的是「项目：」—— 一行没有任何链接暗示的字里藏着一粒
                     * 灰字，看上去就跟「仓库链接被删了」一模一样。
                     *
                     * 所以改成常规那一档：有底色和自身高度，看得出来能按；外链图标保留。
                     * 行标题（含那个数到第七下出猫的点击）一个字都不动。
                     */}
                    <Button variant="fill" onClick={() => openOutsideLink(REPOSITORY_URL)}>
                        {REPOSITORY_NAME}
                        <ExternalLink size={12} />
                    </Button>
                </Row>
            </Group>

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
        </>
    );
};

export default HelpPage;
