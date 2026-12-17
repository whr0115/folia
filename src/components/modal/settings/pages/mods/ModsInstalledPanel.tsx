import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, ShieldAlert, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { useModsStore } from '../../../../../mods/useModsStore';
import type { ModSignatureStatus } from '../../../../../mods/types';
import { Status, Toggle } from '../../kit';

// src/components/modal/settings/pages/mods/ModsInstalledPanel.tsx
// 「已安装」这一屏：直接读 useModsStore（原生桥给的清单），刷新 / 导入 zip /
// 启停 / 卸载都是真调用，不做摆设。签名状态与信任提示照页面原本的口径显示。

const SIGNATURE: Record<string, { key: string; tone?: 'ok' | 'warn' | 'error' }> = {
    verified: { key: 'mods.signatureVerified', tone: 'ok' },
    beta: { key: 'mods.signatureBeta', tone: 'warn' },
    unsigned: { key: 'mods.signatureUnsigned', tone: 'warn' },
    invalid: { key: 'mods.signatureInvalid', tone: 'error' },
};

const fileToBase64 = (file: File): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? '').split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
});

const cardClass = 'rounded-xl bg-[var(--st-card)] shadow-[0_0_0_1px_var(--st-line)]';
const buttonClass = 'st-t-fast inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--st-fill)] px-2.5 py-1.5 text-[12px] text-[color:var(--st-t1)] hover:bg-[var(--st-fill2)] disabled:opacity-40';

const ModsInstalledPanel: React.FC<{ systemOn: boolean }> = ({ systemOn }) => {
    const { t } = useTranslation();
    const fileRef = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');

    const bridgeAvailable = useModsStore(state => state.bridgeAvailable);
    const mods = useModsStore(state => state.mods);
    const startSkipped = useModsStore(state => state.startSkipped);
    const refresh = useModsStore(state => state.refresh);
    const reloadAll = useModsStore(state => state.reloadAll);
    const toggleMod = useModsStore(state => state.toggleMod);
    const deleteMod = useModsStore(state => state.deleteMod);
    const installModFromZipFile = useModsStore(state => state.installModFromZipFile);
    const bindEvents = useModsStore(state => state.bindEvents);

    useEffect(() => {
        bindEvents();
        void refresh();
    }, [bindEvents, refresh]);

    const onPickFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        setBusy(true); setMessage('');
        try {
            const base64 = await fileToBase64(file);
            const result = await installModFromZipFile({ name: file.name, base64 });
            setMessage(result.ok ? t('mods.installSuccess') : (result.error || t('mods.installFailed')));
        } catch (error) {
            setMessage(String((error as Error)?.message ?? error));
        } finally {
            setBusy(false);
        }
    };

    const onDelete = async (id: string, name: string) => {
        if (!window.confirm(t('mods.deleteConfirm', { name }))) return;
        const result = await deleteMod(id);
        setMessage(result.ok ? t('mods.deleteSuccess') : (result.error || t('mods.installFailed')));
    };

    if (!bridgeAvailable) {
        return <div className={`${cardClass} px-3 py-5 text-[13px] text-[color:var(--st-t3)]`}>{t('mods.desktopOnly')}</div>;
    }
    if (!systemOn) {
        return (
            <div className={`${cardClass} space-y-1 px-3 py-5`}>
                <div className="text-[13px] font-medium text-[color:var(--st-t1)]">{t('mods.systemOffTitle')}</div>
                <div className="text-[12px] leading-5 text-[color:var(--st-t3)]">{t('mods.systemOffHint')}</div>
            </div>
        );
    }

    return (
        <div className="space-y-3 text-left">
            <div className="flex flex-wrap items-center gap-2">
                <input ref={fileRef} type="file" accept=".zip,application/zip" className="hidden" onChange={event => void onPickFile(event)} />
                <button type="button" disabled={busy} className={buttonClass} onClick={() => fileRef.current?.click()}>
                    <Upload size={13} /> {t('mods.importZip')}
                </button>
                <button type="button" disabled={busy} className={buttonClass} onClick={() => void refresh()}>
                    <RefreshCw size={13} /> {t('mods.refresh')}
                </button>
                <button type="button" disabled={busy} className={buttonClass} onClick={() => void reloadAll()}>
                    {t('mods.reload')}
                </button>
                <span className="text-[11px] text-[color:var(--st-t3)]">{t('mods.installedCount')} {mods.length}</span>
            </div>

            {message && <div className="text-[12px] text-[color:var(--st-t2)]">{message}</div>}
            {startSkipped && <div className="text-[12px] text-[color:var(--st-warn)]">{t('mods.startSkippedBanner')}</div>}

            {mods.length === 0 ? (
                <div className={`${cardClass} px-3 py-6 text-center text-[13px] text-[color:var(--st-t3)]`}>{t('mods.empty')}</div>
            ) : (
                <div className="space-y-2">
                    {mods.map(mod => {
                        const sig = SIGNATURE[String(mod.signature?.status as ModSignatureStatus)] ?? SIGNATURE.unsigned;
                        return (
                            <div key={mod.id} className={`${cardClass} space-y-1.5 px-3 py-2.5`}>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                    <span className="min-w-0 truncate text-[14px] font-medium text-[color:var(--st-t1)]">{mod.name}</span>
                                    {mod.version && <span className="text-[11px] text-[color:var(--st-t3)]">v{mod.version}</span>}
                                    {mod.author && <span className="text-[11px] text-[color:var(--st-t3)]">{mod.author}</span>}
                                    <span className="ml-auto"><Status tone={sig.tone}>{t(sig.key)}</Status></span>
                                    <Toggle
                                        checked={mod.enabled}
                                        label={mod.name}
                                        onChange={checked => void toggleMod(mod.id, checked)}
                                    />
                                </div>
                                {mod.description && <p className="line-clamp-2 text-[12px] leading-5 text-[color:var(--st-t2)]">{mod.description}</p>}
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[color:var(--st-t3)]">
                                    <span>{t(mod.enabled ? 'mods.enabled' : 'mods.disabled')}</span>
                                    {mod.trustStale && <span className="text-[color:var(--st-warn)]">{t('mods.trustRevoked')}</span>}
                                    {mod.error && <span className="text-[color:var(--st-err)]">{mod.error}</span>}
                                    {mod.permissions?.length > 0 && <span>· {mod.permissions.join(' · ')}</span>}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                    <button type="button" className={buttonClass} onClick={() => void onDelete(mod.id, mod.name)}>
                                        <Trash2 size={13} /> {t('mods.deleteMod')}
                                    </button>
                                    {!mod.signature || mod.signature.status !== 'verified' ? (
                                        <span className="inline-flex items-center gap-1 text-[11px] text-[color:var(--st-warn)]">
                                            <ShieldAlert size={12} /> {t('mods.signatureUnsignedDetail')}
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center gap-1 text-[11px] text-[color:var(--st-t3)]">
                                            <ShieldCheck size={12} /> {t('mods.signatureVerifiedDetail')}
                                        </span>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            <p className="text-[11px] leading-4 text-[color:var(--st-t3)]">{t('mods.marketTrustNote')}</p>
        </div>
    );
};

export default ModsInstalledPanel;
