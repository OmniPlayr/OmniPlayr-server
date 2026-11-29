
import { useTranslation } from 'react-i18next';
import { ArrowRightToLine } from 'lucide-react';
import PinOverlay from './PinOverlay';
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent, type ClipboardEvent, type ReactNode } from 'react';

type PinPopupProps = {
    pin_length: number | null;
    title?: string;
    description?: ReactNode;
    placeholder?: string;
    submitLabel?: string;
    submitVariant?: 'primary' | 'danger';
    showDigits?: boolean;
    alternateAction?: ReactNode;
    busy?: boolean;
    onPinLengthChange?: (length: 4 | 6) => void;
    onEnter: (credential: string) => Promise<boolean | string>;
    onClose: () => void;
};

function PinPopup({ pin_length, title, description, placeholder, submitLabel, submitVariant, showDigits, alternateAction, busy, onPinLengthChange, onEnter, onClose }: PinPopupProps) {
    const { t } = useTranslation();
    const [password, setPassword] = useState('');
    const [submitting, setSubmittingLogin] = useState(false);
    const submittingLogin = busy || submitting;
    const [error, setError] = useState('');
    const titleId = useId();

    const submittingRef = useRef(false);
    const pinInputsRef = useRef<HTMLDivElement>(null);

    const isPin = pin_length !== null;

    useEffect(() => {
        if (error && isPin) {
            pinInputsRef.current?.querySelector<HTMLInputElement>('.pin-popup-pin-code-input')?.focus();
        }
    }, [error, isPin]);

    function getPinInputs() {
        return Array.from(
            pinInputsRef.current?.querySelectorAll<HTMLInputElement>('.pin-popup-pin-code-input') ?? []
        );
    }

    function handlePasswordChange(e: ChangeEvent<HTMLInputElement>) {
        setPassword(e.target.value);
        setError('');
    }

    async function submitCredential(credential: string) {
        if (!credential || busy || submittingRef.current) return;

        submittingRef.current = true;
        setSubmittingLogin(true);
        setError('');

        let result: boolean | string;
        try {
            result = await onEnter(credential);
        } catch {
            result = false;
        } finally {
            submittingRef.current = false;
            setSubmittingLogin(false);
        }

        if (result === true) return;
        setError(typeof result === 'string' ? result : t(isPin ? 'login.pin.error.invalid' : 'login.error.wrong-password'));
        if (isPin) {
            getPinInputs().forEach(input => {
                input.value = '';
            });
        }
    }

    function handleSubmit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        void submitCredential(password);
    }

    function submitPin(inputs = getPinInputs()) {
        if (inputs.length > 0 && inputs.every(input => /^\d$/.test(input.value))) {
            void submitCredential(inputs.map(input => input.value).join(''));
        }
    }

    function handlePinChange(e: ChangeEvent<HTMLInputElement>, index: number) {
        if (busy || submittingRef.current) return;

        const inputs = getPinInputs();
        const value = e.target.value.replace(/\D/g, '').slice(-1);

        inputs[index].value = value;
        setError('');

        if (value && index < inputs.length - 1) {
            inputs[index + 1].focus();
        }

        if (!submitLabel) submitPin(inputs);
    }

    function handlePinKeyDown(e: KeyboardEvent<HTMLInputElement>, index: number) {
        const inputs = getPinInputs();

        if (e.key === 'Backspace' && !inputs[index].value && index > 0) {
            inputs[index - 1].focus();
        }

        if (e.key === 'Enter') {
            e.preventDefault();
            submitPin(inputs);
        }
    }

    function handlePinPaste(e: ClipboardEvent<HTMLInputElement>, index: number) {
        if (busy || submittingRef.current) return;

        const inputs = getPinInputs();
        const digits = e.clipboardData.getData('text').replace(/\D/g, '');

        if (!digits) return;

        e.preventDefault();

        const startIndex = digits.length >= inputs.length ? 0 : index;
        const pastedDigits = digits.slice(0, inputs.length - startIndex);

        pastedDigits.split('').forEach((digit, offset) => {
            inputs[startIndex + offset].value = digit;
        });

        setError('');

        if (!submitLabel) submitPin(inputs);

        const nextIndex = Math.min(startIndex + pastedDigits.length, inputs.length - 1);
        inputs[nextIndex]?.focus();
    }

    return (
        <PinOverlay titleId={titleId} busy={submittingLogin} onClose={() => {
            if (!submittingRef.current) onClose();
        }}>
            <div className="pin-popup-content">
                {pin_length === null ? (
                    <div className="pin-popup-password">
                        <div className="pin-popup-overlay-text">
                            {description ?? t('login.password.popup.text')}
                        </div>

                        <div className="pin-popup-overlay-title" id={titleId}>
                            {title ?? t('login.password.popup.title')}
                        </div>

                        <form
                            className="pin-popup-input-container"
                            onSubmit={handleSubmit}
                            autoComplete="off"
                        >
                            <input
                                type="password"
                                className="pin-popup-input"
                                id="pin-entry"
                                name="account-credential"
                                placeholder={placeholder ?? t('login.password.popup.placeholder')}
                                value={password}
                                onChange={handlePasswordChange}
                                autoComplete="new-password"
                                autoCorrect="off"
                                autoCapitalize="off"
                                spellCheck={false}
                                data-lpignore="true"
                                data-1p-ignore="true"
                                data-bwignore="true"
                                disabled={submittingLogin}
                                autoFocus
                            />

                            <button
                                type="submit"
                                className="pin-popup-button"
                                aria-label={t('common.next')}
                                disabled={submittingLogin || !password}
                            >
                                <ArrowRightToLine className="pin-popup-button-icon" />
                            </button>
                        </form>

                        {alternateAction && <div className="passkey-login-actions">{alternateAction}</div>}

                        {error && (
                            <div className="pin-popup-error" role="alert">
                                {error}
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="pin-popup-pin">
                        <div className="pin-popup-overlay-text">
                            {description ?? t('login.pin.popup.text')}
                        </div>

                        <div className="pin-popup-overlay-title" id={titleId}>
                            {title ?? t('login.pin.popup.title')}
                        </div>

                        {onPinLengthChange && (
                            <select
                                className="pin-popup-length"
                                aria-label={t('settings.profile.pin.length')}
                                value={pin_length}
                                disabled={submittingLogin}
                                onChange={(event) => {
                                    setError('');
                                    onPinLengthChange(event.target.value === '6' ? 6 : 4);
                                }}
                            >
                                <option value="4">{t('settings.profile.pin.digits', { length: 4 })}</option>
                                <option value="6">{t('settings.profile.pin.digits', { length: 6 })}</option>
                            </select>
                        )}

                        <div className="pin-popup-pin-code-group" ref={pinInputsRef} key={pin_length}>
                            {Array.from({ length: Math.max(0, pin_length) }, (_, index) => (
                                <div key={index} className="pin-popup-pin-code-wrapper">
                                    {index === Math.ceil(pin_length / 2) && (
                                        <div className="pin-popup-pin-code-spacer"></div>
                                    )}

                                    <input
                                        type={showDigits ? 'text' : 'password'}
                                        inputMode="numeric"
                                        pattern="[0-9]*"
                                        maxLength={1}
                                        placeholder=" "
                                        name={`pin-digit-${index}`}
                                        className="pin-popup-pin-code-input"
                                        onChange={(e) => handlePinChange(e, index)}
                                        onKeyDown={(e) => handlePinKeyDown(e, index)}
                                        onPaste={(e) => handlePinPaste(e, index)}
                                        autoComplete="off"
                                        autoCorrect="off"
                                        autoCapitalize="off"
                                        spellCheck={false}
                                        disabled={submittingLogin}
                                        autoFocus={index === 0}
                                        aria-invalid={Boolean(error)}
                                    />
                                </div>
                            ))}
                        </div>

                        {submitLabel && (
                            <button
                                type="button"
                                data-type={submitVariant}
                                disabled={submittingLogin}
                                onClick={() => submitPin()}
                            >
                                {submitLabel}
                            </button>
                        )}

                        {alternateAction && <div className="passkey-login-actions">{alternateAction}</div>}

                        {error && (
                            <div className="pin-popup-error" role="alert">
                                {error}
                            </div>
                        )}
                    </div>
                )}
            </div>

        </PinOverlay>
    );
}

export default PinPopup;
