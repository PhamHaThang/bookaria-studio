import { Focus, Play, RotateCcw, Smartphone, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { BookDetail, Page } from '@/shared/contracts/dto.schema';
import type { Scene } from '@/shared/contracts/scene.schema';
import { cn } from '@/shared/lib/cn';
import { buildScene, type PageRuntime } from '@/shared/scene-runtime/buildScene';
import { MediaElementPool } from '@/shared/scene-runtime/MediaElementPool';
import { WorkflowState } from '@/shared/scene-runtime/WorkflowState';
import { Alert } from '@/shared/ui/Alert';
import { Boki } from '@/shared/ui/Boki';
import { Button } from '@/shared/ui/Button';
import { LoadingBoundary } from '@/shared/ui/LoadingBoundary';
import { LoadingScreen } from '@/shared/ui/LoadingScreen';
import { assetsApi } from '../../assets';
import { useOptionalBookDraft } from '../../book-draft/ui/book-draft-context';
import { pagesApi } from '../../pages';
import type { InteractionProblem } from '../../scene/model/interaction-health';
import { LocalPreviewStage, type PreviewView } from '../model/LocalPreviewStage';
import { PreviewRendererCache } from '../model/PreviewRendererCache';
import { makePreviewPayload } from '../model/preview';
import { type PreviewFailure, type PreviewRepair, previewFailure } from '../model/preview-problem';
import { PhonePreviewDialog } from './PhonePreviewDialog';
import { PreviewPageStrip } from './PreviewPageStrip';

/** Let the loading UI and header paint before allocating a WebGL context.
 * Aborted StrictMode probes and rapid mode changes must not allocate one at all.
 */
function afterPreviewPaint(signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        if (signal.aborted) {
            reject(signal.reason);
            return;
        }
        let first = 0,
            second = 0;
        const abort = () => {
            cancelAnimationFrame(first);
            cancelAnimationFrame(second);
            reject(signal.reason);
        };
        signal.addEventListener('abort', abort, { once: true });
        first = requestAnimationFrame(() => {
            second = requestAnimationFrame(() => {
                signal.removeEventListener('abort', abort);
                resolve();
            });
        });
    });
}

export function LocalPreviewPanel(props: {
    active: boolean;
    page: Page;
    book: BookDetail;
    scene: Scene;
    unsaved: boolean;
    initialView?: PreviewView;
    onSave?: () => Promise<string | null>;
    onRepair?: (repair: PreviewRepair, pageId: string) => void;
}) {
    const [rendererCache] = useState(() => new PreviewRendererCache());
    const [mediaPool] = useState(() => new MediaElementPool());
    useEffect(() => () => rendererCache.dispose(), [rendererCache]);
    useEffect(() => () => mediaPool.dispose(), [mediaPool]);
    return props.active ? (
        <ActivePreview
            key={`${props.page.id}:${JSON.stringify(props.book.workflowVariables || [])}`}
            {...props}
            rendererCache={rendererCache}
            mediaPool={mediaPool}
        />
    ) : null;
}
function ActivePreview({
    page,
    book,
    scene,
    unsaved,
    initialView,
    rendererCache,
    mediaPool,
    onSave,
    onRepair,
}: {
    page: Page;
    book: BookDetail;
    scene: Scene;
    unsaved: boolean;
    initialView?: PreviewView;
    rendererCache: PreviewRendererCache;
    mediaPool: MediaElementPool;
    onSave?: () => Promise<string | null>;
    onRepair?: (repair: PreviewRepair, pageId: string) => void;
}) {
    const bookDraft = useOptionalBookDraft();
    const host = useRef<HTMLDivElement>(null);
    const stage = useRef<LocalPreviewStage | null>(null),
        runtime = useRef<PageRuntime | null>(null);
    const pages = useMemo(
        () => book.pages.toSorted((a, b) => a.orderIndex - b.orderIndex),
        [book.pages],
    );
    const [previewPageId, setPreviewPageId] = useState(() => page.id);
    const latest = useRef({ page, book, scene, pages, initialView, bookDraft });
    latest.current = { page, book, scene, pages, initialView, bookDraft };
    const previewSignature = useMemo(
        () =>
            JSON.stringify({
                previewPageId,
                pageId: page.id,
                aspect: book.pageAspect,
                imageUrl: previewPageId === page.id ? page.image.url : undefined,
                settings: previewPageId === page.id ? page.settings : undefined,
                scene: previewPageId === page.id ? scene : undefined,
            }),
        [previewPageId, page.id, page.image.url, page.settings, book.pageAspect, scene],
    );
    const previewIndex = Math.max(
        0,
        pages.findIndex((item) => item.id === previewPageId),
    );
    const loadedPageId = useRef(previewPageId);
    const progress = useRef(new WorkflowState(undefined, book.workflowVariables || []));
    const retiring = useRef<Promise<void>>(Promise.resolve());
    const automaticHops = useRef(0);
    const view = useRef(previewPageId === page.id ? initialView : undefined),
        muted = useRef(false),
        autoStart = useRef(false);
    const [revision, setRevision] = useState(0),
        [state, setState] = useState<'loading' | 'ready' | 'starting' | 'playing' | 'error'>(
            'loading',
        );
    const [curtainVisible, setCurtainVisible] = useState(true);
    const [error, setError] = useState(''),
        [isMuted, setIsMuted] = useState(false),
        [phone, setPhone] = useState(false);
    const [failure, setFailure] = useState<PreviewFailure | null>(null);
    const [problems, setProblems] = useState<InteractionProblem[]>([]);
    useEffect(() => {
        void previewSignature;
        void revision;
        if (!host.current) return;
        const controller = new AbortController(),
            element = host.current;
        let currentStage: LocalPreviewStage | undefined, currentRuntime: PageRuntime | undefined;
        let leaving = false;
        setState('loading');
        setError('');
        setFailure(null);
        setProblems([]);
        const fail = (message: string) => {
            if (!controller.signal.aborted) {
                runtime.current?.stopMedia();
                setError(message);
                setState('error');
            }
        };
        const contextError = (event: Event) => {
            setFailure(null);
            fail((event as CustomEvent<string>).detail);
        };
        element.addEventListener('preview-error', contextError);
        void (async () => {
            try {
                const {
                    page: currentPage,
                    book: currentBook,
                    scene: currentScene,
                    initialView: currentInitialView,
                    bookDraft: currentBookDraft,
                } = latest.current;
                const initialForPage =
                    loadedPageId.current === previewPageId
                        ? view.current
                        : previewPageId === currentPage.id
                          ? currentInitialView
                          : undefined;
                await retiring.current;
                controller.signal.throwIfAborted();
                await afterPreviewPaint(controller.signal);
                controller.signal.throwIfAborted();
                loadedPageId.current = previewPageId;
                const previewPage =
                    previewPageId === currentPage.id
                        ? currentPage
                        : currentBookDraft
                          ? await currentBookDraft.loadPage(previewPageId)
                          : await pagesApi.detail(previewPageId, controller.signal);
                const payload = await makePreviewPayload(
                    previewPage,
                    currentBook,
                    structuredClone(
                        previewPageId === currentPage.id ? currentScene : previewPage.scene,
                    ),
                    assetsApi.detail,
                    controller.signal,
                    { allowInvalidInteractions: true },
                );
                controller.signal.throwIfAborted();
                setProblems(payload.problems);
                currentStage = new LocalPreviewStage(
                    element,
                    initialForPage,
                    rendererCache.acquire(),
                );
                stage.current = currentStage;
                currentRuntime = await buildScene(
                    payload.page,
                    payload.assets,
                    controller.signal,
                    {
                        notice: (message) => {
                            if (!controller.signal.aborted && !leaving)
                                toast.warning(message, { id: 'local-preview-media' });
                        },
                        log: () => {},
                        state: progress.current,
                        tap: () => {
                            automaticHops.current = 0;
                        },
                        navigate: (navigation) =>
                            queueMicrotask(() => {
                                if (controller.signal.aborted || leaving) return;
                                if (++automaticHops.current > 8) {
                                    toast.error(
                                        'Luồng đang chuyển trang liên tục. Kiểm tra sự kiện vào trang.',
                                    );
                                    return;
                                }
                                if (navigation.target === 'end') {
                                    currentRuntime?.runner.cancelAll();
                                    currentRuntime?.stopMedia();
                                    autoStart.current = false;
                                    setState('ready');
                                    toast.success(
                                        navigation.message || 'Đã hoàn thành trải nghiệm.',
                                    );
                                    return;
                                }
                                const currentPages = latest.current.pages;
                                const index = currentPages.findIndex(
                                    (item) => item.id === previewPageId,
                                );
                                const next =
                                    navigation.target === 'next'
                                        ? currentPages[index + 1]
                                        : navigation.target === 'previous'
                                          ? currentPages[index - 1]
                                          : currentPages.find(
                                                (item) => item.id === navigation.pageId,
                                            );
                                if (!next || next.id === previewPageId) {
                                    toast.info('Không có trang tiếp theo ở hướng này.');
                                    return;
                                }
                                autoStart.current = true;
                                view.current = undefined;
                                setPreviewPageId(next.id);
                            }),
                        link: (url) => {
                            if (!controller.signal.aborted && !leaving && /^https?:\/\//i.test(url))
                                window.open(url, '_blank', 'noopener,noreferrer');
                        },
                    },
                    { mediaPool },
                );
                if (controller.signal.aborted) {
                    currentRuntime.dispose();
                    return;
                }
                runtime.current = currentRuntime;
                currentStage.setRuntime(currentRuntime, payload.page);
                currentRuntime.mute(muted.current);
                if (autoStart.current) {
                    setState('starting');
                } else setState('ready');
            } catch (cause) {
                if (!controller.signal.aborted) {
                    const problem = previewFailure(cause);
                    setFailure(problem);
                    fail(problem.message);
                }
            }
        })();
        return () => {
            leaving = true;
            view.current = currentStage?.getView() || view.current;
            if (currentRuntime) {
                const previous = currentRuntime;
                const leavingTask = previous.leave().finally(() => {
                    previous.dispose();
                    controller.abort();
                });
                retiring.current = Promise.all([retiring.current, leavingTask])
                    .then(() => undefined)
                    .catch(() => undefined);
            } else controller.abort();
            currentStage?.dispose();
            if (currentStage) rendererCache.release(currentStage.renderer);
            if (runtime.current === currentRuntime) runtime.current = null;
            if (stage.current === currentStage) stage.current = null;
            element.removeEventListener('preview-error', contextError);
            toast.dismiss('local-preview-media');
        };
    }, [previewSignature, revision, previewPageId, rendererCache, mediaPool]);
    useEffect(() => {
        if (state !== 'starting' || curtainVisible || !stage.current) return;
        stage.current.start();
        setState('playing');
    }, [state, curtainVisible]);
    const start = () => {
        if (state !== 'ready') return;
        autoStart.current = true;
        mediaPool.primeAudio(['narration', 'bgm', 'preview-audio-1', 'preview-audio-2']);
        mediaPool.primeVideo(['preview-video-1']);
        runtime.current?.retryMedia();
        stage.current?.start();
        setState('playing');
    };
    return (
        <section
            aria-label="Xem trước trực tiếp"
            className="relative flex h-full min-h-0 flex-col bg-[var(--editor-ground)]"
        >
            {problems.length > 0 && state !== 'loading' && state !== 'error' && (
                <Alert tone="warning" className="shrink-0 rounded-none border-x-0 border-t-0">
                    <p className="m-0 font-medium">
                        Tạm bỏ qua {new Set(problems.map((problem) => problem.ruleId)).size} luồng
                        cần sửa. Các nội dung khác vẫn xem được.
                    </p>
                    <ul className="m-0 mt-2 flex max-h-24 list-none flex-col gap-2 overflow-y-auto p-0">
                        {[
                            ...new Map(
                                problems.map((problem) => [problem.ruleId, problem]),
                            ).values(),
                        ].map((problem) => (
                            <li
                                key={problem.ruleId}
                                className="flex items-center justify-between gap-4"
                            >
                                <span>
                                    “{problem.ruleName}”: {problem.message}
                                </span>
                                {onRepair && (
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        aria-label={`Sửa luồng ${problem.ruleName}`}
                                        onClick={() =>
                                            onRepair(
                                                {
                                                    kind: 'interaction',
                                                    ruleId: problem.ruleId,
                                                    actionIndex: problem.actionIndex,
                                                },
                                                previewPageId,
                                            )
                                        }
                                    >
                                        Sửa tương tác
                                    </Button>
                                )}
                            </li>
                        ))}
                    </ul>
                </Alert>
            )}
            <div className="relative min-h-0 flex-1" data-testid="local-preview-stage">
                <LoadingBoundary
                    compact
                    message="Đang chuẩn bị bản xem trước…"
                    onLoadingChange={setCurtainVisible}
                >
                    <div
                        ref={host}
                        inert={state !== 'playing'}
                        className={cn(
                            'absolute inset-0 transition-opacity duration-150 [--model-controls-bottom:6.5rem] motion-reduce:transition-none',
                            state === 'loading' ? 'opacity-0' : 'opacity-100',
                        )}
                    />
                    <div
                        inert={state !== 'playing'}
                        className="pointer-events-none absolute inset-x-4 bottom-4 flex justify-center"
                    >
                        <PreviewPageStrip
                            pages={pages}
                            currentPageId={previewPageId}
                            loading={state === 'loading' || state === 'starting'}
                            onSelect={(id) => {
                                if (id === previewPageId) return;
                                setState('loading');
                                setPreviewPageId(id);
                            }}
                        />
                    </div>
                    <fieldset
                        aria-label="Công cụ xem trước"
                        inert={state !== 'playing'}
                        className="absolute top-4 right-4 flex items-center gap-1 rounded-2xl border border-border bg-surface p-1.5"
                    >
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label={isMuted ? 'Bật tiếng xem trước' : 'Tắt tiếng xem trước'}
                            title={isMuted ? 'Bật tiếng' : 'Tắt tiếng'}
                            disabled={state === 'loading' || state === 'error'}
                            onClick={() => {
                                muted.current = !muted.current;
                                setIsMuted(muted.current);
                                runtime.current?.mute(muted.current);
                                if (!muted.current) runtime.current?.retryMedia();
                            }}
                        >
                            {isMuted ? <VolumeX /> : <Volume2 />}
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Khôi phục góc nhìn xem trước"
                            title="Góc nhìn ban đầu"
                            onClick={() => stage.current?.resetView()}
                            disabled={state === 'loading'}
                        >
                            <Focus />
                        </Button>
                        <Button
                            variant="ghost"
                            size="sm"
                            disabled={state === 'loading'}
                            onClick={() => {
                                autoStart.current = state === 'playing';
                                setRevision((v) => v + 1);
                            }}
                        >
                            <RotateCcw />
                            Chạy lại
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setPhone(true)}>
                            <Smartphone />
                            Thử AR
                        </Button>
                    </fieldset>
                    {state !== 'playing' && state !== 'starting' && (
                        <div className="absolute inset-0 flex items-center justify-center bg-surface p-6">
                            <div className="flex max-w-96 flex-col items-center gap-8 text-center">
                                {state === 'loading' ? (
                                    <LoadingScreen compact message="Đang chuẩn bị bản xem trước…" />
                                ) : state === 'error' ? (
                                    <>
                                        <p role="alert" className="m-0 text-sm leading-6">
                                            {error}
                                        </p>
                                        {failure?.repair && onRepair && (
                                            <Button
                                                onClick={() =>
                                                    onRepair(
                                                        failure.repair as PreviewRepair,
                                                        previewPageId,
                                                    )
                                                }
                                            >
                                                {failure.repair.kind === 'memory'
                                                    ? 'Sửa thông tin ghi nhớ'
                                                    : failure.repair.kind === 'interaction'
                                                      ? 'Sửa tương tác'
                                                      : 'Về Thiết kế'}
                                            </Button>
                                        )}
                                        {failure?.retryable !== false && (
                                            <Button onClick={() => setRevision((v) => v + 1)}>
                                                <RotateCcw />
                                                Thử lại
                                            </Button>
                                        )}
                                    </>
                                ) : (
                                    <div
                                        data-preview-ready
                                        className="flex w-full max-w-sm flex-col items-center"
                                    >
                                        <Boki state="idle" size={80} className="mb-5" />
                                        <h2 className="m-0 text-balance font-semibold text-xl leading-7">
                                            Sẵn sàng xem trước
                                        </h2>
                                        <p className="mt-2 mb-0 max-w-full break-words text-muted-foreground text-sm leading-[22px]">
                                            Trang {previewIndex + 1}
                                            {' · '}
                                            {pages[previewIndex]?.title ||
                                                page.title ||
                                                'Trang sách'}
                                        </p>
                                        <Button
                                            className="mt-6 min-h-11 min-w-48 gap-2"
                                            onClick={start}
                                        >
                                            <Play aria-hidden="true" />
                                            Bắt đầu xem
                                        </Button>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </LoadingBoundary>
            </div>
            <div className="flex h-10 shrink-0 items-center justify-between gap-4 border-border border-t bg-surface px-5 text-muted-foreground text-xs">
                <span className="hidden sm:block">
                    Nhấp: tương tác · Kéo trái: xoay · Phải / Space + kéo: dịch · Giữa + kéo / Cuộn:
                    zoom
                </span>
                <span className="sm:hidden">Chạm để tương tác · Kéo để xoay</span>
                <span className="hidden lg:block">Về editor để tiếp tục chỉnh sửa</span>
            </div>
            {phone && (
                <PhonePreviewDialog
                    bookId={book.id}
                    pageId={previewPageId}
                    unsaved={unsaved}
                    onSave={onSave}
                    onClose={() => setPhone(false)}
                />
            )}
        </section>
    );
}
