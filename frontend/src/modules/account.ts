import { getConfig } from "./config";
import { makeToast } from '@wokki20/jspt';

export type AccountSummary = {
    id: string;
    name: string;
    nickname?: string;
    avatar_b64?: string;
    password_protected: boolean;
    two_factor_enabled: boolean;
    has_passkeys: boolean;
    has_passkeys_here?: boolean;
    pin_length: number | null;
};

export function requiresAccountLogin(account: AccountSummary) {
    return account.password_protected || account.pin_length != null || account.two_factor_enabled || account.has_passkeys;
}

export function showAccountLoginError(message: string) {
    makeToast({
        message,
        style: 'default-error',
        icon_left: 'circle-x',
        icon_left_type: 'lucide_icon',
        duration: 5000,
    });
}

function getAccountStorage() {
    const storage = getConfig('accounts.accountStore');
    if (storage === 'sessionStorage') return sessionStorage;
    if (storage === 'localStorage') return localStorage;
    throw new Error('Invalid account store');
}

function storeAccount(token: string) {
    getAccountStorage().setItem('account_token', token);
}

function getAccount() {
    return getAccountStorage().getItem('account_token');
}

function clearAccount() {
    getAccountStorage().removeItem('account_token');
}

export { storeAccount, getAccount, clearAccount };
