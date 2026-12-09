import { useQuery } from '@tanstack/react-query';
import { Box, Copy, ExternalLink, FileImage, Film, Music2, Save, Trash2, X } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth';
import { AssetDeleteDialog } from '@/features/scene/ui/AssetDeleteDialog';
import type { CapturedModelThumbnail } from '@/features/scene/ui/ModelPreview';
import { NavigationGuard } from '@/features/scene/ui/NavigationGuard';
import { errorMessage } from '@/shared/api/errors';
import type { Asset } from '@/shared/contracts/dto.schema';
import { cn } from '@/shared/lib/cn';
import { formatBytes } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { ConfirmationDialog } from '@/shared/ui/ConfirmationDialog';
import { AlertDialogAction, AlertDialogCancel } from '@/shared/ui/primitives/alert-dialog';
import { Badge as TagBadge } from '@/shared/ui/primitives/badge';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/shared/ui/primitives/dialog';
import { Separator } from '@/shared/ui/primitives/separator';
import { Spinner } from '@/shared/ui/primitives/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/primitives/tabs';
import {
    assetKeys,
    assetProcessingError,
    assetStatusLabels,
    assetsApi,
    assetTypeLabels,
} from '../model/assets';
import { AssetMetadataEditor, type ThumbnailDraft } from './AssetMetadataEditor';

import { AssetFilePreview, AssetPreviewState, assetDuration } from './AssetPreviewMedia';

const icons = { MODEL: Box, IMAGE: FileImage, AUDIO: Music2, VIDEO: Film };

export function PersonalAssetDialog({
    asset: initial,
    onClose,
}: {
    asset: Asset;
    onClose: () => void;
}) {
    const { user } = useAuth();
    const opener = useRef(document.activeElement as HTMLElement | null);
    const deleteButton = useRef<HTMLButtonElement>(null);
    const infoTab = useRef<HTMLButtonElement>(null);
    const discardedTo = useRef<'close' | 'info' | null>(null);
    const form = useRef<HTMLFormElement>(null);
    const captureThumbnailRef = useRef<(() => boolean) | null>(null);
    const formId = useId();
    const [editing, setEditing] = useState(false);
    const [thumbnailDraft, setThumbnailDraft] = useState<ThumbnailDraft | null>(null);
    const [writeState, setWriteState] = useState({ dirty: false, saving: false });
    const [leaving, setLeaving] = useState<'close' | 'info' | null>(null);
    const [removing, setRemoving] = useState(false);
    const syncWriteState = useCallback(
        (state: { dirty: boolean; saving: boolean }) => setWriteState(state),
        [],
    );
    const handleCapturedThumbnail = useCallback((capture: CapturedModelThumbnail) => {
        if (capture.source === 'manual') {
            setThumbnailDraft({ dataUrl: capture.dataUrl, source: 'manual' });
        }
    }, []);
    function leave(target: 'close' | 'info') {
        if (writeState.saving || removing) return;
        if (writeState.dirty) {
            discardedTo.current = null;
            setLeaving(target);
            return;
        }
        setThumbnailDraft(null);
        if (target === 'close') onClose();
        else setEditing(false);
    }
    const detail = useQuery({
        queryKey: assetKeys.detail(user?.id || '', initial.id),
        queryFn: ({ signal }) => assetsApi.detail(initial.id, signal),
        initialData: initial,
        staleTime: 0,
        refetchInterval: (query) =>
            !query.state.error && query.state.data?.status === 'PROCESSING' ? 3000 : false,
        retry: false,
    });
    const asset = detail.isFetchedAfterMount ? detail.data : initial;
    const owned = asset.scope === 'mine';
    const canEdit = owned && asset.status === 'READY' && !detail.isError;
    const usages = useQuery({
        queryKey: assetKeys.usages(user?.id || '', asset.id),
        queryFn: ({ signal }) => assetsApi.usages(asset.id, signal),
        enabled: owned && !detail.isError,
        retry: false,
    });
    const Icon = icons[asset.type];
    const isModel = asset.type === 'MODEL';
    const available = asset.status === 'READY' && !detail.isError;
    const credit = [asset.authorName, asset.license, asset.sourceUrl].filter(Boolean).join('\n');
    async function copyCredit() {
        try {
            await navigator.clipboard.writeText(credit);
            toast.success('Đã sao chép thông tin ghi nguồn.');
        } catch {
            toast.error('Chưa sao chép được thông tin. Vui lòng thử lại.');
        }
    }
    const facts = [
        { label: 'Định dạng', value: asset.format.toUpperCase() },
        { label: 'Dung lượng', value: formatBytes(asset.sizeBytes) },
        ...(asset.meta.width && asset.meta.height
            ? [
                  {
                      label: 'Kích thước',
                      value: `${asset.meta.width.toLocaleString('vi-VN')} × ${asset.meta.height.toLocaleString('vi-VN')} px`,
                  },
              ]
            : []),
        ...(asset.meta.durationSec !== undefined
            ? [{ label: 'Thời lượng', value: assetDuration(asset.meta.durationSec) }]
            : []),
        ...(asset.type === 'MODEL' && asset.meta.animations?.length
            ? [{ label: 'Hoạt ảnh', value: `${asset.meta.animations.length} chuyển động` }]
            : []),
    ];
    return (
        <>
            <NavigationGuard
                dirty={writeState.dirty}
                saving={writeState.saving}
                title="Bỏ thay đổi thông tin tài nguyên?"
                dirtyDescription="Thông tin tài nguyên chưa được lưu. Rời trang sẽ bỏ các thay đổi đang nhập."
            />
            <Dialog
                open
                onOpenChange={(open) => {
                    if (!open) leave('close');
                }}
            >
                <DialogContent
                    showCloseButton={false}
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();
                        if (opener.current?.isConnected)
                            opener.current.focus({ preventScroll: true });
                    }}
                    onEscapeKeyDown={(event) => {
                        if (writeState.saving || removing) event.preventDefault();
                    }}
                    onInteractOutside={(event) => {
                        if (writeState.saving || removing) event.preventDefault();
                    }}
                    className={cn(
                        'flex flex-col overflow-hidden p-0',
                        isModel
                            ? 'h-[min(820px,calc(100dvh-24px))] max-w-[min(1260px,calc(100vw-24px))]'
                            : 'h-[min(760px,calc(100dvh-32px))] max-w-[min(1120px,calc(100vw-32px))]',
                    )}
                >
                    <header className="flex shrink-0 items-center gap-4 border-border border-b px-5 py-4 sm:px-6">
                        <Icon className="size-6 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                        <DialogHeader className="min-w-0 flex-1 gap-1">
                            <DialogTitle className="m-0 line-clamp-2 break-words">
                                {asset.name}
                            </DialogTitle>
                            <DialogDescription>{assetTypeLabels[asset.type]}</DialogDescription>
                        </DialogHeader>
                        <Badge
                            className="max-sm:hidden"
                            tone={
                                asset.status === 'READY'
                                    ? 'success'
                                    : asset.status === 'FAILED'
                                      ? 'danger'
                                      : 'warning'
                            }
                        >
                            {assetStatusLabels[asset.status]}
                        </Badge>
                        <DialogClose asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Đóng"
                                disabled={writeState.saving}
                            >
                                <X />
                            </Button>
                        </DialogClose>
                    </header>
                    <div
                        className={cn(
                            'grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(220px,1fr)_minmax(0,0.8fr)] md:grid-rows-[minmax(0,1fr)]',
                            isModel
                                ? 'md:grid-cols-[minmax(0,1fr)_clamp(340px,34vw,420px)]'
                                : 'md:grid-cols-[minmax(0,1fr)_300px]',
                        )}
                    >
                        <section
                            aria-label="Xem trước tài nguyên"
                            className="min-h-0 min-w-0 overflow-hidden bg-background"
                        >
                            {detail.isError ? (
                                <AssetPreviewState
                                    title="Chưa tải được tài nguyên"
                                    description={errorMessage(detail.error)}
                                    retry={() => void detail.refetch()}
                                />
                            ) : asset.status === 'PROCESSING' ? (
                                <AssetPreviewState
                                    title="Tài nguyên đang được xử lý"
                                    description="Phần xem trước sẽ tự cập nhật khi tài nguyên sẵn sàng."
                                    processing
                                />
                            ) : asset.status === 'FAILED' ? (
                                <AssetPreviewState
                                    title="Chưa xử lý được tài nguyên"
                                    description={assetProcessingError(asset.error)}
                                />
                            ) : (
                                <AssetFilePreview
                                    key={`${asset.id}:${asset.url}`}
                                    asset={asset}
                                    modelOptions={
                                        canEdit && asset.type === 'MODEL'
                                            ? {
                                                  captureMode: editing,
                                                  autoCapture: false,
                                                  onThumbnailCapture: handleCapturedThumbnail,
                                                  captureActionRef: captureThumbnailRef,
                                              }
                                            : undefined
                                    }
                                />
                            )}
                        </section>
                        <aside
                            aria-label="Thông tin tài nguyên"
                            className="flex min-h-0 min-w-0 flex-col overflow-hidden border-border border-t md:border-t-0 md:border-l"
                        >
                            <Tabs
                                value={editing ? 'edit' : 'info'}
                                onValueChange={(value) => {
                                    if (value === 'edit' && canEdit) setEditing(true);
                                    else if (value === 'info') leave('info');
                                }}
                                className="min-h-0 flex-1 gap-0"
                            >
                                <div className="shrink-0 px-5 pt-2 md:px-6">
                                    <TabsList
                                        variant="line"
                                        aria-label="Thông tin tài nguyên cá nhân"
                                    >
                                        <TabsTrigger
                                            ref={infoTab}
                                            value="info"
                                            className="flex-none"
                                        >
                                            Thông tin
                                        </TabsTrigger>
                                        <TabsTrigger
                                            value="edit"
                                            className="flex-none"
                                            disabled={!canEdit || writeState.saving}
                                        >
                                            Chỉnh sửa
                                        </TabsTrigger>
                                    </TabsList>
                                </div>
                                <TabsContent
                                    value="info"
                                    className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 py-4 md:px-6"
                                >
                                    <section className="flex flex-col gap-2.5">
                                        <h2 className="m-0 font-semibold text-sm">
                                            Thông tin tài nguyên
                                        </h2>
                                        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 text-sm">
                                            {facts.map(({ label, value }) => (
                                                <div key={label} className="contents">
                                                    <dt className="text-muted-foreground">
                                                        {label}
                                                    </dt>
                                                    <dd className="break-words text-right tabular-nums">
                                                        {value}
                                                    </dd>
                                                </div>
                                            ))}
                                        </dl>
                                    </section>
                                    {credit && (
                                        <>
                                            <Separator />
                                            <section className="flex flex-col gap-2.5">
                                                <div className="flex items-center justify-between gap-2">
                                                    <h2 className="m-0 font-semibold text-sm">
                                                        Nguồn và giấy phép
                                                    </h2>
                                                    <div className="flex items-center gap-1">
                                                        {asset.sourceUrl && (
                                                            <Button
                                                                variant="ghost"
                                                                size="icon-sm"
                                                                aria-label="Xem nguồn tài nguyên"
                                                                title="Xem nguồn tài nguyên"
                                                                asChild
                                                            >
                                                                <a
                                                                    href={asset.sourceUrl}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                >
                                                                    <ExternalLink className="size-4" />
                                                                </a>
                                                            </Button>
                                                        )}
                                                        {!asset.license && (
                                                            <Button
                                                                variant="ghost"
                                                                size="icon-sm"
                                                                aria-label="Sao chép ghi nguồn"
                                                                title="Sao chép ghi nguồn"
                                                                onClick={() => void copyCredit()}
                                                            >
                                                                <Copy className="size-4" />
                                                            </Button>
                                                        )}
                                                    </div>
                                                </div>
                                                <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-5 gap-y-2 text-sm">
                                                    {asset.authorName && (
                                                        <div className="contents">
                                                            <dt className="text-muted-foreground">
                                                                Tác giả
                                                            </dt>
                                                            <dd className="break-words text-right">
                                                                {asset.authorName}
                                                            </dd>
                                                        </div>
                                                    )}
                                                    {asset.license && (
                                                        <div className="contents">
                                                            <dt className="text-muted-foreground">
                                                                Giấy phép
                                                            </dt>
                                                            <dd className="flex items-center justify-end gap-1 break-words text-right">
                                                                <span>{asset.license}</span>
                                                                <Button
                                                                    variant="ghost"
                                                                    size="icon-xs"
                                                                    aria-label="Sao chép ghi nguồn"
                                                                    title="Sao chép ghi nguồn"
                                                                    onClick={() =>
                                                                        void copyCredit()
                                                                    }
                                                                >
                                                                    <Copy className="size-3.5" />
                                                                </Button>
                                                            </dd>
                                                        </div>
                                                    )}
                                                </dl>
                                            </section>
                                        </>
                                    )}
                                    {asset.tags.length > 0 && (
                                        <section className="flex flex-col gap-2">
                                            <h2 className="m-0 font-semibold text-sm">Nhãn</h2>
                                            <div className="flex flex-wrap gap-1.5">
                                                {asset.tags.map((tag) => (
                                                    <TagBadge
                                                        key={tag}
                                                        variant="outline"
                                                        className="max-w-full whitespace-normal break-words"
                                                    >
                                                        {tag}
                                                    </TagBadge>
                                                ))}
                                            </div>
                                        </section>
                                    )}

                                    <Separator />
                                    <section className="flex flex-col gap-2">
                                        <h2 className="m-0 font-semibold text-sm">Đang sử dụng</h2>
                                        {usages.isPending ? (
                                            <p className="text-muted-foreground text-sm">
                                                Đang kiểm tra…
                                            </p>
                                        ) : usages.isError ? (
                                            <Button
                                                variant="link"
                                                className="h-auto justify-start p-0"
                                                onClick={() => void usages.refetch()}
                                            >
                                                Thử tải lại thông tin sử dụng
                                            </Button>
                                        ) : usages.data?.length ? (
                                            <>
                                                <p className="text-muted-foreground text-sm">
                                                    Được dùng trong {usages.data.length} trang sách.
                                                </p>
                                                <ul className="flex list-none flex-col gap-1.5 p-0 text-sm">
                                                    {usages.data.slice(0, 3).map((usage) => (
                                                        <li
                                                            key={`${usage.bookId}:${usage.pageId}`}
                                                            className="break-words"
                                                        >
                                                            {usage.bookTitle} — Trang{' '}
                                                            {usage.pageNumber}
                                                        </li>
                                                    ))}
                                                </ul>
                                            </>
                                        ) : (
                                            <p className="text-muted-foreground text-sm">
                                                Chưa được dùng trong sách nào.
                                            </p>
                                        )}
                                    </section>
                                </TabsContent>
                                <TabsContent
                                    value="edit"
                                    className="min-h-0 overflow-y-auto px-5 py-4 md:px-6"
                                >
                                    {editing && canEdit && (
                                        <AssetMetadataEditor
                                            key={asset.id}
                                            asset={asset}
                                            formId={formId}
                                            formRef={form}
                                            thumbnailDraft={thumbnailDraft}
                                            captureActionRef={captureThumbnailRef}
                                            onThumbnailChange={setThumbnailDraft}
                                            onStateChange={syncWriteState}
                                            onSaved={() => {
                                                setThumbnailDraft(null);
                                                setWriteState({ dirty: false, saving: false });
                                                setEditing(false);
                                            }}
                                        />
                                    )}
                                </TabsContent>
                            </Tabs>
                        </aside>
                    </div>
                    <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-border border-t px-4 py-3 sm:gap-3 sm:px-6 sm:py-4">
                        <Button
                            ref={deleteButton}
                            variant="destructive-ghost"
                            disabled={
                                !owned ||
                                asset.status === 'PROCESSING' ||
                                detail.isError ||
                                writeState.dirty ||
                                writeState.saving
                            }
                            onClick={() => setRemoving(true)}
                        >
                            <Trash2 data-icon="inline-start" />
                            Xóa tài nguyên
                        </Button>
                        <div className="ml-auto flex items-center gap-2 sm:gap-3">
                            {editing ? (
                                <>
                                    <Button
                                        variant="outline"
                                        disabled={writeState.saving}
                                        onClick={() => leave('info')}
                                    >
                                        Hủy
                                    </Button>
                                    <Button
                                        type="submit"
                                        form={formId}
                                        disabled={
                                            !writeState.dirty || writeState.saving || !canEdit
                                        }
                                    >
                                        {writeState.saving ? (
                                            <Spinner />
                                        ) : (
                                            <Save data-icon="inline-start" />
                                        )}
                                        {writeState.saving ? 'Đang lưu…' : 'Lưu thay đổi'}
                                    </Button>
                                </>
                            ) : (
                                <>
                                    <DialogClose asChild>
                                        <Button variant="outline">Đóng</Button>
                                    </DialogClose>
                                    {available ? (
                                        <Button asChild>
                                            <a
                                                href={asset.url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                            >
                                                <ExternalLink data-icon="inline-start" />
                                                Mở tệp gốc
                                            </a>
                                        </Button>
                                    ) : (
                                        <Button disabled>
                                            <ExternalLink data-icon="inline-start" />
                                            Mở tệp gốc
                                        </Button>
                                    )}
                                </>
                            )}
                        </div>
                    </footer>
                </DialogContent>
            </Dialog>
            {leaving && (
                <ConfirmationDialog
                    title="Bỏ thay đổi chưa lưu?"
                    description="Thông tin tài nguyên chưa được lưu. Bạn có thể tiếp tục chỉnh sửa hoặc bỏ các thay đổi vừa nhập."
                    busy={false}
                    onClose={() => setLeaving(null)}
                    returnFocus={() => {
                        if (discardedTo.current === 'close') return opener.current;
                        if (discardedTo.current === 'info') return infoTab.current;
                        return form.current?.querySelector('input') || infoTab.current;
                    }}
                >
                    <div className="mt-6 flex justify-end gap-3">
                        <AlertDialogCancel onClick={() => setLeaving(null)}>
                            Tiếp tục chỉnh sửa
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                const target = leaving;
                                discardedTo.current = target;
                                setLeaving(null);
                                setThumbnailDraft(null);
                                setWriteState({ dirty: false, saving: false });
                                if (target === 'close') onClose();
                                else setEditing(false);
                            }}
                        >
                            Bỏ thay đổi
                        </AlertDialogAction>
                    </div>
                </ConfirmationDialog>
            )}
            {removing && (
                <AssetDeleteDialog
                    asset={asset}
                    onClose={() => setRemoving(false)}
                    onRemoved={onClose}
                    returnFocus={deleteButton.current}
                />
            )}
        </>
    );
}
