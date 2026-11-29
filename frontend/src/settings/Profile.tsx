import '../styles/settings/Profile.css';
import api from '../modules/api';
import { startTransition, useEffect, useState, useRef, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import defaultPfp from '../assets/images/default-pfp-dark.svg';
import { Tooltip } from 'react-tooltip';
import { ArrowLeft, Check, ChevronRight, KeyRound, LockKeyhole, MonitorSmartphone, Pencil, ShieldCheck, ShieldOff, Trash2, Upload, X, type LucideIcon } from 'lucide-react';
import { clearAccount, getAccount } from '../modules/account';
import PinPopup from '../modules/PinPopup';
import Passkeys from './Passkeys';
import ProfileDevices, { type ProfileLogin } from './ProfileDevices';
import { getProfileSection, profileSections, type ProfileSection } from './profileSections';
import { useIsMobile } from '../modules/useIsMobile';
import { useTranslation } from 'react-i18next';
import AuthenticatorPopup from './AuthenticatorPopup';
import { makeToast } from '@wokki20/jspt';

type ChangePinStep =
    | { step: 'current' }
    | { step: 'new'; currentCredential?: string; pinLength: 4 | 6 }
    | { step: 'confirm'; currentCredential?: string; pin: string }
    | { step: 'remove' };

type AuthenticatorDialog =
    | { kind: 'loading' | 'disable' }
    | { kind: 'setup'; qr: string; secret: string };

function Profile() {
    const navigate = useNavigate();
    const { pathname, state } = useLocation();
    const isMobile = useIsMobile();
    const activeSection = isMobile ? getProfileSection(pathname.split('/').filter(Boolean)[3]) : undefined;
    const [lastSection, setLastSection] = useState(activeSection);
    if (activeSection && activeSection !== lastSection) setLastSection(activeSection);
    if (!isMobile && lastSection) setLastSection(undefined);
    const panelSection = isMobile ? activeSection ?? lastSection : undefined;
    const profileRef = useRef<HTMLDivElement>(null);
    const [account, setAccount] = useState<any>(null);
    const [authenticatorDialog, setAuthenticatorDialog] = useState<AuthenticatorDialog>();
    const requestingSetup = useRef(false);
    const [changePin, setChangePin] = useState<ChangePinStep | null>(null);
    const [editing, setEditing] = useState(false);
    const [saving, setSaving ] = useState(false);

    const [editNickname, setEditNickname] = useState('');
    const [editAbout, setEditAbout] = useState('');
    const [editAvatar, setEditAvatar] = useState<string | null>(null);

    const avatarInputRef = useRef<HTMLInputElement>(null);

    const { t } = useTranslation();

    function leaveProfile() {
        clearAccount();
        startTransition(() => {
            navigate('/', { replace: true });
            window.dispatchEvent(new Event('account-switched'));
        });
    }

    function updateLogins(login: ProfileLogin) {
        setAccount((previous: { tokens: ProfileLogin[] }) => ({
            ...previous,
            tokens: login.revoked
                ? previous.tokens.filter(token => token.token !== login.token)
                : previous.tokens.map(token => token.token === login.token ? { ...token, revoked: true } : token),
        }));
    }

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

    async function openAuthenticator() {
        if (account.two_factor_enabled) {
            setAuthenticatorDialog({ kind: 'disable' });
            return;
        }
        if (requestingSetup.current) return;

        requestingSetup.current = true;
        const loading = { kind: 'loading' } as const;
        setAuthenticatorDialog(loading);
        try {
            const setup = await api(`/accounts/${account.id}/2fa`) as { qr?: string; secret?: string; message?: string };
            if (!setup.qr || !setup.secret) {
                const key = setup.message === 'You must have a password to enable 2FA'
                    ? 'settings.profile.2fa.popup.error.password'
                    : 'settings.profile.2fa.popup.error.request';
                makeToast({ message: t(key), style: 'default-error' });
                setAuthenticatorDialog(current => current === loading ? undefined : current);
                return;
            }
            const { qr, secret } = setup;
            setAuthenticatorDialog(current => current === loading ? { kind: 'setup', qr, secret } : current);
        } catch {
            setAuthenticatorDialog(current => current === loading ? undefined : current);
            makeToast({ message: t('settings.profile.2fa.popup.error.request'), style: 'default-error' });
        } finally {
            requestingSetup.current = false;
        }
    }

    async function verifyAuthenticator(code: string) {
        const disabling = authenticatorDialog?.kind === 'disable';
        try {
            const result = await api(`/accounts/${account.id}/2fa`, { code }, undefined, true, false, disabling ? 'DELETE' : 'POST');
            if (result !== 'success') return t('settings.profile.2fa.popup.error.code');
            setAccount((previous: typeof account) => ({ ...previous, two_factor_enabled: !disabling }));
            setAuthenticatorDialog(undefined);
            makeToast({ message: t(disabling ? 'settings.profile.2fa.toast.disabled' : 'settings.profile.2fa.toast.enabled'), style: 'default' });
            return true;
        } catch {
            return t('settings.profile.2fa.popup.error.request');
        }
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
            leaveProfile();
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

    function renderGroup(id: ProfileSection, Icon: LucideIcon, description: string, content: ReactNode, panel?: ProfileSection, enabled?: boolean) {
        const title = t(profileSections[id]);
        if (panel) return panel === id && (
            <section className="profile-group-page" aria-label={title}>
                <p className="profile-row-detail">{description}</p>
                {content}
            </section>
        );
        const heading = (
            <>
                <span className="profile-row-icon"><Icon size={21} aria-hidden="true" /></span>
                <div className="profile-row-copy">
                    <p className="profile-row-title">
                        {title}
                        {enabled !== undefined && (
                            <span className="profile-row-status">
                                {t(enabled ? 'settings.profile.lock.on' : 'settings.profile.lock.off')}
                            </span>
                        )}
                    </p>
                    <p className="profile-row-detail">{description}</p>
                </div>
            </>
        );
        if (!isMobile) return (
            <section className="profile-group" aria-label={title}>
                <div className="profile-group-heading">{heading}</div>
                <div className="profile-group-actions">{content}</div>
            </section>
        );
        return (
            <Link className="profile-group-link" data-section={id} to={`/settings/accounts/profile/${id}`} state={{ fromProfile: true }}>
                {heading}
                <ChevronRight className="profile-group-chevron" size={19} aria-hidden="true" />
            </Link>
        );
    }

    function closePanel() {
        if (state?.fromProfile) {
            navigate(-1);
        } else {
            navigate('/settings/accounts/profile', { replace: true });
        }
    }

    function renderSections(panel?: ProfileSection) {
        const security = (
            <>
                {renderGroup('pin', LockKeyhole, t(hasLegacyPassword ? 'settings.profile.password.text' : 'settings.profile.pin.text'), (
                    <div className="profile-options">
                        <button type="button" className="profile-option" onClick={openChangePin}>
                            <span className="profile-row-icon"><Pencil size={19} aria-hidden="true" /></span>
                            <span>{t(pinLength !== null ? 'settings.profile.pin.change' : 'settings.profile.pin.set')}</span>
                        </button>
                        {pinLength !== null && (
                            <button type="button" className="profile-option profile-option-danger" disabled={account.two_factor_enabled}
                                onClick={() => setChangePin({ step: 'remove' })}>
                                <span className="profile-row-icon"><Trash2 size={19} aria-hidden="true" /></span>
                                <span>
                                    {t('settings.profile.pin.remove')}
                                    {account.two_factor_enabled && <small className="profile-row-detail">{t('settings.profile.pin.remove.requires_2fa_disabled')}</small>}
                                </span>
                            </button>
                        )}
                    </div>
                ), panel, Boolean(account.password_protected))}
                {renderGroup('authenticator', ShieldCheck, t('settings.profile.authenticator.text'), (
                    <div className="profile-options">
                        <button type="button" className={account.two_factor_enabled ? 'profile-option profile-option-danger' : 'profile-option'}
                            onClick={() => void openAuthenticator()}>
                            <span className="profile-row-icon">
                                {account.two_factor_enabled ? <ShieldOff size={19} aria-hidden="true" /> : <ShieldCheck size={19} aria-hidden="true" />}
                            </span>
                            <span>{t(account.two_factor_enabled ? 'settings.profile.2fa.disable' : 'settings.profile.2fa.set')}</span>
                        </button>
                        {account.two_factor_enabled && (
                            <Link className="profile-option" to="/settings/accounts/backup-codes">
                                <span className="profile-row-icon"><KeyRound size={19} aria-hidden="true" /></span>
                                <span>{t('settings.tab.people.backup_codes')}</span>
                            </Link>
                        )}
                    </div>
                ), panel, Boolean(account.two_factor_enabled))}
                {renderGroup('passkeys', KeyRound, t('settings.profile.passkeys.text'), <Passkeys />, panel)}
            </>
        );
        return (
            <>
                {!panel ? (
                    <div className="profile-security">
                        <h2 className="profile-security-title">{t('settings.profile.security')}</h2>
                        {security}
                    </div>
                ) : panel !== 'devices' && security}
                {renderGroup('devices', MonitorSmartphone, t('settings.profile.devices.text'), (
                    <ProfileDevices tokens={account.tokens} onChange={updateLogins} onSignOut={leaveProfile} />
                ), panel)}
            </>
        );
    }

    return (
        <>
            {authenticatorDialog && (
                <AuthenticatorPopup
                    setup={authenticatorDialog.kind === 'setup' ? authenticatorDialog : undefined}
                    loading={authenticatorDialog.kind === 'loading'}
                    disabling={authenticatorDialog.kind === 'disable'}
                    onVerify={verifyAuthenticator}
                    onClose={() => setAuthenticatorDialog(undefined)}
                />
            )}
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
                <div className="profile-section" inert={Boolean(activeSection)} aria-hidden={Boolean(activeSection)} ref={profileRef}>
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
                    {renderSections()}
                </div>
            }
            {account && panelSection && (
                <div className="profile-panel-viewport">
                    <div
                        key={panelSection}
                        className="profile-panel"
                        data-closing={!activeSection}
                        inert={!activeSection}
                        aria-hidden={!activeSection}
                        onAnimationEnd={event => {
                            if (event.target !== event.currentTarget || activeSection) return;
                            setLastSection(undefined);
                            if (document.activeElement === document.body) {
                                profileRef.current?.querySelector<HTMLAnchorElement>(`[data-section="${panelSection}"]`)?.focus({ preventScroll: true });
                            }
                        }}
                    >
                        <header className="settings-profile-heading">
                            <button type="button" data-type="secondary" aria-label={t('common.back')}
                                autoFocus onClick={closePanel}>
                                <ArrowLeft size={20} aria-hidden="true" />
                            </button>
                            <h1>{t(profileSections[panelSection])}</h1>
                        </header>
                        {renderSections(panelSection)}
                    </div>
                </div>
            )}
        </>
    );
}

export default Profile;
