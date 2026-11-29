import './styles/Sidebar.css';
import defaultPfp from "./assets/images/default-pfp-dark.svg";
import { Settings, House, ChevronDown, Command } from 'lucide-react';
import { isDev } from './modules/dev';
import api from './modules/api';
import { useEffect, useRef, useState } from 'react';
import { requiresAccountLogin, showAccountLoginError, storeAccount, type AccountSummary } from './modules/account';
import AccountLogin from './modules/AccountLogin';
import { loadAccounts } from './modules/passkeys';
import { usePlugins } from './modules/usePlugins';
import { getTabs, onPluginsLoaded, type PluginTab } from './modules/plugins';
import { createPopup } from './modules/PopupContext';

import { useTranslation } from 'react-i18next';

function openAccountSelect() {
    const accountSelect = document.querySelector(".account-select__dash") as HTMLElement;
    accountSelect.classList.toggle("open");

    const accountSelectOptions = document.querySelector(".user-switch-account") as HTMLElement;
    accountSelectOptions.classList.toggle("active");
}

interface SidebarProps {
    account: any;
    activeTabId: string | null;
    onTabChange: (tabId: string | null) => void;
    isOpen?: boolean;
    onClose?: () => void;
    settingsBadgeCount?: number;
}

function showDevPopup() {
    createPopup({
        id: "dev-mode",
        title: "Developer Mode",
        close_button: true,
        content: (
            <div className="dev-popup">
                <h2 className="dev-popup-title">About Developer Mode</h2>
                <p>Developer mode enables additional debugging tools and verbose logging throughout the application.</p>

                <h3>Performance impact</h3>
                <p>Because of the extra logging and instrumentation, <strong>your server may run slower</strong> than usual. Opening the log page in particular can also <strong>slow down your device</strong>, especially when a lot of log entries have accumulated.</p>

                <h3>Stability</h3>
                <p>This is a development build and it <strong>may be unstable</strong>. Bugs can and likely will appear. If you run into anything, please report it on <a href="https://github.com/OmniPlayr/OmniPlayr-server/issues" className="link" target="_blank" rel="noreferrer">GitHub</a>.</p>
                <p>There is <strong>no warranty</strong> of any kind. For license details, go to <strong>Settings &gt; About</strong>. OmniPlayr is released under the MIT license.</p>

                <h3>Live updates</h3>
                <p>The frontend will <strong>hot-reload automatically</strong> when changes are made in the source, no manual refresh needed.</p>

                <h3>Contributing</h3>
                <p>Want to contribute? Make sure to read the <a href="https://omniplayr.wokki20.nl/legal/cla" className="link" target="_blank" rel="noreferrer">Contributor License Agreement</a> and the <a href="https://omniplayr.wokki20.nl/legal/code-of-conduct" className="link" target="_blank" rel="noreferrer">Code of Conduct</a> before submitting anything.</p>
            </div>
        ),
    });
}

function Sidebar({ account, activeTabId, onTabChange, isOpen, onClose, settingsBadgeCount }: SidebarProps) {
    const [accounts, setAccounts] = useState<AccountSummary[]>([]);
    const [accounts_loaded, setAccountsLoaded] = useState(false);
    const [tabs, setTabs] = useState<PluginTab[]>([]);
    const [selectedAccount, setSelectedAccount] = useState<AccountSummary | null>(null);
    const [showShortcuts, setShowShortcuts] = useState(false);
    const loginPending = useRef(false);
    const isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
    const modifierKey = isMac ? "Meta" : "Control";

    const { t } = useTranslation();

    usePlugins();

    useEffect(() => {
        loadAccounts().then(fetched => {
            setAccounts(fetched);
            setTimeout(() => setAccountsLoaded(true), 50);
        });
    }, []);

    useEffect(() => {
        setTabs(getTabs());
        const unsub = onPluginsLoaded(() => setTabs(getTabs()));
        return unsub;
    }, []);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === modifierKey) {
                setShowShortcuts(true);
            }

            if ((isMac ? e.metaKey : e.ctrlKey) && e.key.toLowerCase() === "h") {
                e.preventDefault();
                handleTabChange("__home");
            }

            if ((isMac ? e.metaKey : e.ctrlKey) && e.key === ",") {
                e.preventDefault();
                onTabChange("__settings");
            }
        };

        const handleKeyUp = (e: KeyboardEvent) => {
            if (e.key === modifierKey) {
                setShowShortcuts(false);
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener("keyup", handleKeyUp);

        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("keyup", handleKeyUp);
        };
    }, [isMac, modifierKey]);

    function handleTabChange(tabId: string | null) {
        onTabChange(tabId);
        onClose?.();
    }

    function finishLogin(token: string) {
        storeAccount(token);
        // Plugins load once per page and may keep data from the previous account.
        window.location.reload();
    }

    async function loginAccount(nextAccount: AccountSummary) {
        if (selectedAccount || loginPending.current || nextAccount.id === account?.id) return;

        if (requiresAccountLogin(nextAccount)) {
            setSelectedAccount(nextAccount);
            return;
        }

        loginPending.current = true;
        try {
            const data = await api('/accounts/login', { user_id: nextAccount.id }) as { token: string };
            finishLogin(data.token);
        } catch {
            showAccountLoginError(t('login.error.failed'));
        } finally {
            loginPending.current = false;
        }
    }

    return (
        <>
            {isOpen && <div className="sidebar-overlay" onClick={onClose} />}
            <div className={`sidebar${isOpen ? " sidebar--open" : ""}`} data-component="Sidebar">
                <div className="sidebar-header">
                    <p className="sidebar-title">{t("system_name")}</p>
                    {isDev() && <div className="sidebar-version" onClick={showDevPopup}>{t("sidebar.development")}</div>}
                </div>
                <div className="sidebar-library-list">

                </div>
                <div className="sidebar-footer">
                    <div className="sidebar-tabs">
                        <div
                            className={`sidebar-tab${activeTabId === '__home' ? ' active' : ''}`}
                            onClick={() => handleTabChange('__home')}
                            tabIndex={0}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    handleTabChange('__home');
                                }
                            }}
                        >
                            <House className="tab-icon" />
                            <p className="tab-text">{t("sidebar.tab.home")}</p>
                            {showShortcuts && (
                                <span className="sidebar-shortcut">
                                    {isMac ? <Command size={13} /> : "Ctrl"} + H
                                </span>
                            )}
                        </div>
                        {tabs.map(tab => {
                            const Icon: any = tab.icon;
                            return (
                                <div
                                    key={tab.id}
                                    className={`sidebar-tab${activeTabId === tab.id ? ' active' : ''}`}
                                    onClick={() => handleTabChange(tab.id)}
                                    tabIndex={0}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            handleTabChange(tab.id);
                                        }
                                    }}
                                >
                                    <Icon className="tab-icon" />
                                    <p className="tab-text">{tab.label}</p>
                                </div>
                            );
                        })}
                        <div
                            className={`sidebar-tab${activeTabId === "__settings" ? ' active' : ''}`}
                            onClick={() => onTabChange("__settings")}
                            tabIndex={0}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    onTabChange("__settings");
                                }
                            }}
                        >
                            <Settings className="tab-icon" />
                            <p className="tab-text">{t("sidebar.tab.settings")}</p>
                            {(settingsBadgeCount ?? 0) > 0 && (
                                <span className="update-badge">
                                    {(settingsBadgeCount ?? 0) > 9 ? "9+" : settingsBadgeCount}
                                </span>
                            )}
                            {showShortcuts && (
                                <span className="sidebar-shortcut">
                                    {isMac ? <Command size={13} /> : "Ctrl"} + ,
                                </span>
                            )}
                        </div>
                    </div>
                    <div className="sidebar-user">
                        <img draggable="false" className="user-avatar" src={account?.avatar_b64 || defaultPfp} alt={account?.name} />
                        <div className="user-info">
                            <p className="user-nickname">{account?.nickname || account?.name}</p>
                            <p className="user-name">@{account?.name}</p>
                        </div>
                        {accounts_loaded && accounts.length > 1 &&
                            <>
                                <div className="user-switch-account" onClick={openAccountSelect}>
                                    <div className="account-select__dash">
                                        {accounts.map((acc) => (
                                            <div className="sidebar-user" data-id={acc.id} key={acc.id} onClick={() => loginAccount(acc)}>
                                                <img draggable="false" className="user-avatar" src={acc.avatar_b64 || defaultPfp} alt={acc.name} />
                                                <div className="user-info">
                                                    <p className="user-nickname">{acc.nickname || acc.name}</p>
                                                    <p className="user-name">@{acc.name}</p>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                    <ChevronDown className="user-switch-account-icon" />
                                </div>
                            </>
                        }
                    </div>
                </div>
            </div>
            {selectedAccount && (
                <AccountLogin
                    account={selectedAccount}
                    onSuccess={finishLogin}
                    onClose={() => setSelectedAccount(null)}
                />
            )}
        </>
    )
}

export default Sidebar
