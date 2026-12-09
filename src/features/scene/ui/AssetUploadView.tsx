import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Check, FileUp, RefreshCw, Upload } from 'lucide-react';
import {
    type FormEvent,
    type ReactNode,
    useCallback,
    useEffect,
    useEffectEvent,
    useRef,
    useState,
} from 'react';
import { toast } from 'sonner';
import { cn } from '@/shared/lib/cn';
import { AUDIO_TAG_OPTIONS } from '@/shared/scene/audio-kind';
import { Feedback } from '@/shared/ui/Feedback';
import { FormSelect } from '@/shared/ui/FormSelect';
import { LoadingToast } from '@/shared/ui/LoadingToast';
import { Button } from '@/shared/ui/primitives/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/ui/primitives/field';
import { Input } from '@/shared/ui/primitives/input';
import { Spinner } from '@/shared/ui/primitives/spinner';
import { errorMessage } from '../../../shared/api/errors';
import type { CompleteAssetBody } from '../../../shared/contracts/api/assets.schema';
import type { Asset } from '../../../shared/contracts/dto.schema';
import type { AssetType } from '../../../shared/contracts/enums.schema';
import { assetKeys, assetProcessingError, assetsApi, completeAssetForm } from '../../assets';
import { uploadFile } from '../../assets/api/upload-file';
import { runAssetUpload, type UploadCheckpoint, type UploadStage } from '../../assets/model/upload';
import { useAuth } from '../../auth';
import { profileKey } from '../../profile';
import { importAccept, importHint, readModelDocument, validateImport } from '../model/import-asset';
import { AssetMediaPreview, useFileUrl } from './AssetMediaPreview';
import type { CapturedModelThumbnail } from './ModelPreview';
import { ModelThumbnailField } from './ModelThumbnailField';

const stageLabels = {
    signing: 'Đang chuẩn bị tải tệp…',
    uploading: 'Đang tải tệp…',
    completing: 'Đang xác nhận tài nguyên…',
};
export type AssetUploadCompletion = {
    processing: boolean;
};

export type QueuedLibraryUpload = Pick<
    Asset,
    | 'id'
    | 'type'
    | 'name'
    | 'format'
    | 'sizeBytes'
    | 'createdAt'
    | 'categoryId'
    | 'authorName'
    | 'license'
    | 'sourceUrl'
    | 'tags'
> & { status: 'PROCESSING' };

export function AssetUploadView({
    type,
    pending,
    onChoose,
    onBack,
    onBusyChange,
    onDirtyChange,
    onUploaded,
    library,
    typeField,
}: {
    type: AssetType;
    pending: boolean;
    onChoose: (asset: Asset) => void;
    onBack: () => void;
    onBusyChange: (busy: boolean) => void;
    onDirtyChange?: (dirty: boolean) => void;
    onUploaded?: (completion: AssetUploadCompletion) => void;
    library?: {
        fields: (disabled: boolean) => ReactNode;
        getFields: () => CompleteAssetBody['library'] | null;
        onQueued?: ((asset: QueuedLibraryUpload) => void) | undefined;
        onDismiss: () => void;
        onFileNameChange: (name: string) => void;
    };
    typeField?: ReactNode;
}) {
    const forLibrary = Boolean(library);
    const standalone = Boolean(library || typeField);
    const [dragging, setDragging] = useState(false);
    const [controlsTarget] = useState<HTMLDivElement | null>(null);
    const [previewToolsTarget, setPreviewToolsTarget] = useState<HTMLDivElement | null>(null);
    const { user } = useAuth(),
        cache = useQueryClient();
    const [file, setFile] = useState<File | null>(null),
        [reading, setReading] = useState(false),
        [name, setName] = useState('');
    const [error, setError] = useState<string | null>(null),
        [stage, setStage] = useState<UploadStage | null>(null),
        [progress, setProgress] = useState(0);
    const [checkpoint, setCheckpoint] = useState<UploadCheckpoint | null>(null),
        [assetId, setAssetId] = useState<string | null>(null),
        [libraryQueued, setLibraryQueued] = useState(false),
        [thumbnail, setThumbnail] = useState<{
            dataUrl: string;
            source: 'auto' | 'manual' | 'file';
        } | null>(null);
    const active = useRef<AbortController | null>(null),
        version = useRef(0),
        input = useRef<HTMLInputElement>(null),
        captureThumbnailRef = useRef<(() => boolean) | null>(null),
        metadata = useRef<CompleteAssetBody | null>(null),
        finishedLibraryUpload = useRef<string | null>(null);
    const url = useFileUrl(file),
        busy = Boolean(stage) || pending,
        fieldsLocked = busy || Boolean(assetId) || Boolean(checkpoint?.uploaded);
    const handleCapturedThumbnail = useCallback((capture: CapturedModelThumbnail) => {
        setThumbnail((current) =>
            capture.source === 'auto' && current !== null ? current : capture,
        );
    }, []);
    useEffect(() => {
        onBusyChange(Boolean(stage) || reading);
        return () => onBusyChange(false);
    }, [stage, reading, onBusyChange]);
    useEffect(() => {
        onDirtyChange?.(Boolean(file) && (!assetId || (forLibrary && !libraryQueued)));
        return () => onDirtyChange?.(false);
    }, [file, assetId, forLibrary, libraryQueued, onDirtyChange]);
    useEffect(
        () => () => {
            active.current?.abort();
            version.current++;
        },
        [],
    );
    const result = useQuery({
        queryKey: assetKeys.detail(user?.id || '', assetId || ''),
        queryFn: ({ signal }) => assetsApi.detail(assetId || '', signal),
        enabled: Boolean(assetId),
        refetchInterval: (query) => (query.state.data?.status === 'PROCESSING' ? 2000 : false),
        retry: false,
    });
    const ready = result.data?.status === 'READY',
        failed = result.data?.status === 'FAILED',
        waitingForLibrary = forLibrary && !!assetId && !ready && !failed && !result.isError,
        canReplaceFailed = forLibrary && failed,
        fileLocked = busy || (!canReplaceFailed && Boolean(assetId || checkpoint?.uploaded));
    const libraryStatus = waitingForLibrary
        ? 'Đang xử lý tài nguyên…'
        : forLibrary && pending
          ? 'Đang thêm vào thư viện dùng chung…'
          : null;
    const notifyLibraryReady = useEffectEvent((asset: Asset) => {
        if (finishedLibraryUpload.current === asset.id) return;
        finishedLibraryUpload.current = asset.id;
        onChoose(asset);
    });
    useEffect(() => {
        if (forLibrary && result.data?.status === 'READY' && result.data.scope === 'library')
            notifyLibraryReady(result.data);
    }, [forLibrary, result.data]);
    useEffect(() => {
        if (ready) void cache.invalidateQueries({ queryKey: profileKey(user?.id || '') });
    }, [ready, cache, user?.id]);
    async function selectFile(selected: File | null) {
        if (!selected || fileLocked || active.current) return;
        const generation = ++version.current;
        setReading(true);
        setError(null);
        setFile(null);
        setThumbnail(null);
        setAssetId(null);
        setLibraryQueued(false);
        setCheckpoint(null);
        metadata.current = null;
        setProgress(0);
        try {
            validateImport(selected, type);
            if (type === 'MODEL') readModelDocument(await selected.arrayBuffer());
            if (version.current !== generation) return;
            setFile(selected);
            const suggestedName = selected.name.replace(/\.[^.]+$/, '').slice(0, 150);
            setName(suggestedName);
            library?.onFileNameChange(suggestedName);
        } catch (cause) {
            if (version.current === generation) toast.error(errorMessage(cause));
        } finally {
            if (version.current === generation) setReading(false);
        }
    }
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!file || reading || busy || active.current || assetId) return;
        const libraryFields = library?.getFields();
        if (library && !libraryFields) return;
        const form = new FormData(event.currentTarget),
            controller = new AbortController();
        active.current = controller;
        setError(null);
        setProgress(0);
        try {
            const body =
                checkpoint?.uploaded && metadata.current
                    ? metadata.current
                    : {
                          ...completeAssetForm(
                              form,
                              type === 'MODEL' ? thumbnail?.dataUrl : undefined,
                          ),
                          ...(libraryFields ? { library: libraryFields } : {}),
                      };
            metadata.current = body;
            const uploaded = await runAssetUpload({
                api: assetsApi,
                transfer: uploadFile,
                file,
                metadata: body,
                signal: controller.signal,
                checkpoint,
                onStage: (value) => {
                    if (!controller.signal.aborted) setStage(value);
                },
                onCheckpoint: (value) => {
                    if (!controller.signal.aborted) setCheckpoint(value);
                },
                onProgress: (value) => {
                    if (!controller.signal.aborted) setProgress(value);
                },
            });
            controller.signal.throwIfAborted();
            if (uploaded.asset.type !== type)
                throw new Error('Tệp đã tải lên có loại tài nguyên không phù hợp.');
            if (!uploaded.processing)
                cache.setQueryData(
                    assetKeys.detail(user?.id || '', uploaded.asset.id),
                    uploaded.asset,
                );
            if (!onUploaded) setAssetId(uploaded.asset.id);
            if (library && body.library && uploaded.processing && uploaded.libraryRequested) {
                setLibraryQueued(true);
                library.onQueued?.({
                    id: uploaded.asset.id,
                    type: uploaded.asset.type,
                    name: body.name || file.name,
                    status: 'PROCESSING',
                    format: file.name.match(/\.([^.]+)$/)?.[1] ?? '',
                    sizeBytes: uploaded.asset.sizeBytes,
                    createdAt: new Date().toISOString(),
                    categoryId: body.library.categoryId ?? null,
                    authorName: body.library.authorName,
                    license: body.library.license,
                    sourceUrl: body.library.sourceUrl ?? null,
                    tags: body.tags ?? [],
                });
            }
            void cache.invalidateQueries({ queryKey: assetKeys.lists(user?.id || '') });
            void cache.invalidateQueries({ queryKey: profileKey(user?.id || '') });
            onUploaded?.({ processing: uploaded.processing });
        } catch (cause) {
            if (controller.signal.aborted) return;
            if (isAxiosError(cause) && cause.response?.status === 401) {
                toast.error('Phiên đăng nhập đã hết hạn', {
                    id: 'asset-upload-session',
                    description: 'Hãy đăng nhập lại để tiếp tục tải tài nguyên.',
                    duration: 6500,
                });
            } else {
                setError(errorMessage(cause));
            }
        } finally {
            if (active.current === controller) {
                active.current = null;
                setStage(null);
            }
        }
    }
    function cancel() {
        active.current?.abort();
        active.current = null;
        setStage(null);
        setProgress(0);
        // A cancelled transfer cannot reuse its partial upload; a failed completion can.
        setCheckpoint(null);
        metadata.current = null;
        setError('Đã dừng tải. Bạn có thể thử lại hoặc chọn tệp khác.');
    }
    const replaceFile = (
        <Button
            variant={standalone ? 'outline' : 'ghost'}
            size="sm"
            className="shrink-0"
            disabled={fileLocked || reading}
            onClick={() => input.current?.click()}
        >
            Thay tệp
        </Button>
    );
    return (
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" aria-busy={busy}>
            <input
                ref={input}
                id="scene-import-file"
                hidden
                type="file"
                accept={importAccept[type]}
                disabled={fileLocked}
                onChange={(event) => {
                    void selectFile(event.currentTarget.files?.[0] || null);
                    event.currentTarget.value = '';
                }}
            />
            <div
                className={cn(
                    'min-h-0 flex-1 px-6 py-4',
                    standalone && 'overflow-y-auto',
                    typeField && !forLibrary && 'max-sm:px-4',
                    forLibrary && 'px-0 py-1',
                )}
            >
                <div
                    className={cn(
                        'grid h-full min-h-0 grid-cols-[minmax(0,1fr)_300px] grid-rows-[minmax(0,1fr)] gap-6',
                        standalone &&
                            !forLibrary &&
                            'max-sm:h-auto max-sm:grid-cols-1 max-sm:grid-rows-none max-sm:gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(320px,350px)]',
                        forLibrary &&
                            'gap-5 max-sm:h-auto max-sm:grid-cols-1 max-sm:grid-rows-none max-sm:gap-4 sm:grid-cols-[minmax(0,1fr)_clamp(400px,38vw,484px)]',
                    )}
                >
                    <section
                        aria-label="Xem trước tài nguyên"
                        className={cn(
                            'flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-background data-[dragging=true]:border-primary',
                            standalone && 'max-sm:min-h-52',
                        )}
                        data-dragging={dragging}
                        onDragOver={(event) => {
                            event.preventDefault();
                            if (!fileLocked) setDragging(true);
                        }}
                        onDragLeave={(event) => {
                            if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                                setDragging(false);
                        }}
                        onDrop={(event) => {
                            event.preventDefault();
                            setDragging(false);
                            if (fileLocked) return;
                            if (event.dataTransfer.files.length !== 1) {
                                toast.error('Mỗi lần tải một tệp. Hãy chọn một tệp để tiếp tục.');
                                return;
                            }
                            void selectFile(event.dataTransfer.files[0] || null);
                        }}
                    >
                        {standalone && file && (
                            <div className="flex shrink-0 items-center justify-between gap-3 border-border border-b bg-surface px-4 py-2.5">
                                <span
                                    className="min-w-0 truncate font-medium text-muted-foreground text-xs"
                                    title={file.name}
                                >
                                    {file.name}
                                </span>
                                <div className="flex shrink-0 items-center gap-1.5">
                                    <div
                                        ref={setPreviewToolsTarget}
                                        className={cn(
                                            'flex items-center gap-1',
                                            type === 'MODEL' && 'min-h-8',
                                        )}
                                    />
                                    {replaceFile}
                                </div>
                            </div>
                        )}
                        {url ? (
                            <AssetMediaPreview
                                type={type}
                                url={url}
                                modelOptions={{
                                    controlsTarget,
                                    toolsTarget: standalone ? previewToolsTarget : null,
                                    fileSize: file?.size,
                                    captureMode: type === 'MODEL',
                                    onThumbnailCapture: handleCapturedThumbnail,
                                    captureActionRef: captureThumbnailRef,
                                }}
                            />
                        ) : (
                            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                                <FileUp
                                    className="size-9 text-muted-foreground"
                                    aria-hidden="true"
                                />
                                <h3 className="font-semibold text-lg">
                                    {type === 'MODEL' ? 'Xem trước mô hình 3D' : 'Chọn tệp của bạn'}
                                </h3>
                                <p className="max-w-80 text-muted-foreground text-sm">
                                    {importHint[type]}
                                </p>
                                <p className="m-0 text-muted-foreground text-xs">
                                    Hoặc kéo thả một tệp vào đây.
                                </p>
                                <Button
                                    variant="secondary"
                                    disabled={busy || reading}
                                    onClick={() => input.current?.click()}
                                >
                                    {reading ? <Spinner /> : <Upload data-icon="inline-start" />}
                                    {reading ? 'Đang đọc tệp…' : 'Chọn tệp từ máy'}
                                </Button>
                            </div>
                        )}
                    </section>
                    <FieldGroup
                        className={cn(
                            'min-h-0 gap-4 overflow-y-auto [&_[data-slot=alert]]:m-0 [&_[data-slot=alert]]:py-2 [&_[data-slot=field-label]]:m-0 [&_[data-slot=input]]:mt-0 [&_[data-slot=select-trigger]]:mt-0',
                            standalone && 'gap-3 max-sm:overflow-visible',
                            forLibrary && '-mx-1 px-1 py-0.5',
                        )}
                    >
                        {typeField && (
                            <fieldset className="contents" disabled={waitingForLibrary}>
                                {typeField}
                            </fieldset>
                        )}
                        {type === 'MODEL' && file && (
                            <ModelThumbnailField
                                src={thumbnail?.dataUrl ?? null}
                                source={thumbnail?.source ?? 'auto'}
                                captureActionRef={captureThumbnailRef}
                                onUpload={(dataUrl) => setThumbnail({ dataUrl, source: 'file' })}
                                disabled={fieldsLocked}
                            />
                        )}
                        {library?.fields(busy || reading || waitingForLibrary)}
                        {!forLibrary && (
                            <Field>
                                <FieldLabel htmlFor="scene-import-name">Tên tài nguyên</FieldLabel>
                                <Input
                                    id="scene-import-name"
                                    name="name"
                                    value={name}
                                    onChange={(event) => setName(event.currentTarget.value)}
                                    maxLength={150}
                                    required
                                    disabled={!file || fieldsLocked}
                                    placeholder="Tên tài nguyên"
                                />
                            </Field>
                        )}
                        {!forLibrary && (
                            <Field>
                                <FieldLabel htmlFor="scene-import-tags">
                                    {type === 'AUDIO' ? 'Loại âm thanh' : 'Nhãn'}{' '}
                                    {type !== 'AUDIO' && (
                                        <span className="font-normal text-muted-foreground">
                                            (không bắt buộc)
                                        </span>
                                    )}
                                </FieldLabel>
                                {type === 'AUDIO' ? (
                                    <FormSelect
                                        id="scene-import-tags"
                                        name="tags"
                                        defaultValue={'bgm'}
                                        options={AUDIO_TAG_OPTIONS}
                                        disabled={!file || fieldsLocked}
                                    />
                                ) : (
                                    <Input
                                        id="scene-import-tags"
                                        name="tags"
                                        disabled={!file || fieldsLocked}
                                        placeholder="động vật, tự nhiên"
                                    />
                                )}
                                <FieldDescription className="text-xs">
                                    {type === 'AUDIO'
                                        ? 'Chọn BGM, SFX hoặc Voice.'
                                        : 'Phân cách bằng dấu phẩy. Tối đa 20 nhãn.'}
                                </FieldDescription>
                            </Field>
                        )}
                        {!forLibrary && (
                            <>
                                <div className="grid min-w-0 @min-[340px]/field-group:grid-cols-2 grid-cols-1 gap-3">
                                    <Field>
                                        <FieldLabel htmlFor="scene-import-author">
                                            Tác giả
                                        </FieldLabel>
                                        <Input
                                            id="scene-import-author"
                                            name="authorName"
                                            maxLength={150}
                                            disabled={!file || fieldsLocked}
                                        />
                                    </Field>
                                    <Field>
                                        <FieldLabel htmlFor="scene-import-license">
                                            Giấy phép
                                        </FieldLabel>
                                        <Input
                                            id="scene-import-license"
                                            name="license"
                                            maxLength={50}
                                            disabled={!file || fieldsLocked}
                                        />
                                    </Field>
                                </div>
                                <Field>
                                    <FieldLabel htmlFor="scene-import-source-url">
                                        Đường dẫn nguồn
                                    </FieldLabel>
                                    <Input
                                        id="scene-import-source-url"
                                        name="sourceUrl"
                                        type="url"
                                        placeholder="https://"
                                        disabled={!file || fieldsLocked}
                                    />
                                </Field>
                            </>
                        )}
                        {!standalone && (
                            <Field>
                                <FieldLabel htmlFor="scene-import-file">Tệp tài nguyên</FieldLabel>
                                {file ? (
                                    <div className="flex min-w-0 items-center gap-2">
                                        <span
                                            className="min-w-0 flex-1 truncate text-sm"
                                            title={file.name}
                                        >
                                            {file.name}
                                        </span>
                                        {replaceFile}
                                    </div>
                                ) : (
                                    <FieldDescription className="text-xs">
                                        {importHint[type]}
                                    </FieldDescription>
                                )}
                            </Field>
                        )}
                        <Feedback error={error} errorMode="toast" />
                        <LoadingToast
                            title={stage ? stageLabels[stage] : null}
                            progress={stage === 'uploading' ? progress : undefined}
                        />
                        {!stage && !assetId && checkpoint?.uploaded && (
                            <p role="status" className="text-muted-foreground text-xs">
                                Tệp đã tải xong. Chỉ cần xác nhận lại.
                            </p>
                        )}
                        {assetId && !(forLibrary && (waitingForLibrary || ready)) && (
                            <div role="status" className="flex flex-col gap-2 text-sm">
                                {ready ? (
                                    <span className="flex items-center gap-2">
                                        <Check aria-hidden="true" className="size-4" />
                                        Tài nguyên đã sẵn sàng.
                                    </span>
                                ) : failed ? (
                                    <Feedback error={assetProcessingError(result.data?.error)} />
                                ) : result.isError ? (
                                    <>
                                        <Feedback
                                            error={errorMessage(result.error)}
                                            errorMode="toast"
                                        />
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            onClick={() => void result.refetch()}
                                        >
                                            <RefreshCw />
                                            Kiểm tra lại trạng thái
                                        </Button>
                                    </>
                                ) : (
                                    <>
                                        <span className="flex items-center gap-2">
                                            <Spinner aria-hidden="true" />
                                            Đang xử lý tài nguyên…
                                        </span>
                                        <p className="text-muted-foreground text-xs">
                                            Bạn có thể về thư viện trong lúc chờ xử lý.
                                        </p>
                                    </>
                                )}
                            </div>
                        )}
                    </FieldGroup>
                </div>
            </div>
            <div
                className={cn(
                    'flex shrink-0 flex-wrap items-center justify-between gap-3 border-border border-t px-6 py-3',
                    typeField && !forLibrary && 'max-sm:px-4',
                    forLibrary && 'mt-3 px-0 pb-0',
                )}
            >
                <div role="status" className="flex min-w-0 items-start gap-2 text-xs">
                    {libraryStatus ? (
                        <>
                            <Spinner className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                            <p className="m-0 leading-5">
                                <span className="font-medium">{libraryStatus}</span>
                                {waitingForLibrary && (
                                    <span className="ml-1 text-muted-foreground">
                                        {libraryQueued
                                            ? 'Có thể đóng hộp thoại. Hệ thống sẽ tự thêm khi xử lý xong.'
                                            : 'Hệ thống sẽ kiểm tra tài nguyên khi xử lý xong.'}
                                    </span>
                                )}
                            </p>
                        </>
                    ) : (
                        <p className="m-0 text-muted-foreground">
                            {forLibrary
                                ? 'Tài nguyên sẽ được thêm vào thư viện dùng chung sau khi xử lý.'
                                : assetId
                                  ? 'Tài nguyên đã lưu trong thư viện của bạn.'
                                  : onUploaded
                                    ? 'Tệp được lưu vào tài nguyên cá nhân của bạn.'
                                    : 'Tải lên trước, sau đó chọn thêm vào trang.'}
                        </p>
                    )}
                </div>
                <div className="ml-auto flex min-h-10 flex-wrap items-center justify-end gap-3">
                    {stage && stage !== 'completing' && (
                        <Button variant="ghost" onClick={cancel}>
                            Dừng tải
                        </Button>
                    )}
                    {!busy && (
                        <Button
                            variant="ghost"
                            onClick={libraryQueued ? library?.onDismiss : onBack}
                        >
                            {forLibrary
                                ? libraryQueued
                                    ? 'Đóng'
                                    : 'Quay lại'
                                : onUploaded
                                  ? 'Hủy'
                                  : assetId
                                    ? 'Về tài nguyên của tôi'
                                    : 'Về thư viện'}
                        </Button>
                    )}
                    {assetId ? (
                        (!forLibrary || (ready && !pending)) && (
                            <Button
                                disabled={!ready || result.isFetching || pending}
                                onClick={() => {
                                    if (result.data?.status === 'READY') onChoose(result.data);
                                }}
                            >
                                {forLibrary ? 'Thêm vào thư viện' : 'Thêm vào trang'}
                            </Button>
                        )
                    ) : (
                        <Button type="submit" disabled={!file || reading || busy}>
                            {busy ? <Spinner /> : <Upload data-icon="inline-start" />}
                            {busy
                                ? 'Đang tải…'
                                : checkpoint?.uploaded
                                  ? 'Thử xác nhận lại'
                                  : forLibrary
                                    ? 'Tải lên thư viện'
                                    : 'Tải lên'}
                        </Button>
                    )}
                </div>
            </div>
        </form>
    );
}
