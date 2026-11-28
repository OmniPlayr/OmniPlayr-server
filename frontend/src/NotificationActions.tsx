import { CheckCheck, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { closePopup, createPopup } from './modules/PopupContext';
import { useNotificationsContext } from './modules/NotificationsContext';
import { toAction, type Notification } from './modules/useNotifications';

export function NotificationListActions() {
    const { t } = useTranslation();
    const { notifications, unreadCount, connected, markAllRead, clearAll } = useNotificationsContext();

    function confirmClear() {
        const id = 'clear-notifications';
        createPopup({
            id,
            title: t('notifications.clear_all'),
            close_button: true,
            content: <p>{t('notifications.clear_all_confirm')}</p>,
            buttons: [
                { label: t('common.cancel'), type: 'secondary', onClick: () => closePopup(id) },
                {
                    label: t('notifications.clear_all'),
                    type: 'danger',
                    onClick: () => {
                        if (clearAll()) closePopup(id);
                    },
                },
            ],
        });
    }

    return (
        <div className="notification-list-actions">
            <button type="button" disabled={!connected || !unreadCount} title={t('notifications.read_all')}
                aria-label={t('notifications.read_all')} onClick={markAllRead}>
                <CheckCheck size={18} />
            </button>
            <button type="button" disabled={!connected || !notifications.length} title={t('notifications.clear_all')}
                aria-label={t('notifications.clear_all')} onClick={confirmClear}>
                <Trash2 size={18} />
            </button>
        </div>
    );
}

export function NotificationText({ text }: { text: string }) {
    return text.split(/(<highlight>.*?<\/highlight>|<link href="[^"]*">.*?<\/link>)/gs).map((part, index) => {
        const highlight = part.match(/^<highlight>(.*?)<\/highlight>$/s);
        if (highlight) return <span key={index} className="desktop-notif-highlight">{highlight[1]}</span>;
        const link = part.match(/^<link href="([^"]*)">(.*?)<\/link>$/s);
        if (link && /^https?:\/\//i.test(link[1])) {
            return <a key={index} href={link[1]} target="_blank" rel="noreferrer" className="desktop-notif-link"
                onClick={event => event.stopPropagation()}>{link[2]}</a>;
        }
        return part;
    });
}

export function useOpenNotification() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { markRead } = useNotificationsContext();

    return (notification: Notification) => {
        if (!notification.read) markRead(notification.id);
        const action = toAction(notification.action_type, notification.action_url);
        const id = 'notification-details';
        createPopup({
            id,
            title: notification.title,
            subtitle: new Date(notification.created_at).toLocaleString(),
            close_button: true,
            mobileFullscreen: true,
            scrollableBody: true,
            content: <div className="notification-detail"><NotificationText text={notification.text} /></div>,
            buttons: action ? [{
                label: t('notifications.open_link'),
                type: 'primary',
                onClick: () => {
                    closePopup(id);
                    if (action.type === 'external') window.open(action.url, '_blank', 'noreferrer');
                    else navigate(action.path);
                },
            }] : [{ label: t('common.close'), type: 'secondary', onClick: () => closePopup(id) }],
        });
    };
}
