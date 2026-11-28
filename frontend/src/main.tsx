// Parser Action
// @devonly.look-for-start
import './i18n'
import { StrictMode, useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { createRoot } from 'react-dom/client'
import 'normalize.css';
import './styles/themes/light.css'
import './styles/themes/dark.css'
import './styles/themes/transparent.css'
import './styles/fonts/default-fonts.css'
import Login from './login.tsx'
import AccountSelect from './AccountSelect.tsx';
import Dashboard from './Dashboard.tsx';
import {Player} from './Player.tsx';
import Sidebar from './Sidebar.tsx';
import Infobar from './Infobar.tsx';
import BottomNav from './BottomNav.tsx';
import { getAccount } from './modules/account.ts';
import {
    getPluginsMenuItems,
    getRoutes,
    getTab,
    getTabByUrl,
    notifyPluginsLoaded,
} from '@omniplayr/plugins';
import { usePlugins } from './modules/usePlugins';
import { setNavigate } from './modules/navigate';
import { useSearchParams } from "react-router-dom";
import api from './modules/api.ts';
import { getConfig } from './modules/config.ts';
import Header from './Header.tsx';
import Settings from './Settings.tsx';
import { initSafeMode } from './modules/safeMode';
import Shutdown from './Shutdown.tsx';
import { generateCssVars } from './modules/customColor.ts';
import MobileNotifications from './MobileNotifications.tsx';
import { NotificationsProvider } from './modules/NotificationsContext';
import { ReleaseChangelogOnLaunch } from './ReleaseChangelog';
import { player } from './modules/player';
import Updating from './Updating.tsx';
import Failure from './Fail.tsx';
import '@wokki20/jspt/dist/jspt.css';
import { useIsMobile } from './modules/useIsMobile';
// @devonly.start
import DeveloperContext from './modules/DeveloperContext';
// @devonly.end
import './styles/index.css';
import PinPopup from './modules/PinPopup.tsx';

export { useIsMobile } from './modules/useIsMobile';
declare global {
    interface Window {
        __omniplayrRoot?: ReturnType<typeof createRoot>;
    }
}

const savedTheme = localStorage.getItem('theme') ?? 'dark';
const preferSystemTheme = localStorage.getItem('prefer_system_theme') === 'true' ? true : false;

if (preferSystemTheme) {
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
        document.documentElement.setAttribute('data-theme', 'dark');
        document.documentElement.setAttribute('prefer-system-theme', 'true');
    } else {
        document.documentElement.setAttribute('data-theme', 'light');
        document.documentElement.setAttribute('prefer-system-theme', 'true');
    }
} else {
    document.documentElement.setAttribute('data-theme', savedTheme);
}

const savedFont = localStorage.getItem('font');
if (savedFont) {
    document.documentElement.setAttribute('data-font', savedFont);
}

const customColor = localStorage.getItem('custom_color');
if (customColor) {
    if (customColor && /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/.test(customColor)) {
        const cssVars = generateCssVars(customColor, 'clr-primary');
        if (cssVars) document.documentElement.style.cssText += cssVars;
    }
}

function isTokenValid(): boolean {
    const access_expiry = localStorage.getItem('access_token_expires');
    const access_token = localStorage.getItem('access_token');
    if (access_expiry && access_token) {
        const expiryTime = new Date(access_expiry).getTime();
        return Date.now() < expiryTime;
    }
    return false;
}

async function loadAccount() {
    return await api("get_account", undefined, { account_id: "me" }) as any;
}

type BackendFatalState = {
    active?: boolean;
    code?: string;
    message?: string;
    stage?: string | null;
    details?: string;
    created_at?: string;
};

const FAILURE_STATE_STORAGE_KEY = 'omniplayr_backend_failure_state';

async function readBackendFatalState(): Promise<BackendFatalState | null> {
    try {
        const res = await fetch(`/omniplayr-fatal-state.json?ts=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return null;
        return await res.json() as BackendFatalState;
    } catch {
        return null;
    }
}

function buildFailureUrl(state: BackendFatalState): string {
    const params = new URLSearchParams();
    if (state.code) params.set('code', state.code);
    if (state.message) params.set('message', state.message);
    return `/failure${params.toString() ? `?${params.toString()}` : ''}`;
}

async function loadPlugins(): Promise<void> {
    const installedModules = import.meta.glob('./plugins/*/index.{ts,tsx}');

    const discoveredLocalModules = import.meta.env.DEV
        ? import.meta.glob([
            './local-plugins/*/index.{ts,tsx}',
            './local-plugins/*/frontend/index.{ts,tsx}',
            './local-plugins/frontend/index.{ts,tsx}',
            './local-plugins/index.{ts,tsx}',
        ])
        : {};

    const installedPluginIds = new Set(
        Object.keys(installedModules)
            .map(modulePath => modulePath.match(/^\.\/plugins\/([^/]+)\//)?.[1])
            .filter((id): id is string => !!id)
    );

    const localModules = Object.fromEntries(
        Object.entries(discoveredLocalModules).filter(([modulePath]) => {
            const pluginId = modulePath.match(
                /^\.\/local-(?:frontend-)?plugins\/([^/]+)\//
            )?.[1];

            return !pluginId || !installedPluginIds.has(pluginId);
        })
    );

    const modules = {
        ...installedModules,
        ...localModules,
    };

    console.log('[plugins] installed entries', Object.keys(installedModules));
    console.log('[plugins] local entries', Object.keys(localModules));

    const entries = Object.entries(modules);
    const initResults = await Promise.allSettled(
        entries.map(async ([, moduleLoader]) => {
            const module = await (moduleLoader as () => Promise<{ init?: () => unknown }>)();
            if (typeof module?.init === 'function') {
                await module.init();
            }
        })
    );

    initResults.forEach((result, index) => {
        if (result.status === 'rejected') {
            console.error(`[plugins] could not load ${entries[index][0]}:`, result.reason);
        }
    });

    notifyPluginsLoaded();
}

function NavigateSetter() {
    const nav = useNavigate();
    useEffect(() => { setNavigate(nav); }, [nav]);
    return null;
}

function resolveActiveTabFromPath(pathname: string): string | null {
    if (pathname === '/' || /^\/dashboard\/?$/.test(pathname)) return '__home';
    if (pathname.startsWith('/settings')) return '__settings';
    if (pathname.startsWith('/notifications')) return '__mobile_notifications';
    const tab = getTabByUrl(pathname);
    if (tab) return tab.id;
    return null;
}

let pluginsLoadPromise: Promise<void> | null = null;

function loadPluginsOnce(): Promise<void> {
    if (!pluginsLoadPromise) {
        pluginsLoadPromise = loadPlugins().catch(error => {
            pluginsLoadPromise = null;
            throw error;
        });
    }

    return pluginsLoadPromise;
}

function AppShell() {
    const location = useLocation();
    const navigate = useNavigate();
    const [isAuth, setIsAuth] = useState(() => isTokenValid());
    const [accountId, setAccountId] = useState<string | null>(getAccount);
    const accountToken = getAccount();
    const showShell = isAuth && !!accountId && !!accountToken && location.pathname !== '/login' && location.pathname !== '/shutdown' && location.pathname !== '/updating' && location.pathname !== '/failure';
    const [account, setAccount] = useState<any>(null);
    const [searchParams, setSearchParams] = useSearchParams();
    const isMobile = useIsMobile();
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [safeMode, setSafeMode] = useState(false);
    const [updateAvailable, setUpdateAvailable] = useState(false);
    const [pluginsLoaded, setPluginsLoaded] = useState(false);

    useEffect(() => {
        if (location.pathname === '/failure' || location.pathname === '/shutdown' || location.pathname === '/updating') return;

        let stopped = false;
        let misses = 0;

        const checkBackend = async () => {
            const baseUrl = getConfig<string>("api.apiUrl") ?? "";

            try {
                const res = await fetch(`${baseUrl}/api/info/safe-mode`, { cache: 'no-store' });
                if (res.ok) {
                    misses = 0;
                    return;
                }
                throw new Error(`Backend health check failed: ${res.status}`);
            } catch {
                misses += 1;
            }

            const fatalState = await readBackendFatalState();
            if (stopped) return;

            if (fatalState?.active) {
                sessionStorage.setItem(FAILURE_STATE_STORAGE_KEY, JSON.stringify(fatalState));
                navigate(buildFailureUrl(fatalState), { replace: true });
                return;
            }

            if (misses >= 3) {
                const unreachableState: BackendFatalState = {
                    active: true,
                    code: 'OP-BACKEND-RUNTIME-UNREACHABLE-001',
                    message: 'Backend is unreachable',
                    details: 'The frontend could not reach the backend API, and no backend fatal report was available. The backend may have been stopped, killed, or disconnected before it could write a crash report.',
                    created_at: new Date().toISOString(),
                };
                sessionStorage.setItem(FAILURE_STATE_STORAGE_KEY, JSON.stringify(unreachableState));
                navigate(buildFailureUrl(unreachableState), { replace: true });
            }
        };

        const intervalId = window.setInterval(checkBackend, 5000);
        void checkBackend();

        return () => {
            stopped = true;
            window.clearInterval(intervalId);
        };
    }, [location.pathname, navigate]);

    const [activeTabId, setActiveTabId] = useState<string | null>(() =>
        resolveActiveTabFromPath(location.pathname)
    );

    const checkUpdates = async () => {
        const result = await api('/update/check?force=true') as { error?: string; update_available?: boolean };
        if (result.error) throw new Error(result.error);
        setUpdateAvailable(!!result.update_available);
    };

    const [navHistory, setNavHistory] = useState<string[]>([location.pathname]);
    const [historyIndex, setHistoryIndex] = useState(0);

    useEffect(() => {
        if (!isAuth || !accountId) return;

        api("check_update").then((res: any) => {
            if (res?.update_available) setUpdateAvailable(true);
        }).catch(() => {});

        const initializePluginsAndPlayer = async (sm: boolean) => {
            setSafeMode(sm);

            if (!sm) {
                try {
                    await loadPluginsOnce();
                } catch (error) {
                    console.error(error);
                }
            }

            setPluginsLoaded(true);
            void player.restoreCurrentTrackState();
        };

        initSafeMode()
            .then(initializePluginsAndPlayer)
            .catch(() => initializePluginsAndPlayer(false));
    }, [isAuth, accountId]);

    useEffect(() => {
        if (!showShell) return;

        setNavHistory(prev => {
            const current = prev.slice(0, historyIndex + 1);
            if (current[current.length - 1] === location.pathname) return prev;
            const next = [...current, location.pathname];
            setHistoryIndex(next.length - 1);
            return next;
        });
    }, [location.pathname, showShell]);

    useEffect(() => {
        if (!showShell) return;
        const resolved = resolveActiveTabFromPath(location.pathname);
        setActiveTabId(resolved);
    }, [location.pathname, showShell]);

    useEffect(() => {
        setSidebarOpen(false);
    }, [location.pathname]);

    useEffect(() => {
        if (!isMobile) setSidebarOpen(false);
    }, [isMobile]);

    const goBack = () => {
        if (historyIndex > 0) {
            const newIndex = historyIndex - 1;
            setHistoryIndex(newIndex);
            navigate(navHistory[newIndex]);
        }
    };

    const goForward = () => {
        if (historyIndex < navHistory.length - 1) {
            const newIndex = historyIndex + 1;
            setHistoryIndex(newIndex);
            navigate(navHistory[newIndex]);
        }
    };

    usePlugins();

    const handleTabChange = (tabId: string | null) => {
        if (!tabId) return;
        if (tabId === '__home') {
            navigate('/');
            return;
        }
        if (tabId === '__settings') {
            navigate('/settings');
            return;
        }
        if (tabId === '__mobile_notifications') {
            navigate('/notifications');
            return;
        }
        const tab = getTab(tabId);
        if (tab?.url) {
            navigate(tab.url);
            return;
        }
        setActiveTabId(tabId);
    };

    useEffect(() => {
        const id = searchParams.get("account_id");
        if (!id) return;
        setAccountId(id);
        setIsAuth(isTokenValid());
        setNavHistory(['/']);
        setHistoryIndex(0);
        setActiveTabId('__home');
        navigate('/dashboard');
        setSearchParams({});
    }, [searchParams]);

    useEffect(() => {
        if (!accountId) return;
        loadAccount()
            .then(fetched => setAccount(fetched))
            .catch((err) => {
                const status = err?.status ?? err?.response?.status;
                if (status === 401 || status === 403) {
                    setAccountId(null);
                    navigate('/');
                }
            });
    }, [accountId]);

    useEffect(() => {
        setIsAuth(isTokenValid());
    }, [accountId]);

    const routeTabId = resolveActiveTabFromPath(location.pathname);
    const resolvedTabId = routeTabId ?? activeTabId;
    const activeTab = resolvedTabId ? getTab(resolvedTabId) : null;
    const ActiveTabView = activeTab?.view ?? null;

    
    const pluginActionRequiredCount = getPluginsMenuItems().filter(
        item => item.needsInteraction && (!item.adminOnly || account?.role === 'admin')
    ).length;

    const settingsBadgeCount = pluginActionRequiredCount + (updateAvailable ? 1 : 0);

    return (
        <>
            {showShell && accountToken ? (
                <NotificationsProvider accountToken={accountToken}>
                    {/* @devonly.start */}
                    <DeveloperContext />
                    {/* @devonly.end */}
                    <div className="dashboard" data-component="Dashboard">
                        {!isMobile && (
                            <Header
                                canGoBack={historyIndex > 0}
                                canGoForward={historyIndex < navHistory.length - 1}
                                onBack={goBack}
                                onForward={goForward}
                                safeMode={safeMode}
                                updateAvailable={updateAvailable}
                                onUpdateClick={() => navigate('/settings/about')}
                            />
                        )}
                        <div className="dashboard-hor">
                            <ReleaseChangelogOnLaunch />
                            {isMobile && (
                                <>
                                <BottomNav
                                    onMenuToggle={() => setSidebarOpen(prev => !prev)}
                                    onHome={() => handleTabChange('__home')}
                                    onSettings={() => handleTabChange('__settings')}
                                    onNotifications={() => handleTabChange('__mobile_notifications')}
                                    activeTabId={routeTabId}
                                    isMenuOpen={sidebarOpen}
                                    settingsBadgeCount={settingsBadgeCount}
                                />
                                <Player />
                                </>
                            )}
                            {!isMobile && (
                                <Sidebar
                                    account={account}
                                    activeTabId={resolvedTabId}
                                    onTabChange={handleTabChange}
                                    settingsBadgeCount={settingsBadgeCount}
                                />
                            )}
                            {isMobile && (
                                <Sidebar
                                    account={account}
                                    activeTabId={resolvedTabId}
                                    onTabChange={handleTabChange}
                                    isOpen={sidebarOpen}
                                    onClose={() => setSidebarOpen(false)}
                                />
                            )}
                            <div className="dashboard-main">
                                {ActiveTabView ? (
                                    <ActiveTabView />
                                ) : (
                                    <Routes>
                                        <Route path="/" element={<Dashboard />} />
                                        <Route path="/settings/*" element={<Settings account={account} updateAvailable={updateAvailable} onRefreshCheck={checkUpdates} pluginsInteractionRequired={pluginActionRequiredCount} />} />
                                        <Route path='/notifications' element={<MobileNotifications />} />
                                        <Route path="/dashboard" element={<Dashboard />} />
                                        {getRoutes().map(({ path, component: Component }) => (
                                            <Route key={path} path={path} element={<Component />} />
                                        ))}
                                        <Route path="*" element={pluginsLoaded ? <Navigate to="/" /> : null} />
                                    </Routes>
                                )}
                            </div>
                            {!isMobile && (
                                <Infobar/>
                            )}
                        </div>
                        {!isMobile && (
                            <Player />
                        )}
                    </div>
                </NotificationsProvider>
            ) : (
                <Routes>
                    <Route path="/login" element={<Login />} />
                    <Route path="/shutdown" element={<Shutdown />} />
                    <Route path="/updating" element={<Updating />} />     
                    <Route path="/failure" element={<Failure />} />            
                    <Route path="/" element={
                        !isTokenValid()
                            ? <Navigate to="/login" />
                            : <AccountSelect onAccountSelected={(id) => {
                                if (pluginsLoadPromise) {
                                    // The previous account’s plugins are still loaded.
                                    window.location.reload();
                                } else {
                                    setAccountId(id);
                                }
                            }} />
                    } />
                    <Route path="*" element={<Navigate to="/login" />} />
                </Routes>
            )}
            <NavigateSetter />
        </>
    );
}

function App() {
    const [shellKey, setShellKey] = useState(0);

    useEffect(() => {
        const handler = () => setShellKey(k => k + 1);
        window.addEventListener('account-switched', handler);
        return () => window.removeEventListener('account-switched', handler);
    }, []);

    return (
        <BrowserRouter>
            <AppShell key={shellKey} />
        </BrowserRouter>
    )
}

const rootElement = document.getElementById('root')!;
const root = window.__omniplayrRoot ?? createRoot(rootElement);
window.__omniplayrRoot = root;

root.render(
    <StrictMode>
        <App />
    </StrictMode>,
)

export default AppShell
