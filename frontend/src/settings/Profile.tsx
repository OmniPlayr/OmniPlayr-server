import '../styles/settings/Profile.css';
import api from '../modules/api';
import { startTransition, useEffect, useState, useRef, Fragment } from 'react';
import { useNavigate } from 'react-router-dom';
import defaultPfp from '../assets/images/default-pfp-dark.svg';
import { Tooltip } from 'react-tooltip';
import { ArrowDown, ArrowUp, ArrowUpDown, Check, Pencil, Upload, X } from 'lucide-react';
import { clearAccount, getAccount } from '../modules/account';
import PinPopup from '../modules/PinPopup';
import { useTranslation } from 'react-i18next';
import { createPopup, closePopup } from '../modules/PopupContext';
import { makeToast } from '@wokki20/jspt';

function parseDevice(userAgent: string | null, t: any): { name: string; browser: string } {
    if (!userAgent) return { name: t('settings.profile.device_unknown'), browser: t('settings.profile.browser_unknown') };

    let name = t('settings.profile.device_unknown');
    let browser = t('settings.profile.browser_unknown');

    const arch = /Win64|x64|WOW64/.test(userAgent) ? ' 64-bit' : /x86/.test(userAgent) ? ' 32-bit' : '';

    const winMatch = userAgent.match(/Windows NT (\d+\.\d+)/);
    if (winMatch) {
        const winVersion: Record<string, string> = {
            '10.0': 'Windows 10/11',
            '6.3': 'Windows 8.1',
            '6.2': 'Windows 8',
            '6.1': 'Windows 7',
            '6.0': 'Windows Vista',
            '5.1': 'Windows XP',
        };
        name = (winVersion[winMatch[1]] ?? `Windows NT ${winMatch[1]}`) + arch;
    } else if (/iPhone OS/.test(userAgent)) {
        const iosMatch = userAgent.match(/iPhone OS ([\d_]+)/);
        const ver = iosMatch ? ' (iOS ' + iosMatch[1].replace(/_/g, '.') + ')' : '';
        name = 'iPhone' + ver;
    } else if (/iPad/.test(userAgent)) {
        const iosMatch = userAgent.match(/CPU OS ([\d_]+)/);
        const ver = iosMatch ? ' (iPadOS ' + iosMatch[1].replace(/_/g, '.') + ')' : '';
        name = 'iPad' + ver;
    } else if (/Android/.test(userAgent)) {
        const deviceMatch = userAgent.match(/Android[\d. ]*;\s*([^)]+)\)/);
        const androidVerMatch = userAgent.match(/Android ([\d.]+)/);
        const ver = androidVerMatch ? ` (Android ${androidVerMatch[1]})` : '';
        name = deviceMatch ? deviceMatch[1].trim() + ver : 'Android Device' + ver;
    } else if (/Macintosh/.test(userAgent)) {
        const macMatch = userAgent.match(/Mac OS X ([\d_]+)/);
        const ver = macMatch ? ' (macOS ' + macMatch[1].replace(/_/g, '.') + ')' : '';
        name = 'Mac' + ver;
    } else if (/Linux/.test(userAgent)) {
        name = 'Linux' + arch;
    }

    const edgeMatch = userAgent.match(/Edg\/([\d.]+)/);
    const oprMatch = userAgent.match(/OPR\/([\d.]+)/);
    const chromeMatch = userAgent.match(/Chrome\/([\d.]+)/);
    const firefoxMatch = userAgent.match(/Firefox\/([\d.]+)/);
    const safariMatch = userAgent.match(/Version\/([\d.]+).*Safari/);

    if (edgeMatch) browser = `Edge ${edgeMatch[1].split('.')[0]}`;
    else if (oprMatch) browser = `Opera ${oprMatch[1].split('.')[0]}`;
    else if (chromeMatch) browser = `Chrome ${chromeMatch[1].split('.')[0]}`;
    else if (firefoxMatch) browser = `Firefox ${firefoxMatch[1].split('.')[0]}`;
    else if (safariMatch) browser = `Safari ${safariMatch[1].split('.')[0]}`;

    return { name, browser };
}

type SortKey = 'token' | 'device' | 'date' | 'protected' | 'revoked';
type ChangePinStep =
    | { step: 'current' }
    | { step: 'new'; currentCredential?: string; pinLength: 4 | 6 }
    | { step: 'confirm'; currentCredential?: string; pin: string }
    | { step: 'remove' };

function Profile() {
    const navigate = useNavigate();
    const [account, setAccount] = useState<any>(null);
    const [changePin, setChangePin] = useState<ChangePinStep | null>(null);
    const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'date', dir: 'desc' });
    const [deletingTokens, setDeletingTokens] = useState<Set<string>>(new Set());
    const [editing, setEditing] = useState(false);
    const [saving, setSaving ] = useState(false);

    const [editNickname, setEditNickname] = useState('');
    const [editAbout, setEditAbout] = useState('');
    const [editAvatar, setEditAvatar] = useState<string | null>(null);

    const avatarInputRef = useRef<HTMLInputElement>(null);

    const { t } = useTranslation();

    useEffect(() => {
        api("get_account", undefined, { account_id: "me" }).then(setAccount);
    }, []);

    const startEditing = () => {
        setEditNickname(account?.nickname || '');
        setEditAbout(account?.about || '');
        setEditAvatar(null);
        setEditing(true);
    };

    const cancelEditing = () => {
        setEditing(false);
        setEditAvatar(null);
    };

    const saveEditing = async () => {
        setSaving(true);
        try {
            const payload: Record<string, string | null> = {
                nickname: editNickname || '',
                about: editAbout || '',
            };
            if (editAvatar !== null) payload.avatar_b64 = editAvatar;
            const updated = await api("/accounts/" + account?.id, payload, undefined, true, false, 'PATCH') as object;
            setAccount((prev: any) => ({ ...prev, ...updated }));
            setEditing(false);
            setEditAvatar(null);
        } finally {
            setSaving(false);
        }
    }

    const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => setEditAvatar(reader.result as string);
        reader.readAsDataURL(file);
    };

    const revokeToken = async (tokenStr: string) => {
        await api("/accounts/revoke", { token: tokenStr });
        setAccount((prev: any) => ({
            ...prev,
            tokens: prev.tokens.map((t: any) => t.token === tokenStr ? { ...t, revoked: true } : t),
        }));
    };

    const deleteToken = async (tokenStr: string) => {
        await api("/accounts/delete_token", { token: tokenStr });
        setDeletingTokens(prev => new Set(prev).add(tokenStr));
        setTimeout(() => {
            setAccount((prev: any) => ({
                ...prev,
                tokens: prev.tokens.filter((t: any) => t.token !== tokenStr),
            }));
            setDeletingTokens(prev => { const next = new Set(prev); next.delete(tokenStr); return next; });
        }, 1000);
    };

    const maskToken = (value: string): string => value.length > 8 ? `${value.slice(0, 4)}*****${value.slice(-4)}` : "*****";

    const checkToken = (masked: string): boolean => maskToken(String(getAccount())) === masked;

    const toggleSort = (key: SortKey) =>
        setSort(s => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }));

    const sortedTokens = account?.tokens.slice().sort((a: any, b: any) => {
        const dir = sort.dir === 'asc' ? 1 : -1;
        switch (sort.key) {
            case 'token': return a.token.localeCompare(b.token) * dir;
            case 'device': {
                const da = parseDevice(a.user_agent, t);
                const db = parseDevice(b.user_agent, t);
                return `${da.name} ${da.browser}`.localeCompare(`${db.name} ${db.browser}`) * dir;
            }
            case 'date': return (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) * dir;
            case 'protected': return (Number(a.password_protected) - Number(b.password_protected)) * dir;
            case 'revoked': return (Number(a.revoked) - Number(b.revoked)) * dir;
            default: return 0;
        }
    });

    function openEnable2FAPopup(previous_response: any = null) {
        const response_2fa_ref = { message: '', secret: '', qr: '' };
        function Enable2FAPopup() {
            const [response_2fa, setResponse2FA] = useState<any>(null);

            useEffect(() => {
                if (previous_response !== null) {
                    setResponse2FA(previous_response);
                    response_2fa_ref.message = previous_response?.message;
                    response_2fa_ref.secret = previous_response?.secret;
                    response_2fa_ref.qr = previous_response?.qr;
                    return;
                }
                async function get2FAResponse() {
                    const response: any = await api(`/accounts/${account?.id}/2fa`);
                    setResponse2FA(response);
                    response_2fa_ref.message = response?.message;
                    response_2fa_ref.secret = response?.secret;
                    response_2fa_ref.qr = response?.qr;
                }
                get2FAResponse();
            }, []);
            
            if (response_2fa?.message === 'You must have a password to enable 2FA') {
                makeToast({
                    message: t('settings.profile.2fa.popup.error.password'),
                    style: 'default-error'
                })
                closePopup('enable-2fa');
            }

            return (
                <div className='enable-2fa-popup-content'>
                    <h2 className='enable-2fa-popup-title'>{t('settings.profile.2fa.popup.title')}</h2>
                    <p className='enable-2fa-popup-text'>{t('settings.profile.2fa.popup.text')}</p>
                    <p className='enable-2fa-popup-normal-text'>{t('settings.profile.2fa.popup.scanqr')}</p>
                    <img src={response_2fa?.qr} alt='2FA QR Code' className='enable-2fa-popup-qr-image' draggable={false} />
                    <p className='enable-2fa-popup-normal-text'>{t('settings.profile.2fa.popup.noqr')}</p>
                    <code className='enable-2fa-popup-secret'>{response_2fa?.secret}</code>
                    <p className='enable-2fa-popup-normal-text'>{t('settings.profile.2fa.popup.added')}</p>
                </div>
            );
        }

        const nextPopup = () => {
            check2FACodePopup(response_2fa_ref);
        }

        createPopup({
            id: 'enable-2fa',
            title: t('settings.profile.2fa.popup.title'),
            close_button: true,
            navigationIndex: 1,
            group: '2fa',
            content: <Enable2FAPopup />,
            buttons: [
                {
                    label: t('common.cancel'),
                    type: 'secondary',
                    onClick: () => closePopup('enable-2fa'),
                },
                {
                    label: t('common.next'),
                    type: 'primary',
                    onClick: () => nextPopup(),
                },
            ]
        })
    }
    function check2FACodePopup(previous_response: any = null) {
        const response_2fa_ref = { code: '' };

        function Check2FACodePopup() {
            const [currentCode, setCurrentCode] = useState('');

            function handleCodeChange(e: React.ChangeEvent<HTMLInputElement>, index: number) {
                const value = e.target.value.replace(/\D/g, '').slice(-1);
                const inputs = Array.from(
                    document.querySelectorAll<HTMLInputElement>('.check-2fa-code-popup-input')
                );

                inputs[index].value = value;

                const code = inputs.map(input => input.value).join('');
                setCurrentCode(code);
                response_2fa_ref.code = code;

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
                const code = inputs.map(input => input.value).join('');
                setCurrentCode(code);
                response_2fa_ref.code = code;
                inputs[Math.min(startIndex + digits.length, inputs.length - 1)].focus();
            }

            return (
                <div className='check-2fa-code-popup-content'>
                    <h2 className='enable-2fa-popup-title'>{t('settings.profile.2fa.popup.code.title')}</h2>
                    <p className='enable-2fa-popup-normal-text'>{t('settings.profile.2fa.popup.code-text')}</p>
                    <div className="check-2fa-popup-code-group">
                        {[0, 1, 2, 3, 4, 5].map((index) => (
                            <Fragment key={index}>
                                {index === 3 && <div className='check-2fa-code-popup-spacer'></div>}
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
                    </div>
                </div>
            )
        }

        const previousPopup = () => {
            openEnable2FAPopup(previous_response);
        }

        const confirmPopup = async () => {
            const res = await api(`/accounts/${account?.id}/2fa`, { code: response_2fa_ref.code });
            if (res === "success") {
                setAccount((prev: any) => ({ ...prev, two_factor_enabled: true }));
                closePopup('check-2fa-code');
                makeToast({
                    message: t('settings.profile.2fa.toast.enabled'),
                    style: 'default',
                })
            } else if (res === "failed") {
                makeToast({
                    message: t('settings.profile.2fa.popup.error.code'),
                    style: 'default-error'
                })
            }
        }

        createPopup({
            id: 'check-2fa-code',
            title: t('settings.profile.2fa.popup.title'),
            close_button: true,
            navigationIndex: 2,
            group: '2fa',
            content: <Check2FACodePopup />,
            buttons: [
                {
                    label: t('common.back'),
                    type: 'secondary',
                    onClick: () => previousPopup(),
                },
                {
                    label: t('common.cancel'),
                    type: 'secondary',
                    onClick: () => closePopup('check-2fa-code'),
                },
                {
                    label: t('common.confirm'),
                    type: 'primary',
                    onClick: () => confirmPopup(),
                },
            ]
        })
    }

    function disable2FAPopup() {
        const response_2fa_ref = { code: '' };

        function Disable2FAPopup() {
            const [currentCode, setCurrentCode] = useState('');

            function handleCodeChange(e: React.ChangeEvent<HTMLInputElement>, index: number) {
                const value = e.target.value.replace(/\D/g, '').slice(-1);
                const inputs = Array.from(
                    document.querySelectorAll<HTMLInputElement>('.check-2fa-code-popup-input')
                );

                inputs[index].value = value;

                const code = inputs.map(input => input.value).join('');
                setCurrentCode(code);
                response_2fa_ref.code = code;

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
                const code = inputs.map(input => input.value).join('');
                setCurrentCode(code);
                response_2fa_ref.code = code;
                inputs[Math.min(startIndex + digits.length, inputs.length - 1)].focus();
            }

            return (
                <div className='check-2fa-code-popup-content'>
                    <h2 className='enable-2fa-popup-title'>{t('settings.profile.2fa.disable.title')}</h2>
                    <p className='enable-2fa-popup-normal-text'>{t('settings.profile.2fa.disable.text')}</p>
                    <p className='enable-2fa-popup-normal-text'>{t('settings.profile.2fa.disable.enter-code')}</p>
                    <div className="check-2fa-popup-code-group">
                        {[0, 1, 2, 3, 4, 5].map((index) => (
                            <Fragment key={index}>
                                {index === 3 && <div className='check-2fa-code-popup-spacer'></div>}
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
                    </div>
                </div>
            )
        }

        const confirmDelete = async () => {
            const res = await api(`/accounts/${account?.id}/2fa`, { code: response_2fa_ref.code }, undefined, false, false, 'DELETE');
            if (res === "success") {
                setAccount((prev: any) => ({ ...prev, two_factor_enabled: false }));
                closePopup('disable-2fa');
                makeToast({
                    message: t('settings.profile.2fa.toast.disabled'),
                    style: 'default',
                })
            } else if (res === "failed") {
                makeToast({
                    message: t('settings.profile.2fa.popup.error.code'),
                    style: 'default-error'
                })
            }
        }

        createPopup({
            id: 'disable-2fa',
            title: t('settings.profile.2fa.popup.title'),
            close_button: true,
            content: <Disable2FAPopup />,
            buttons: [
                {
                    label: t('common.cancel'),
                    type: 'secondary',
                    onClick: () => closePopup('disable-2fa'),
                },
                {
                    label: t('common.confirm'),
                    type: 'danger',
                    onClick: () => confirmDelete(),
                },
            ]
        })
    }

    const pinLength = account?.pin_length ?? null;
    const hasLegacyPassword = account?.password_protected && pinLength === null;

    function openChangePin() {
        setChangePin(account.password_protected ? { step: 'current' } : { step: 'new', pinLength: 4 });
    }

    async function checkCurrentCredential(credential: string) {
        try {
            const response = await api('/accounts/verify_password', { user_id: account.id, password: credential });
            return response === 'match';
        } catch {
            return t('settings.profile.password.popup.error.wrong');
        }
    }

    async function verifyCurrentCredential(credential: string) {
        const result = await checkCurrentCredential(credential);
        if (result !== true) return result;
        setChangePin({ step: 'new', currentCredential: credential, pinLength: pinLength === 6 ? 6 : 4 });
        return true;
    }

    async function updatePin(pin: string, currentCredential: string | undefined, successMessage: string) {
        const sessionToken = getAccount();
        try {
            const updated = await api(
                `/accounts/${account.id}`,
                { password: pin, old_password: currentCredential },
                undefined,
                true,
                false,
                'PATCH',
            );
            if (!updated) return t('settings.profile.password.popup.error.wrong');
        } catch (error) {
            if (pin === '' && (error as { status?: number })?.status === 409) {
                setAccount((prev: any) => ({ ...prev, two_factor_enabled: true }));
                return t('settings.profile.pin.remove.requires_2fa_disabled');
            }
            return t('settings.profile.password.popup.error.wrong');
        }

        setChangePin(null);
        if (getAccount() === sessionToken) {
            clearAccount();
            startTransition(() => {
                navigate('/', { replace: true });
                window.dispatchEvent(new Event('account-switched'));
            });
        }
        makeToast({
            message: successMessage,
            style: 'default',
            duration: 5000,
        });
        return true;
    }

    async function savePin(confirmedPin: string) {
        if (changePin?.step !== 'confirm') return false;

        const { pin, currentCredential } = changePin;
        if (confirmedPin !== pin) return t('settings.profile.pin.error.confirm');
        return updatePin(pin, currentCredential, t(currentCredential ? 'settings.profile.pin.toast.changed' : 'settings.profile.pin.toast.set'));
    }

    async function removePin(credential: string) {
        if (account.two_factor_enabled) return t('settings.profile.pin.remove.requires_2fa_disabled');
        const sessionToken = getAccount();
        const result = await checkCurrentCredential(credential);
        if (result !== true) return result;
        if (getAccount() !== sessionToken) return t('settings.profile.password.popup.error.wrong');
        return updatePin('', credential, t('settings.profile.pin.toast.removed'));
    }

    const displayAvatar = editAvatar ?? account?.avatar_b64 ?? defaultPfp;

    return (
        <>
            {changePin?.step === 'current' && (
                <PinPopup
                    key="current"
                    pin_length={pinLength}
                    title={t(hasLegacyPassword ? 'settings.profile.password.popup.title.current' : 'settings.profile.pin.title.current')}
                    description={t(hasLegacyPassword ? 'settings.profile.password.popup.text.current' : 'settings.profile.pin.text.current')}
                    placeholder={t('settings.profile.password.popup.placeholder.current')}
                    onEnter={verifyCurrentCredential}
                    onClose={() => setChangePin(null)}
                />
            )}
            {changePin?.step === 'new' && (
                <PinPopup
                    key="new"
                    pin_length={changePin.pinLength}
                    title={t('settings.profile.pin.title.new')}
                    description={t('settings.profile.pin.text.new')}
                    onPinLengthChange={(length) => setChangePin({ ...changePin, pinLength: length })}
                    onEnter={async (pin) => {
                        setChangePin({ step: 'confirm', currentCredential: changePin.currentCredential, pin });
                        return true;
                    }}
                    onClose={() => setChangePin(null)}
                />
            )}
            {changePin?.step === 'confirm' && (
                <PinPopup
                    key="confirm"
                    pin_length={changePin.pin.length}
                    title={t('settings.profile.pin.title.confirm')}
                    description={t('settings.profile.pin.text.confirm')}
                    onEnter={savePin}
                    onClose={() => setChangePin(null)}
                />
            )}
            {changePin?.step === 'remove' && pinLength !== null && (
                <PinPopup
                    key="remove"
                    pin_length={pinLength}
                    title={t('settings.profile.pin.remove')}
                    description={t('settings.profile.pin.remove.text')}
                    submitLabel={t('settings.profile.pin.remove')}
                    submitVariant="danger"
                    onEnter={removePin}
                    onClose={() => setChangePin(null)}
                />
            )}
            {!account && <div>{t('common.loading')}</div>}
            {account &&
                <div className='profile-section'>
                    <div className='profile-preview'>
                        <div className='profile-section-info'>
                            <div className='profile-avatar-wrapper' onClick={editing ? () => avatarInputRef.current?.click() : undefined} data-editing={editing}>
                                <img draggable="false" className="profile-section-avatar" src={displayAvatar} alt={account?.name} />
                                
                                {editing && <div className='profile-avatar-overlay'><Upload className='profile-avatar-overlay-icon' /></div>}
                            </div>
                            <input 
                                ref={avatarInputRef}
                                type="file"
                                accept="image/*"
                                style={{ display: 'none' }}
                                onChange={handleAvatarChange}
                            />
                            {editing 
                                ? <input
                                    className='profile-edit-nickname'
                                    value={editNickname}
                                    onChange={e => setEditNickname(e.target.value)}
                                    placeholder={t('settings.profile.nickname.placeholder')}
                                    maxLength={64}
                                />
                                : <div className='profile-section-info-nickname'>{account.nickname || account.name}</div>
                            }
                            <div className='profile-section-info-name'>@{account.name}</div>
                        </div>
                        <div className='profile-section-about'>
                            <p className='profile-section-about-title'>{t('settings.profile.about')}</p>
                            <div className='profile-section-about-pills'>
                                <Tooltip id="pill-tooltip" />
                                <span className='profile-section-about-pill' data-tooltip-id="pill-tooltip" data-tooltip-content={t('settings.profile.role.tooltip')}>{account?.role}</span>
                                <span className='profile-section-about-pill' data-tooltip-id="pill-tooltip" data-tooltip-content={t('settings.profile.created.tooltip')}>{account?.created_at && new Date(account.created_at).toLocaleDateString(undefined, {
                                    year: 'numeric',
                                    month: 'long',
                                    day: 'numeric'
                                })}</span>
                            </div>
                            {editing 
                                ? <textarea
                                    className='profile-edit-bio'
                                    value={editAbout}
                                    onChange={e => setEditAbout(e.target.value)}
                                    placeholder={t('settings.profile.about.placeholder')}
                                    maxLength={300}
                                    rows={4}
                                />
                                : <p className={'profile-section-about-bio' + (account?.about ? "" : " empty")}>{account?.about || t('settings.profile.nobio')}</p>
                            }
                        </div>
                        <div className='profile-section-edit-buttons'>
                            {!editing 
                                ? <button className='profile-section-edit-button' onClick={startEditing}><Pencil className='profile-section-edit-icon' /></button>
                                : <>
                                    <button className='profile-section-edit-button cancel' onClick={cancelEditing}><X className='profile-section-edit-icon' /></button>
                                    <button className='profile-section-edit-button save' onClick={saveEditing}><Check className='profile-section-edit-icon' /></button>
                                </>
                            }
                        </div>
                    </div>
                    <div className='profile-security'>
                        <p className='profile-security-title'>{t('settings.profile.security')}</p>
                        <div className='profile-security-item'>
                            <div className="profile-security-item-title-text">
                                <p className='profile-security-item-title'>{t(hasLegacyPassword ? 'settings.profile.password' : 'settings.profile.pin')}</p>
                                <p className='profile-security-item-text'>{t(hasLegacyPassword ? 'settings.profile.password.text' : 'settings.profile.pin.text')}</p>
                                {pinLength !== null && account.two_factor_enabled && (
                                    <p className='profile-security-item-text'>{t('settings.profile.pin.remove.requires_2fa_disabled')}</p>
                                )}
                            </div>
                            <div className='profile-security-actions'>
                                <button className='profile-security-password-button' onClick={openChangePin}>
                                    {t(pinLength !== null ? 'settings.profile.pin.change' : 'settings.profile.pin.set')}
                                </button>
                                {pinLength !== null && (
                                    <button
                                        type='button'
                                        data-type='danger'
                                        disabled={account.two_factor_enabled}
                                        onClick={() => setChangePin({ step: 'remove' })}
                                    >
                                        {t('settings.profile.pin.remove')}
                                    </button>
                                )}
                            </div>
                        </div>
                        <div className='profile-security-item'>
                            <div className="profile-security-item-title-text">
                                <p className='profile-security-item-title'>{t('settings.profile.2fa')}</p>
                                <p className='profile-security-item-text'>{t('settings.profile.2fa.text')}</p>
                            </div>
                            <button className='profile-security-2fa-button' onClick={account.two_factor_enabled ? () => disable2FAPopup() : () => openEnable2FAPopup(null)}>{account.two_factor_enabled ? t('settings.profile.2fa.disable') : t('settings.profile.2fa.set')}</button>
                        </div>
                    </div>
                    <div className='profile-tokens'>
                        <p className='profile-tokens-title'>{t('settings.profile.logins')}</p>
                        <table className='profile-tokens-table'>
                            <thead>
                                <tr>
                                    {(['token', 'device', 'date', 'protected', 'revoked'] as SortKey[]).map(col => (
                                        <th key={col} className='profile-tokens-th' onClick={() => toggleSort(col)}>
                                            <span>{col.charAt(0).toUpperCase() + col.slice(1)}</span>
                                            {sort.key === col ? (sort.dir === 'asc' ? <ArrowUp className='sort-icon' /> : <ArrowDown className='sort-icon' />) : <ArrowUpDown className='sort-icon' />}
                                        </th>
                                    ))}
                                    <th></th>
                                </tr>
                            </thead>
                            <tbody>
                                {sortedTokens?.map((token: any) => {
                                    const device = parseDevice(token.user_agent, t);
                                    const isDeleting = deletingTokens.has(token.token);
                                    return (
                                        <tr key={token.token}>
                                            <td className='profile-tokens-token'>{token.token}</td>
                                            <td className='profile-tokens-device'>
                                                <div className='profile-tokens-device-info'>
                                                    <span className='profile-tokens-device-name'>{device.name} · {device.browser}</span>
                                                    <span className='profile-tokens-device-ip'>{token.ip_address ?? 'No IP'}</span>
                                                </div>
                                                {checkToken(token.token) && <span className='profile-tokens-this-device'>{t('settings.profile.logins.this_device')}</span>}
                                            </td>
                                            <td className='profile-tokens-date'>
                                                {new Date(token.created_at).toLocaleDateString(undefined, {
                                                    year: 'numeric',
                                                    month: 'short',
                                                    day: 'numeric',
                                                })}
                                            </td>
                                            <td>{token.password_protected ? t('common.yes') : t('common.no')}</td>
                                            <td>{token.revoked ? t('common.yes') : t('common.no')}</td>
                                            <td className='profile-tokens-revoke-cell'>
                                                <button
                                                    className={'profile-tokens-revoke' + (isDeleting ? ' deleted' : token.revoked ? ' delete' : '')}
                                                    disabled={isDeleting}
                                                    onClick={token.revoked && !isDeleting ? () => deleteToken(token.token) : !token.revoked ? () => revokeToken(token.token) : undefined}
                                                >
                                                    {isDeleting ? t('common.deleted') : token.revoked ? t('common.delete') : t('common.revoke')}
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            }
        </>
    );
}

export default Profile;
