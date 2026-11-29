import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyRound, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { addPasskey, listPasskeys, removePasskey, supportsPasskeys, type Passkey } from '../modules/passkeys';
import PasskeyUnavailable from '../modules/PasskeyUnavailable';

export default function Passkeys() {
    const { t } = useTranslation();
    const [passkeys, setPasskeys] = useState<Passkey[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [busy, setBusy] = useState<'add' | 'remove' | null>(null);
    const [added, setAdded] = useState('');
    const [error, setError] = useState('');
    const pending = useRef(false);
    const supported = supportsPasskeys();

    useEffect(() => {
        let active = true;
        listPasskeys().then(keys => {
            if (active) {
                setPasskeys(keys);
                setLoading(false);
            }
        }).catch(() => {
            if (active) {
                setLoadFailed(true);
                setLoading(false);
            }
        });
        return () => { active = false; };
    }, [loadAttempt]);

    async function register() {
        if (pending.current || loading) return;
        pending.current = true;
        setBusy('add');
        setError('');
        setAdded('');
        try {
            const names = new Set(passkeys.map(key => key.name));
            let number = 1;
            while (names.has(t('settings.profile.passkeys.default-name', { number }))) number++;
            const key = await addPasskey(t('settings.profile.passkeys.default-name', { number }));
            setPasskeys(keys => [...keys, key]);
            setAdded(key.name);
        } catch (error) {
            const status = (error as { status?: number }).status;
            setError(error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'AbortError')
                ? 'settings.profile.passkeys.cancelled'
                : status === 409 || (error instanceof DOMException && error.name === 'InvalidStateError')
                    ? 'settings.profile.passkeys.duplicate'
                    : status === 401 || status === 403
                        ? 'settings.profile.passkeys.sign-in'
                        : status === 404 || status === 405
                            ? 'settings.profile.passkeys.api-unavailable'
                            : 'settings.profile.passkeys.add-error');
        } finally {
            pending.current = false;
            setBusy(null);
        }
    }

    async function remove(key: Passkey) {
        if (pending.current || !window.confirm(t('settings.profile.passkeys.remove-confirm', { name: key.name }))) return;
        pending.current = true;
        setBusy('remove');
        setError('');
        setAdded('');
        try {
            await removePasskey(key.id);
            setPasskeys(keys => keys.filter(item => item.id !== key.id));
        } catch {
            setError('settings.profile.passkeys.remove-error');
        } finally {
            pending.current = false;
            setBusy(null);
        }
    }

    return (
        <>
            {!supported && <p className="profile-row-detail"><PasskeyUnavailable /></p>}
            {supported && (
                <button type="button" className="profile-option" disabled={loading || busy !== null} onClick={() => void register()}>
                    <span className="profile-row-icon"><Plus size={20} aria-hidden="true" /></span>
                    <span>{t('settings.profile.passkeys.add')}</span>
                </button>
            )}
            {loading && <p className="profile-row-detail" role="status">{t('common.loading')}</p>}
            {busy === 'add' && <p className="profile-row-detail" role="status">{t('settings.profile.passkeys.waiting')}</p>}
            {added && <p className="profile-row-detail" role="status">{t('settings.profile.passkeys.added', { name: added })}</p>}
            {loadFailed && (
                <div className="profile-row-feedback">
                    <p className="profile-row-error" role="alert">{t('settings.profile.passkeys.load-error')}</p>
                    <button type="button" className="profile-option" disabled={busy !== null} onClick={() => {
                        setLoading(true);
                        setLoadFailed(false);
                        setLoadAttempt(attempt => attempt + 1);
                    }}>
                        <span className="profile-row-icon"><RefreshCw size={18} aria-hidden="true" /></span>
                        <span>{t('settings.profile.passkeys.retry')}</span>
                    </button>
                </div>
            )}
            {error && <p className="profile-row-error" role="alert">{t(error)}</p>}
            {passkeys.length > 0 && (
                <ul className="profile-device-list">
                    {passkeys.map(key => (
                        <li className="profile-device-row" key={key.id}>
                            <span className="profile-row-icon"><KeyRound size={20} aria-hidden="true" /></span>
                            <div className="profile-device-details">
                                <p className="profile-row-title">{key.name}</p>
                                <p className="profile-row-detail">{key.rp_id}</p>
                            </div>
                            <button
                                type="button"
                                data-type="secondary"
                                className="profile-device-action profile-device-action-danger"
                                disabled={busy !== null}
                                title={t('settings.profile.passkeys.remove')}
                                aria-label={t('settings.profile.passkeys.remove-label', { name: key.name })}
                                onClick={() => void remove(key)}
                            >
                                <Trash2 size={18} aria-hidden="true" />
                                <span>{t('settings.profile.passkeys.remove')}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </>
    );
}
