import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { player, type TrackMetadata } from './modules/player';
import './styles/Infobar.css';
import { ChevronDown, Music } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { closeInfoBar, currentInfobar, getInfoBars, onPluginsLoaded, on, type Infobar as PluginInfobar } from './modules/plugins';
import { CurrentSongHeading, PlayerActions } from './PlayerActions';
import { useSheetDrag } from './modules/useSheetDrag';

type Layer = {
    id: number;
    src: string | null;
    leaving: boolean;
};

function AlbumLayer({
    src,
    leaving,
    onDone,
}: {
    src: string | null;
    leaving: boolean;
    onDone: () => void;
}) {
    const [valid, setValid] = useState(true);

    useEffect(() => {
        setValid(true);
    }, [src]);

    useEffect(() => {
        if (!leaving) return;
        const timer = setTimeout(onDone, 350);
        return () => clearTimeout(timer);
    }, [leaving]);

    const stateClass = leaving ? 'ib-art-out' : 'ib-art-in';

    if (!src || !valid) {
        return (
            <div className={`ib-art ib-art-placeholder ${stateClass}`}>
                <Music className="ib-art-placeholder-icon" />
            </div>
        );
    }

    return (
        <img
            className={`ib-art ${stateClass}`}
            src={src}
            alt="Album art"
            draggable={false}
            crossOrigin="anonymous"
            onError={() => {
                setValid(false);
            }}
        />
    );
}

function AlbumArt({
    metadata,
}: {
    metadata: TrackMetadata | {} | null;
}) {
    const src = (metadata as TrackMetadata)?.album_art ?? null;
    const counter = useRef(1);
    const [layers, setLayers] = useState<Layer[]>([
        { id: 0, src, leaving: false },
    ]);

    useEffect(() => {
        setLayers((prev) => {
            const active = prev.find((l) => !l.leaving);
            if (active && active.src === src) return prev;
            return [
                ...prev.map((l) => ({ ...l, leaving: true })),
                { id: counter.current++, src, leaving: false },
            ];
        });
    }, [src]);

    const remove = (id: number) => {
        setLayers((prev) => prev.filter((l) => l.id !== id));
    };

    return (
        <div className="ib-art-wrap">
            {layers.map((layer) => (
                <AlbumLayer
                    key={layer.id}
                    src={layer.src}
                    leaving={layer.leaving}
                    onDone={() => remove(layer.id)}
                />
            ))}
        </div>
    );
}

function InfoPanelBody({ panel, open }: { panel: PluginInfobar; open: boolean }) {
    const [visited, setVisited] = useState(open);
    useEffect(() => {
        if (open) setVisited(true);
    }, [open]);

    const View = panel.view;
    return <div className="info-bar-panel-body">{(open || visited) && <View />}</div>;
}

function MobileInfoPanel({ panel, open }: { panel: PluginInfobar; open: boolean }) {
    const { t } = useTranslation();
    const drag = useSheetDrag(closeInfoBar);
    const closeButton = useRef<HTMLButtonElement>(null);
    const full = panel.mobile !== 'partial';

    useLayoutEffect(() => {
        if (!open) return;
        drag.reset();
        closeButton.current?.focus({ preventScroll: true });
    }, [open, drag.reset]);

    return (
        <div className={`info-bar-mobile-overlay${full ? ' info-bar-mobile-overlay--full' : ''}${open ? ' info-bar-mobile-overlay--open' : ''}`} inert={!open}>
            {!full && <button className="info-bar-mobile-backdrop" type="button" aria-label={t('common.close')} onClick={closeInfoBar} />}
            <section ref={drag.sheet} className="info-bar-mobile-panel" role="dialog" aria-modal={open || undefined} aria-label={t('info-bar.now-playing')} {...drag.handlers}>
                <button ref={closeButton} className="info-bar-panel-close" type="button" aria-label={t('common.close')} onClick={closeInfoBar}>
                    <ChevronDown size={26} />
                </button>
                <InfoPanelBody panel={panel} open={open} />
            </section>
        </div>
    );
}

function Infobar({ onOpen, mobile = false, mobileArt, playbackControls }: { onOpen?: () => void; mobile?: boolean; mobileArt?: ReactNode; playbackControls?: ReactNode }) {
    const [metadata, setMetadata] = useState(() => player.currentMetadata);
    const [openedInfobar, setOpenedInfobar] = useState(currentInfobar);
    const [infoBars, setInfoBars] = useState<PluginInfobar[]>(getInfoBars);
    const { t } = useTranslation();

    useEffect(() => {
        return on('infobar:updated', (next: ReturnType<typeof currentInfobar>) => {
            setOpenedInfobar(next);
            if (next) onOpen?.();
        });
    }, [onOpen]);

    useEffect(() => {
        const refreshInfoBars = () => setInfoBars(getInfoBars());
        refreshInfoBars();
        return onPluginsLoaded(refreshInfoBars);
    }, []);

    useEffect(() => {
        return player.subscribe(() => setMetadata(player.currentMetadata));
    }, []);

    const activePanel = infoBars.find(({ id, barId }) => openedInfobar?.id === id && openedInfobar?.barId === barId);
    useEffect(() => {
        if (mobile || !activePanel) return;
        const onEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !document.querySelector('.op-popup-container, dialog[open]')) closeInfoBar();
        };
        document.addEventListener('keydown', onEscape);
        return () => document.removeEventListener('keydown', onEscape);
    }, [activePanel, mobile]);

    return (
        <div className={`info-bar-container${mobile ? ' info-bar-container--mobile' : ''}`}>
            <div className="info-bar" data-component="Infobar" inert={Boolean(activePanel)}>
                {!mobile && (
                    <div className="ib-heading">
                        <CurrentSongHeading />
                        <PlayerActions enabled={!activePanel} />
                    </div>
                )}
                <div className="ib-song">
                    {mobile ? mobileArt : <AlbumArt metadata={metadata} />}
                    <div className="ib-song-info">
                        {metadata ? (
                            <>
                                <span className={`ib-song-title${mobile ? ' player-fullscreen-title' : ''}`}>
                                    {metadata.title || metadata.filename}
                                </span>
                                <span className={`ib-song-artist${mobile ? ' player-fullscreen-artist' : ''}`}>
                                    {[metadata.artist, metadata.album].filter(Boolean).join(' · ')}
                                </span>
                            </>
                        ) : (
                            <span className="ib-song-title ib-song-nothing-playing">{t('info-bar.nothing-playing')}</span>
                        )}
                    </div>
                    {playbackControls}
                </div>
                <div className="ib-song-more-info"></div>
            </div>

            {mobile ? (
                infoBars.map(panel => <MobileInfoPanel key={`${panel.id}:${panel.barId}`} panel={panel} open={activePanel === panel} />)
            ) : (
                <div className="info-bar-overlay-container">
                    {infoBars.map((bar) => {
                        const { id, barId } = bar;
                        const isOpen = activePanel === bar;
                        return (
                            <div className={`info-bar-overlay${isOpen ? ' open' : ''}`} key={`${id}:${barId}`} inert={!isOpen}>
                                <InfoPanelBody panel={bar} open={isOpen} />
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

export default Infobar
