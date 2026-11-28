import './styles/Notifications.css';
import * as LucideIcons from 'lucide-react';
import type { LucideProps } from 'lucide-react';
import { ExternalLink, Trash2, RefreshCw  } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import type { ComponentType } from 'react';
import { useRef, useEffect, useState } from 'react';
import { useNotificationsContext } from './modules/NotificationsContext';
import { toAction, type Notification } from './modules/useNotifications';
import { NotificationListActions, NotificationText, useOpenNotification } from './NotificationActions';
import { useTranslation } from 'react-i18next';

const SWIPE_MAX = 80;
const SWIPE_THRESHOLD = SWIPE_MAX * 0.5;

type NotificationSwipe = {
    card: HTMLDivElement;
    touchId: number;
    x: number;
    y: number;
    axis?: 'x' | 'y';
};

function MobileNotifications() {
    const openNotification = useOpenNotification();
    const [searchParams] = useSearchParams();
    const highlightId = searchParams.get('highlight') ? Number(searchParams.get('highlight')) : null;
    const { notifications, deleteNotification, refreshNotifications, connected } = useNotificationsContext();
    const swipe = useRef<NotificationSwipe | null>(null);
    const suppressedAction = useRef<{ id: number; until: number } | null>(null);
    const highlightRef = useRef<HTMLDivElement | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const pullStartY = useRef(-1);
    const [pullDistance, setPullDistance] = useState(0);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const PULL_THRESHOLD = 72;

    const {t} = useTranslation();

    const handleContainerTouchStart = (e: React.TouchEvent) => {
        const scrollTop = containerRef.current?.scrollTop ?? 0;
        if (scrollTop <= 0 && e.touches.length === 1) {
            pullStartY.current = e.touches[0].clientY;
        } else {
            pullStartY.current = -1;
        }
    };
    const handleContainerTouchMove = (e: React.TouchEvent) => {
        if (swipe.current && swipe.current.axis !== 'y') return;
        if (pullStartY.current < 0 || e.touches.length !== 1) return;

        const delta = e.touches[0].clientY - pullStartY.current;
        if (delta > 0) {
            setPullDistance(Math.min(delta * 0.5, PULL_THRESHOLD * 1.2));
        }
    };

    const handleContainerTouchEnd = () => {
        if (pullStartY.current >= 0 && pullDistance >= PULL_THRESHOLD) {
            setIsRefreshing(true);
            refreshNotifications();
            setTimeout(() => setIsRefreshing(false), 1200);
        }
        setPullDistance(0);
        pullStartY.current = -1;
    };

    const handleAction = (notification: Notification, card: HTMLDivElement) => {
        if (card.hasAttribute('data-dismissing') || (suppressedAction.current?.id === notification.id && suppressedAction.current.until > performance.now())) return;
        openNotification(notification);
    };

    const resolveIcon = (name: string): ComponentType<LucideProps> | null => {
        const icon = (LucideIcons as unknown as Record<string, unknown>)[name];
        if (icon != null && (typeof icon === 'function' || typeof icon === 'object')) {
            return icon as ComponentType<LucideProps>;
        }
        return null;
    };

    useEffect(() => {
        if (highlightRef.current) {
            highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }, [highlightId, notifications.length]);

    const cancelSwipe = () => {
        const gesture = swipe.current;
        swipe.current = null;
        if (!gesture) return;
        gesture.card.removeAttribute('data-swiping');
        gesture.card.style.removeProperty('--notification-swipe-x');
    };

    const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
        cancelSwipe();
        if (!connected || isRefreshing || e.touches.length !== 1 || e.currentTarget.hasAttribute('data-dismissing')) return;
        const touch = e.touches[0];
        swipe.current = { card: e.currentTarget, touchId: touch.identifier, x: touch.clientX, y: touch.clientY };
    };

    const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
        const gesture = swipe.current;
        if (!gesture || gesture.card !== e.currentTarget || e.touches.length !== 1) return;
        const touch = e.touches[0];
        if (touch.identifier !== gesture.touchId) return;
        const x = touch.clientX - gesture.x;
        const y = touch.clientY - gesture.y;
        if (!gesture.axis && Math.max(Math.abs(x), Math.abs(y)) >= 7) {
            gesture.axis = Math.abs(x) > Math.abs(y) ? 'x' : 'y';
            if (gesture.axis === 'x') {
                gesture.card.setAttribute('data-swiping', '');
                pullStartY.current = -1;
                setPullDistance(0);
            }
        }
        if (gesture.axis !== 'x') return;
        const offset = Math.min(0, Math.max(-SWIPE_MAX, x));
        gesture.card.style.setProperty('--notification-swipe-x', `${offset}px`);
    };

    const handleTouchEnd = (id: number, e: React.TouchEvent<HTMLDivElement>) => {
        const gesture = swipe.current;
        if (!gesture || gesture.card !== e.currentTarget) return;
        const touch = Array.from(e.changedTouches).find(touch => touch.identifier === gesture.touchId);
        if (gesture.axis === 'x') suppressedAction.current = { id, until: performance.now() + 200 };
        if (gesture.axis !== 'x' || !touch || gesture.x - touch.clientX < SWIPE_THRESHOLD) {
            cancelSwipe();
            return;
        }
        swipe.current = null;
        gesture.card.removeAttribute('data-swiping');
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            deleteNotification(id);
            return;
        }
        gesture.card.setAttribute('data-dismissing', '');
        window.setTimeout(() => {
            if (!deleteNotification(id)) {
                gesture.card.removeAttribute('data-dismissing');
                gesture.card.style.removeProperty('--notification-swipe-x');
            }
        }, 150);
    };

    const formatExactDate = (dateStr: string) => {
        return new Date(dateStr).toLocaleString();
    };

    const diffDays = (dateStr: string) => {
        const d = new Date(dateStr);
        const now = new Date();
        return Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
    };

    const getGroupLabel = (dateStr: string) => {
        const d = new Date(dateStr);
        const days = diffDays(dateStr);

        if (days === 0) return t('common.today');
        if (days === 1) return t('common.yesterday');
        if (days <= 6) return t('common.daysAgo', { days: days });
        if (days <= 30) return t('common.weeksAgo', { weeks: Math.ceil(days / 7) });
        if (days <= 90) return t('common.monthsAgo', { months: Math.ceil(days / 30) });

        return d.toLocaleDateString();
    };

    const groupNotifications = (items: typeof notifications) => {
        const groups: Record<string, typeof notifications> = {};

        [...items]
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
            .forEach(n => {
                const label = getGroupLabel(n.created_at);
                if (!groups[label]) groups[label] = [];
                groups[label].push(n);
            });

        return groups;
    };

    const groupedNotifications = groupNotifications(notifications);

    const formatTimeLabel = (dateStr: string) => {
        const d = new Date(dateStr);
        const days = diffDays(dateStr);

        const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        if (days === 0) return time;
        if (days === 1) return t('common.yesterday.time', { time: time });

        return time;
    };

    return (
    <div className="mobile-notifications">
            <div className="mobile-notifications-heading">
                <h1 className="mobile-notifications-title">{t('notifications.title')}</h1>
                <NotificationListActions />
            </div>
            <div className={`mobile-notifications-list${notifications.length === 0 ? ' mobile-no-notifications' : ''}`} 
                ref={containerRef}
                onTouchStart={handleContainerTouchStart}
                onTouchMove={handleContainerTouchMove}
                onTouchEnd={handleContainerTouchEnd}
                onTouchCancel={() => {
                    pullStartY.current = -1;
                    setPullDistance(0);
                }}
            >
                <div
                    className="pull-to-refresh-indicator"
                    style={{
                        height: `${pullDistance}px`,
                        opacity: pullDistance / PULL_THRESHOLD,
                    }}
                >
                    <RefreshCw
                        size={20}
                        className={`pull-to-refresh-icon${isRefreshing ? ' pull-to-refresh-spinning' : ''}`}
                        style={{ transform: `rotate(${(pullDistance / PULL_THRESHOLD) * 180}deg)` }}
                    />
                </div>
                {notifications.length === 0 && (
                    <p className="mobile-notifications-text-empty">{t('notifications.empty')}</p>
                )}
                {Object.entries(groupedNotifications).map(([group, items]) => (
                    <div key={group} className="mobile-notification-group">
                        <div className="mobile-notification-group-header">
                            {group}
                        </div>

                        {items.map((notification) => {
                            const IconComponent = resolveIcon(notification.icon);
                            const action = toAction(notification.action_type, notification.action_url);
                            const isHighlighted = highlightId === notification.id;

                            return (
                                <div
                                    key={notification.id}
                                    ref={isHighlighted ? highlightRef : null}
                                    className="mobile-notification-swipe-wrapper"
                                >
                                    <div className="mobile-notification-delete-bg">
                                        <Trash2 className="mobile-notification-delete-icon" />
                                    </div>

                                    <div
                                        className={`mobile-notification-item mobile-notification-clickable${!notification.read ? ' mobile-notification-unread' : ''}${isHighlighted ? ' mobile-notification-highlighted' : ''}`}
                                        onClick={e => handleAction(notification, e.currentTarget)}
                                        onTouchStart={handleTouchStart}
                                        onTouchMove={handleTouchMove}
                                        onTouchEnd={e => handleTouchEnd(notification.id, e)}
                                        onTouchCancel={cancelSwipe}
                                        title={formatExactDate(notification.created_at)}
                                    >
                                        {IconComponent && <IconComponent className="mobile-notification-icon" />}

                                        <div className="mobile-notification-content">
                                            <button type="button" className="mobile-notification-title notification-title-button">
                                                {notification.title}
                                            </button>

                                            <p className="mobile-notification-text">
                                                <NotificationText text={notification.text} />
                                            </p>

                                            <span className="mobile-notification-timestamp" title={formatExactDate(notification.created_at)}>
                                                {formatTimeLabel(notification.created_at)}
                                            </span>
                                        </div>

                                        {action?.type === 'external' && (
                                            <ExternalLink className="mobile-notification-external" />
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                ))}
            </div>
        </div>
    );
}

export default MobileNotifications;
