import { getConfig } from "./config";

export type AccountSummary = {
    id: string;
    name: string;
    nickname?: string;
    avatar_b64?: string;
    password_protected: boolean;
    two_factor_enabled: boolean;
    pin_length: number | null;
};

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
