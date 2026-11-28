import { useEffect, useId, useReducer, useRef, useState } from 'react';
import { Ellipsis, Music, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { player } from './modules/player';
import { getPlayerActions, hasFrontendPlugin, on, type PlayerActionContext } from './modules/plugins';
import { useSheetDrag } from './modules/useSheetDrag';
import './styles/PlayerActions.css';

function usePlayerActions(surface: PlayerActionContext['surface']) {
    const [, refresh] = useReducer(count => count + 1, 0);
    useEffect(() => {
        const unsubscribeActions = on('player-actions:updated', refresh);
        const unsubscribePanel = on('infobar:updated', refresh);
        let songId = player.currentSongId;
        let sourceType = player.currentSourceType;
        let metadata = player.currentMetadata;
        const unsubscribePlayer = player.subscribe(() => {
            if (songId === player.currentSongId && sourceType === player.currentSourceType && metadata === player.currentMetadata) return;
            songId = player.currentSongId;
            sourceType = player.currentSourceType;
            metadata = player.currentMetadata;
            refresh();
        });
        refresh();
        return () => {
            unsubscribeActions();
            unsubscribePanel();
            unsubscribePlayer();
        };
    }, []);

    return getPlayerActions({
        surface,
        songId: player.currentSongId,
        sourceType: player.currentSourceType,
        metadata: player.currentMetadata,
    });
}

export function PlayerShortcuts() {
    const actions = usePlayerActions('desktop-player');
    if (!actions.length) return null;

    return (
        <div className="player-action-shortcuts">
            {actions.map(({ key, icon: Icon, label, active, run }) => (
                <button key={key} type="button" className="player-action-icon" title={label} aria-label={label} aria-pressed={active} onClick={() => void run()}>
                    <Icon />
                </button>
            ))}
        </div>
    );
}

function getPlaylistName() {
    const name = player.currentExtra?.playlistName;
    return player.currentSongId && hasFrontendPlugin('playlists@built-in') && typeof name === 'string' ? name.trim() : '';
}

export function CurrentSongHeading() {
    const { t } = useTranslation();
    const [playlist, setPlaylist] = useState(getPlaylistName);
    useEffect(() => {
        const update = () => setPlaylist(getPlaylistName());
        update();
        return player.subscribe(update);
    }, []);

    return <span className="player-current-song" title={playlist || undefined}>{playlist || t('player.current-song')}</span>;
}

export function PlayerActions({ mobile = false, enabled = true }: { mobile?: boolean; enabled?: boolean }) {
    const actions = usePlayerActions(mobile ? 'mobile-menu' : 'infobar-menu');
    const [open, setOpen] = useState(false);
    const [closing, setClosing] = useState(false);
    const [failedArt, setFailedArt] = useState<string>();
    const { t } = useTranslation();
    const menuId = useId();
    const wrapper = useRef<HTMLDivElement>(null);
    const dialog = useRef<HTMLDialogElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const drag = useSheetDrag(() => closeSheet());
    const closeTimer = useRef<number | null>(null);
    const metadata = player.currentMetadata;

    useEffect(() => {
        if (enabled && actions.length) return;
        if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
        dialog.current?.close();
        drag.reset();
        setClosing(false);
        setOpen(false);
    }, [enabled, actions.length, drag.reset]);

    useEffect(() => () => {
        if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    }, []);

    useEffect(() => {
        if (!open || mobile) return;
        function dismissOutside(event: PointerEvent) {
            if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setOpen(false);
        }
        function dismissOnEscape(event: KeyboardEvent) {
            if (event.key !== 'Escape') return;
            setOpen(false);
            trigger.current?.focus();
        }
        document.addEventListener('pointerdown', dismissOutside);
        document.addEventListener('keydown', dismissOnEscape);
        return () => {
            document.removeEventListener('pointerdown', dismissOutside);
            document.removeEventListener('keydown', dismissOnEscape);
        };
    }, [mobile, open]);

    if (!actions.length) return null;

    function closeSheet(afterClose?: () => void) {
        if (!dialog.current?.open || closeTimer.current !== null) return;
        setClosing(true);
        const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220;
        closeTimer.current = window.setTimeout(() => {
            closeTimer.current = null;
            dialog.current?.close();
            drag.reset();
            setClosing(false);
            setOpen(false);
            afterClose?.();
        }, delay);
    }

    const toggle = () => {
        if (mobile) {
            if (!dialog.current || dialog.current.open) return;
            dialog.current.showModal();
            setOpen(true);
        } else {
            setOpen(!open);
        }
    };

    const rows = actions.map(({ key, icon: Icon, label, active, run }) => (
        <button key={key} type="button" className="player-action-row" aria-pressed={active} onClick={() => {
            if (mobile) {
                closeSheet(() => void run());
                return;
            }
            setOpen(false);
            trigger.current?.focus();
            void run();
        }}>
            <Icon />
            <span>{label}</span>
        </button>
    ));

    return (
        <div className="player-actions" ref={wrapper} onBlur={event => {
            if (!mobile && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
        }}>
            <button
                ref={trigger}
                type="button"
                className="player-action-icon player-actions-trigger"
                aria-label={t('player.actions')}
                aria-expanded={open}
                aria-controls={mobile || open ? menuId : undefined}
                aria-haspopup={mobile ? 'dialog' : undefined}
                title={t('player.actions')}
                onClick={toggle}
            >
                <Ellipsis />
            </button>
            {mobile ? (
                <dialog
                    ref={element => { dialog.current = element; drag.sheet.current = element; }}
                    id={menuId}
                    className={`player-actions-sheet${closing ? ' player-actions-sheet--closing' : ''}`}
                    aria-label={t('player.actions')}
                    onClose={() => setOpen(false)}
                    onCancel={event => { event.preventDefault(); closeSheet(); }}
                    onClick={event => { if (event.target === event.currentTarget) closeSheet(); }}
                >
                    <div className="player-actions-sheet-content">
                        <div
                            className="player-actions-track"
                            {...drag.handlers}
                        >
                            <div className="player-actions-art">
                                {metadata?.album_art && metadata.album_art !== failedArt
                                    ? <img src={metadata.album_art} alt="" onError={() => setFailedArt(metadata.album_art ?? undefined)} />
                                    : <Music aria-hidden="true" />}
                            </div>
                            <div className="player-actions-track-text">
                                <strong>{metadata?.title || metadata?.filename || t('info-bar.nothing-playing')}</strong>
                                {metadata?.artist && <span>{metadata.artist}</span>}
                            </div>
                            <button type="button" className="player-action-icon" aria-label={t('common.close')} onClick={() => closeSheet()}>
                                <X />
                            </button>
                        </div>
                        <div className="player-actions-list">{rows}</div>
                    </div>
                </dialog>
            ) : (
                <div className={`player-actions-dropdown${open ? ' player-actions-dropdown--open' : ''}`} id={menuId} inert={!open}>
                    <div className="player-actions-list">{rows}</div>
                </div>
            )}
        </div>
    );
}
