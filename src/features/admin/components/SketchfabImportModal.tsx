import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    ArrowLeft,
    Box,
    ChevronLeft,
    ChevronRight,
    Download,
    ExternalLink,
    Eye,
    RotateCcw,
    Search,
    SearchX,
} from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { assetKeys, assetsApi } from '@/features/assets';
import { useAuth } from '@/features/auth';
import type { QueuedLibraryUpload } from '@/features/scene/ui/AssetUploadView';
import { errorMessage } from '@/shared/api/errors';
import {
    ImportSketchfabModelBodySchema,
    type SketchfabModel,
    type SketchfabSortBy,
} from '@/shared/contracts/api/admin.schema';
import { formatBytes } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Feedback } from '@/shared/ui/Feedback';
import { FormSelect } from '@/shared/ui/FormSelect';
import { DialogFooter } from '@/shared/ui/primitives/dialog';
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from '@/shared/ui/primitives/empty';
import {
    Field,
    FieldDescription,
    FieldError,
    FieldGroup,
    FieldLabel,
} from '@/shared/ui/primitives/field';
import { Input } from '@/shared/ui/primitives/input';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { Spinner } from '@/shared/ui/primitives/spinner';
import { libraryApi } from '../library-ui';
import { AdminDialog } from './AdminDialog';
import { LibraryLicenseField } from './LibraryLicenseField';

const SORT_OPTIONS: Array<{ value: SketchfabSortBy; label: string }> = [
    { value: 'relevance', label: 'Phù hợp nhất' },
    { value: 'likeCount', label: 'Yêu thích nhiều' },
    { value: 'viewCount', label: 'Xem nhiều' },
    { value: 'publishedAt', label: 'Mới nhất' },
];

const MAX_FACE_OPTIONS = [
    { value: '', label: 'Mọi số đa giác' },
    { value: '50000', label: '≤ 50k mặt' },
    { value: '20000', label: '≤ 20k mặt' },
];

const QUICK_TOPICS = ['dinosaur', 'planet', 'animal', 'tree', 'robot', 'castle'];

function formatFaces(faces: number): string {
    if (faces >= 1_000_000) return `${(faces / 1_000_000).toFixed(1)}M mặt`;
    if (faces >= 1_000) return `${Math.round(faces / 1_000)}k mặt`;
    return `${faces} mặt`;
}

function buildEmbedUrl(embedUrl: string): string {
    try {
        const url = new URL(embedUrl);
        url.searchParams.set('autostart', '1');
        url.searchParams.set('ui_infos', '0');
        url.searchParams.set('ui_watermark_link', '0');
        return url.href;
    } catch {
        return embedUrl;
    }
}

const SKELETON_ITEMS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

function SketchfabGridSkeleton() {
    return (
        <div role="status">
            <span className="sr-only">Đang tìm mô hình trên Sketchfab…</span>
            <ul
                aria-hidden="true"
                className="grid list-none grid-cols-1 gap-4 p-0.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            >
                {SKELETON_ITEMS.map((item) => (
                    <li
                        key={item}
                        className="flex flex-col overflow-hidden rounded-[var(--radius-lg)] border border-border bg-surface"
                    >
                        <Skeleton className="aspect-[16/10] w-full rounded-none" />
                        <div className="flex flex-1 flex-col gap-2.5 p-3.5">
                            <div className="space-y-1.5">
                                <Skeleton className="h-4 w-3/4" />
                                <Skeleton className="h-3 w-1/2" />
                            </div>
                            <Skeleton className="h-5 w-20 rounded-full" />
                            <div className="mt-auto flex items-center justify-between gap-2 border-border/60 border-t pt-3">
                                <Skeleton className="h-8 w-20 rounded-md" />
                                <Skeleton className="h-8 w-18 rounded-full" />
                            </div>
                        </div>
                    </li>
                ))}
            </ul>
        </div>
    );
}

export interface SketchfabImportModalProps {
    isOpen: boolean;
    mode?: 'library' | 'personal';
    initialQuery?: string;
    onClose: () => void;
    onImportQueued?: (asset: QueuedLibraryUpload) => void;
}

export function SketchfabImportModal({
    isOpen,
    mode = 'library',
    initialQuery,
    onClose,
    onImportQueued,
}: SketchfabImportModalProps) {
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const isLibrary = mode === 'library';

    // Bước 1: Tìm kiếm trên Sketchfab
    const [searchDraft, setSearchDraft] = useState('');
    const [submittedQuery, setSubmittedQuery] = useState('');
    const [sortBy, setSortBy] = useState<SketchfabSortBy>('relevance');
    const [maxFaces, setMaxFaces] = useState('50000');
    const [animatedOnly, setAnimatedOnly] = useState(false);
    const [cursor, setCursor] = useState<string | undefined>(undefined);
    const wasOpenRef = useRef(false);

    useEffect(() => {
        const justOpened = isOpen && !wasOpenRef.current;
        wasOpenRef.current = isOpen;
        if (!justOpened || initialQuery === undefined) return;
        const next = initialQuery.trim();
        setSearchDraft(next);
        setSubmittedQuery(next);
        setCursor(undefined);
        setSelectedModel(null);
        setShowEmbedPreview(false);
        setFieldErrors({});
        setApiError(null);
    }, [isOpen, initialQuery]);

    // Bước 2: Xem trước & xác nhận metadata
    const [selectedModel, setSelectedModel] = useState<SketchfabModel | null>(null);
    const [showEmbedPreview, setShowEmbedPreview] = useState(false);
    const [name, setName] = useState('');
    const [categoryId, setCategoryId] = useState('');
    const [authorName, setAuthorName] = useState('');
    const [license, setLicense] = useState('');
    const [tags, setTags] = useState('');
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [apiError, setApiError] = useState<string | null>(null);

    const categoriesQuery = useQuery({
        queryKey: assetKeys.categories(user?.id || ''),
        queryFn: ({ signal }) => assetsApi.categories(signal),
        enabled: isOpen && isLibrary,
    });

    const searchParams = {
        q: submittedQuery.trim() || undefined,
        cursor,
        sortBy,
        animated: animatedOnly ? true : undefined,
        maxFaces: maxFaces ? Number(maxFaces) : undefined,
    };

    const sketchfabQuery = useQuery({
        queryKey: ['sketchfab-search', mode, user?.id || '', searchParams] as const,
        queryFn: ({ signal }) =>
            isLibrary
                ? libraryApi.searchSketchfab(searchParams, signal)
                : assetsApi.searchSketchfab(searchParams, signal),
        enabled: isOpen,
        staleTime: 60_000,
    });

    const importMutation = useMutation({
        mutationFn: async (payload: Parameters<typeof libraryApi.importSketchfab>[0]) => {
            const result = isLibrary
                ? await libraryApi.importSketchfab(payload)
                : await assetsApi.importSketchfab(payload);
            const finalName = (payload.name || selectedModel?.name || 'Mô hình Sketchfab').trim();
            const finalAuthor = (
                payload.authorName ||
                selectedModel?.authorName ||
                'Sketchfab Creator'
            ).trim();
            const finalLicense = (payload.license || selectedModel?.license || 'CC-BY-4.0').trim();
            const finalTags = payload.tags ?? selectedModel?.tags ?? [];
            const queued: QueuedLibraryUpload = {
                id: result.asset.id,
                type: 'MODEL',
                name: finalName,
                format: 'glb',
                sizeBytes: result.asset.sizeBytes,
                status: 'PROCESSING',
                createdAt: new Date().toISOString(),
                categoryId: isLibrary ? (payload.categoryId ?? null) : null,
                authorName: finalAuthor,
                license: finalLicense,
                sourceUrl: selectedModel?.viewerUrl ?? null,
                tags: finalTags,
            };
            return queued;
        },
        onSuccess: (queued) => {
            void queryClient.invalidateQueries({ queryKey: assetKeys.all });
            if (isLibrary) {
                void queryClient.invalidateQueries({ queryKey: ['admin'] });
            }
            onImportQueued?.(queued);
            toast.success(
                isLibrary
                    ? `Đã nhập “${queued.name}” từ Sketchfab. Hệ thống đang tối ưu và đưa vào thư viện dùng chung.`
                    : `Đã nhập “${queued.name}” từ Sketchfab. Hệ thống đang tối ưu vào tài nguyên của bạn.`,
                { id: `sketchfab-import-${queued.id}` },
            );
            resetAndClose();
        },
        onError: (err: unknown) => {
            setApiError(errorMessage(err));
        },
    });

    const resetAndClose = () => {
        setSelectedModel(null);
        setShowEmbedPreview(false);
        setFieldErrors({});
        setApiError(null);
        onClose();
    };

    const handleClose = () => {
        if (importMutation.isPending) return;
        resetAndClose();
    };

    const handleSearchSubmit = (event: FormEvent) => {
        event.preventDefault();
        setCursor(undefined);
        setSubmittedQuery(searchDraft.trim());
    };

    const applyTopic = (topic: string) => {
        setSearchDraft(topic);
        setSubmittedQuery(topic);
        setCursor(undefined);
    };

    const hasCustomFilters = Boolean(
        submittedQuery || animatedOnly || maxFaces !== '' || sortBy !== 'relevance' || cursor,
    );

    const resetFilters = () => {
        setSearchDraft('');
        setSubmittedQuery('');
        setSortBy('relevance');
        setMaxFaces('');
        setAnimatedOnly(false);
        setCursor(undefined);
    };

    const handleSelectModel = (model: SketchfabModel) => {
        setSelectedModel(model);
        setShowEmbedPreview(false);
        setName(model.name.slice(0, 150));
        setCategoryId('');
        setAuthorName(model.authorName.slice(0, 150));
        setLicense(model.license.slice(0, 50));
        setTags(model.tags.join(', '));
        setFieldErrors({});
        setApiError(null);
    };

    const handleSubmitImport = (event: FormEvent) => {
        event.preventDefault();
        if (!selectedModel) return;
        setApiError(null);

        const errors: Record<string, string> = {};
        if (!name.trim()) errors.name = 'Tên tài nguyên không được để trống';
        if (!authorName.trim()) errors.authorName = 'Tác giả gốc không được để trống';
        if (!license.trim()) errors.license = 'Giấy phép không được để trống';
        setFieldErrors(errors);
        if (Object.keys(errors).length) return;

        const parsedTags = tags
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean)
            .slice(0, 20);

        const parsed = ImportSketchfabModelBodySchema.safeParse({
            uid: selectedModel.uid,
            name: name.trim(),
            ...(isLibrary ? { categoryId: categoryId || null } : {}),
            authorName: authorName.trim(),
            license: license.trim(),
            tags: parsedTags,
        });
        if (!parsed.success) {
            setApiError(errorMessage(parsed.error));
            return;
        }
        importMutation.mutate(parsed.data);
    };

    const configured = sketchfabQuery.data?.configured ?? true;
    const categories = categoriesQuery.data ?? [];

    return (
        <AdminDialog
            open={isOpen}
            busy={importMutation.isPending}
            title={
                selectedModel
                    ? 'Xác nhận nhập mô hình từ Sketchfab'
                    : 'Nhập mô hình 3D từ Sketchfab'
            }
            description={
                selectedModel
                    ? isLibrary
                        ? 'Kiểm tra tên, danh mục và thông tin ghi nguồn trước khi tải GLB về tối ưu vào thư viện dùng chung.'
                        : 'Kiểm tra tên và thông tin ghi nguồn trước khi nhập mô hình vào tài nguyên cá nhân.'
                    : isLibrary
                      ? 'Tìm các mô hình 3D công khai có sẵn gói GLB trên Sketchfab (Creative Commons) để đưa vào thư viện dùng chung.'
                      : 'Tìm các mô hình 3D công khai có sẵn gói GLB trên Sketchfab (Creative Commons) để nhập vào tài nguyên của bạn.'
            }
            onClose={handleClose}
            className={
                selectedModel
                    ? 'w-[min(1120px,calc(100vw-32px))] max-w-[min(1120px,calc(100vw-32px))]'
                    : 'h-[min(880px,calc(100dvh-32px))] w-[min(1240px,calc(100vw-32px))] max-w-[min(1240px,calc(100vw-32px))]'
            }
        >
            {!selectedModel ? (
                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
                    {sketchfabQuery.data && !sketchfabQuery.data.configured && (
                        <Alert tone="warning" title="Chưa cấu hình SKETCHFAB_API_TOKEN">
                            Bạn vẫn có thể duyệt danh sách mô hình từ Sketchfab, nhưng cần thêm biến
                            môi trường <code>SKETCHFAB_API_TOKEN</code> ở{' '}
                            <code>bookaria-backend</code> để tải và nhập tệp GLB vào thư viện.
                        </Alert>
                    )}

                    {/* Thanh tìm kiếm & bộ lọc */}
                    <form
                        onSubmit={handleSearchSubmit}
                        className="shrink-0 space-y-3 rounded-[var(--radius-lg)] border border-border bg-muted/20 p-4"
                    >
                        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                            <div className="relative flex-1">
                                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
                                <Input
                                    value={searchDraft}
                                    onChange={(e) => setSearchDraft(e.currentTarget.value)}
                                    placeholder="Tìm mô hình 3D (tiếng Anh thường nhiều kết quả hơn, vd: dinosaur, solar system)..."
                                    maxLength={100}
                                    className="mt-0 h-[var(--control-height)] pl-10"
                                />
                            </div>
                            <Button
                                type="submit"
                                disabled={sketchfabQuery.isFetching}
                                className="h-[var(--control-height)] min-h-[var(--control-height)] shrink-0 gap-1.5 px-5"
                            >
                                <Search className="size-4" />
                                Tìm kiếm
                            </Button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                            <div className="w-full sm:w-44">
                                <FormSelect
                                    id="sketchfab-sort"
                                    aria-label="Sắp xếp theo"
                                    value={sortBy}
                                    onValueChange={(next) => {
                                        setSortBy(next as SketchfabSortBy);
                                        setCursor(undefined);
                                    }}
                                    options={SORT_OPTIONS}
                                    className="mt-0 h-[var(--control-height)]"
                                />
                            </div>
                            <div className="w-full sm:w-44">
                                <FormSelect
                                    id="sketchfab-max-faces"
                                    aria-label="Giới hạn số đa giác"
                                    value={maxFaces}
                                    onValueChange={(next) => {
                                        setMaxFaces(next);
                                        setCursor(undefined);
                                    }}
                                    options={MAX_FACE_OPTIONS}
                                    className="mt-0 h-[var(--control-height)]"
                                />
                            </div>
                            <Button
                                type="button"
                                variant={animatedOnly ? 'default' : 'outline'}
                                onClick={() => {
                                    setAnimatedOnly((prev) => !prev);
                                    setCursor(undefined);
                                }}
                                className={
                                    animatedOnly
                                        ? 'h-[var(--control-height)] min-h-[var(--control-height)] px-4'
                                        : 'h-[var(--control-height)] min-h-[var(--control-height)] border-input bg-surface px-4 hover:not-disabled:border-[var(--border-input-hover)]'
                                }
                            >
                                Có animation
                            </Button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="text-muted-foreground">Gợi ý:</span>
                            {QUICK_TOPICS.map((topic) => (
                                <button
                                    key={topic}
                                    type="button"
                                    onClick={() => applyTopic(topic)}
                                    className="rounded-full border border-border bg-surface px-3 py-1 text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
                                >
                                    {topic}
                                </button>
                            ))}
                        </div>
                    </form>

                    {/* Kết quả */}
                    <div className="min-h-0 flex-1 overflow-y-auto pr-2">
                        {sketchfabQuery.isPending && <SketchfabGridSkeleton />}
                        {sketchfabQuery.isError && (
                            <div className="flex min-h-full items-center justify-center py-8">
                                <div className="w-full max-w-md space-y-3 text-center">
                                    <Feedback error={errorMessage(sketchfabQuery.error)} />
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => void sketchfabQuery.refetch()}
                                    >
                                        <RotateCcw className="size-3.5" aria-hidden="true" />
                                        Thử lại
                                    </Button>
                                </div>
                            </div>
                        )}
                        {sketchfabQuery.isSuccess && sketchfabQuery.data.results.length === 0 && (
                            <div className="flex min-h-full items-center justify-center py-6">
                                <Empty className="empty-state w-full max-w-md border-0 px-4 py-8">
                                    <EmptyHeader>
                                        <EmptyMedia variant="icon">
                                            <SearchX className="size-5" aria-hidden="true" />
                                        </EmptyMedia>
                                        <EmptyTitle>
                                            <h3>Không tìm thấy mô hình phù hợp</h3>
                                        </EmptyTitle>
                                        <EmptyDescription>
                                            <p>
                                                Thử từ khoá tiếng Anh ngắn hơn hoặc nới rộng bộ lọc
                                                số đa giác / animation.
                                            </p>
                                        </EmptyDescription>
                                    </EmptyHeader>
                                    {hasCustomFilters && (
                                        <EmptyContent>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={resetFilters}
                                                className="gap-1.5"
                                            >
                                                <RotateCcw
                                                    className="size-3.5"
                                                    aria-hidden="true"
                                                />
                                                Đặt lại bộ lọc
                                            </Button>
                                        </EmptyContent>
                                    )}
                                </Empty>
                            </div>
                        )}
                        {sketchfabQuery.isSuccess && sketchfabQuery.data.results.length > 0 && (
                            <ul className="grid list-none grid-cols-1 gap-4 p-0.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                                {sketchfabQuery.data.results.map((model) => (
                                    <li
                                        key={model.uid}
                                        className="group flex flex-col overflow-hidden rounded-[var(--radius-lg)] border border-border bg-surface transition-[border-color,box-shadow] hover:border-primary/40 hover:shadow-sm"
                                    >
                                        <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted/40">
                                            {model.thumbnailUrl ? (
                                                <img
                                                    src={model.thumbnailUrl}
                                                    alt={model.name}
                                                    loading="lazy"
                                                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                                                />
                                            ) : (
                                                <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                                                    <Box className="size-8" />
                                                </div>
                                            )}
                                            <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                                                {model.animationCount > 0 && (
                                                    <Badge
                                                        tone="info"
                                                        className="bg-background/90 text-[10px] backdrop-blur-xs"
                                                    >
                                                        {model.animationCount} animation
                                                    </Badge>
                                                )}
                                            </div>
                                            <div className="absolute right-2 bottom-2 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white backdrop-blur-xs">
                                                <span>{formatFaces(model.faceCount)}</span>
                                                {model.glbBytes !== null && (
                                                    <>
                                                        <span>•</span>
                                                        <span>{formatBytes(model.glbBytes)}</span>
                                                    </>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex flex-1 flex-col gap-2.5 p-3.5">
                                            <div className="min-w-0">
                                                <h3
                                                    className="truncate font-semibold text-foreground text-sm"
                                                    title={model.name}
                                                >
                                                    {model.name}
                                                </h3>
                                                <p className="mt-0.5 truncate text-muted-foreground text-xs">
                                                    bởi{' '}
                                                    <span className="font-medium text-foreground/85">
                                                        {model.authorName}
                                                    </span>
                                                </p>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <Badge tone="neutral" className="text-[11px]">
                                                    {model.license}
                                                </Badge>
                                            </div>

                                            <div className="mt-auto flex items-center justify-between gap-2 border-border/60 border-t pt-3">
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    asChild
                                                    className="-ml-2 h-8 min-h-8 gap-1.5 px-2 text-muted-foreground text-xs"
                                                >
                                                    <a
                                                        href={model.viewerUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                    >
                                                        <ExternalLink className="size-3.5" />
                                                        Sketchfab
                                                    </a>
                                                </Button>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    className="h-8 min-h-8 gap-1.5 px-3"
                                                    onClick={() => handleSelectModel(model)}
                                                >
                                                    <Download className="size-3.5" />
                                                    Nhập
                                                </Button>
                                            </div>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    {/* Footer phân trang & ghi nguồn Sketchfab */}
                    <DialogFooter className="mt-0 shrink-0 flex-col gap-3 border-border border-t pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                        <span className="text-muted-foreground text-xs">
                            Nguồn dữ liệu: <strong>Powered by Sketchfab</strong> (GLB / Creative
                            Commons)
                        </span>
                        <div className="flex items-center gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={
                                    !sketchfabQuery.data?.previousCursor ||
                                    sketchfabQuery.isFetching
                                }
                                onClick={() =>
                                    setCursor(sketchfabQuery.data?.previousCursor ?? undefined)
                                }
                            >
                                <ChevronLeft className="size-4" />
                                Trang trước
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={
                                    !sketchfabQuery.data?.nextCursor || sketchfabQuery.isFetching
                                }
                                onClick={() =>
                                    setCursor(sketchfabQuery.data?.nextCursor ?? undefined)
                                }
                            >
                                Trang sau
                                <ChevronRight className="size-4" />
                            </Button>
                        </div>
                    </DialogFooter>
                </div>
            ) : (
                <form
                    onSubmit={handleSubmitImport}
                    className="flex min-h-0 flex-col gap-4 overflow-hidden"
                >
                    {!configured && (
                        <Alert tone="warning" title="Chưa cấu hình SKETCHFAB_API_TOKEN">
                            Cần cấu hình biến môi trường <code>SKETCHFAB_API_TOKEN</code> ở{' '}
                            <code>bookaria-backend</code> trước khi tải tệp GLB từ Sketchfab.
                        </Alert>
                    )}

                    {apiError && <Alert tone="danger">{apiError}</Alert>}

                    <div className="grid min-h-0 grid-cols-1 gap-6 overflow-y-auto pr-2 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
                        {/* Cột trái: Xem trước mô hình */}
                        <div className="space-y-3">
                            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[var(--radius-lg)] border border-border bg-muted/40">
                                {showEmbedPreview ? (
                                    <iframe
                                        title={`Xem trước 3D ${selectedModel.name}`}
                                        src={buildEmbedUrl(selectedModel.embedUrl)}
                                        className="h-full w-full border-0"
                                        allow="autoplay; fullscreen; xr-spatial-tracking"
                                    />
                                ) : selectedModel.thumbnailUrl ? (
                                    <img
                                        src={selectedModel.thumbnailUrl}
                                        alt={selectedModel.name}
                                        className="h-full w-full object-cover"
                                    />
                                ) : (
                                    <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                                        <Box className="size-10" />
                                    </div>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setShowEmbedPreview((prev) => !prev)}
                                    className="gap-1.5"
                                >
                                    <Eye className="size-3.5" />
                                    {showEmbedPreview ? 'Hiện ảnh tĩnh' : 'Xem trước 3D tương tác'}
                                </Button>
                                <a
                                    href={selectedModel.viewerUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 font-medium text-primary text-xs hover:underline"
                                >
                                    Mở trên Sketchfab
                                    <ExternalLink className="size-3.5" />
                                </a>
                            </div>

                            <div className="grid grid-cols-3 gap-2 rounded-[var(--radius-md)] border border-border bg-muted/20 p-3 text-xs">
                                <div>
                                    <p className="text-muted-foreground">Đa giác</p>
                                    <p className="mt-0.5 font-semibold text-foreground">
                                        {formatFaces(selectedModel.faceCount)}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-muted-foreground">Animation</p>
                                    <p className="mt-0.5 font-semibold text-foreground">
                                        {selectedModel.animationCount}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-muted-foreground">Tệp GLB</p>
                                    <p className="mt-0.5 font-semibold text-foreground">
                                        {selectedModel.glbBytes !== null
                                            ? formatBytes(selectedModel.glbBytes)
                                            : 'Chưa rõ'}
                                    </p>
                                </div>
                            </div>

                            <p className="text-muted-foreground text-xs leading-relaxed">
                                Sau khi tải về, hệ thống sẽ tự động tối ưu lưới (≤ 50k tam giác),
                                nén texture (≤ 1024px), nén Draco và lưu vĩnh viễn trên kho lưu trữ
                                của Bookaria kèm ghi nguồn tự động trong sách xuất bản.
                            </p>
                        </div>

                        {/* Cột phải: Metadata thư viện */}
                        <FieldGroup className="gap-3.5">
                            <Field>
                                <FieldLabel htmlFor="sketchfab-name">
                                    Tên tài nguyên <span className="text-destructive">*</span>
                                </FieldLabel>
                                <Input
                                    id="sketchfab-name"
                                    value={name}
                                    onChange={(e) => setName(e.currentTarget.value)}
                                    maxLength={150}
                                    disabled={importMutation.isPending}
                                    aria-invalid={Boolean(fieldErrors.name)}
                                />
                                {fieldErrors.name && <FieldError>{fieldErrors.name}</FieldError>}
                            </Field>

                            {isLibrary && (
                                <Field>
                                    <FieldLabel htmlFor="sketchfab-category">
                                        Danh mục thư viện
                                    </FieldLabel>
                                    <FormSelect
                                        id="sketchfab-category"
                                        value={categoryId}
                                        onValueChange={setCategoryId}
                                        disabled={importMutation.isPending}
                                        options={[
                                            { value: '', label: 'Không phân danh mục' },
                                            ...categories.map((cat) => ({
                                                value: cat.id,
                                                label: cat.name,
                                            })),
                                        ]}
                                    />
                                </Field>
                            )}

                            <Field>
                                <FieldLabel htmlFor="sketchfab-author">
                                    Tác giả gốc <span className="text-destructive">*</span>
                                </FieldLabel>
                                <Input
                                    id="sketchfab-author"
                                    value={authorName}
                                    onChange={(e) => setAuthorName(e.currentTarget.value)}
                                    maxLength={150}
                                    disabled={importMutation.isPending}
                                    aria-invalid={Boolean(fieldErrors.authorName)}
                                />
                                {fieldErrors.authorName && (
                                    <FieldError>{fieldErrors.authorName}</FieldError>
                                )}
                            </Field>

                            <LibraryLicenseField
                                id="sketchfab-license"
                                value={license}
                                onValueChange={setLicense}
                                disabled={importMutation.isPending}
                                error={fieldErrors.license}
                            />

                            <Field>
                                <FieldLabel htmlFor="sketchfab-tags">Thẻ (tags)</FieldLabel>
                                <Input
                                    id="sketchfab-tags"
                                    value={tags}
                                    onChange={(e) => setTags(e.currentTarget.value)}
                                    placeholder="Cách nhau bằng dấu phẩy, vd: khủng long, khoa học"
                                    disabled={importMutation.isPending}
                                />
                                <FieldDescription>
                                    Tối đa 20 thẻ, mỗi thẻ không quá 30 ký tự.
                                </FieldDescription>
                            </Field>
                        </FieldGroup>
                    </div>

                    <DialogFooter className="mt-0 shrink-0 flex-col-reverse gap-2.5 border-border border-t pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                        <Button
                            type="button"
                            variant="outline"
                            disabled={importMutation.isPending}
                            onClick={() => {
                                setSelectedModel(null);
                                setShowEmbedPreview(false);
                                setApiError(null);
                            }}
                            className="gap-1.5"
                        >
                            <ArrowLeft className="size-4" />
                            Quay lại
                        </Button>
                        <Button
                            type="submit"
                            disabled={importMutation.isPending || !configured}
                            className="gap-2"
                        >
                            {importMutation.isPending ? (
                                <>
                                    <Spinner aria-hidden="true" className="size-4" />
                                    Đang nhập từ Sketchfab…
                                </>
                            ) : (
                                <>
                                    <Download className="size-4" />
                                    Nhập
                                </>
                            )}
                        </Button>
                    </DialogFooter>
                </form>
            )}
        </AdminDialog>
    );
}
