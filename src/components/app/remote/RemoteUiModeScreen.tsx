import React from 'react';
import QRCode from 'qrcode';
import { useTranslation } from 'react-i18next';
import { useRemoteUiStore } from '../../../stores/useRemoteUiStore';

// src/components/app/remote/RemoteUiModeScreen.tsx
// 选「网页版」时应用本体显示的那一屏：一张码、地址、状态、一个切回去的按钮。
// 播放、曲库、歌词全在后台照常跑，这一屏只是把界面让给浏览器。

const RemoteUiModeScreen: React.FC = () => {
    const { t } = useTranslation();
    const address = useRemoteUiStore(state => state.address);
    const ready = useRemoteUiStore(state => state.ready);
    const error = useRemoteUiStore(state => state.error);
    const setMode = useRemoteUiStore(state => state.setMode);
    const [qr, setQr] = React.useState('');
    const [copied, setCopied] = React.useState(false);

    React.useEffect(() => {
        let alive = true;
        if (!address) { setQr(''); return; }
        void QRCode.toDataURL(address, {
            width: 260,
            margin: 2,
            errorCorrectionLevel: 'M',
            color: { dark: '#17112a', light: '#ffffff' },
        }).then((url) => { if (alive) setQr(url); }).catch(() => { if (alive) setQr(''); });
        return () => { alive = false; };
    }, [address]);

    const copy = () => {
        if (!address) return;
        void navigator.clipboard?.writeText(address).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
        }).catch(() => undefined);
    };

    return (
        <div style={{
            position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 20, boxSizing: 'border-box', overflow: 'auto',
            background: 'radial-gradient(1000px 560px at 18% -8%, #2c2050 0%, #0d0b16 62%)',
            color: '#f2eefb', fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif',
        }}>
            <div style={{ width: '100%', maxWidth: 420, textAlign: 'center' }}>
                <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: 1 }}>Folia · 网页版</div>
                <div style={{ fontSize: 13, color: '#a79fbe', marginTop: 8, lineHeight: 1.7 }}>
                    {t('foliaRemote.webHint', '这一版把界面交给浏览器。用手机或同一 WiFi 的设备扫下面的码，那一页就是 Folia：搜歌、点歌、看歌词都在这儿操作。')}
                </div>

                <div style={{
                    margin: '22px auto 0', width: 280, maxWidth: '100%', padding: 14, borderRadius: 20,
                    background: '#191527', border: '1px solid #332c4b', boxShadow: '0 16px 40px rgba(0,0,0,.35)',
                }}>
                    {qr
                        ? <img src={qr} alt={t('foliaRemote.qrAlt', '网页版 Folia 二维码')} style={{ width: '100%', display: 'block', borderRadius: 8 }} />
                        : <div style={{ height: 250, display: 'grid', placeItems: 'center', color: '#a79fbe', fontSize: 13 }}>
                            {ready ? t('foliaRemote.qrPending', '正在生成二维码…') : t('foliaRemote.qrWaiting', '等服务起来后这里会出现二维码')}
                          </div>}
                </div>

                <div style={{ marginTop: 16, fontSize: 12, color: ready ? '#6ee7d0' : '#ffb4a8' }}>
                    {ready ? t('foliaRemote.ready', '服务已开，可以扫了') : (error || t('foliaRemote.starting', '服务启动中…'))}
                </div>

                {address && (
                    <button onClick={copy} style={{
                        marginTop: 12, padding: '9px 16px', borderRadius: 12, border: '1px solid #332c4b',
                        background: '#221d36', color: '#f2eefb', fontSize: 13, cursor: 'pointer',
                        wordBreak: 'break-all', maxWidth: '100%',
                    }}>
                        {copied ? t('foliaRemote.copied', '已复制') : address}
                    </button>
                )}

                <div style={{ marginTop: 26 }}>
                    <button onClick={() => setMode('app')} style={{
                        padding: '11px 22px', borderRadius: 14, border: 0, cursor: 'pointer',
                        background: 'linear-gradient(135deg,#b28cff,#6ee7d0)', color: '#140f24',
                        fontSize: 14, fontWeight: 700,
                    }}>
                        {t('foliaRemote.backToApp', '切回应用本体')}
                    </button>
                </div>
                <div style={{ marginTop: 14, fontSize: 11, color: '#7d7597', lineHeight: 1.7 }}>
                    {t('foliaRemote.webNote', '手机和扫码的设备要在同一个 WiFi。切回去不会停歌。')}
                </div>
            </div>
        </div>
    );
};

export default RemoteUiModeScreen;
