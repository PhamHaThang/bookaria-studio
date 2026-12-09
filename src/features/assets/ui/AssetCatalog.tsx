import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Link,
    type NavigateOptions,
    useLocation,
    useMatch,
    useSearchParams,
} from 'react-router-dom';
import { toast } from 'sonner';
import {
    assetKeys,
    assetProcessingError,
    assetsApi,
    readAssetSearch,
    updateAssetSearch,
} from '@/features/assets';
import { LibraryAssetPreview } from '@/features/assets/ui/LibraryAssetPreview';
import { useAuth } from '@/features/auth';
import { notificationKeys } from '@/features/notifications';
import { profileKey } from '@/features/profile';
import { AssetDeleteDialog } from '@/features/scene/ui/AssetDeleteDialog';
import { errorMessage } from '@/shared/api/errors';
import type { ListAssetsQuery, ModelGeneration } from '@/shared/contracts/api/assets.schema';
import { IdSchema } from '@/shared/contracts/common.schema';
import type { Asset, AssetCategory } from '@/shared/contracts/dto.schema';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/Button';
import { Feedback } from '@/shared/ui/Feedback';
import { FilterBar } from '@/shared/ui/FilterBar';
import { FormSelect } from '@/shared/ui/FormSelect';
import { SearchFilter } from '@/shared/ui/LiveFilters';
import { LoadMoreButton } from '@/shared/ui/LoadMoreButton';
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from '@/shared/ui/primitives/empty';
import { Field, FieldGroup, FieldLabel } from '@/shared/ui/primitives/field';
import { RetryNotice } from '@/shared/ui/RetryNotice';
import { SearchActivity } from '@/shared/ui/SearchActivity';
import { AssetCardGrid, AssetCardGridSkeleton } from './AssetCardGrid';
import { PersonalAssetDialog } from './PersonalAssetDialog';

const assetTypes = [
    { value: 'IMAGE', label: 'Hình ảnh' },
    { value: 'AUDIO', label: 'Âm thanh' },
    { value: 'VIDEO', label: 'Video' },
    { value: 'MODEL', label: 'Mô hình 3D' },
];

function AssetFilters({
    query,
    categories,
    change,
    filtered,
    loading,
    clearFilters,
    searchInput,
}: {
    query: ListAssetsQuery;
    categories?: AssetCategory[];
    change: (changes: Record<string, string | undefined>, options?: NavigateOptions) => void;
    filtered: boolean;
    loading: boolean;
    clearFilters: () => void;
    searchInput: React.RefObject<HTMLInputElement | null>;
}) {
    const library = query.scope === 'library';
    const categoryId = query.categoryId || '';
    function apply(changes: Record<string, string | undefined>) {
        change(changes);
    }
    return (
        <form
            aria-label="Bộ lọc tài nguyên"
            className={cn(
                'asset-filters flex flex-wrap items-center gap-3 [&_[data-slot=field-label]]:m-0 [&_[data-slot=input]]:m-0 [&_[data-slot=select-trigger]]:m-0',
                library ? 'mb-6' : 'mb-5',
            )}
            onSubmit={(event) => event.preventDefault()}
        >
            <FieldGroup className="contents">
                <Field
                    className={
                        library
                            ? 'min-w-0 basis-full lg:w-auto lg:flex-1 lg:basis-0'
                            : 'min-w-48 flex-1'
                    }
                >
                    <FieldLabel htmlFor="asset-search" className="sr-only">
                        Tìm tài nguyên
                    </FieldLabel>
                    <SearchFilter
                        ref={searchInput}
                        id="asset-search"
                        name="q"
                        value={query.q || ''}
                        loading={loading}
                        maxLength={100}
                        placeholder="Tìm theo tên tài nguyên"
                    />
                </Field>
                {library && (
                    <Field className="min-w-0 flex-1 basis-32 lg:w-40 lg:flex-none">
                        <FieldLabel htmlFor="asset-type" className="sr-only">
                            Loại tài nguyên
                        </FieldLabel>
                        <FormSelect
                            id="asset-type"
                            value={query.type ?? ''}
                            onValueChange={(type) => apply({ type })}
                            options={[{ value: '', label: 'Tất cả loại' }, ...assetTypes]}
                        />
                    </Field>
                )}
                {library && (
                    <Field className="min-w-0 flex-1 basis-36 lg:w-48 lg:flex-none">
                        <FieldLabel htmlFor="asset-category" className="sr-only">
                            Danh mục
                        </FieldLabel>
                        <FormSelect
                            id="asset-category"
                            name="categoryId"
                            value={categoryId}
                            onValueChange={(value) => apply({ categoryId: value })}
                            options={[
                                { value: '', label: 'Tất cả danh mục' },
                                ...(categoryId &&
                                !categories?.some((category) => category.id === categoryId)
                                    ? [{ value: categoryId, label: 'Danh mục đang chọn' }]
                                    : []),
                                ...(categories?.map((category) => ({
                                    value: category.id,
                                    label: category.name,
                                })) ?? []),
                            ]}
                        />
                    </Field>
                )}
                {query.type === 'MODEL' && (
                    <Button
                        id="asset-has-animation"
                        type="button"
                        variant={query.hasAnimation === true ? 'default' : 'outline'}
                        aria-pressed={query.hasAnimation === true}
                        onClick={() =>
                            apply({
                                hasAnimation: query.hasAnimation === true ? undefined : 'true',
                            })
                        }
                        className={cn(
                            'h-[var(--control-height)] min-h-[var(--control-height)] shrink-0 whitespace-nowrap px-4',
                            query.hasAnimation !== true &&
                                'border-input bg-surface hover:not-disabled:border-[var(--border-input-hover)]',
                        )}
                    >
                        Có hoạt ảnh
                    </Button>
                )}
                {filtered && (
                    <Button
                        variant="ghost"
                        size="icon"
                        className="size-[var(--control-height)]"
                        aria-label="Xóa bộ lọc"
                        title="Xóa bộ lọc"
                        onClick={clearFilters}
                    >
                        <RotateCcw aria-hidden="true" />
                    </Button>
                )}
            </FieldGroup>
        </form>
    );
}

export function AssetCatalog({ scope }: { scope: 'mine' | 'library' }) {
    const { user } = useAuth();
    const userId = user?.id ?? '';
    const cache = useQueryClient();
    const { state } = useLocation();
    const [params, setParams] = useSearchParams();
    const scoped = new URLSearchParams(params);
    scoped.set('scope', scope);
    const query = readAssetSearch(scoped);
    const library = scope === 'library';
    const modelJobs = useQuery({
        queryKey: assetKeys.generationJobs(userId),
        queryFn: ({ signal }) => assetsApi.modelGenerations(signal),
        enabled: Boolean(user && !library),
        retry: false,
        refetchInterval: ({ state }) =>
            state.data?.some((job) => job.status === 'QUEUED' || job.status === 'RUNNING')
                ? 3000
                : false,
    });
    const completed = (modelJobs.data ?? [])
        .filter((job) => job.status === 'SUCCEEDED')
        .map((job) => job.id)
        .join(',');
    useEffect(() => {
        if (completed) void cache.invalidateQueries({ queryKey: assetKeys.lists(userId) });
    }, [completed, cache, userId]);
    const activeModelJobs = useRef<Set<string>>(new Set());
    useEffect(() => {
        const jobs = library ? [] : (modelJobs.data ?? []);
        const previous = activeModelJobs.current;
        activeModelJobs.current = new Set(
            jobs
                .filter((job) => job.status === 'QUEUED' || job.status === 'RUNNING')
                .map((job) => job.id),
        );
        if (
            userId &&
            jobs.some(
                (job) =>
                    previous.has(job.id) && (job.status === 'SUCCEEDED' || job.status === 'FAILED'),
            )
        ) {
            void cache.invalidateQueries({ queryKey: notificationKeys.all(userId) });
        }
    }, [cache, library, modelJobs.data, userId]);
    const generating =
        !library && (!query.type || query.type === 'MODEL') && query.hasAnimation !== true
            ? (modelJobs.data ?? []).filter(
                  (job) =>
                      job.status !== 'SUCCEEDED' &&
                      (!query.q || job.name.toLowerCase().includes(query.q.toLowerCase())),
              )
            : [];
    const searchInput = useRef<HTMLInputElement>(null);
    const [selected, setPreview] = useState<Asset | null>(null);
    const [deleting, setDeleting] = useState<Asset | null>(null);
    const deleteModelJob = useMutation({
        mutationFn: (job: ModelGeneration) => assetsApi.deleteModelGeneration(job.id),
        onSuccess: (_data, job) => {
            cache.setQueryData<ModelGeneration[]>(assetKeys.generationJobs(userId), (current) =>
                current?.filter((item) => item.id !== job.id),
            );
            void cache.invalidateQueries({ queryKey: assetKeys.generationJobs(userId) });
            if (linkedModelJob === job.id) {
                setParams(
                    (current) => {
                        const next = new URLSearchParams(current);
                        next.delete('job');
                        return next;
                    },
                    { replace: true },
                );
            }
            toast.success('Đã xóa tác vụ tạo 3D lỗi');
        },
        onError: (cause) => {
            toast.error(errorMessage(cause));
        },
    });
    const personalAssets = useMatch('/assets');
    const linkedModelJob = IdSchema.safeParse(params.get('job')).data;
    const assetId = IdSchema.safeParse(params.get('asset')).data;
    const linked = useQuery({
        queryKey: assetKeys.detail(user?.id ?? '', assetId ?? ''),
        queryFn: ({ signal }) => assetsApi.detail(assetId ?? '', signal),
        enabled: Boolean(user && !library && personalAssets && assetId),
        retry: false,
    });
    const preview = selected ?? (!library && personalAssets && assetId ? linked.data : undefined);
    function closePreview() {
        setPreview(null);
        if (personalAssets && assetId) {
            setParams(
                (current) => {
                    const next = new URLSearchParams(current);
                    next.delete('asset');
                    return next;
                },
                { replace: true },
            );
        }
    }
    const { page: _ignoredPage, ...filterQuery } = query;
    const listing = useInfiniteQuery({
        queryKey: assetKeys.list(user?.id || '', filterQuery),
        initialPageParam: 1,
        queryFn: ({ pageParam, signal }) =>
            assetsApi.list({ ...filterQuery, page: pageParam }, signal),
        getNextPageParam: (lastPage) =>
            lastPage.meta.page < lastPage.meta.totalPages ? lastPage.meta.page + 1 : undefined,
        enabled: Boolean(user),
        placeholderData: library
            ? (previous, previousQuery) =>
                  previousQuery?.queryKey[1] === user?.id &&
                  (previousQuery?.queryKey[3] as Omit<ListAssetsQuery, 'page'> | undefined)
                      ?.type === filterQuery.type &&
                  previous?.pages.some((page) => page.data.length > 0)
                      ? previous
                      : undefined
            : undefined,
        refetchInterval: (state) =>
            !state.state.error &&
            state.state.data?.pages.some((page) =>
                page.data.some((asset) => asset.status === 'PROCESSING'),
            )
                ? 3000
                : false,
    });
    const assets = useMemo(() => {
        if (!listing.data) return [];
        const seen = new Set<string>();
        return listing.data.pages.flatMap((page) =>
            page.data.filter((asset) => {
                if (seen.has(asset.id)) return false;
                seen.add(asset.id);
                return true;
            }),
        );
    }, [listing.data]);
    const processingAssets = useRef<Set<string>>(new Set());
    useEffect(() => {
        const trackedAssets = library ? [] : assets;
        const previous = processingAssets.current;
        processingAssets.current = new Set(
            trackedAssets.filter((asset) => asset.status === 'PROCESSING').map((asset) => asset.id),
        );
        for (const asset of trackedAssets) {
            if (!previous.has(asset.id)) continue;
            if (asset.status === 'FAILED') {
                if (userId)
                    void cache.invalidateQueries({ queryKey: notificationKeys.all(userId) });
                toast.error(`Chưa xử lý được “${asset.name}”`, {
                    id: `asset-processing-${asset.id}`,
                    description: assetProcessingError(asset.error),
                    action: { label: 'Xem chi tiết', onClick: () => setPreview(asset) },
                    duration: 8000,
                });
            } else if (asset.status === 'READY') {
                if (userId) void cache.invalidateQueries({ queryKey: profileKey(userId) });
                toast.success(`Đã xử lý xong “${asset.name}”`, {
                    id: `asset-processing-${asset.id}`,
                    description:
                        asset.type === 'MODEL'
                            ? 'Mô hình 3D đã sẵn sàng xem trước và đưa vào sách.'
                            : 'Tài nguyên đã sẵn sàng sử dụng.',
                });
            }
        }
    }, [assets, cache, library, userId]);

    const categories = useQuery({
        queryKey: assetKeys.categories(user?.id || ''),
        queryFn: ({ signal }) => assetsApi.categories(signal),
        enabled: Boolean(user) && query.scope === 'library',
    });
    const meta = listing.data?.pages.at(-1)?.meta;
    const updating = listing.isFetching && !listing.isFetchingNextPage;
    const change = useCallback(
        (changes: Record<string, string | undefined>, options?: NavigateOptions) => {
            setParams((current) => updateAssetSearch(current, changes), options);
        },
        [setParams],
    );
    const filtered = Boolean(query.q || query.categoryId || query.hasAnimation !== undefined);
    function clearFilters() {
        change(
            { q: undefined, categoryId: undefined, hasAnimation: undefined },
            { state: { resetFilters: true } },
        );
    }
    return (
        <>
            <AssetFilters
                key={query.scope}
                query={query}
                categories={categories.data}
                change={change}
                filtered={filtered}
                loading={updating}
                clearFilters={clearFilters}
                searchInput={searchInput}
            />
            {!library && (
                <FilterBar
                    value={query.type || 'all'}
                    onValueChange={(type) => change({ type: type === 'all' ? undefined : type })}
                    options={[{ value: 'all', label: 'Tất cả' }, ...assetTypes]}
                    label="Loại tài nguyên"
                    variant="pill"
                    resultCount={{
                        total: meta?.total,
                        unit: generating.length
                            ? `tài nguyên · ${generating.length} tác vụ tạo 3D`
                            : 'tài nguyên',
                    }}
                />
            )}
            {personalAssets && assetId && linked.isError && (
                <Feedback error="Chưa mở được tài nguyên từ liên kết." errorMode="toast" />
            )}
            {!library && modelJobs.isError && (
                <RetryNotice
                    message="Chưa tải được tiến độ tạo 3D."
                    label="Tải lại tiến độ"
                    busy={modelJobs.isFetching}
                    onRetry={() => void modelJobs.refetch()}
                />
            )}
            {query.scope === 'library' && categories.isError && (
                <RetryNotice
                    message="Chưa tải được danh mục. Bạn vẫn có thể tìm tài nguyên."
                    label="Tải lại danh mục"
                    busy={categories.isFetching}
                    onRetry={() => void categories.refetch()}
                />
            )}
            {(listing.isPending || listing.isError) && generating.length > 0 && (
                <AssetCardGrid
                    assets={[]}
                    busy={modelJobs.isFetching}
                    onPreview={setPreview}
                    onDeleteModelJob={(job) => deleteModelJob.mutate(job)}
                    deletingModelJobId={
                        deleteModelJob.isPending ? (deleteModelJob.variables?.id ?? null) : null
                    }
                    scope={scope}
                    generating={generating}
                    focusModelJob={linkedModelJob ?? state?.focusModelJob}
                />
            )}
            <SearchActivity query={query.q} fetching={updating} />
            {listing.isPending ? (
                <AssetCardGridSkeleton scope={scope} />
            ) : listing.isError ? (
                <RetryNotice
                    message={errorMessage(listing.error)}
                    busy={updating}
                    onRetry={() => void listing.refetch()}
                />
            ) : (
                <section aria-label={library ? 'Kết quả tài nguyên' : undefined}>
                    {library && (
                        <p className="sr-only" role="status">
                            {updating
                                ? 'Đang cập nhật…'
                                : `${meta?.total ?? 0} tài nguyên${query.q ? ` khớp “${query.q}”` : ''}`}
                        </p>
                    )}
                    {library && assets.length === 0 ? (
                        <Empty className="min-h-48 gap-5 px-4 py-9 sm:min-h-70 sm:py-12">
                            <EmptyHeader className="gap-2">
                                <EmptyMedia>
                                    <FolderOpen
                                        aria-hidden="true"
                                        className="size-10 text-muted-foreground"
                                    />
                                </EmptyMedia>
                                <EmptyTitle>
                                    <h2>
                                        {filtered
                                            ? 'Không tìm thấy tài nguyên phù hợp'
                                            : 'Chưa có tài nguyên ở đây'}
                                    </h2>
                                </EmptyTitle>
                                <EmptyDescription className="wrap-anywhere">
                                    {query.q ? (
                                        <>
                                            Không có kết quả cho <strong>“{query.q}”</strong>
                                            {query.categoryId || query.hasAnimation !== undefined
                                                ? ' với bộ lọc hiện tại.'
                                                : '.'}
                                        </>
                                    ) : filtered ? (
                                        'Thử bỏ bộ lọc để xem thêm tài nguyên.'
                                    ) : query.type ? (
                                        'Bạn có thể chọn loại tài nguyên khác hoặc xem tất cả.'
                                    ) : (
                                        'Tài nguyên dùng chung sẽ xuất hiện tại đây.'
                                    )}
                                </EmptyDescription>
                            </EmptyHeader>
                            {(filtered || query.type) && (
                                <EmptyContent className="flex-row flex-wrap justify-center">
                                    {query.q && (
                                        <Button
                                            variant="secondary"
                                            onClick={() => {
                                                searchInput.current?.focus();
                                                searchInput.current?.select();
                                            }}
                                        >
                                            Đổi từ khóa
                                        </Button>
                                    )}
                                    {(query.categoryId || query.hasAnimation !== undefined) && (
                                        <Button
                                            variant={query.q ? 'ghost' : 'secondary'}
                                            onClick={() => {
                                                change({
                                                    categoryId: undefined,
                                                    hasAnimation: undefined,
                                                });
                                                searchInput.current?.focus({
                                                    preventScroll: true,
                                                });
                                            }}
                                        >
                                            Bỏ bộ lọc
                                        </Button>
                                    )}
                                    {!filtered && query.type && (
                                        <Button
                                            variant="secondary"
                                            onClick={() => {
                                                change({ type: undefined });
                                                searchInput.current?.focus({
                                                    preventScroll: true,
                                                });
                                            }}
                                        >
                                            Xem tất cả tài nguyên
                                        </Button>
                                    )}
                                </EmptyContent>
                            )}
                        </Empty>
                    ) : library ? (
                        <div
                            className={cn(
                                !listing.isPlaceholderData &&
                                    'motion-safe:fade-in-60 motion-safe:animate-in motion-safe:duration-200',
                            )}
                        >
                            <AssetCardGrid assets={assets} busy={updating} onPreview={setPreview} />
                        </div>
                    ) : assets.length === 0 && generating.length === 0 ? (
                        <Empty className="empty-state px-5 py-16 max-[760px]:px-3 max-[760px]:py-12">
                            <EmptyHeader>
                                <EmptyMedia>
                                    <FolderOpen
                                        aria-hidden="true"
                                        className="size-10 text-muted-foreground"
                                    />
                                </EmptyMedia>
                                <EmptyTitle>
                                    <h2>
                                        {filtered
                                            ? 'Không tìm thấy tài nguyên phù hợp'
                                            : query.type
                                              ? 'Chưa có tài nguyên thuộc loại này'
                                              : 'Chưa có tài nguyên'}
                                    </h2>
                                </EmptyTitle>
                                <EmptyDescription>
                                    <p>
                                        {filtered
                                            ? 'Thử từ khóa khác hoặc xóa bộ lọc.'
                                            : query.type
                                              ? 'Đổi loại tài nguyên hoặc tải thêm tệp.'
                                              : 'Tải tệp đầu tiên để chuẩn bị cho nội dung sách của bạn.'}
                                    </p>
                                </EmptyDescription>
                            </EmptyHeader>
                            <EmptyContent>
                                {filtered ? (
                                    <Button variant="secondary" onClick={clearFilters}>
                                        Xóa bộ lọc
                                    </Button>
                                ) : query.type ? (
                                    <Button
                                        variant="secondary"
                                        onClick={() => {
                                            change({ type: undefined });
                                            searchInput.current?.focus({ preventScroll: true });
                                        }}
                                    >
                                        Xem tất cả tài nguyên
                                    </Button>
                                ) : (
                                    <Button asChild>
                                        <Link
                                            to={{
                                                pathname: '/assets/upload',
                                                search: params.toString(),
                                            }}
                                            aria-haspopup="dialog"
                                        >
                                            Tải tài nguyên đầu tiên
                                        </Link>
                                    </Button>
                                )}
                            </EmptyContent>
                        </Empty>
                    ) : (
                        <AssetCardGrid
                            scope={scope}
                            assets={assets}
                            generating={generating}
                            focusModelJob={linkedModelJob ?? state?.focusModelJob}
                            busy={updating}
                            onPreview={setPreview}
                            onQuickDelete={setDeleting}
                            onDeleteModelJob={(job) => deleteModelJob.mutate(job)}
                            deletingModelJobId={
                                deleteModelJob.isPending
                                    ? (deleteModelJob.variables?.id ?? null)
                                    : null
                            }
                        />
                    )}
                    <LoadMoreButton
                        hasMore={Boolean(listing.hasNextPage)}
                        loading={listing.isFetchingNextPage}
                        error={listing.isFetchNextPageError}
                        loadedCount={assets.length}
                        totalCount={meta?.total}
                        label="Xem thêm tài nguyên"
                        unit="tài nguyên"
                        onLoadMore={() => void listing.fetchNextPage()}
                    />
                </section>
            )}
            {preview &&
                (scope === 'mine' ? (
                    <PersonalAssetDialog key={preview.id} asset={preview} onClose={closePreview} />
                ) : (
                    <LibraryAssetPreview asset={preview} onClose={() => setPreview(null)} />
                ))}
            {deleting && (
                <AssetDeleteDialog
                    asset={deleting}
                    returnFocus={searchInput.current}
                    onClose={() => setDeleting(null)}
                    onRemoved={() => {
                        if (preview?.id === deleting.id) closePreview();
                        setDeleting(null);
                    }}
                />
            )}
        </>
    );
}
