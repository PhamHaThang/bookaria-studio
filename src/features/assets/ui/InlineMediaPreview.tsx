import {
    Focus,
    Minimize2,
    Music2,
    Pause,
    Play,
    Repeat,
    Volume2,
    VolumeX,
    ZoomIn,
    ZoomOut,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { Asset } from '@/shared/contracts/dto.schema';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/primitives/button';
import { Slider } from '@/shared/ui/primitives/slider';
import { Spinner } from '@/shared/ui/primitives/spinner';
import { assetDuration } from './AssetPreviewMedia';

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.5;
const EASE = [0.22, 1, 0.36, 1] as const;

function clampZoom(value: number) {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

export function InlineImagePreview({ asset, onClose }: { asset: Asset; onClose: () => void }) {
    const reducedMotion = useReducedMotion();
    const stageRef = useRef<HTMLDivElement | null>(null);
    const dragRef = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        originX: number;
        originY: number;
    } | null>(null);
    const [zoom, setZoom] = useState(1);
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const [dragging, setDragging] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        void asset.url;
        setZoom(1);
        setOffset({ x: 0, y: 0 });
        setDragging(false);
        setLoaded(false);
        setFailed(false);
    }, [asset.url]);

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
            setZoom((current) => {
                const next = clampZoom(current * factor);
                if (next <= MIN_ZOOM) setOffset({ x: 0, y: 0 });
                return next;
            });
        };
        stage.addEventListener('wheel', onWheel, { passive: false });
        return () => stage.removeEventListener('wheel', onWheel);
    }, []);

    function stepZoom(delta: number) {
        setZoom((current) => {
            const next = clampZoom(current + delta);
            if (next <= MIN_ZOOM) setOffset({ x: 0, y: 0 });
            return next;
        });
    }

    function resetView() {
        setZoom(1);
        setOffset({ x: 0, y: 0 });
    }

    function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
        if (zoom <= MIN_ZOOM || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            originX: offset.x,
            originY: offset.y,
        };
        setDragging(true);
    }

    function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        setOffset({
            x: drag.originX + (event.clientX - drag.startX),
            y: drag.originY + (event.clientY - drag.startY),
        });
    }

    function onPointerEnd(event: React.PointerEvent<HTMLDivElement>) {
        if (dragRef.current?.pointerId !== event.pointerId) return;
        dragRef.current = null;
        setDragging(false);
    }

    const canReset = zoom > MIN_ZOOM || offset.x !== 0 || offset.y !== 0;
    const dimensions =
        asset.meta.width && asset.meta.height
            ? `${asset.meta.width.toLocaleString('vi-VN')} × ${asset.meta.height.toLocaleString('vi-VN')} px`
            : null;

    return (
        <div
            ref={stageRef}
            role="application"
            aria-label={`Khung xem ảnh ${asset.name}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onDoubleClick={(event) => {
                event.stopPropagation();
                if (zoom > MIN_ZOOM) {
                    resetView();
                } else {
                    setZoom(2);
                }
            }}
            className={cn(
                'relative grid size-full min-h-0 min-w-0 select-none place-items-center overflow-hidden bg-muted/35 p-3',
                zoom > MIN_ZOOM && (dragging ? 'cursor-grabbing' : 'cursor-grab'),
            )}
        >
            {failed ? (
                <p className="text-center text-muted-foreground text-xs">
                    Chưa tải được ảnh xem trước.
                </p>
            ) : (
                <>
                    {!loaded && asset.thumbnailUrl && asset.thumbnailUrl !== asset.url && (
                        <img
                            src={asset.thumbnailUrl}
                            alt=""
                            aria-hidden="true"
                            draggable={false}
                            className="pointer-events-none absolute inset-3 m-auto max-h-[calc(100%-1.5rem)] max-w-[calc(100%-1.5rem)] scale-[1.01] object-contain opacity-70 blur-[2px]"
                        />
                    )}
                    <img
                        ref={(img) => {
                            if (img?.complete && img.naturalWidth > 0) setLoaded(true);
                        }}
                        src={asset.url}
                        alt={asset.name}
                        draggable={false}
                        onLoad={() => setLoaded(true)}
                        onError={() => setFailed(true)}
                        className={cn(
                            'relative max-h-full min-h-0 min-w-0 max-w-full object-contain',
                            !reducedMotion && 'transition-opacity duration-200',
                            !loaded && 'opacity-0',
                            !dragging &&
                                !reducedMotion &&
                                'transition-[transform,opacity] duration-200 ease-out',
                        )}
                        style={{
                            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${zoom})`,
                        }}
                    />
                    {!loaded && (
                        <motion.div
                            role="status"
                            initial={reducedMotion ? false : { opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{
                                duration: 0.2,
                                delay: reducedMotion ? 0 : 0.18,
                                ease: EASE,
                            }}
                            className="pointer-events-none absolute inset-0 z-10 grid place-items-center"
                        >
                            <span className="grid size-9 place-items-center rounded-full bg-surface/85 shadow-xs backdrop-blur-sm">
                                <Spinner
                                    className="size-4 text-muted-foreground"
                                    aria-hidden="true"
                                />
                            </span>
                            <span className="sr-only">Đang tải ảnh xem trước…</span>
                        </motion.div>
                    )}
                </>
            )}
            <motion.div
                initial={reducedMotion ? false : { opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: 0.08, ease: EASE }}
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                className="absolute top-2.5 right-2.5 z-20 flex items-center gap-0.5 rounded-full bg-surface/85 p-1 shadow-xs backdrop-blur-sm"
            >
                <button
                    type="button"
                    disabled={zoom <= MIN_ZOOM}
                    aria-label="Thu nhỏ ảnh"
                    title="Thu nhỏ"
                    onClick={(event) => {
                        event.stopPropagation();
                        stepZoom(-ZOOM_STEP);
                    }}
                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                >
                    <ZoomOut className="size-4" aria-hidden="true" />
                </button>
                <span className="min-w-9 text-center font-medium text-[11px] text-foreground tabular-nums">
                    {Math.round(zoom * 100)}%
                </span>
                <button
                    type="button"
                    disabled={zoom >= MAX_ZOOM}
                    aria-label="Phóng to ảnh"
                    title="Phóng to"
                    onClick={(event) => {
                        event.stopPropagation();
                        stepZoom(ZOOM_STEP);
                    }}
                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                >
                    <ZoomIn className="size-4" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    disabled={!canReset}
                    aria-label="Căn lại ảnh"
                    title="Căn lại góc nhìn"
                    onClick={(event) => {
                        event.stopPropagation();
                        resetView();
                    }}
                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                >
                    <Focus className="size-4" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    aria-label="Thu gọn xem ảnh"
                    title="Thu gọn (Esc)"
                    onClick={(event) => {
                        event.stopPropagation();
                        onClose();
                    }}
                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                    <Minimize2 className="size-4" aria-hidden="true" />
                </button>
            </motion.div>
            <motion.span
                initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: 0.08, ease: EASE }}
                className="pointer-events-none absolute bottom-2.5 left-2.5 z-10 rounded-full bg-surface/80 px-2.5 py-1 text-[11px] text-muted-foreground tabular-nums shadow-2xs backdrop-blur-sm"
            >
                {dimensions
                    ? `${dimensions} · Cuộn để thu phóng`
                    : 'Cuộn để thu phóng · Nhấp đúp để phóng to'}
            </motion.span>
        </div>
    );
}

export function InlineVideoPreview({ asset, onClose }: { asset: Asset; onClose: () => void }) {
    const reducedMotion = useReducedMotion();
    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        void asset.url;
        setReady(false);
        setFailed(false);
    }, [asset.url]);

    return (
        <div className="relative grid size-full min-h-0 min-w-0 place-items-center overflow-hidden bg-neutral-950">
            {failed ? (
                <p className="px-4 text-center text-neutral-300 text-xs">
                    Chưa phát được video xem trước.
                </p>
            ) : (
                <>
                    <video
                        key={asset.url}
                        src={asset.url}
                        poster={asset.thumbnailUrl || undefined}
                        controls
                        autoPlay
                        playsInline
                        preload="metadata"
                        aria-label={`Xem trước video ${asset.name}`}
                        onLoadedData={() => setReady(true)}
                        onCanPlay={() => setReady(true)}
                        onError={() => setFailed(true)}
                        className="size-full min-h-0 min-w-0 object-contain"
                    >
                        <track kind="captions" />
                    </video>
                    {!ready && (
                        <motion.div
                            role="status"
                            initial={reducedMotion ? false : { opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{
                                duration: 0.2,
                                delay: reducedMotion ? 0 : 0.22,
                                ease: EASE,
                            }}
                            className="pointer-events-none absolute inset-0 z-10 grid place-items-center"
                        >
                            <span className="grid size-9 place-items-center rounded-full bg-surface/85 shadow-xs backdrop-blur-sm">
                                <Spinner
                                    className="size-4 text-muted-foreground"
                                    aria-hidden="true"
                                />
                            </span>
                            <span className="sr-only">Đang tải video xem trước…</span>
                        </motion.div>
                    )}
                </>
            )}
            <motion.div
                initial={reducedMotion ? false : { opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: 0.08, ease: EASE }}
                className="absolute top-2.5 right-2.5 z-20 flex items-center rounded-full bg-surface/85 p-1 shadow-xs backdrop-blur-sm"
            >
                <button
                    type="button"
                    aria-label="Thu gọn xem video"
                    title="Thu gọn (Esc)"
                    onClick={(event) => {
                        event.stopPropagation();
                        onClose();
                    }}
                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                    <Minimize2 className="size-4" aria-hidden="true" />
                </button>
            </motion.div>
        </div>
    );
}

const EQUALIZER_BARS = [0.45, 0.9, 0.65, 1, 0.55, 0.8, 0.5];

export function InlineAudioPreview({ asset, onClose }: { asset: Asset; onClose: () => void }) {
    const reducedMotion = useReducedMotion();
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const [playing, setPlaying] = useState(false);
    const [buffering, setBuffering] = useState(false);
    const [muted, setMuted] = useState(false);
    const [loop, setLoop] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(asset.meta.durationSec ?? 0);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        void asset.url;
        setPlaying(false);
        setBuffering(false);
        setCurrentTime(0);
        setDuration(asset.meta.durationSec ?? 0);
        setFailed(false);
        const audio = audioRef.current;
        if (!audio) return;
        const promise = audio.play();
        if (promise) {
            void promise.then(
                () => setPlaying(true),
                () => setPlaying(false),
            );
        }
        return () => {
            audio.pause();
        };
    }, [asset.url, asset.meta.durationSec]);

    function togglePlay() {
        const audio = audioRef.current;
        if (!audio) return;
        if (audio.paused) {
            void audio.play().catch(() => setPlaying(false));
        } else {
            audio.pause();
        }
    }

    function seek(nextSeconds: number) {
        const audio = audioRef.current;
        if (!audio) return;
        audio.currentTime = nextSeconds;
        setCurrentTime(nextSeconds);
    }

    const total = Math.max(duration, 0);

    return (
        <div className="relative flex size-full min-h-0 min-w-0 flex-col items-center justify-center gap-4 overflow-hidden bg-muted/35 px-6 py-6">
            <audio
                ref={audioRef}
                src={asset.url}
                loop={loop}
                muted={muted}
                preload="metadata"
                onPlay={() => setPlaying(true)}
                onPlaying={() => setBuffering(false)}
                onWaiting={() => setBuffering(true)}
                onCanPlay={() => setBuffering(false)}
                onPause={() => {
                    setPlaying(false);
                    setBuffering(false);
                }}
                onEnded={() => {
                    setPlaying(false);
                    setBuffering(false);
                }}
                onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
                onLoadedMetadata={(event) => {
                    const next = event.currentTarget.duration;
                    if (Number.isFinite(next) && next > 0) setDuration(next);
                }}
                onError={() => {
                    setFailed(true);
                    setPlaying(false);
                    setBuffering(false);
                }}
            >
                <track kind="captions" />
            </audio>
            <motion.div
                initial={reducedMotion ? false : { opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: 0.08, ease: EASE }}
                className="absolute top-2.5 right-2.5 z-20 flex items-center rounded-full bg-surface/85 p-1 shadow-xs backdrop-blur-sm"
            >
                <button
                    type="button"
                    aria-label="Thu gọn trình phát âm thanh"
                    title="Thu gọn (Esc)"
                    onClick={(event) => {
                        event.stopPropagation();
                        onClose();
                    }}
                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                    <Minimize2 className="size-4" aria-hidden="true" />
                </button>
            </motion.div>
            {failed ? (
                <p className="text-center text-muted-foreground text-xs">
                    Chưa phát được tệp âm thanh này.
                </p>
            ) : (
                <>
                    <div className="flex flex-col items-center gap-4">
                        <div className="relative grid size-16 place-items-center rounded-2xl bg-surface shadow-xs ring-1 ring-border/60">
                            {playing && !reducedMotion ? (
                                <div className="flex h-7 items-end gap-1" aria-hidden="true">
                                    {EQUALIZER_BARS.map((peak, index) => (
                                        <motion.span
                                            key={peak}
                                            className="w-1 rounded-full bg-foreground"
                                            animate={{
                                                height: [
                                                    '28%',
                                                    `${Math.round(peak * 100)}%`,
                                                    '32%',
                                                ],
                                            }}
                                            transition={{
                                                duration: 0.75 + (index % 3) * 0.18,
                                                repeat: Number.POSITIVE_INFINITY,
                                                ease: 'easeInOut',
                                                delay: index * 0.07,
                                            }}
                                        />
                                    ))}
                                </div>
                            ) : (
                                <Music2
                                    className="size-7 text-muted-foreground"
                                    strokeWidth={1.6}
                                    aria-hidden="true"
                                />
                            )}
                        </div>
                    </div>
                    <div className="flex w-full max-w-sm flex-col gap-2">
                        <Slider
                            min={0}
                            max={total > 0 ? total : 1}
                            step={0.1}
                            disabled={total <= 0}
                            value={[Math.min(currentTime, total > 0 ? total : 1)]}
                            aria-label={`Tua âm thanh ${asset.name}`}
                            className="min-h-6"
                            onValueChange={([value]) => {
                                if (value !== undefined) seek(value);
                            }}
                        />
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                            <span>{assetDuration(currentTime)}</span>
                            <span>{assetDuration(total)}</span>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            aria-pressed={loop}
                            aria-label={loop ? 'Tắt phát lặp lại' : 'Bật phát lặp lại'}
                            title={loop ? 'Tắt lặp lại' : 'Lặp lại'}
                            onClick={(event) => {
                                event.stopPropagation();
                                setLoop((current) => !current);
                            }}
                            className={cn(
                                'grid size-8 cursor-pointer place-items-center rounded-full transition-colors',
                                loop
                                    ? 'bg-foreground text-background'
                                    : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                            )}
                        >
                            <Repeat className="size-4" aria-hidden="true" />
                        </button>
                        <Button
                            type="button"
                            size="icon"
                            variant={playing ? 'default' : 'outline'}
                            aria-pressed={playing}
                            aria-label={playing ? `Tạm dừng ${asset.name}` : `Phát ${asset.name}`}
                            title={playing ? 'Tạm dừng' : 'Phát'}
                            onClick={(event) => {
                                event.stopPropagation();
                                togglePlay();
                            }}
                            className={cn(
                                'size-11 rounded-full shadow-xs',
                                !playing &&
                                    'border-border/80 bg-surface text-foreground hover:bg-surface',
                            )}
                        >
                            {buffering ? (
                                <Spinner className="size-4" aria-hidden="true" />
                            ) : playing ? (
                                <Pause className="size-4 fill-current" aria-hidden="true" />
                            ) : (
                                <Play className="size-4 fill-current" aria-hidden="true" />
                            )}
                        </Button>
                        <button
                            type="button"
                            aria-pressed={muted}
                            aria-label={muted ? 'Bật tiếng' : 'Tắt tiếng'}
                            title={muted ? 'Bật tiếng' : 'Tắt tiếng'}
                            onClick={(event) => {
                                event.stopPropagation();
                                setMuted((current) => !current);
                            }}
                            className={cn(
                                'grid size-8 cursor-pointer place-items-center rounded-full transition-colors',
                                muted
                                    ? 'bg-foreground text-background'
                                    : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                            )}
                        >
                            {muted ? (
                                <VolumeX className="size-4" aria-hidden="true" />
                            ) : (
                                <Volume2 className="size-4" aria-hidden="true" />
                            )}
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}
