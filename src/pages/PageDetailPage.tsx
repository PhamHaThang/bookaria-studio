import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { LoadingScreen } from '@/shared/ui/LoadingScreen';
import { PageMessage } from '@/shared/ui/PageMessage';
import { Spinner } from '@/shared/ui/primitives/spinner';
import { assetsApi } from '../features/assets';
import { uploadFile } from '../features/assets/api/upload-file';
import { auth, useAuth } from '../features/auth';
import { bookDraftApi } from '../features/book-draft/api/book-draft-api';
import { useBookDraft } from '../features/book-draft/ui/book-draft-context';
import { bookKeys, booksApi } from '../features/books';
import { pageKeys, pagesApi } from '../features/pages';
import { compileMarker } from '../features/pages/api/compile-marker';
import { type MindCheckpoint, prepareMarkerUpload } from '../features/pages/model/marker-upload';
import { pageAfterRemoval } from '../features/pages/model/page-after-removal';
import { ArMarkerDialog } from '../features/pages/ui/ArMarkerDialog';
import type { ImageAttachmentContext } from '../features/pages/ui/PageImageForm';
import { SceneEditor } from '../features/scene';
import { EmptyBookEditor } from '../features/scene/ui/EmptyBookEditor';
import { SceneRendererProvider } from '../features/scene/ui/SceneRendererProvider';
import { errorMessage } from '../shared/api/errors';
import { IdSchema } from '../shared/contracts/common.schema';
import type { Asset, BookDetail, Page } from '../shared/contracts/dto.schema';
import { Button } from '../shared/ui/Button';
import { Feedback } from '../shared/ui/Feedback';

function PageEditor({
    page,
    book,
    switchingToPageId,
}: {
    page: Page;
    book: BookDetail;
    switchingToPageId?: string;
}) {
    const { store, state: bookDraftState } = useBookDraft();
    const { user } = useAuth(),
        cache = useQueryClient(),
        location = useLocation(),
        navigate = useNavigate();
    const [markerOpen, setMarkerOpen] = useState(false),
        [markerBusy, setMarkerBusy] = useState(false),
        [sceneBusy, setSceneBusy] = useState(false);
    const [searchParams, setSearchParams] = useSearchParams();
    useEffect(() => {
        if (searchParams.get('marker') !== '1') return;
        setMarkerOpen(true);
        const next = new URLSearchParams(searchParams);
        next.delete('marker');
        setSearchParams(next, { replace: true });
    }, [searchParams, setSearchParams]);
    const [jobId, setJobId] = useState<string | null>(() => page.scoringJobId ?? null);
    const checkpoint = useRef<MindCheckpoint | null>(null);
    useEffect(() => {
        if (page.scoringJobId) setJobId(page.scoringJobId);
    }, [page.scoringJobId]);
    useEffect(() => {
        const next = bookDraftState.jobs.find((job) => job.pageId === page.id);
        if (next) setJobId(next.jobId);
    }, [bookDraftState.jobs, page.id]);
    const job = useQuery({
        queryKey: ['page-score-job', user?.id || '', jobId],
        queryFn: ({ signal }) => pagesApi.job(jobId || '', signal),
        enabled: Boolean(jobId),
        retry: false,
        refetchInterval: (query) =>
            query.state.error ||
            ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(query.state.data?.status || '')
                ? false
                : 1500,
    });
    const scoring =
        Boolean(jobId) && !['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(job.data?.status || '');
    const [createdNotice] = useState(location.state?.created ? 'Đã thêm trang sách.' : null);
    const [createdWarning] = useState<string | null>(() =>
        location.state?.created &&
        page.markerMode === 'NONE' &&
        Array.isArray(location.state?.warnings) &&
        location.state.warnings.includes('NO_MARKER_AVAILABLE')
            ? 'Chưa có marker Bookaria khả dụng; bạn có thể dùng ảnh trang để nhận diện.'
            : null,
    );
    useEffect(() => {
        if (!location.state?.created) return;
        const state = { ...location.state };
        delete state.created;
        delete state.warnings;
        navigate(
            { pathname: location.pathname, search: location.search, hash: location.hash },
            { replace: true, state },
        );
    }, [location, navigate]);
    const refreshedJob = useRef<string | null>(null);
    useEffect(() => {
        if (
            !jobId ||
            !job.data ||
            !['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(job.data.status) ||
            refreshedJob.current === jobId
        )
            return;
        refreshedJob.current = jobId;
        void store.readLatest(false);
        void cache.invalidateQueries({ queryKey: pageKeys.all });
        void cache.invalidateQueries({ queryKey: bookKeys.all });
        if (job.data.status === 'SUCCEEDED') {
            toast.success('Đã hoàn tất đánh giá ảnh trang.');
        } else if (job.data.status === 'FAILED' && !markerOpen) {
            toast.error(job.data.error?.message || 'Đánh giá ảnh chưa thành công.');
        }
    }, [jobId, job.data, markerOpen, cache, store]);
    async function refresh() {
        if (auth.store.getState().user?.id !== user?.id) return;
        await store.readLatest(false);
        await Promise.all([
            cache.invalidateQueries({ queryKey: pageKeys.all }),
            cache.invalidateQueries({ queryKey: bookKeys.all }),
        ]);
    }
    async function mind(source: string, context: ImageAttachmentContext) {
        return prepareMarkerUpload({
            source,
            signal: context.signal,
            checkpoint: checkpoint.current,
            onCheckpoint: (value) => {
                checkpoint.current = value;
            },
            compile: compileMarker,
            api: assetsApi,
            transfer: uploadFile,
            onStage: context.onStage,
            onProgress: context.onProgress,
        });
    }
    async function replaceBackground(source: Asset, context: ImageAttachmentContext) {
        context.onStage('saving');
        const layout = await bookDraftApi.imageLayout(book.id, source.id, book.pageAspect);
        const asset = {
            ...source,
            url: layout.url,
            meta: { ...source.meta, width: layout.width, height: layout.height },
        };
        const markerMindPublicId =
            page.markerMode === 'CUSTOM_MARKER' ? await mind(asset.url, context) : undefined;
        context.signal.throwIfAborted();
        context.onStage('saving');
        store.registerAsset(source, true);
        store.patchPage(
            page.id,
            {
                image: {
                    assetId: asset.id,
                    url: layout.url,
                    width: layout.width,
                    height: layout.height,
                },
                thumbnailUrl: layout.url,
            },
            markerMindPublicId,
        );
        checkpoint.current = null;
    }

    const [showSwitchIndicator, setShowSwitchIndicator] = useState(false);
    useEffect(() => {
        if (!switchingToPageId) {
            setShowSwitchIndicator(false);
            return;
        }
        const timer = window.setTimeout(() => setShowSwitchIndicator(true), 120);
        return () => window.clearTimeout(timer);
    }, [switchingToPageId]);
    const switchingPageNumber = switchingToPageId
        ? book.pages.findIndex((item) => item.id === switchingToPageId) + 1
        : 0;
    return (
        <div className="page-editor-screen relative" data-mode="content">
            <Feedback success={createdNotice} warning={createdWarning} warningMode="toast" />
            <SceneEditor
                page={page}
                book={book}
                disabled={markerBusy || scoring || Boolean(switchingToPageId)}
                scoring={scoring}
                loadingPageId={switchingToPageId}
                onBusyChange={setSceneBusy}
                onRecognition={() => setMarkerOpen(true)}
                onReplacePageImage={replaceBackground}
            />
            {scoring && !markerOpen && (
                <button
                    type="button"
                    onClick={() => setMarkerOpen(true)}
                    className="fixed bottom-14 left-1/2 z-20 flex -translate-x-1/2 cursor-pointer items-center gap-2.5 rounded-full border border-border bg-surface/95 px-4 py-2 text-foreground text-xs shadow-sm backdrop-blur-sm transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <Spinner
                        className="size-3.5 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                    />
                    <span className="font-medium tabular-nums">
                        {job.data?.status === 'QUEUED'
                            ? 'Đang chờ đánh giá ảnh…'
                            : `Đang đánh giá ảnh… ${job.data?.progress ?? 0}%`}
                    </span>
                    <span className="text-muted-foreground">Xem chi tiết</span>
                </button>
            )}
            {switchingToPageId && (
                <div
                    role="status"
                    aria-live="polite"
                    className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-background/15 transition-opacity duration-150 motion-reduce:transition-none"
                    style={{ opacity: showSwitchIndicator ? 1 : 0 }}
                >
                    <div className="flex items-center gap-2.5 rounded-full border border-border bg-surface/95 px-4 py-2 text-foreground text-sm shadow-sm backdrop-blur-sm">
                        <Spinner className="size-4 text-muted-foreground" aria-hidden="true" />
                        <span>
                            {switchingPageNumber > 0
                                ? `Đang mở trang ${switchingPageNumber}…`
                                : 'Đang mở trang…'}
                        </span>
                    </div>
                </div>
            )}
            {markerOpen && (
                <ArMarkerDialog
                    page={page}
                    book={book}
                    disabled={sceneBusy}
                    scoring={scoring}
                    job={job.data}
                    jobError={job.error ? errorMessage(job.error) : null}
                    onCheckJob={() => void job.refetch()}
                    onPrepare={async () => {
                        if (!(await store.save()))
                            throw new Error(
                                store.getSnapshot().error ||
                                    'Chưa lưu được bản nháp. Hãy thử lại trước khi áp dụng marker.',
                            );
                        const current = store.getPage(page.id);
                        if (!current) throw new Error('Trang không còn trong bản nháp.');
                        return current;
                    }}
                    onRefresh={refresh}
                    onJob={setJobId}
                    onBusyChange={setMarkerBusy}
                    onClose={() => setMarkerOpen(false)}
                />
            )}
        </div>
    );
}

function PageDetailContent({ bookId, pageId }: { bookId: string; pageId: string }) {
    const { user } = useAuth(),
        { store, state } = useBookDraft(),
        navigate = useNavigate();
    const page = store.getPage(pageId);
    const lastPageRef = useRef<Page | null>(null);
    if (page) lastPageRef.current = page;
    const summaries = state.working?.pages || [];
    const previousPages = useRef(summaries);
    const exists = summaries.some((item) => item.id === pageId);
    const book = useQuery({
        queryKey: bookKeys.detail(user?.id || '', bookId),
        queryFn: ({ signal }) => booksApi.detail(bookId, signal),
        refetchOnWindowFocus: false,
    });
    const detail = useQuery({
        queryKey: ['book-draft-page', user?.id, bookId, pageId, state.base?.revision],
        queryFn: () => store.loadPage(pageId),
        enabled: exists && !page,
        retry: false,
        refetchOnWindowFocus: false,
    });
    useEffect(() => {
        if (!page || summaries.length <= 1) return;
        const index = summaries.findIndex((item) => item.id === pageId);
        if (index < 0) return;
        const neighborIds = [index + 1, index - 1, index + 2]
            .map((neighborIndex) => summaries[neighborIndex]?.id)
            .filter((id): id is string => Boolean(id && id !== pageId && !store.getPage(id)));
        if (!neighborIds.length) return;
        const timer = window.setTimeout(() => {
            for (const neighborId of neighborIds) {
                void store.prefetchPage(neighborId);
            }
        }, 250);
        return () => window.clearTimeout(timer);
    }, [page, pageId, summaries, store]);
    useEffect(() => {
        store.activate(pageId);
        if (!exists) {
            const nextId = pageAfterRemoval(previousPages.current, summaries, pageId);
            navigate(nextId ? `/books/${bookId}/pages/${nextId}` : `/books/${bookId}/edit`, {
                replace: true,
            });
        }
        previousPages.current = summaries;
    }, [store, pageId, exists, summaries, bookId, navigate]);
    const currentBook = useMemo(
        () =>
            book.data
                ? {
                      ...book.data,
                      pages: summaries,
                      pageCount: summaries.length,
                      ...state.base?.geometry,
                  }
                : null,
        [book.data, summaries, state.base?.geometry],
    );
    const problem = (!book.data && book.error) || (!page && detail.error);
    if (problem)
        return (
            <PageMessage
                scene="offline"
                title="Chưa mở được editor"
                className="min-h-dvh px-6"
                description={<span role="alert">{errorMessage(problem)}</span>}
            >
                <Button
                    onClick={() => {
                        void detail.refetch();
                        void book.refetch();
                    }}
                >
                    Thử lại
                </Button>
                <Button variant="secondary" asChild>
                    <Link to="/books">Về Studio</Link>
                </Button>
            </PageMessage>
        );
    const fallbackPage =
        !page &&
        exists &&
        lastPageRef.current &&
        summaries.some((item) => item.id === lastPageRef.current?.id)
            ? lastPageRef.current
            : null;
    if (!currentBook || (!page && !fallbackPage && summaries.length > 0))
        return <LoadingScreen fullScreen message="Đang tải trang sách…" />;
    if (!page && fallbackPage)
        return (
            <PageEditor
                key={fallbackPage.id}
                page={fallbackPage}
                book={currentBook}
                switchingToPageId={pageId}
            />
        );
    if (!page) return <EmptyBookEditor book={currentBook} />;
    return <PageEditor key={pageId} page={page} book={currentBook} />;
}
export function PageDetailPage() {
    const { bookId = '', pageId = '' } = useParams();
    if (!IdSchema.safeParse(bookId).success || !IdSchema.safeParse(pageId).success)
        return <Link to="/books">Về Studio</Link>;
    return (
        <SceneRendererProvider key={bookId}>
            <PageDetailContent bookId={bookId} pageId={pageId} />
        </SceneRendererProvider>
    );
}
