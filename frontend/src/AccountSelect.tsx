
import React, { useEffect, useState, useRef, Fragment } from "react";
import api from "./modules/api";
import "./styles/AccountSelect.css";
import defaultPfp from "./assets/images/default-pfp-dark.svg";
import { storeAccount, type AccountSummary } from "./modules/account";
import { useTranslation } from "react-i18next";

import { ArrowRightToLine, X } from "lucide-react";
import { makeToast } from "@wokki20/jspt";
import PinPopup from "./modules/PinPopup";

async function loadAccounts(): Promise<AccountSummary[]> {
    return await api("/accounts/") as AccountSummary[];
}

function AccountSelect({ onAccountSelected }: { onAccountSelected: (id: string) => void }) {
    const { t } = useTranslation();

    const [accounts, setAccounts] = useState<AccountSummary[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [selected, setSelected] = useState<string | null>(null);
    const [fadingOut, setFadingOut] = useState(false);

    const [openPinPopup, setPinPopup] = useState(false);
    const [pinLength, setPinLength] = useState<number | null>(null);
    const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
    const [verifiedCredential, setVerifiedCredential] = useState<string | null>(null);

    const [openTwoFaPopup, setTwoFaPopup] = useState(false);
    const [usingBackupCode, setUsingBackupCode] = useState(false);

    const response_2fa_ref = useRef<{ code: string; backup_code: string }>({
        code: '',
        backup_code: ''
    });

    function closePinPopup() {
        setPinPopup(false);
        setSelected(null);
        setPinLength(null);
        setTwoFactorEnabled(false);
    }

    function closeTwoFaPopup() {
        setTwoFaPopup(false);
        setSelected(null);
        setVerifiedCredential(null);
        setUsingBackupCode(false);
        response_2fa_ref.current.code = '';
        response_2fa_ref.current.backup_code = '';
    }

    function useBackupCode() {
        setUsingBackupCode(true);
        response_2fa_ref.current.code = '';
    }

    function handleCodeChange(e: React.ChangeEvent<HTMLInputElement>, index: number) {
        const value = e.target.value.replace(/\D/g, '').slice(-1);
        const inputs = Array.from(
            document.querySelectorAll<HTMLInputElement>('.check-2fa-code-popup-input')
        );

        inputs[index].value = value;

        const code = inputs.map(input => input.value).join('');
        response_2fa_ref.current.code = code;

        if (value && index < inputs.length - 1) {
            inputs[index + 1].focus();
        }
    }

    function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>, index: number) {
        const inputs = Array.from(
            document.querySelectorAll<HTMLInputElement>('.check-2fa-code-popup-input')
        );

        if (e.key === 'Backspace' && !inputs[index].value && index > 0) {
            inputs[index - 1].focus();
        }

        if (e.key === 'Enter' && index === inputs.length - 1) {
            loginWithCode();
        }
    }

    function handleCodePaste(e: React.ClipboardEvent<HTMLInputElement>, index: number) {
        const inputs = Array.from(
            document.querySelectorAll<HTMLInputElement>('.check-2fa-code-popup-input')
        );

        const digits = e.clipboardData.getData('text').replace(/\D/g, '');
        if (!digits) return;

        e.preventDefault();

        const startIndex = digits.length >= inputs.length ? 0 : index;

        digits.slice(0, inputs.length - startIndex).split('').forEach((digit, offset) => {
            inputs[startIndex + offset].value = digit;
        });

        response_2fa_ref.current.code = inputs.map(input => input.value).join('');
        inputs[Math.min(startIndex + digits.length, inputs.length - 1)].focus();
    }

    function handleBackupCodeChange(e: React.ChangeEvent<HTMLInputElement>) {
        response_2fa_ref.current.backup_code = e.target.value;
    }

    function handleBackupCodeKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
        if (e.key === 'Enter') {
            loginWithCode();
        }
    }

    async function loginWithCredential(credential: string): Promise<boolean> {
        if (!selected) return false;

        const selectedId = selected;

        const credentials = {
            user_id: selectedId,
            password: credential
        };

        try {
            if (twoFactorEnabled) {
                const response = await api("/accounts/verify_password", credentials);
                if (response !== "match") {
                    return false;
                }

                setVerifiedCredential(credential);
                setPinPopup(false);
                setUsingBackupCode(false);
                response_2fa_ref.current.code = '';
                response_2fa_ref.current.backup_code = '';
                setTwoFaPopup(true);

                return true;
            }

            const data = await api("/accounts/login", credentials) as any;

            if (!data?.token) {
                return false;
            }

            storeAccount(data.token);
            setPinPopup(false);
            setFadingOut(true);

            setTimeout(() => {
                onAccountSelected(selectedId);
            }, 600);

            return true;
        } catch (err: any) {
            const status = err?.status ?? err?.response?.status;

            if (status === 401 || status === 403) {
                return false;
            }

            makeToast({
                message: t('login.error.failed'),
                style: 'default-error',
                icon_left: 'circle-x',
                icon_left_type: 'lucide_icon',
                duration: 5000
            });

            return false;
        }
    }

    async function loginWithCode(e?: React.FormEvent<HTMLFormElement>) {
        e?.preventDefault();

        if (!selected) return;

        try {
            const data = await api("/accounts/login", {
                user_id: selected,
                password: verifiedCredential,
                ...(usingBackupCode
                    ? { backup_code: response_2fa_ref.current.backup_code }
                    : { twofa_code: response_2fa_ref.current.code })
            }) as any;

            if (!data?.token) {
                makeToast({
                    message: t('login.error.wrong-code'),
                    style: 'default-error',
                    icon_left: 'circle-x',
                    icon_left_type: 'lucide_icon',
                    duration: 5000
                });
                return;
            }

            const selectedId = selected;

            storeAccount(data.token);
            setTwoFaPopup(false);
            setVerifiedCredential(null);

            setFadingOut(true);

            setTimeout(() => {
                onAccountSelected(selectedId);
            }, 600);
        } catch {
            makeToast({
                message: t('login.error.wrong-code'),
                style: 'default-error',
                icon_left: 'circle-x',
                icon_left_type: 'lucide_icon',
                duration: 5000
            });
        }
    }

    useEffect(() => {
        loadAccounts()
            .then(fetched => {
                setAccounts(fetched);
                setTimeout(() => setLoaded(true), 50);
            })
            .catch((err: any) => {
                const status = err?.status ?? err?.response?.status;

                if (status === 401 || status === 403) {
                    window.location.href = '/login';

                    makeToast({
                        message: t('login.error.wrong-password'),
                        style: 'default-error',
                        icon_left: 'circle-x',
                        icon_left_type: 'lucide_icon',
                        duration: 5000
                    });
                }

                setLoaded(true);

                makeToast({
                    message: 'Could not load accounts. Try refreshing or check the backend logs.',
                    style: 'default-error',
                    icon_left: 'circle-x',
                    icon_left_type: 'lucide_icon',
                    duration: 5000
                });
            });
    }, []);

    const loadAccount = async (account: AccountSummary) => {
        setSelected(account.id);
        setTwoFactorEnabled(account.two_factor_enabled);
        setPinLength(account.pin_length ?? null);

        if (account.password_protected || account.pin_length != null) {
            setPinPopup(true);
            return;
        }
        if (account.two_factor_enabled) {
            setTwoFaPopup(true);
            return;
        }

        try {
            await loginAccount(account.id);
        } catch (err: any) {
            const status = err?.status ?? err?.response?.status;

            if (status === 401 || status === 403) {
                window.location.href = '/login';
                return;
            }

            setSelected(null);
            return;
        }

        setFadingOut(true);

        setTimeout(() => {
            onAccountSelected(account.id);
        }, 600);
    };

    async function loginAccount(id: string) {
        const tokenInfo = await api("/accounts/login", { user_id: id }) as any;
        storeAccount(tokenInfo?.token);
    }

    return (
        <>
            <div
                className={`account-select ${loaded ? "active" : ""} ${fadingOut ? "fading-out" : ""}`}
                style={{ pointerEvents: selected ? "none" : "auto" }}
            >
                <h1>{t('accountSelect.title')}</h1>

                <div className="account-select-options">
                    {accounts.map((account, i) => (
                        <div
                            key={account.id}
                            className={`account-select-option ${selected === account.id ? "loading" : ""}`}
                            style={{ "--i": i } as any}
                            data-id={account.id}
                            onClick={() => loadAccount(account)}
                        >
                            <img src={account.avatar_b64 || defaultPfp} alt={account.name} />
                            <span>{account.nickname || account.name}</span>
                        </div>
                    ))}
                </div>
            </div>

            {openPinPopup && (
                <PinPopup
                    pin_length={pinLength}
                    onEnter={loginWithCredential}
                    onClose={closePinPopup}
                />
            )}

            {openTwoFaPopup && (
                <div className='check-2fa-overlay'>
                    <div className='check-2fa-overlay-content'>
                        <div className='check-2fa-overlay-title'>
                            {t('login.2fa.popup.title')}
                        </div>

                        <div className='check-2fa-overlay-text'>
                            {usingBackupCode
                                ? t('login.2fa.popup.backup-text')
                                : t('login.2fa.popup.text')}
                        </div>

                        {usingBackupCode ? (
                            <form
                                className="check-2fa-popup-backup-group"
                                onSubmit={loginWithCode}
                            >
                                <input
                                    type='text'
                                    className='check-2fa-backup-popup-input'
                                    placeholder={t('login.2fa.popup.backup-placeholder')}
                                    onChange={handleBackupCodeChange}
                                    autoFocus
                                />

                                <button type="submit" className="check-2fa-popup-button">
                                    <ArrowRightToLine className="check-2fa-popup-button-icon" />
                                </button>
                            </form>
                        ) : (
                            <>
                                <div className="check-2fa-popup-code-group">
                                    {[0, 1, 2, 3, 4, 5].map((index) => (
                                        <Fragment key={index}>
                                            {index === 3 && (
                                                <div className='check-2fa-code-popup-spacer'></div>
                                            )}

                                            <input
                                                type='text'
                                                inputMode='numeric'
                                                maxLength={1}
                                                placeholder={`${index + 1}`}
                                                className='check-2fa-code-popup-input'
                                                onChange={(e) => handleCodeChange(e, index)}
                                                onKeyDown={(e) => handleKeyDown(e, index)}
                                                onPaste={(e) => handleCodePaste(e, index)}
                                            />
                                        </Fragment>
                                    ))}

                                    <div className='check-2fa-code-popup-spacer'></div>

                                    <button
                                        className="check-2fa-popup-button"
                                        onClick={() => loginWithCode()}
                                    >
                                        <ArrowRightToLine className="check-2fa-popup-button-icon" />
                                    </button>
                                </div>

                                <p
                                    className='check-2fa-overlay-use-backup'
                                    onClick={useBackupCode}
                                >
                                    {t('login.2fa.popup.use-backup')}
                                </p>
                            </>
                        )}
                    </div>

                    <X
                        className='check-2fa-overlay-close'
                        onClick={closeTwoFaPopup}
                    />
                </div>
            )}
        </>
    );
}

export default AccountSelect;
