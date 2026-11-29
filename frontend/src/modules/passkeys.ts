import api from './api';
import type { AccountSummary } from './account';

export type Passkey = {
    id: number;
    name: string;
    rp_id: string;
    created_at: string;
};

const passkeyPath = '/accounts/me/passkeys';
const loginPath = '/accounts/passkey_login';

export async function loadAccounts() {
    const query = new URLSearchParams({ passkey_host: window.location.hostname });
    return await api(`/accounts/?${query}`) as AccountSummary[];
}

export function passkeyLocalhostUrl() {
    const url = new URL(window.location.href);
    if (!/^127\.(?:\d+\.){2}\d+$/.test(url.hostname) && url.hostname !== '[::1]') return null;
    url.hostname = 'localhost';
    return url.href;
}

export function supportsPasskeys() {
    const { protocol, hostname } = window.location;
    return window.isSecureContext
        && !/^\d+(?:\.\d+){3}$/.test(hostname)
        && !hostname.startsWith('[')
        && (protocol === 'https:' || (protocol === 'http:' && (hostname === 'localhost' || hostname.endsWith('.localhost'))))
        && typeof window.PublicKeyCredential?.parseCreationOptionsFromJSON === 'function'
        && typeof window.PublicKeyCredential?.parseRequestOptionsFromJSON === 'function'
        && typeof window.PublicKeyCredential?.prototype.toJSON === 'function';
}

export async function listPasskeys() {
    return await api(passkeyPath) as Passkey[];
}

export async function addPasskey(name: string) {
    const options = await api(`${passkeyPath}/options`, {}) as PublicKeyCredentialCreationOptionsJSON;
    const credential = await navigator.credentials.create({
        publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
    });
    if (!(credential instanceof PublicKeyCredential)) throw new Error('Missing passkey');

    return await api(passkeyPath, {
        name,
        challenge: options.challenge,
        credential: credential.toJSON(),
    }) as Passkey;
}

export async function removePasskey(id: number) {
    await api(`${passkeyPath}/${id}`, undefined, undefined, true, false, 'DELETE');
}

export async function signInWithPasskey(userId: string, password: string | null) {
    const options = await api(`${loginPath}/options`, {
        user_id: userId,
        with_pin: password !== null,
    }) as PublicKeyCredentialRequestOptionsJSON;
    const credential = await navigator.credentials.get({
        publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
    });
    if (!(credential instanceof PublicKeyCredential)) throw new Error('Missing passkey');

    const result = await api(loginPath, {
        user_id: userId,
        password,
        challenge: options.challenge,
        credential: credential.toJSON(),
    }) as { token: string };
    return result.token;
}
