import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import './styles/Player.css';
import {
    Shuffle, SkipBack, SkipForward, Play, Pause, Loader,
    Repeat, Repeat1, Music, Volume, Volume2, VolumeX, Volume1, ChevronDown
} from 'lucide-react';
import { player, type TrackMetadata, type RepeatMode, type SyncedPlaybackInfo } from './modules/player';
import { usePlugins } from './modules/usePlugins';
import { useIsMobile } from './modules/useIsMobile';
import { closeInfoBar, currentInfobar } from './modules/plugins';
import Infobar from './Infobar';
import { CurrentSongHeading, PlayerActions, PlayerShortcuts } from './PlayerActions';
import i18n from './i18n';

function formatTime(seconds: number): string {
    if (!isFinite(seconds) || isNaN(seconds)) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
}

function VolumeIcon({ volume, onClick }: { volume: number; onClick?: () => void }) {
    if (volume <= 0.001) return <VolumeX className="option-icon" onClick={onClick} />;
    if (volume < 0.33) return <Volume className="option-icon" onClick={onClick} />;
    if (volume < 0.66) return <Volume1 className="option-icon" onClick={onClick} />;
    return <Volume2 className="option-icon" onClick={onClick} />;
}

function RepeatIcon({ mode, className, onClick }: { mode: RepeatMode; className?: string; onClick?: () => void }) {
    if (mode === 'one') return <Repeat1 className={className} onClick={onClick} />;
    return <Repeat className={className} onClick={onClick} />;
}

function SyncedPlaybackBanner({ info }: { info: SyncedPlaybackInfo | null }) {
    if (!info) return null;

    return (
        <div className="player-sync-banner">
            <span className="player-sync-banner-text">
                {i18n.t('player.sync.playing_on', { device: info.deviceLabel })}
            </span>
            <div className="player-sync-banner-actions">
                <button
                    type="button"
                    className="player-sync-banner-switch"
                    onClick={(e) => {
                        e.stopPropagation();
                        void player.playSyncedPlaybackHere(true);
                    }}
                >
                    {i18n.t('player.sync.switch_to_this_device')}
                </button>
                <button
                    type="button"
                    className="player-sync-banner-separate"
                    onClick={(e) => {
                        e.stopPropagation();
                        void player.playSyncedPlaybackHere(false);
                    }}
                >
                    {i18n.t('player.sync.play_separately')}
                </button>
            </div>
        </div>
    );
}

function extractAverageColor(img: HTMLImageElement): string {
    try {
        const canvas = document.createElement('canvas');
        const size = 32;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return 'transparent';
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        let r = 0, g = 0, b = 0, count = 0;
        for (let i = 0; i < data.length; i += 4) {
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
            count++;
        }
        return `rgb(${Math.round(r / count)},${Math.round(g / count)},${Math.round(b / count)})`;
    } catch {
        return 'transparent';
    }
}

type AnalyserState = { analyser: AnalyserNode; data: Uint8Array };

function useAudioAnalyser() {
    const ref = useRef<AnalyserState | null>(null);

    useEffect(() => {
        const attempt = (): boolean => {
            if (ref.current) return true;
            const el =
                (player as any).audioElement ??
                (player as any).audio ??
                (player as any)._audio ??
                document.querySelector<HTMLAudioElement>('audio');
            if (!el) return false;
            try {
                const actx = new AudioContext();
                const analyser = actx.createAnalyser();
                analyser.fftSize = 128;
                analyser.smoothingTimeConstant = 0.82;
                actx.createMediaElementSource(el).connect(analyser);
                analyser.connect(actx.destination);
                ref.current = { analyser, data: new Uint8Array(analyser.frequencyBinCount) };
                return true;
            } catch {
                return false;
            }
        };

        if (!attempt()) {
            const id = setInterval(() => { if (attempt()) clearInterval(id); }, 800);
            return () => clearInterval(id);
        }
    }, []);

    return ref;
}

function VisualizerCanvas({ analyserRef }: { analyserRef: React.MutableRefObject<AnalyserState | null> }) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const rafRef = useRef<number>(0);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const S = 200;
        canvas.width = S;
        canvas.height = S;

        const cx = S / 2;
        const cy = S / 2;
        const BAR_COUNT = 44;
        const INNER_R = S * 0.19;
        const MAX_BAR = S * 0.27;

        let t = 0;

        const draw = () => {
            rafRef.current = requestAnimationFrame(draw);
            t += 0.016;
            ctx.clearRect(0, 0, S, S);

            const state = analyserRef.current;
            if (state) state.analyser.getByteFrequencyData(state.data as any);

            for (let i = 0; i < BAR_COUNT; i++) {
                const angle = (i / BAR_COUNT) * Math.PI * 2 - Math.PI / 2;

                let val: number;
                if (state && state.data.length > 0) {
                    const idx = Math.floor((i / BAR_COUNT) * state.data.length * 0.72);
                    val = state.data[idx] / 255;
                } else {
                    val = 0.08 + 0.09 * Math.sin(t * 2.2 + i * 0.44) + 0.04 * Math.sin(t * 1.1 + i * 0.9);
                }

                const barLen = val * MAX_BAR;
                const x1 = cx + Math.cos(angle) * INNER_R;
                const y1 = cy + Math.sin(angle) * INNER_R;
                const x2 = cx + Math.cos(angle) * (INNER_R + barLen);
                const y2 = cy + Math.sin(angle) * (INNER_R + barLen);

                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.strokeStyle = `rgba(185, 145, 255, ${0.35 + val * 0.65})`;
                ctx.lineWidth = 2.8;
                ctx.lineCap = 'round';
                ctx.stroke();
            }

            let bassVal: number;
            if (state && state.data.length > 1) {
                bassVal = (state.data[0] + state.data[1] + state.data[2]) / (255 * 3);
            } else {
                bassVal = 0.18 + 0.1 * Math.sin(t * 1.4);
            }

            const orbR = INNER_R * (0.78 + bassVal * 0.52);
            const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, orbR);
            grad.addColorStop(0, `rgba(235, 210, 255, ${0.88 + bassVal * 0.12})`);
            grad.addColorStop(0.45, `rgba(155, 105, 240, 0.72)`);
            grad.addColorStop(1, `rgba(90, 45, 195, 0)`);
            ctx.beginPath();
            ctx.arc(cx, cy, orbR, 0, Math.PI * 2);
            ctx.fillStyle = grad;
            ctx.fill();
        };

        draw();
        return () => cancelAnimationFrame(rafRef.current);
    }, []);

    return (
        <canvas
            ref={canvasRef}
            style={{ width: '100%', height: '100%', display: 'block', borderRadius: 'inherit' }}
        />
    );
}

function AlbumArt({
    metadata,
    onColorChange,
    analyserRef,
}: {
    metadata: TrackMetadata | {} | null;
    onColorChange: (color: string | null) => void;
    analyserRef?: React.MutableRefObject<AnalyserState | null>;
}) {
    const [valid, setValid] = useState(true);
    const src = (metadata as TrackMetadata)?.album_art ?? undefined;

    useEffect(() => {
        setValid(true);
    }, [src]);

    if (!src || !valid) {
        return (
            <div
                className="player-album-art-placeholder"
                ref={(el) => { if (el) onColorChange(null); }}
            >
                {analyserRef ? <VisualizerCanvas analyserRef={analyserRef} /> : <Music size={22} />}
            </div>
        );
    }

    return (
        <img
            className="player-album-art"
            src={src}
            alt="Album art"
            draggable={false}
            crossOrigin="anonymous"
            onLoad={(e) => {
                const color = extractAverageColor(e.currentTarget);
                onColorChange(color);
            }}
            onError={() => {
                setValid(false);
                onColorChange(null);
            }}
        />
    );
}


type TrackVisual = { art: string | null; color: string | null };
const trackGradient = (color?: string | null) =>
    color ? `linear-gradient(to bottom, ${color} 0%, var(--clr-surface-a0) 65%)` : undefined;

type TrackMotion = {
    phase: 'dragging' | 'returning' | 'leaving';
    x: number;
    width: number;
    direction: -1 | 1;
    preview?: string | null;
    visual?: TrackVisual;
};

function positionTrackSlides(surface: HTMLElement | null, x: number, previewOffset: number) {
    surface?.style.setProperty('--track-slide-x', `${x}px`);
    surface?.style.setProperty('--track-preview-x', `${x + previewOffset}px`);
}

function Player() {
    const [isPlaying, setIsPlaying] = useState(() => player.isPlaying);
    const [isLoading, setIsLoading] = useState(() => player.isLoading);
    const [currentTime, setCurrentTime] = useState(() => player.currentTime);
    const [duration, setDuration] = useState(() => player.duration);
    const [metadata, setMetadata] = useState(() => player.currentMetadata);
    const [accentColor, setAccentColor] = useState<string | null>(null);
    const [openAt, setOpenAt] = useState<string | null>(null);
    const [shuffle, setShuffle] = useState(() => player.shuffle);
    const [repeat, setRepeat] = useState(() => player.repeat);
    const [hasPrev, setHasPrev] = useState(() => player.hasPrev);
    const [hasNext, setHasNext] = useState(() => player.hasNext);
    const [syncedPlaybackInfo, setSyncedPlaybackInfo] = useState<SyncedPlaybackInfo | null>(() => player.syncedPlaybackInfo);
    const isMobile = useIsMobile();
    const { key: locationKey } = useLocation();
    const isFullscreen = isMobile && openAt === locationKey;
    const analyserRef = useAudioAnalyser();

    const [displayProgress, setDisplayProgress] = useState(() => player.duration > 0 ? player.currentTime / player.duration : 0);
    const [displayTime, setDisplayTime] = useState(() => player.currentTime);
    const [displayVolume, setDisplayVolume] = useState(() => player.volumeFraction);

    const progressBarRef = useRef<HTMLDivElement>(null);
    const isDragging = useRef(false);
    const dragFraction = useRef(0);

    const volumeSliderRef = useRef<HTMLDivElement>(null);
    const isVolumeDragging = useRef(false);
    const volumeDragFrac = useRef(player.volumeFraction);

    const prevVolume = useRef(player.volumeFraction);

    const closeButtonRef = useRef<HTMLButtonElement>(null);
    const playerSheet = useRef<HTMLDivElement>(null);
    const swipeStart = useRef<{
        id: number; x: number; y: number; width: number; reducedMotion: boolean;
        scrollArea: HTMLElement | null; atTop: boolean; axis?: 'x' | 'y';
        direction?: -1 | 1; preview?: string | null;
    } | null>(null);
    const finishTrackMotion = useRef<(() => void) | null>(null);
    const [trackMotion, setTrackMotion] = useState<TrackMotion | null>(null);
    const [neighborArt, setNeighborArt] = useState({ next: '', previous: '' });
    const [artColors, setArtColors] = useState<Map<string, string>>(() => new Map());
    const [badArtwork, setBadArtwork] = useState<string | null>(null);

    useLayoutEffect(() => {
        // Touch moves already position the slides directly while dragging.
        if (trackMotion?.phase === 'dragging') return;
        positionTrackSlides(playerSheet.current, trackMotion?.x ?? 0, trackMotion ? -trackMotion.direction * trackMotion.width : 0);
    }, [trackMotion]);

    usePlugins();

    const openFullscreen = useCallback(() => {
        const surface = playerSheet.current;
        if (!surface?.classList.contains('player-fullscreen--open')) {
            surface?.style.removeProperty('--player-drag-y');
        }
        setOpenAt(locationKey);
    }, [locationKey]);
    const closeFullscreen = useCallback(() => {
        playerSheet.current?.removeAttribute('data-player-dragging');
        setOpenAt(null);
        closeInfoBar();
    }, []);

    useEffect(() => {
        if (!isFullscreen) return;
        function refreshNeighbors() {
            const next = player.getAdjacentTrack('next')?.metadata?.album_art ?? '';
            const previous = player.getAdjacentTrack('previous')?.metadata?.album_art ?? '';
            setNeighborArt(current => current.next === next && current.previous === previous ? current : { next, previous });
        }
        refreshNeighbors();
        return player.subscribe(refreshNeighbors);
    }, [isFullscreen]);

    useEffect(() => {
        if (openAt !== null && openAt !== locationKey) closeFullscreen();
    }, [closeFullscreen, locationKey, openAt]);

    useEffect(() => {
        if (!isFullscreen) {
            setTrackMotion(null);
            return;
        }

        closeButtonRef.current?.focus();
        function handleEscape(event: KeyboardEvent) {
            if (event.key !== 'Escape' || document.querySelector('.op-popup-container, .player-actions-sheet[open]')) return;
            if (currentInfobar()) closeInfoBar();
            else closeFullscreen();
        }
        window.addEventListener('keydown', handleEscape);
        return () => {
            window.removeEventListener('keydown', handleEscape);
            swipeStart.current = null;
            finishTrackMotion.current?.();
            finishTrackMotion.current = null;
        };
    }, [closeFullscreen, isFullscreen]);

    useEffect(() => {
        return player.subscribe(() => {
            setIsPlaying(player.isPlaying);
            setIsLoading(player.isLoading);
            setCurrentTime(player.currentTime);
            setDuration(player.duration);
            setMetadata(player.currentMetadata);
            setShuffle(player.shuffle);
            setRepeat(player.repeat);
            setHasPrev(player.hasPrev);
            setHasNext(player.hasNext);
            setSyncedPlaybackInfo(player.syncedPlaybackInfo);

            if (!isDragging.current) {
                const frac = player.duration > 0 ? player.currentTime / player.duration : 0;
                setDisplayProgress(frac);
                setDisplayTime(player.currentTime);
            }

            const activePlugin = (player as any).activePlugin;
            if (activePlugin?.getVolume) {
                const v = activePlugin.getVolume();
                if (!isVolumeDragging.current) {
                    setDisplayVolume(v);
                }
            } else if (!isVolumeDragging.current) {
                setDisplayVolume(player.volumeFraction);
            }
        });
    }, []);

    useEffect(() => {
        const onPointerMove = (e: PointerEvent) => {
            if (isDragging.current && progressBarRef.current) {
                const rect = progressBarRef.current.getBoundingClientRect();
                const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                dragFraction.current = frac;
                setDisplayProgress(frac);
                setDisplayTime(frac * duration);
            }

            if (isVolumeDragging.current && volumeSliderRef.current) {
                const rect = volumeSliderRef.current.getBoundingClientRect();
                const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                volumeDragFrac.current = frac;
                setDisplayVolume(frac);
                player.setVolume(frac);
            }
        };

        const onPointerUp = (e: PointerEvent) => {
            if (isDragging.current) {
                isDragging.current = false;
                player.seek(dragFraction.current);
            }

            if (progressBarRef.current?.hasPointerCapture(e.pointerId)) {
                progressBarRef.current.releasePointerCapture(e.pointerId);
            }

            if (volumeSliderRef.current?.hasPointerCapture(e.pointerId)) {
                volumeSliderRef.current.releasePointerCapture(e.pointerId);
            }

            isVolumeDragging.current = false;
        };

        document.addEventListener('pointermove', onPointerMove);
        document.addEventListener('pointerup', onPointerUp);
        document.addEventListener('pointercancel', onPointerUp);

        return () => {
            document.removeEventListener('pointermove', onPointerMove);
            document.removeEventListener('pointerup', onPointerUp);
            document.removeEventListener('pointercancel', onPointerUp);
        };
    }, [duration]);

    const handleProgressPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!progressBarRef.current) return;
        progressBarRef.current.setPointerCapture(e.pointerId);
        const rect = progressBarRef.current.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        isDragging.current = true;
        dragFraction.current = frac;
        setDisplayProgress(frac);
        setDisplayTime(frac * duration);
    };

    const handleVolumeMouseDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!volumeSliderRef.current) return;
        volumeSliderRef.current.setPointerCapture(e.pointerId);
        const rect = volumeSliderRef.current.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        isVolumeDragging.current = true;
        volumeDragFrac.current = frac;
        setDisplayVolume(frac);
        player.setVolume(frac);
    };

    const handleVolumeIconClick = () => {
        if (displayVolume > 0) {
            prevVolume.current = displayVolume;
            player.setVolume(0);
            setDisplayVolume(0);
        } else {
            player.setVolume(prevVolume.current);
            setDisplayVolume(prevVolume.current);
        }
    };

    const baseColor = accentColor?.startsWith('rgb(')
        ? accentColor.replace('rgb(', 'rgba(').replace(')', ', 0.35)')
        : accentColor;

    const artGradient = baseColor
        ? `linear-gradient(to right, ${baseColor} 0px, ${baseColor} 72px, transparent 260px)`
        : undefined;

    const artGradient2 = baseColor
        ? {
            backgroundImage: `linear-gradient(to right, ${baseColor} 0px, ${baseColor} 72px, transparent 260px)`,
            WebkitMaskImage: `linear-gradient(to top, black 0px, black 70%, transparent 100%)`
        }
        : undefined;

    if (isMobile) {
        const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        function changeTrack(direction: -1 | 1) {
            if (direction < 0) player.skip();
            else void player.prev(true);
        }

        function animateTrackChange(direction: -1 | 1, width: number) {
            if (reducedMotion()) {
                setTrackMotion(null);
                changeTrack(direction);
                return;
            }

            const previousId = player.currentSongId;
            const previousSource = player.currentSourceType;
            const previousArt = metadata?.album_art ?? null;
            const previousVisual = { art: previousArt, color: (previousArt && artColors.get(previousArt)) || accentColor };
            const preview = (direction < 0 ? neighborArt.next : neighborArt.previous) || null;
            setTrackMotion({ phase: 'leaving', x: width * direction, width, direction, preview, visual: previousVisual });

            let exitFinished = false;
            let fallbackTimer = 0;
            const settleTrack = () => {
                window.clearTimeout(exitTimer);
                window.clearTimeout(fallbackTimer);
                unsubscribe();
                finishTrackMotion.current = null;
                setTrackMotion(null);
            };
            const checkTrack = () => {
                const changed = player.currentSongId !== previousId || player.currentSourceType !== previousSource;
                if (exitFinished && changed && (player.currentMetadata || !player.isLoading)) settleTrack();
            };
            const unsubscribe = player.subscribe(checkTrack);
            const exitTimer = window.setTimeout(() => {
                exitFinished = true;
                checkTrack();
            }, 150);
            fallbackTimer = window.setTimeout(settleTrack, 360);
            finishTrackMotion.current = () => {
                window.clearTimeout(exitTimer);
                window.clearTimeout(fallbackTimer);
                unsubscribe();
            };
            changeTrack(direction);
        }

        function startSwipe(event: React.TouchEvent) {
            if (event.touches.length !== 1) {
                cancelSwipe();
                return;
            }
            swipeStart.current = null;
            if (finishTrackMotion.current || !(event.target instanceof Element)) return;
            if (!event.target.closest('.player-fullscreen-close') && event.target.closest('button, a, input, select, textarea, [role="button"], dialog, .fs-progress-bar, .player-fullscreen-controls, .ib-song-more-info, .info-bar-mobile-overlay, .artist-name, .album-name')) return;

            const touch = event.touches[0];
            const scrollArea = event.target.closest<HTMLElement>('.info-bar');
            swipeStart.current = {
                id: touch.identifier, x: touch.clientX, y: touch.clientY,
                width: event.currentTarget.clientWidth, reducedMotion: reducedMotion(),
                scrollArea, atTop: !scrollArea || scrollArea.scrollTop <= 0,
            };
        }

        function moveSwipe(event: React.TouchEvent) {
            const start = swipeStart.current;
            if (!start || event.touches.length !== 1) return;
            const touch = event.touches[0];
            if (touch.identifier !== start.id) return;
            const x = touch.clientX - start.x;
            const y = touch.clientY - start.y;
            if (!start.axis && Math.max(Math.abs(x), Math.abs(y)) > 8) start.axis = Math.abs(x) > Math.abs(y) * 1.2 ? 'x' : 'y';
            if (start.axis === 'y' && start.atTop && (!start.scrollArea || start.scrollArea.scrollTop <= 0)) {
                playerSheet.current?.setAttribute('data-player-dragging', '');
                playerSheet.current?.style.setProperty('--player-drag-y', `${Math.max(0, y)}px`);
            }
            if (start.axis !== 'x' || !player.hasTrack || start.reducedMotion) return;
            const available = x < 0 ? hasNext || repeat !== 'off' : hasPrev;
            const direction = x < 0 ? -1 : 1;
            const preview = available ? (direction < 0 ? neighborArt.next : neighborArt.previous) || null : undefined;
            positionTrackSlides(playerSheet.current, available ? x : x * 0.25, -direction * start.width);
            if (start.direction !== direction || start.preview !== preview) {
                start.direction = direction;
                start.preview = preview;
                setTrackMotion({ phase: 'dragging', x: 0, width: start.width, direction, preview });
            }
        }

        function cancelSwipe() {
            swipeStart.current = null;
            playerSheet.current?.removeAttribute('data-player-dragging');
            playerSheet.current?.style.removeProperty('--player-drag-y');
            if (!finishTrackMotion.current) {
                setTrackMotion(current => current?.phase === 'dragging' ? { ...current, phase: 'returning', x: 0 } : current);
            }
        }

        function finishSwipe(event: React.TouchEvent) {
            const start = swipeStart.current;
            swipeStart.current = null;
            if (!start) return;

            const touch = Array.from(event.changedTouches).find(item => item.identifier === start.id);
            if (!touch) {
                cancelSwipe();
                return;
            }
            const x = touch.clientX - start.x;
            const y = touch.clientY - start.y;
            if (start.axis !== 'x' && y > 64 && y > Math.abs(x) * 1.3 && start.atTop && (!start.scrollArea || start.scrollArea.scrollTop <= 0)) {
                closeFullscreen();
            } else if (start.axis !== 'y' && player.hasTrack && Math.abs(x) > 64 && Math.abs(x) > Math.abs(y) * 1.3) {
                if (x < 0 && (hasNext || repeat !== 'off')) animateTrackChange(-1, start.width);
                else if (x > 0 && hasPrev) animateTrackChange(1, start.width);
                else cancelSwipe();
            } else {
                cancelSwipe();
            }
        }

        const playbackControls = player.hasTrack ? (
            <div className="player-fullscreen-bottom">
                <SyncedPlaybackBanner info={syncedPlaybackInfo} />
                <div className="player-fullscreen-controls">
                    <Shuffle
                        className={`fs-control-icon${shuffle ? ' fs-control-icon--active' : ''}`}
                        onClick={() => player.toggleShuffle()}
                    />
                    <SkipBack
                        className={`fs-control-icon${!hasPrev ? ' fs-control-icon--disabled' : ''}`}
                        onClick={() => player.prev()}
                    />
                    <div
                        className="fs-play-btn"
                        onClick={() => player.togglePlay()}
                    >
                        {isLoading
                            ? <Loader className="fs-play-icon fs-play-icon--spin" />
                            : isPlaying
                            ? <Pause className="fs-play-icon" />
                            : <Play className="fs-play-icon" />
                        }
                    </div>
                    <SkipForward
                        className={`fs-control-icon${!hasNext && repeat === 'off' ? ' fs-control-icon--disabled' : ''}`}
                        onClick={() => player.skip()}
                    />
                    <RepeatIcon
                        mode={repeat}
                        className={`fs-control-icon${repeat !== 'off' ? ' fs-control-icon--active' : ''}`}
                        onClick={() => player.cycleRepeat()}
                    />
                </div>

                <div className="player-fullscreen-progress">
                    <div
                        className="fs-progress-bar"
                        ref={progressBarRef}
                        onPointerDown={handleProgressPointerDown}
                    >
                        <div
                            className="fs-progress-fill"
                            style={{ width: `${displayProgress * 100}%` }}
                        />
                    </div>
                    <div className="fs-progress-times">
                        <span>{formatTime(displayTime)}</span>
                        <span>{formatTime(duration || currentTime)}</span>
                    </div>
                </div>
            </div>
        ) : null;

        const miniAccent = accentColor
            ? accentColor.replace('rgb(', 'rgba(').replace(')', ', 0.45)')
            : null;

        const miniStyle = miniAccent
            ? { background: `linear-gradient(to right, ${miniAccent} 0px, var(--clr-popup-a0) 220px)` }
            : undefined;

        const art = metadata?.album_art ?? null;
        const visual = trackMotion?.visual ?? { art, color: (art && artColors.get(art)) || accentColor };
        const fullscreenBg = trackGradient(visual.color);
        const previewBg = trackGradient(trackMotion?.preview ? artColors.get(trackMotion.preview) : undefined);
        const mobileArt = (
            <div className="ib-art-wrap">
                <div className="player-art-slide player-track-visual">
                    {visual.art && visual.art !== badArtwork ? (
                        <img className="ib-art" src={visual.art} alt="" draggable={false} onError={() => setBadArtwork(visual.art)} />
                    ) : (
                        <div className="ib-art ib-art-placeholder"><Music className="ib-art-placeholder-icon" /></div>
                    )}
                </div>
                {trackMotion?.preview !== undefined && (
                    <div className="player-art-slide player-track-visual player-track-preview" aria-hidden="true">
                        {trackMotion.preview && trackMotion.preview !== badArtwork ? (
                            <img className="ib-art" src={trackMotion.preview} alt="" draggable={false} onError={() => setBadArtwork(trackMotion.preview ?? null)} />
                        ) : (
                            <div className="ib-art ib-art-placeholder"><Music className="ib-art-placeholder-icon" /></div>
                        )}
                    </div>
                )}
            </div>
        );

        return (
            <>
                {!isFullscreen && <SyncedPlaybackBanner info={syncedPlaybackInfo} />}
                <div
                    className="player-mini"
                    style={miniStyle}
                    onClick={openFullscreen}
                    data-component="Player"
                    data-playing-id={player.currentSongId}
                    data-source-type={player.currentSourceType}
                >
                    <AlbumArt metadata={metadata} onColorChange={setAccentColor} analyserRef={player.hasTrack ? analyserRef : undefined} />
                    <div className="player-mini-info">
                        {metadata?.title ? (
                            <span className="player-mini-title">{metadata.title}</span>
                        ) : (
                            <span className="player-mini-title">{metadata?.filename || i18n.t('info-bar.nothing-playing')}</span>
                        )}
                        <span className="player-mini-artist">
                            {[metadata?.artist, metadata?.album].filter(Boolean).join(' · ')}
                        </span>
                    </div>
                    {player.hasTrack && <div
                        className="player-mini-play"
                        onClick={(e) => { e.stopPropagation(); player.togglePlay(); }}
                    >
                        {isLoading
                            ? <Loader className="mini-play-icon mini-play-icon--spin" />
                            : isPlaying
                            ? <Pause className="mini-play-icon" />
                            : <Play className="mini-play-icon" />
                        }
                    </div>}
                </div>
                {createPortal(<div
                    ref={playerSheet}
                    className={`player-fullscreen${isFullscreen ? ' player-fullscreen--open' : ''}${trackMotion ? ` player-fullscreen--track-${trackMotion.phase}` : ''}`}
                    role="dialog"
                    aria-modal="true"
                    aria-label={i18n.t('info-bar.now-playing')}
                    inert={!isFullscreen}
                    data-component="Player-Fullscreen"
                    data-playing-id={player.currentSongId}
                    data-source-type={player.currentSourceType}
                    onTouchStart={startSwipe}
                    onTouchMove={moveSwipe}
                    onTouchEnd={finishSwipe}
                    onTouchCancel={cancelSwipe}
                >
                    <div className="player-fullscreen-art-backdrop player-track-visual" style={{ background: fullscreenBg }} aria-hidden="true" />
                    {trackMotion?.preview && (
                        <div className="player-fullscreen-art-backdrop player-track-visual player-track-preview" style={{ background: previewBg }} aria-hidden="true">
                            {!previewBg && <img className="player-track-preview-image" src={trackMotion.preview} alt="" />}
                        </div>
                    )}
                    {[...new Set([neighborArt.next, neighborArt.previous])].filter(Boolean).map(src => (
                        <img key={src} src={src} alt="" crossOrigin="anonymous" hidden onLoad={event => {
                            const color = extractAverageColor(event.currentTarget);
                            if (color === 'transparent') return;
                            setArtColors(current => {
                                if (current.get(src) === color) return current;
                                const colors = new Map(current);
                                colors.set(src, color);
                                if (colors.size > 8) colors.delete(colors.keys().next().value!);
                                return colors;
                            });
                        }} />
                    ))}
                    <div className="player-fullscreen-toolbar">
                        <button
                            className="player-fullscreen-close"
                            type="button"
                            aria-label={i18n.t('common.close')}
                            ref={closeButtonRef}
                            onClick={closeFullscreen}
                        >
                            <ChevronDown size={30} />
                        </button>
                        <CurrentSongHeading />
                        <PlayerActions mobile enabled={isFullscreen} />
                    </div>
                    <Infobar mobile onOpen={openFullscreen} mobileArt={mobileArt} playbackControls={playbackControls} />
                </div>, document.body)}
            </>
        );
    }

    return (
        <div
            className="player"
            data-component="Player"
            data-playing-id={player.currentSongId}
            data-source-type={player.currentSourceType}
            style={artGradient ? { backgroundImage: artGradient } : undefined}
        >
            <SyncedPlaybackBanner info={syncedPlaybackInfo} />
            <div className='player-song-gradient' style={artGradient ? { ...artGradient2 } : undefined}></div>
            <div className="player-song-info">
                <AlbumArt metadata={metadata} onColorChange={setAccentColor} />
                {(metadata?.title || metadata?.artist || metadata?.filename) && (
                    <div className="player-track-info">
                        {metadata?.title && (
                            <span className="player-track-title">{metadata.title}</span>
                        ) || (
                            <span className="player-track-title">{metadata?.filename}</span>
                        )}
                        <span className="player-track-artist">
                            {[metadata?.artist, metadata?.album].filter(Boolean).join(' · ')}
                        </span>
                    </div>
                )}
                <div className='player-empty-slot'></div>
            </div>

            <div className="player-controls">
                <div className="player-control-options">
                    <Shuffle
                        className={`control-option-icon${shuffle ? ' control-option-icon--active' : ''}`}
                        onClick={() => player.toggleShuffle()}
                    />
                    <SkipBack
                        className={`control-option-icon${!hasPrev ? ' control-option-icon--disabled' : ''}`}
                        onClick={() => player.prev()}
                    />
                    <div className="control-option-icon play-option" onClick={() => player.togglePlay()}>
                        {isLoading
                            ? <Loader className="play-icon spinning" />
                            : isPlaying
                            ? <Pause className="play-icon" />
                            : <Play className="play-icon" />
                        }
                    </div>
                    <SkipForward
                        className={`control-option-icon${!hasNext && repeat === 'off' ? ' control-option-icon--disabled' : ''}`}
                        onClick={() => player.skip()}
                    />
                    <RepeatIcon
                        mode={repeat}
                        className={`control-option-icon${repeat !== 'off' ? ' control-option-icon--active' : ''}`}
                        onClick={() => player.cycleRepeat()}
                    />
                </div>
                <div className="player-progress-bar">
                    <span className="progress-time">{formatTime(displayTime)}</span>
                    <div
                        className="progress-bar"
                        ref={progressBarRef}
                        onPointerDown={handleProgressPointerDown}
                    >
                        <div
                            className="progress-bar-fill"
                            style={{ width: `${displayProgress * 100}%` }}
                        />
                    </div>
                    <span className="progress-time">{formatTime(duration || currentTime)}</span>
                </div>
            </div>

            <div className="player-options">
                <div className='plugin-target-before-volume-option'></div>
                <PlayerShortcuts />
                <div className="player-option">
                    <VolumeIcon volume={displayVolume} onClick={handleVolumeIconClick} />
                    <div
                        className="volume-slider"
                        ref={volumeSliderRef}
                        style={{ '--fill': displayVolume * 100 } as React.CSSProperties}
                        onPointerDown={handleVolumeMouseDown}
                    >
                        <div
                            className="volume-slider-fill"
                            style={{ width: `${displayVolume * 100}%` }}
                        />
                    </div>
                </div>
            </div>
        </div>
    );
}

export { Player };
