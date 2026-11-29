import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import api from './modules/api';
import './styles/AccountSelect.css';
import defaultPfp from './assets/images/default-pfp-dark.svg';
import { requiresAccountLogin, showAccountLoginError, storeAccount, type AccountSummary } from './modules/account';
import AccountLogin from './modules/AccountLogin';
import { loadAccounts } from './modules/passkeys';

function AccountSelect({ onAccountSelected }: { onAccountSelected: (id: string) => void }) {
    const { t } = useTranslation();
    const [accounts, setAccounts] = useState<AccountSummary[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [selected, setSelected] = useState<AccountSummary | null>(null);
    const [fadingOut, setFadingOut] = useState(false);
    const loginPending = useRef(false);

    function finishLogin(id: string, token: string) {
        storeAccount(token);
        setFadingOut(true);
        setTimeout(() => onAccountSelected(id), 600);
    }

    useEffect(() => {
        loadAccounts()
            .then(fetched => {
                setAccounts(fetched);
                setTimeout(() => setLoaded(true), 50);
            })
            .catch(error => {
                if (error.status === 401 || error.status === 403) {
                    window.location.href = '/login';
                    showAccountLoginError(t('login.error.wrong-password'));
                    return;
                }

                setLoaded(true);
                showAccountLoginError('Could not load accounts. Try refreshing or check the backend logs.');
            });
    }, [t]);

    async function loadAccount(account: AccountSummary) {
        if (selected || loginPending.current) return;
        setSelected(account);

        if (requiresAccountLogin(account)) return;

        loginPending.current = true;
        try {
            const data = await api('/accounts/login', { user_id: account.id }) as { token: string };
            finishLogin(account.id, data.token);
        } catch {
            showAccountLoginError(t('login.error.failed'));
            setSelected(null);
        } finally {
            loginPending.current = false;
        }
    }

    return (
        <>
            <div
                className={`account-select ${loaded ? 'active' : ''} ${fadingOut ? 'fading-out' : ''}`}
                style={{ pointerEvents: selected ? 'none' : 'auto' }}
            >
                <h1>{t('accountSelect.title')}</h1>

                <div className="account-select-options">
                    {accounts.map((account, i) => (
                        <div
                            key={account.id}
                            className={`account-select-option ${selected?.id === account.id ? 'loading' : ''}`}
                            style={{ '--i': i } as CSSProperties}
                            data-id={account.id}
                            onClick={() => loadAccount(account)}
                        >
                            <img src={account.avatar_b64 || defaultPfp} alt={account.name} />
                            <span>{account.nickname || account.name}</span>
                        </div>
                    ))}
                </div>
            </div>

            {selected && !fadingOut && requiresAccountLogin(selected) && (
                <AccountLogin
                    account={selected}
                    onSuccess={token => finishLogin(selected.id, token)}
                    onClose={() => setSelected(null)}
                />
            )}
        </>
    );
}

export default AccountSelect;
