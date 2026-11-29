import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import PinOverlay from '../modules/PinOverlay';
import PinPopup from '../modules/PinPopup';

export default function AuthenticatorPopup({ setup, loading, disabling, onVerify, onClose }: {
    setup?: { qr: string; secret: string };
    loading: boolean;
    disabling: boolean;
    onVerify: (code: string) => Promise<boolean | string>;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const titleId = useId();
    const [enterCode, setEnterCode] = useState(false);
    const busy = useRef(false);
    const title = t(disabling ? 'settings.profile.2fa.disable.title' : 'settings.profile.2fa.popup.code.title');

    if (enterCode || disabling) {
        return (
            <PinPopup
                pin_length={6}
                showDigits
                title={title}
                description={disabling ? (
                    <>
                        {t('settings.profile.2fa.disable.text')}<br />
                        {t('settings.profile.2fa.disable.enter-code')}
                    </>
                ) : t('settings.profile.2fa.popup.code-text')}
                submitLabel={t('common.confirm')}
                submitVariant={disabling ? 'danger' : 'primary'}
                onClose={onClose}
                onEnter={async code => {
                    busy.current = true;
                    try {
                        return await onVerify(code);
                    } finally {
                        busy.current = false;
                    }
                }}
                alternateAction={!disabling && (
                    <button type="button" className="account-verification-link" onClick={() => {
                        if (!busy.current) setEnterCode(false);
                    }}>
                        {t('common.back')}
                    </button>
                )}
            />
        );
    }

    return (
        <PinOverlay titleId={titleId} onClose={onClose}>
            <div className="pin-popup-content account-verification-content authenticator-setup-content">
                <h2 id={titleId} className="pin-popup-overlay-title">{t('settings.profile.2fa.popup.title')}</h2>
                {loading && <p className="pin-popup-overlay-text" role="status">{t('common.loading')}</p>}
                {setup && (
                    <>
                        <p className="pin-popup-overlay-text">{t('settings.profile.2fa.popup.scanqr')}</p>
                        <img src={setup.qr} alt={t('settings.profile.2fa.popup.qr-alt')} className="enable-2fa-popup-qr-image" draggable={false} />
                        <p className="pin-popup-overlay-text">{t('settings.profile.2fa.popup.noqr')}</p>
                        <code className="enable-2fa-popup-secret">{setup.secret}</code>
                        <p className="pin-popup-overlay-text">{t('settings.profile.2fa.popup.added')}</p>
                        <button className="pin-popup-button" type="button" onClick={() => setEnterCode(true)}>{t('common.next')}</button>
                    </>
                )}
            </div>
        </PinOverlay>
    );
}
