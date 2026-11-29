import { Fragment, useEffect, useEffectEvent, useId, useRef, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from 'react';
import { ArrowRightToLine, KeyRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { showAccountLoginError, type AccountSummary } from './account';
import api from './api';
import PinPopup from './PinPopup';
import PinOverlay from './PinOverlay';
import PasskeyUnavailable from './PasskeyUnavailable';
import { passkeyLocalhostUrl, signInWithPasskey, supportsPasskeys } from './passkeys';
import '../styles/AccountSelect.css';

type VerificationStep = 'pin' | 'method' | 'passkey' | 'code' | 'unavailable';
type VerificationMethod = 'passkey' | 'authenticator';

export default function AccountLogin({ account, onSuccess, onClose }: {
    account: AccountSummary;
    onSuccess: (token: string) => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const titleId = useId();
    const [passkeyMissing, setPasskeyMissing] = useState(false);
    const browserSupportsPasskeys = supportsPasskeys();
    const passkeyAvailable = (account.has_passkeys_here ?? account.has_passkeys) && browserSupportsPasskeys && !passkeyMissing;
    const hasMethodChoice = passkeyAvailable && account.two_factor_enabled;
    const verificationStep = hasMethodChoice ? 'method' : passkeyAvailable ? 'passkey' : account.two_factor_enabled ? 'code' : 'unavailable';
    const [step, setStep] = useState<VerificationStep>(
        account.password_protected || account.pin_length != null ? 'pin' : verificationStep,
    );
    const [method, setMethod] = useState<VerificationMethod>('passkey');
    const [verifiedCredential, setVerifiedCredential] = useState<string | null>(null);
    const [usingBackupCode, setUsingBackupCode] = useState(false);
    const [pending, setPending] = useState(false);
    const [passkeyError, setPasskeyError] = useState<string | null>(null);
    const loginPending = useRef(false);
    const codeGroup = useRef<HTMLFormElement>(null);
    const backupCode = useRef<HTMLInputElement>(null);

    function getCodeInputs() {
        return Array.from(codeGroup.current?.querySelectorAll('input') ?? []);
    }

    function handleCodeChange(event: ChangeEvent<HTMLInputElement>, index: number) {
        const input = event.target;
        input.value = input.value.replace(/\D/g, '').slice(-1);
        if (input.value) getCodeInputs()[index + 1]?.focus();
    }

    function handleCodeKeyDown(event: KeyboardEvent<HTMLInputElement>, index: number) {
        if (event.key === 'Backspace' && !event.currentTarget.value) getCodeInputs()[index - 1]?.focus();
    }

    function handleCodePaste(event: ClipboardEvent<HTMLInputElement>, index: number) {
        const inputs = getCodeInputs();
        const digits = event.clipboardData.getData('text').replace(/\D/g, '');
        if (!digits) return;

        event.preventDefault();
        const start = digits.length >= inputs.length ? 0 : index;
        digits.slice(0, inputs.length - start).split('').forEach((digit, offset) => {
            inputs[start + offset].value = digit;
        });
        inputs[Math.min(start + digits.length, inputs.length - 1)]?.focus();
    }

    function close() {
        if (!loginPending.current) onClose();
    }

    async function loginWithCredential(credential: string): Promise<boolean> {
        if (loginPending.current) return false;
        const credentials = { user_id: account.id, password: credential };
        loginPending.current = true;
        try {
            if (account.two_factor_enabled || account.has_passkeys) {
                if (await api('/accounts/verify_password', credentials) !== 'match') return false;

                setVerifiedCredential(credential);
                setStep(verificationStep);
                return true;
            }

            const data = await api('/accounts/login', credentials) as { token: string };
            onSuccess(data.token);
            return true;
        } catch (error) {
            if ((error as { status?: number }).status !== 401) showAccountLoginError(t('login.error.failed'));
            return false;
        } finally {
            loginPending.current = false;
        }
    }

    async function loginWithCode() {
        if (loginPending.current) return;
        loginPending.current = true;
        setPending(true);
        try {
            const data = await api('/accounts/login', {
                user_id: account.id,
                password: verifiedCredential,
                ...(usingBackupCode
                    ? { backup_code: backupCode.current?.value }
                    : { twofa_code: getCodeInputs().map(input => input.value).join('') }),
            }) as { token: string };
            onSuccess(data.token);
        } catch {
            showAccountLoginError(t('login.error.wrong-code'));
        } finally {
            loginPending.current = false;
            setPending(false);
        }
    }

    async function loginWithPasskey(password: string | null = verifiedCredential) {
        if (loginPending.current) return;
        loginPending.current = true;
        setPending(true);
        setPasskeyError(null);
        try {
            onSuccess(await signInWithPasskey(account.id, password));
        } catch (error) {
            const wrongHost = (error as { status?: number }).status === 404;
            const key = error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'AbortError')
                ? 'login.passkey.cancelled'
                : wrongHost ? 'login.passkey.wrong-host' : 'login.passkey.failed';
            if (wrongHost) {
                setPasskeyMissing(true);
                if (account.two_factor_enabled && step !== 'pin') setStep('code');
                else if (step !== 'pin') setStep('unavailable');
            }
            if (step === 'pin') showAccountLoginError(t(key));
            else setPasskeyError(key);
        } finally {
            loginPending.current = false;
            setPending(false);
        }
    }

    const startOnlyPasskey = useEffectEvent(() => void loginWithPasskey());
    useEffect(() => {
        if (step !== 'passkey') return;
        let active = true;
        queueMicrotask(() => { if (active) startOnlyPasskey(); });
        return () => { active = false; };
    }, [step]);

    function verifyWithSelectedMethod() {
        if (method === 'passkey') {
            void loginWithPasskey();
        } else {
            setPasskeyError(null);
            setUsingBackupCode(false);
            setStep('code');
        }
    }

    const directPasskeyButton = passkeyAvailable && (
        <button type="button" className="account-verification-link" disabled={pending} onClick={() => void loginWithPasskey(null)}>
            <KeyRound size={16} aria-hidden="true" />
            {t('login.passkey.use')}
        </button>
    );

    if (step === 'pin') {
        return (
            <PinPopup
                pin_length={account.pin_length ?? null}
                onEnter={loginWithCredential}
                onClose={close}
                alternateAction={directPasskeyButton || (account.has_passkeys && passkeyLocalhostUrl() ? <PasskeyUnavailable /> : undefined)}
                busy={pending}
            />
        );
    }

    return (
        <PinOverlay titleId={titleId} busy={pending} onClose={close}>
            <div className="pin-popup-content account-verification-content">
                <div className="pin-popup-overlay-title" id={titleId}>
                    {t(step === 'code' ? 'login.2fa.popup.title' : step === 'passkey' ? 'login.passkey.method' : 'login.passkey.verify-title')}
                </div>
                {step === 'method' ? (
                    <>
                        <form className="account-verification-methods" onSubmit={event => { event.preventDefault(); verifyWithSelectedMethod(); }}>
                            <select className="pin-popup-length" aria-label={t('login.passkey.choose')} value={method}
                                onChange={event => setMethod(event.target.value === 'authenticator' ? 'authenticator' : 'passkey')}
                                disabled={pending} autoFocus>
                                <option value="passkey">{t('login.passkey.method')}</option>
                                <option value="authenticator">{t('login.passkey.authenticator-method')}</option>
                            </select>
                            <button type="submit" className="pin-popup-button" disabled={pending}>
                                {t('login.passkey.verify')}
                            </button>
                        </form>
                        {pending && <p className="pin-popup-overlay-text" role="status">{t('login.passkey.waiting')}</p>}
                    </>
                ) : step === 'passkey' ? (
                    passkeyError ? (
                        <button type="button" className="pin-popup-button" onClick={() => void loginWithPasskey()}>
                            {t('login.passkey.retry')}
                        </button>
                    ) : <p className="pin-popup-overlay-text" role="status">{t('login.passkey.waiting')}</p>
                ) : step === 'unavailable' ? (
                    <div className="pin-popup-overlay-text">
                        {browserSupportsPasskeys ? t('login.passkey.wrong-host') : <PasskeyUnavailable />}
                    </div>
                ) : (
                    <>
                        <div className="pin-popup-overlay-text">
                            {t(usingBackupCode ? 'login.2fa.popup.backup-text' : 'login.2fa.popup.text')}
                        </div>
                        <form
                            className={usingBackupCode ? 'check-2fa-popup-backup-group' : 'check-2fa-popup-code-group'}
                            ref={codeGroup}
                            onSubmit={event => { event.preventDefault(); void loginWithCode(); }}
                        >
                            {usingBackupCode ? (
                                <input
                                    ref={backupCode}
                                    className="pin-popup-input"
                                    placeholder={t('login.2fa.popup.backup-placeholder')}
                                    disabled={pending}
                                    autoFocus
                                />
                            ) : (
                                <>
                                    {[0, 1, 2, 3, 4, 5].map(index => (
                                        <Fragment key={index}>
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                maxLength={1}
                                                placeholder=" "
                                                className="pin-popup-pin-code-input"
                                                onChange={event => handleCodeChange(event, index)}
                                                onKeyDown={event => handleCodeKeyDown(event, index)}
                                                onPaste={event => handleCodePaste(event, index)}
                                                disabled={pending}
                                                autoFocus={index === 0}
                                            />
                                        </Fragment>
                                    ))}
                                </>
                            )}
                            <button type="submit" className="pin-popup-button" aria-label={t('common.next')} disabled={pending}>
                                <ArrowRightToLine className="pin-popup-button-icon" />
                            </button>
                        </form>
                        {!usingBackupCode && (
                            <button type="button" className="account-verification-link" disabled={pending} onClick={() => setUsingBackupCode(true)}>
                                {t('login.2fa.popup.use-backup')}
                            </button>
                        )}
                        {hasMethodChoice && (
                            <button type="button" className="account-verification-link" disabled={pending} onClick={() => {
                                setPasskeyError(null);
                                setStep('method');
                            }}>
                                {t('login.passkey.change-method')}
                            </button>
                        )}
                    </>
                )}
                {passkeyError && step !== 'unavailable' && <p className="pin-popup-error" role="alert">{t(passkeyError)}</p>}
            </div>
        </PinOverlay>
    );
}
