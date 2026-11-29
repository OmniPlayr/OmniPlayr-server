import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { CircleHelp, LogOut, Monitor, Smartphone, Tablet, Trash2 } from 'lucide-react';
import api from '../modules/api';
import { getAccount } from '../modules/account';

export type ProfileLogin = {
    token: string;
    user_agent: string | null;
    ip_address: string | null;
    created_at: string;
    password_protected: boolean;
    revoked: boolean;
};

function parseDevice(userAgent: string | null, t: TFunction): { name: string; browser: string } {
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

function loginAge(createdAt: Date, language: string) {
    const elapsedMinutes = Math.max(0, Math.floor((Date.now() - createdAt.getTime()) / 60_000));
    const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
    if (elapsedMinutes < 60) return format.format(-elapsedMinutes, 'minute');
    if (elapsedMinutes < 1_440) return format.format(-Math.floor(elapsedMinutes / 60), 'hour');
    if (elapsedMinutes < 43_200) return format.format(-Math.floor(elapsedMinutes / 1_440), 'day');
    if (elapsedMinutes < 525_600) return format.format(-Math.floor(elapsedMinutes / 43_200), 'month');
    return format.format(-Math.floor(elapsedMinutes / 525_600), 'year');
}

export default function ProfileDevices({ tokens, onChange, onSignOut }: {
    tokens: ProfileLogin[];
    onChange: (token: ProfileLogin) => void;
    onSignOut: () => void;
}) {
    const { t, i18n } = useTranslation();
    const [pending, setPending] = useState<string | null>(null);
    const [error, setError] = useState(false);
    const requestPending = useRef(false);
    const session = getAccount();
    const currentToken = session && session.length > 8 ? `${session.slice(0, 4)}*****${session.slice(-4)}` : null;
    const ordered = [...tokens].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

    async function manageLogin(token: ProfileLogin) {
        if (requestPending.current) return;
        const isCurrent = token.token === currentToken && !token.revoked;
        if (isCurrent && !window.confirm(t('settings.profile.devices.sign-out-confirm'))) return;
        requestPending.current = true;
        setPending(token.token);
        setError(false);
        try {
            const endpoint = token.revoked ? '/accounts/delete_token' : '/accounts/revoke';
            if (await api(endpoint, { token: token.token }) !== true) throw new Error('Login update failed');
            onChange(token);
            if (isCurrent && getAccount() === session) onSignOut();
        } catch {
            setError(true);
        } finally {
            requestPending.current = false;
            setPending(null);
        }
    }

    function renderGroup(title: string, entries: ProfileLogin[], empty?: string) {
        if (!entries.length && !empty) return null;
        return (
            <section className="profile-device-group">
                <h3>{title}</h3>
                {!entries.length && <p className="profile-row-detail">{empty}</p>}
                {entries.length > 0 && (
                    <ul className="profile-device-list">
                        {entries.map(token => {
                            const { name, browser } = parseDevice(token.user_agent, t);
                            const Icon = !token.user_agent ? CircleHelp : /iPad|Tablet/.test(token.user_agent) ? Tablet
                                : /Android|iPhone|Mobile/.test(token.user_agent) ? Smartphone : Monitor;
                            const ActionIcon = token.revoked ? Trash2 : LogOut;
                            const date = new Date(token.created_at);
                            const action = t(token.revoked ? 'common.delete' : 'common.revoke');
                            return (
                                <li key={token.token} className="profile-device-row">
                                    <span className="profile-row-icon"><Icon size={20} aria-hidden="true" /></span>
                                    <div className="profile-device-details">
                                        <p className="profile-row-title">{name} · {browser}</p>
                                        <div className="profile-device-meta">
                                            <time dateTime={token.created_at} title={date.toLocaleString(i18n.language)}>
                                                {loginAge(date, i18n.language)}
                                            </time>
                                            {token.ip_address && <span>{token.ip_address}</span>}
                                            <span>{t(token.password_protected ? 'settings.profile.devices.credential-used' : 'settings.profile.devices.no-credential')}</span>
                                            <code>{token.token}</code>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        data-type="secondary"
                                        className="profile-device-action profile-device-action-danger"
                                        disabled={pending !== null}
                                        aria-label={`${action} (${name}, ${browser}, ${token.token})`}
                                        title={action}
                                        onClick={() => void manageLogin(token)}
                                    >
                                        <ActionIcon size={18} aria-hidden="true" />
                                        <span>{pending === token.token ? t('common.loading') : action}</span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </section>
        );
    }

    return (
        <div className="profile-devices">
            {error && <p className="profile-row-error" role="alert">{t('settings.profile.devices.error')}</p>}
            {renderGroup(t('settings.profile.devices.current'), ordered.filter(token => !token.revoked && token.token === currentToken))}
            {renderGroup(t('settings.profile.devices.other'), ordered.filter(token => !token.revoked && token.token !== currentToken), t('settings.profile.devices.empty'))}
            {renderGroup(t('settings.profile.devices.revoked'), ordered.filter(token => token.revoked))}
        </div>
    );
}

