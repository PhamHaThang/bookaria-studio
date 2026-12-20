import { ArrowUpRight, Box, Clapperboard, Eye, Minimize2, Pause, Play, Trash2 } from 'lucide-react';
import { LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ModelGeneration } from '@/shared/contracts/api/assets.schema';
import type { Asset } from '@/shared/contracts/dto.schema';
import { cn } from '@/shared/lib/cn';
import { formatBytes } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/primitives/button';
import {
    Card,
    CardAction,
    CardDescription,
    CardHeader,
    CardTitle,
} from '@/shared/ui/primitives/card';
import { Progress } from '@/shared/ui/primitives/progress';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { Spinner } from '@/shared/ui/primitives/spinner';
import { assetProcessingError, assetStatusLabels, assetTypeLabels } from '../model/assets';
import { assetDuration } from './AssetPreviewMedia';
import { AssetThumbnail } from './AssetThumbnail';
import { InlineAudioPreview, InlineImagePreview, InlineVideoPreview } from './InlineMediaPreview';

const InlineModelPreview = lazy(() => import('@/features/scene/ui/ModelPreview'));

const gridClass =
    'grid grid-flow-dense list-none grid-cols-2 gap-3 p-0 sm:gap-5 md:grid-cols-3 xl:grid-cols-4';
const studioGridClass =
    'm-0 grid grid-flow-dense list-none grid-cols-[repeat(auto-fill,minmax(min(100%,205px),1fr))] gap-4 p-0';
const previewBaseClass = 'relative block overflow-hidden border-border/50 border-b';
const previewClass = `${previewBaseClass} aspect-[1.45]`;
const cardClass = 'h-full gap-0 py-0';

function documentTop(element: HTMLElement) {
    let top = 0;
    let node: HTMLElement | null = element;
    while (node) {
        top += node.offsetTop;
        node = node.offsetParent as HTMLElement | null;
    }
    return top;
}

function modelGenerationStageLabel(status: ModelGeneration['status'], progress: number): string {
    if (status === 'QUEUED') return 'Đang chờ xử lý…';
    if (progress < 5) return 'Đang khởi tạo…';
    if (progress < 20) return 'Đang kiểm duyệt ảnh…';
    if (progress < 35) return 'Đang tách nền…';
    if (progress < 55) return 'Đang dựng hình khối 3D…';
    if (progress < 60) return 'Đang xử lý lưới…';
    if (progress < 80) return 'Đang tạo màu sắc…';
    if (progress < 90) return 'Đang xuất mô hình…';
    return 'Đang lưu tài nguyên…';
}

function PendingModelCard({
    job,
    focus,
    deleting = false,
    onDelete,
}: {
    job: ModelGeneration;
    focus: boolean;
    deleting?: boolean;
    onDelete?: (job: ModelGeneration) => void;
}) {
    const card = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const target = card.current;
        if (!focus || !target) return;

        // Both the app and the Studio layout can temporarily make the card inert.
        const focusWhenReady = () => {
            const inertAncestor = target.closest('[inert]');
            if (inertAncestor) {
                observer.observe(inertAncestor, { attributeFilter: ['inert'] });
                return;
            }
            observer.disconnect();
            target.focus({ preventScroll: true });
            target.scrollIntoView({ block: 'nearest' });
        };
        const observer = new MutationObserver(focusWhenReady);
        focusWhenReady();
        return () => observer.disconnect();
    }, [focus]);
    const failed = job.status === 'FAILED';
    const queued = job.status === 'QUEUED';
    const label = modelGenerationStageLabel(job.status, job.progress);
    return (
        <Card
            ref={card}
            tabIndex={focus ? -1 : undefined}
            size="sm"
            className={cn(cardClass, 'isolate')}
        >
            <div className={cn(previewClass, 'grid place-items-center')}>
                {failed ? (
                    <Box className="size-8 text-muted-foreground" aria-hidden="true" />
                ) : (
                    <span
                        aria-hidden="true"
                        data-slot="generation-spinner"
                        className={cn(
                            'size-9 rounded-full border-[3px] motion-safe:animate-spin',
                            queued
                                ? 'border-border border-t-muted-foreground'
                                : 'border-border border-t-foreground',
                        )}
                    />
                )}
                {failed && (
                    <Badge className="absolute top-2 right-2" tone="danger">
                        Lỗi
                    </Badge>
                )}
                {failed && onDelete && (
                    <Button
                        type="button"
                        size="icon-xs"
                        variant="destructive-ghost"
                        disabled={deleting}
                        aria-label={`Xóa tác vụ tạo 3D lỗi ${job.name}`}
                        title="Xóa tác vụ lỗi"
                        onClick={(event) => {
                            event.stopPropagation();
                            onDelete(job);
                        }}
                        className="absolute right-2 bottom-2 z-20 rounded-full bg-surface/90 shadow-xs backdrop-blur-xs hover:bg-destructive/15"
                    >
                        {deleting ? (
                            <Spinner className="size-3.5" aria-hidden="true" />
                        ) : (
                            <Trash2 className="size-3.5" aria-hidden="true" />
                        )}
                    </Button>
                )}
            </div>
            <CardHeader className="min-w-0 gap-2 py-3 sm:px-4 sm:py-4">
                <CardTitle asChild>
                    <h2 className="m-0 truncate" title={job.name}>
                        3D từ ảnh: {job.name}
                    </h2>
                </CardTitle>
                <CardDescription className="col-span-full flex flex-col gap-2 text-xs">
                    {failed ? (
                        <span className="text-destructive" role="status">
                            {job.error?.message || 'Không tạo được mô hình. Hãy thử ảnh khác.'}
                        </span>
                    ) : (
                        <>
                            <Progress
                                value={job.progress}
                                aria-label={`Tiến độ tạo 3D từ ${job.name}`}
                                className="h-1.5"
                            />
                            <span className="flex items-center justify-between gap-2" role="status">
                                <span className="truncate">{label}</span>
                                <span className="shrink-0 font-medium tabular-nums">
                                    {job.progress}%
                                </span>
                            </span>
                        </>
                    )}
                </CardDescription>
            </CardHeader>
        </Card>
    );
}

export function AssetCardGrid({
    assets,
    busy,
    onPreview,
    onQuickDelete,
    onDeleteModelJob,
    deletingModelJobId,
    scope = 'library',
    generating = [],
    focusModelJob,
}: {
    assets: Asset[];
    busy: boolean;
    onPreview: (asset: Asset) => void;
    onQuickDelete?: (asset: Asset) => void;
    onDeleteModelJob?: (job: ModelGeneration) => void;
    deletingModelJobId?: string | null;
    scope?: 'mine' | 'library';
    generating?: ModelGeneration[];
    focusModelJob?: string;
}) {
    const personal = scope === 'mine';
    const reducedMotion = useReducedMotion();
    const layoutTransition = reducedMotion
        ? { duration: 0 }
        : { layout: { duration: 0.32, ease: [0.22, 1, 0.36, 1] as const } };
    const [activePreviewId, setActivePreviewId] = useState<string | null>(null);
    const [loadedModelId, setLoadedModelId] = useState<string | null>(null);
    const [elevatedPreviewId, setElevatedPreviewId] = useState<string | null>(null);
    const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
    const layoutKey = `${activePreviewId ?? ''}|${generating.length}|${assets[0]?.id ?? ''}|${assets.length}`;
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const activeCardRef = useRef<HTMLLIElement | null>(null);
    const pointerDownInsideRef = useRef(false);

    function activatePreview(id: string | null) {
        if (id && playingAudioId) {
            audioRef.current?.pause();
            setPlayingAudioId(null);
        }
        setActivePreviewId(id);
        setLoadedModelId(null);
        if (id) {
            setElevatedPreviewId(id);
        } else if (reducedMotion) {
            setElevatedPreviewId(null);
        }
    }

    useEffect(() => {
        if (activePreviewId && !assets.some((asset) => asset.id === activePreviewId)) {
            setActivePreviewId(null);
            setLoadedModelId(null);
            setElevatedPreviewId(null);
        }
        if (playingAudioId && !assets.some((asset) => asset.id === playingAudioId)) {
            audioRef.current?.pause();
            setPlayingAudioId(null);
        }
    }, [assets, activePreviewId, playingAudioId]);

    useEffect(() => {
        if (!activePreviewId) return;
        const frame = window.requestAnimationFrame(() => {
            const card = activeCardRef.current;
            if (!card) return;
            const top = documentTop(card);
            const height = card.offsetHeight;
            const bottom = top + height;
            const topMargin = 88;
            const bottomMargin = 24;
            const outsideTop = top < window.scrollY + topMargin;
            const outsideBottom = bottom > window.scrollY + window.innerHeight - bottomMargin;
            if (outsideTop || outsideBottom) {
                const available = window.innerHeight - topMargin - bottomMargin;
                const targetTop =
                    height < available
                        ? Math.max(0, top - Math.max(topMargin, (window.innerHeight - height) / 2))
                        : Math.max(0, top - topMargin);
                window.scrollTo({
                    top: targetTop,
                    behavior: reducedMotion ? 'auto' : 'smooth',
                });
            }
        });
        const collapse = () => {
            setActivePreviewId(null);
            setLoadedModelId(null);
            if (reducedMotion) setElevatedPreviewId(null);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !event.defaultPrevented) {
                collapse();
            }
        };
        const isInsideActivePreview = (event: Event) => {
            const card = activeCardRef.current;
            for (const node of event.composedPath()) {
                if (card && node === card) return true;
                if (
                    node instanceof Element &&
                    (node.hasAttribute('data-active-model-card') ||
                        node.hasAttribute('data-model-preview-portal') ||
                        node.hasAttribute('data-radix-popper-content-wrapper'))
                ) {
                    return true;
                }
            }
            const target = event.target;
            if (target instanceof Element) {
                return (
                    Boolean(card?.contains(target)) ||
                    Boolean(target.closest('[data-active-model-card="true"]')) ||
                    Boolean(target.closest('[data-model-preview-portal]')) ||
                    Boolean(target.closest('[data-radix-popper-content-wrapper]'))
                );
            }
            return false;
        };
        const isPreviewTrigger = (event: Event) => {
            for (const node of event.composedPath()) {
                if (node instanceof Element && node.hasAttribute('data-model-preview-trigger')) {
                    return true;
                }
            }
            return (
                event.target instanceof Element &&
                Boolean(event.target.closest('[data-model-preview-trigger]'))
            );
        };
        let resetPointerTimer: number | null = null;
        const onPointerDown = (event: PointerEvent) => {
            if (resetPointerTimer !== null) {
                window.clearTimeout(resetPointerTimer);
                resetPointerTimer = null;
            }
            pointerDownInsideRef.current = isInsideActivePreview(event);
        };
        const onPointerUp = () => {
            if (!pointerDownInsideRef.current) return;
            resetPointerTimer = window.setTimeout(() => {
                pointerDownInsideRef.current = false;
                resetPointerTimer = null;
            }, 0);
        };
        const onClick = (event: MouseEvent) => {
            if (pointerDownInsideRef.current) {
                pointerDownInsideRef.current = false;
                if (resetPointerTimer !== null) {
                    window.clearTimeout(resetPointerTimer);
                    resetPointerTimer = null;
                }
                return;
            }
            if (isInsideActivePreview(event) || isPreviewTrigger(event)) return;
            collapse();
        };
        let listenersAttached = false;
        const attachFrame = window.requestAnimationFrame(() => {
            listenersAttached = true;
            document.addEventListener('pointerdown', onPointerDown, true);
            document.addEventListener('pointerup', onPointerUp, true);
            document.addEventListener('pointercancel', onPointerUp, true);
            document.addEventListener('click', onClick);
        });
        window.addEventListener('keydown', onKeyDown);
        return () => {
            window.cancelAnimationFrame(frame);
            window.cancelAnimationFrame(attachFrame);
            if (resetPointerTimer !== null) window.clearTimeout(resetPointerTimer);
            window.removeEventListener('keydown', onKeyDown);
            if (listenersAttached) {
                document.removeEventListener('pointerdown', onPointerDown, true);
                document.removeEventListener('pointerup', onPointerUp, true);
                document.removeEventListener('pointercancel', onPointerUp, true);
                document.removeEventListener('click', onClick);
            }
        };
    }, [activePreviewId, reducedMotion]);

    useEffect(
        () => () => {
            audioRef.current?.pause();
            audioRef.current = null;
        },
        [],
    );

    function openPreview(asset: Asset) {
        if (activePreviewId) {
            setActivePreviewId(null);
            setLoadedModelId(null);
            setElevatedPreviewId(null);
        }
        if (playingAudioId) {
            audioRef.current?.pause();
            setPlayingAudioId(null);
        }
        onPreview(asset);
    }

    function toggleAudio(asset: Asset) {
        if (activePreviewId) {
            activatePreview(null);
        }
        if (playingAudioId === asset.id) {
            audioRef.current?.pause();
            setPlayingAudioId(null);
            return;
        }
        if (!audioRef.current) {
            audioRef.current = new Audio();
            audioRef.current.addEventListener('ended', () => setPlayingAudioId(null));
            audioRef.current.addEventListener('error', () => setPlayingAudioId(null));
        }
        const player = audioRef.current;
        player.pause();
        player.src = asset.url;
        player.currentTime = 0;
        setPlayingAudioId(asset.id);
        void player.play().catch(() => setPlayingAudioId(null));
    }

    return (
        <div className="@container">
            <LayoutGroup>
                <ul
                    className={personal ? studioGridClass : gridClass}
                    aria-label={personal ? 'Tài nguyên của tôi' : 'Tài nguyên trong thư viện'}
                    aria-busy={busy}
                >
                    {generating.map((job) => (
                        <motion.li
                            key={job.id}
                            layout="position"
                            layoutDependency={layoutKey}
                            transition={layoutTransition}
                            className="min-w-0"
                        >
                            <PendingModelCard
                                job={job}
                                focus={job.id === focusModelJob}
                                deleting={deletingModelJobId === job.id}
                                onDelete={personal ? onDeleteModelJob : undefined}
                            />
                        </motion.li>
                    ))}
                    {assets.map((asset) => {
                        const isExpanded = activePreviewId === asset.id && asset.status === 'READY';
                        const isElevated = isExpanded || elevatedPreviewId === asset.id;
                        const isReadyAudio = asset.type === 'AUDIO' && asset.status === 'READY';
                        const isPlayingAudio = playingAudioId === asset.id;
                        const isProcessing = asset.status === 'PROCESSING';
                        const isFailed = asset.status === 'FAILED';
                        return (
                            <motion.li
                                key={asset.id}
                                ref={isExpanded ? activeCardRef : undefined}
                                data-active-model-card={isExpanded ? 'true' : undefined}
                                layout
                                layoutDependency={layoutKey}
                                transition={layoutTransition}
                                style={{ borderRadius: 'var(--radius-card)' }}
                                onLayoutAnimationComplete={() => {
                                    if (!activePreviewId && elevatedPreviewId === asset.id) {
                                        setElevatedPreviewId(null);
                                    }
                                }}
                                className={cn(
                                    'min-w-0 scroll-mt-6',
                                    isElevated && 'relative z-10',
                                    isExpanded &&
                                        (personal
                                            ? '@min-[427px]:col-span-2 @min-[427px]:row-span-2'
                                            : 'col-span-2 md:row-span-2'),
                                )}
                            >
                                <Card
                                    size="sm"
                                    className={cn(
                                        cardClass,
                                        'group/asset relative isolate focus-within:border-input hover:border-input motion-safe:transition-[border-color,box-shadow] motion-safe:duration-200',
                                        isExpanded &&
                                            'border-foreground/25 shadow-md ring-1 ring-foreground/10',
                                    )}
                                >
                                    <div
                                        className={cn(
                                            isExpanded
                                                ? `${previewBaseClass} relative z-10 min-h-[280px] flex-1 bg-surface sm:min-h-[320px]`
                                                : previewClass,
                                        )}
                                    >
                                        {isExpanded ? (
                                            <div className="absolute inset-0 overflow-hidden">
                                                {asset.type === 'MODEL' ? (
                                                    <>
                                                        {loadedModelId !== asset.id && (
                                                            <AssetThumbnail
                                                                asset={asset}
                                                                variant="card"
                                                                className="absolute inset-0"
                                                            />
                                                        )}
                                                        <Suspense
                                                            fallback={
                                                                <div className="relative z-10 grid size-full place-items-center">
                                                                    <motion.span
                                                                        initial={
                                                                            reducedMotion
                                                                                ? false
                                                                                : {
                                                                                      opacity: 0,
                                                                                      scale: 0.9,
                                                                                  }
                                                                        }
                                                                        animate={{
                                                                            opacity: 1,
                                                                            scale: 1,
                                                                        }}
                                                                        transition={{
                                                                            duration: 0.22,
                                                                            delay: reducedMotion
                                                                                ? 0
                                                                                : 0.35,
                                                                            ease: [
                                                                                0.22, 1, 0.36, 1,
                                                                            ],
                                                                        }}
                                                                        className="grid size-9 place-items-center rounded-full bg-surface/85 shadow-xs backdrop-blur-sm"
                                                                    >
                                                                        <Spinner className="size-4 text-muted-foreground" />
                                                                    </motion.span>
                                                                    <Button
                                                                        type="button"
                                                                        size="icon-xs"
                                                                        variant="ghost"
                                                                        aria-label={`Thu gọn xem 3D ${asset.name}`}
                                                                        title="Thu gọn (Esc)"
                                                                        onClick={(event) => {
                                                                            event.stopPropagation();
                                                                            activatePreview(null);
                                                                        }}
                                                                        className="absolute top-2.5 right-2.5 size-7 rounded-full bg-surface/85 shadow-xs backdrop-blur-sm"
                                                                    >
                                                                        <Minimize2
                                                                            className="size-4"
                                                                            aria-hidden="true"
                                                                        />
                                                                    </Button>
                                                                </div>
                                                            }
                                                        >
                                                            <div className="relative z-10 size-full">
                                                                <InlineModelPreview
                                                                    url={asset.url}
                                                                    compact
                                                                    onReady={() =>
                                                                        setLoadedModelId(asset.id)
                                                                    }
                                                                    onClose={() =>
                                                                        activatePreview(null)
                                                                    }
                                                                />
                                                            </div>
                                                        </Suspense>
                                                    </>
                                                ) : asset.type === 'IMAGE' ? (
                                                    <InlineImagePreview
                                                        asset={asset}
                                                        onClose={() => activatePreview(null)}
                                                    />
                                                ) : asset.type === 'VIDEO' ? (
                                                    <InlineVideoPreview
                                                        asset={asset}
                                                        onClose={() => activatePreview(null)}
                                                    />
                                                ) : (
                                                    <InlineAudioPreview
                                                        asset={asset}
                                                        onClose={() => activatePreview(null)}
                                                    />
                                                )}
                                            </div>
                                        ) : isReadyAudio ? (
                                            <div className="grid size-full place-items-center bg-muted/40">
                                                <Button
                                                    type="button"
                                                    size="icon"
                                                    variant={isPlayingAudio ? 'default' : 'outline'}
                                                    aria-pressed={isPlayingAudio}
                                                    aria-label={
                                                        isPlayingAudio
                                                            ? `Tạm dừng ${asset.name}`
                                                            : `Nghe thử ${asset.name}`
                                                    }
                                                    title={
                                                        isPlayingAudio
                                                            ? 'Tạm dừng'
                                                            : 'Nghe thử nhanh'
                                                    }
                                                    onClick={(event) => {
                                                        event.stopPropagation();
                                                        toggleAudio(asset);
                                                    }}
                                                    className={cn(
                                                        'relative z-20 size-11 rounded-full shadow-xs motion-safe:transition-transform motion-safe:hover:scale-105',
                                                        isPlayingAudio
                                                            ? 'ring-4 ring-foreground/10'
                                                            : 'border-border/80 bg-surface text-foreground hover:bg-surface',
                                                    )}
                                                >
                                                    {isPlayingAudio ? (
                                                        <Pause
                                                            className="size-4 fill-current"
                                                            aria-hidden="true"
                                                        />
                                                    ) : (
                                                        <Play
                                                            className="size-4 fill-current"
                                                            aria-hidden="true"
                                                        />
                                                    )}
                                                </Button>
                                            </div>
                                        ) : (
                                            <AssetThumbnail
                                                asset={asset}
                                                variant="card"
                                                className={cn(
                                                    asset.type !== 'IMAGE' &&
                                                        'motion-safe:[&_img]:transition-transform motion-safe:[&_img]:duration-200 motion-safe:group-hover/asset:[&_img]:scale-[1.04] motion-safe:group-focus-within/asset:[&_img]:scale-[1.04]',
                                                )}
                                            />
                                        )}
                                        {asset.status !== 'READY' && (
                                            <Badge
                                                className={cn(
                                                    'absolute top-2',
                                                    personal ? 'right-2' : 'left-2',
                                                )}
                                                tone={isFailed ? 'danger' : 'warning'}
                                            >
                                                {assetStatusLabels[asset.status]}
                                            </Badge>
                                        )}
                                        {asset.status === 'READY' && !isExpanded && (
                                            <Button
                                                type="button"
                                                size="xs"
                                                variant="outline"
                                                data-model-preview-trigger="true"
                                                aria-pressed={false}
                                                aria-label={
                                                    asset.type === 'MODEL'
                                                        ? `Xem 3D nhanh ${asset.name}`
                                                        : asset.type === 'IMAGE'
                                                          ? `Xem ảnh nhanh ${asset.name}`
                                                          : asset.type === 'VIDEO'
                                                            ? `Phát video nhanh ${asset.name}`
                                                            : `Mở trình phát âm thanh ${asset.name}`
                                                }
                                                title={
                                                    asset.type === 'MODEL'
                                                        ? 'Mở rộng xem 3D'
                                                        : asset.type === 'IMAGE'
                                                          ? 'Mở rộng xem ảnh'
                                                          : asset.type === 'VIDEO'
                                                            ? 'Mở rộng xem video'
                                                            : 'Mở rộng trình phát'
                                                }
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    activatePreview(asset.id);
                                                }}
                                                className="motion-safe:fade-in-0 absolute top-2 right-2 z-20 h-7 gap-1 rounded-full border-border/80 bg-surface/90 px-2.5 text-[11px] text-foreground shadow-xs backdrop-blur-xs hover:bg-surface motion-safe:animate-in motion-safe:duration-200"
                                            >
                                                {asset.type === 'VIDEO' ||
                                                asset.type === 'AUDIO' ? (
                                                    <>
                                                        <Play
                                                            className="size-3 fill-current"
                                                            aria-hidden="true"
                                                        />
                                                        Phát
                                                    </>
                                                ) : (
                                                    <>
                                                        <Eye
                                                            className="size-3.5"
                                                            aria-hidden="true"
                                                        />
                                                        Xem
                                                    </>
                                                )}
                                            </Button>
                                        )}
                                        {personal && isFailed && onQuickDelete && (
                                            <Button
                                                type="button"
                                                size="icon-xs"
                                                variant="destructive-ghost"
                                                aria-label={`Xóa tài nguyên lỗi ${asset.name}`}
                                                title="Xóa tài nguyên lỗi"
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    onQuickDelete(asset);
                                                }}
                                                className="absolute right-2 bottom-2 z-20 rounded-full bg-surface/90 shadow-xs backdrop-blur-xs hover:bg-destructive/15"
                                            >
                                                <Trash2 className="size-3.5" aria-hidden="true" />
                                            </Button>
                                        )}
                                        {!isExpanded &&
                                            asset.status === 'READY' &&
                                            asset.meta.durationSec !== undefined && (
                                                <Badge className="absolute right-2 bottom-2 bg-surface/90 tabular-nums backdrop-blur-xs">
                                                    {assetDuration(asset.meta.durationSec)}
                                                </Badge>
                                            )}
                                    </div>
                                    <motion.div
                                        layout="position"
                                        layoutDependency={layoutKey}
                                        transition={layoutTransition}
                                        className="shrink-0"
                                    >
                                        <CardHeader className="min-w-0 py-3 sm:px-4 sm:py-4">
                                            <CardTitle className="min-w-0" asChild>
                                                <h2 className="m-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => openPreview(asset)}
                                                        aria-label={`Xem tài nguyên ${asset.name}`}
                                                        aria-haspopup="dialog"
                                                        className={cn(
                                                            'block w-full truncate text-left outline-none',
                                                            isExpanded
                                                                ? 'cursor-pointer hover:underline focus-visible:rounded-xs focus-visible:ring-2 focus-visible:ring-ring'
                                                                : 'after:absolute after:inset-0 focus-visible:after:rounded-[var(--radius-card)] focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset',
                                                        )}
                                                    >
                                                        {asset.name}
                                                    </button>
                                                </h2>
                                            </CardTitle>
                                            <CardAction aria-hidden="true">
                                                <ArrowUpRight className="size-4 text-muted-foreground group-hover/asset:text-foreground" />
                                            </CardAction>
                                            <CardDescription className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                                                {isFailed ? (
                                                    <span className="line-clamp-1 text-destructive">
                                                        {assetProcessingError(asset.error)}
                                                    </span>
                                                ) : isProcessing ? (
                                                    <span
                                                        role="status"
                                                        className="inline-flex items-center gap-1.5 text-muted-foreground"
                                                    >
                                                        <span
                                                            aria-hidden="true"
                                                            className="size-1.5 shrink-0 rounded-full bg-amber-500 motion-safe:animate-pulse"
                                                        />
                                                        {asset.type === 'MODEL'
                                                            ? 'Đang tối ưu mô hình 3D…'
                                                            : 'Đang xử lý tệp…'}
                                                    </span>
                                                ) : (
                                                    <>
                                                        <span>{asset.format.toUpperCase()}</span>
                                                        <span aria-hidden="true">·</span>
                                                        <span>{formatBytes(asset.sizeBytes)}</span>
                                                    </>
                                                )}
                                            </CardDescription>
                                            <div className="col-span-full mt-1 flex h-5 min-w-0 flex-wrap content-start gap-1 overflow-clip *:h-5 *:whitespace-nowrap">
                                                <Badge className="py-0.5">
                                                    {assetTypeLabels[asset.type]}
                                                </Badge>
                                                {asset.type === 'MODEL' &&
                                                    Boolean(asset.meta.animations?.length) && (
                                                        <Badge tone="info" className="py-0.5">
                                                            <Clapperboard aria-hidden="true" />
                                                            Có hoạt ảnh
                                                        </Badge>
                                                    )}
                                                {personal &&
                                                    asset.tags.map((tag) => (
                                                        <Badge key={tag} className="py-0.5">
                                                            {tag}
                                                        </Badge>
                                                    ))}
                                            </div>
                                        </CardHeader>
                                    </motion.div>
                                </Card>
                            </motion.li>
                        );
                    })}
                </ul>
            </LayoutGroup>
        </div>
    );
}

export function AssetCardGridSkeleton({ scope = 'library' }: { scope?: 'mine' | 'library' }) {
    return (
        <div role="status" className="@container">
            <span className="sr-only">Đang tải tài nguyên…</span>
            <div className={scope === 'mine' ? studioGridClass : gridClass} aria-hidden="true">
                {['a', 'b', 'c', 'd'].map((item, index) => (
                    <Card
                        key={item}
                        size="sm"
                        className={cn(
                            cardClass,
                            (scope === 'mine'
                                ? [
                                      '',
                                      '@max-[426px]:hidden',
                                      '@max-[647px]:hidden',
                                      '@max-[868px]:hidden',
                                  ]
                                : ['', '', 'max-md:hidden', 'max-xl:hidden'])[index],
                        )}
                    >
                        <Skeleton className="aspect-[1.45] rounded-none" />
                        <CardHeader className="py-3 sm:px-4 sm:py-4">
                            <Skeleton className="h-5 w-3/4" />
                            <Skeleton className="h-4 w-1/2" />
                            <Skeleton className="mt-1 h-5 w-16 rounded-full" />
                        </CardHeader>
                    </Card>
                ))}
            </div>
        </div>
    );
}
