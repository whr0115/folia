import React from 'react';
import QRCode from 'qrcode';
import { useTranslation } from 'react-i18next';
import { Button, CopyValue, Reveal, Row, Segmented, Status, Value } from '../../kit';
import { O, REMOTE_UI } from './options';
import { useRemoteUiStore, type RemoteUiMode } from '../../../../../stores/useRemoteUiStore';

// src/components/modal/settings/pages/integration/RemoteUiRows.tsx
// 让用户自己挑：用应用本体的界面，还是把界面交给同一 WiFi 里的网页。
// 两条路共用同一份曲库、同一份播放状态，只是「脸」不一样。

const RemoteUiRows: React.FC = () => {
    const { t } = useTranslation();
    const mode = useRemoteUiStore(state => state.mode);
    const setMode = useRemoteUiStore(state => state.setMode);
    const address = useRemoteUiStore(state => state.address);
    const ready = useRemoteUiStore(state => state.ready);
    const error = useRemoteUiStore(state => state.error);
    const [qr, setQr] = React.useState('');

    React.useEffect(() => {
        let alive = true;
        if (!address || mode !== 'web') { setQr(''); return; }
        void QRCode.toDataURL(address, { width: 180, margin: 1, errorCorrectionLevel: 'M' })
            .then((url) => { if (alive) setQr(url); })
            .catch(() => { if (alive) setQr(''); });
        return () => { alive = false; };
    }, [address, mode]);

    const options = [
        { value: 'app' as RemoteUiMode, label: t('foliaRemote.modeApp', '应用本体') },
        { value: 'web' as RemoteUiMode, label: t('foliaRemote.modeWeb', '网页版 Folia') },
    ];

    return (
        <>
            <Row option={O.remoteUiMode} hint={t('foliaRemote.modeHint', '选网页版时，手机上这个应用负责放歌，浏览器里那一页就是 Folia 的界面。')}>
                <Segmented
                    value={mode}
                    options={options}
                    onChange={(value) => setMode(value as RemoteUiMode)}
                />
            </Row>
            <Reveal when={mode === 'web'}>
                <Row sub label={t('foliaRemote.address', '网页地址')}>
                    {address ? <CopyValue value={address} /> : <Value>{t('foliaRemote.starting', '服务启动中…')}</Value>}
                </Row>
                <Row sub label={t('foliaRemote.status', '服务状态')}>
                    <Status tone={ready ? 'ok' : error ? 'error' : undefined}>
                        {ready ? t('foliaRemote.ready', '已开启，可以扫码') : (error || t('foliaRemote.starting', '启动中'))}
                    </Status>
                </Row>
                {qr && (
                    <Row sub label={t('foliaRemote.qrLabel', '扫码打开')}>
                        <img src={qr} alt={t('foliaRemote.qrAlt', '网页版 Folia 二维码')} style={{ width: 96, height: 96, borderRadius: 8 }} />
                    </Row>
                )}
                <Row sub>
                    <Button onClick={() => setMode('app')}>{t('foliaRemote.backToApp', '切回应用本体')}</Button>
                </Row>
            </Reveal>
        </>
    );
};

export default RemoteUiRows;
