import { useState, useEffect, useRef, useCallback } from 'react';
import { getConfig } from './config';
import { getAccount } from './account';

export type NotificationAction =
    | { type: 'external'; url: string }
    | { type: 'internal'; path: string }
    | null;

export interface Notification {
    id: number;
    icon: string;
    title: string;
    text: string;
    action_type: string | null;
    action_url: string | null;
    read: boolean;
    created_at: string;
}

export function toAction(action_type: string | null, action_url: string | null): NotificationAction {
    if (!action_type || !action_url) return null;
    if (action_type === 'external') return { type: 'external', url: action_url };
    if (action_type === 'internal') return { type: 'internal', path: action_url };
    return null;
}

function buildWsUrl(accountToken: string): string {
    const token = localStorage.getItem('access_token') ?? '';
    const wsBase = (getConfig<string>('api.terminalUrl') ?? `ws://${location.hostname}:8224`).replace(/\/$/, '');
    return `${wsBase}/api/notifications/ws?token=${encodeURIComponent(token)}&account_token=${encodeURIComponent(accountToken)}`;
}

export interface UseNotificationsResult {
    notifications: Notification[];
    unreadCount: number;
    unreadDisplay: string;
    deleteNotification: (id: number) => boolean;
    markRead: (id: number) => void;
    markAllRead: () => void;
    clearAll: () => boolean;
    connected: boolean;
    toastQueue: Notification[];
    dismissToast: (id: number) => void;
    refreshNotifications: () => void;
}

export function useNotifications(accountToken: string): UseNotificationsResult {
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [unreadDisplay, setUnreadDisplay] = useState('0');
    const [loadedAccount, setLoadedAccount] = useState<string | null>(null);
    const [connected, setConnected] = useState(false);
    const [toastQueue, setToastQueue] = useState<Notification[]>([]);
    const [refreshKey, setRefreshKey] = useState(0);
    const wsRef = useRef<WebSocket | null>(null);
    const toastAccount = useRef(accountToken);

    const applyUnread = (count: number, display: string) => {
        setUnreadCount(count);
        setUnreadDisplay(display);
    };

    useEffect(() => {
        let ws: WebSocket;
        let reconnectTimeout: ReturnType<typeof setTimeout>;
        let cancelled = false;

        const connect = () => {
            if (cancelled) return;
            ws = new WebSocket(buildWsUrl(accountToken));
            wsRef.current = ws;

            ws.onopen = () => {
                if (!cancelled) setConnected(true);
            };

            ws.onmessage = (e) => {
                if (cancelled) return;
                const msg = JSON.parse(e.data);

                if (msg.type === 'init') {
                    if (toastAccount.current !== accountToken) {
                        toastAccount.current = accountToken;
                        setToastQueue([]);
                    }
                    setNotifications(msg.notifications ?? []);
                    applyUnread(msg.unread_count ?? 0, msg.unread_display ?? '0');
                    setLoadedAccount(accountToken);
                } else if (msg.type === 'notification') {
                    setNotifications(prev => [msg.data, ...prev]);
                    setToastQueue(prev => [...prev, msg.data]);
                    applyUnread(msg.unread_count ?? 0, msg.unread_display ?? '0');
                } else if (msg.type === 'deleted' || msg.type === 'clear_all') {
                    const ids = new Set<number>(msg.type === 'deleted' ? [msg.id] : msg.ids);
                    setNotifications(prev => prev.filter(n => !ids.has(n.id)));
                    setToastQueue(prev => prev.filter(n => !ids.has(n.id)));
                    applyUnread(msg.unread_count ?? 0, msg.unread_display ?? '0');
                } else if (msg.type === 'read' || msg.type === 'read_all') {
                    const ids = new Set<number>(msg.type === 'read' ? [msg.id] : msg.ids);
                    setNotifications(prev =>
                        prev.map(n => !n.read && ids.has(n.id) ? { ...n, read: true } : n)
                    );
                    applyUnread(msg.unread_count ?? 0, msg.unread_display ?? '0');
                } else if (msg.type === 'frontend_event') {
                    window.dispatchEvent(new CustomEvent('omniplayr:frontend-event', {
                        detail: {
                            event: msg.event,
                            data: msg.data ?? {},
                        },
                    }));
                }
            };

            ws.onclose = () => {
                if (cancelled) return;
                setConnected(false);
                reconnectTimeout = setTimeout(connect, 3000);
            };

            ws.onerror = () => ws.close();
        };

        connect();

        return () => {
            cancelled = true;
            wsRef.current = null;
            clearTimeout(reconnectTimeout);
            if (!ws) return;

            if (ws.readyState === WebSocket.CONNECTING) {
                ws.onmessage = null;
                ws.onerror = null;
                ws.onclose = null;
                ws.onopen = () => ws.close();
            } else {
                ws.close();
            }
        };
    }, [accountToken, refreshKey]);

    const sendAction = useCallback((action: string, id?: number) => {
        const ws = wsRef.current;
        if (getAccount() !== accountToken || ws?.readyState !== WebSocket.OPEN) return false;
        ws.send(JSON.stringify({ action, id }));
        return true;
    }, [accountToken]);

    const deleteNotification = useCallback((id: number) => {
        if (!sendAction('delete', id)) return false;
        setNotifications(prev => prev.filter(n => n.id !== id));
        return true;
    }, [sendAction]);
    const markRead = useCallback((id: number) => sendAction('read', id), [sendAction]);
    const markAllRead = useCallback(() => sendAction('read_all'), [sendAction]);
    const clearAll = useCallback(() => sendAction('clear_all'), [sendAction]);

    const dismissToast = useCallback((id: number) => {
        setToastQueue(prev => prev.filter(n => n.id !== id));
    }, []);

    const refreshNotifications = useCallback(() => {
        setRefreshKey(k => k + 1);
    }, []);

    const isCurrentAccount = loadedAccount === accountToken;
    return {
        notifications: isCurrentAccount ? notifications : [],
        unreadCount: isCurrentAccount ? unreadCount : 0,
        unreadDisplay: isCurrentAccount ? unreadDisplay : '0',
        connected: isCurrentAccount && connected,
        toastQueue: isCurrentAccount ? toastQueue : [],
        deleteNotification, markRead, markAllRead, clearAll, dismissToast, refreshNotifications,
    };
}
