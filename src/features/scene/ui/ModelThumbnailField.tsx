import { Box, Camera, Check, ImagePlus, RotateCcw, ZoomIn } from 'lucide-react';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { errorMessage } from '@/shared/api/errors';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/primitives/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/shared/ui/primitives/dialog';
import { Field, FieldLabel } from '@/shared/ui/primitives/field';
import { encodeUploadedThumbnailFile, MODEL_THUMBNAIL_ACCEPT } from '../model/model-thumbnail';

export type ModelThumbnailSource = 'auto' | 'manual' | 'file' | 'saved';

const thumbnailSourceMeta: Record<
    ModelThumbnailSource,
    { label: string; tone: 'neutral' | 'success' }
> = {
    auto: { label: 'Góc mặc định', tone: 'neutral' },
    saved: { label: 'Ảnh hiện tại', tone: 'neutral' },
    manual: { label: 'Góc đã chụp', tone: 'success' },
    file: { label: 'Ảnh từ máy', tone: 'success' },
};

export function ModelThumbnailField({
    src,
    source,
    captureActionRef,
    onUpload,
    onReset,
    disabled = false,
    pendingText = 'Đang tạo ảnh bìa…',
    hintText = 'Xoay mô hình đến góc bạn thích rồi bấm Chụp góc để dùng làm ảnh bìa.',
}: {
    src: string | null;
    source: ModelThumbnailSource;
    captureActionRef: RefObject<(() => boolean) | null>;
    onUpload: (dataUrl: string) => void;
    onReset?: () => void;
    disabled?: boolean;
    pendingText?: string;
    hintText?: string;
}) {
    const [previewOpen, setPreviewOpen] = useState(false);
    const [captureFeedback, setCaptureFeedback] = useState(0);
    const fileInput = useRef<HTMLInputElement>(null);
    const badge = thumbnailSourceMeta[source];
    const canReset = Boolean(onReset && (source === 'manual' || source === 'file'));

    const captureConfirmed = captureFeedback > 0 && source === 'manual';

    useEffect(() => {
        if (!captureFeedback) return;
        const timer = window.setTimeout(() => setCaptureFeedback(0), 850);
        return () => window.clearTimeout(timer);
    }, [captureFeedback]);

    async function handleFileSelect(selected: File | null) {
        if (!selected || disabled) return;
        try {
            onUpload(await encodeUploadedThumbnailFile(selected));
        } catch (cause) {
            toast.error(errorMessage(cause));
        }
    }

    function handleCapture() {
        if (disabled) return;
        try {
            if (captureActionRef.current?.()) {
                setCaptureFeedback((count) => count + 1);
            } else {
                toast.info('Đợi mô hình hiển thị xong để chụp góc nhìn.');
            }
        } catch (cause) {
            toast.error(errorMessage(cause));
        }
    }

    return (
        <>
            <input
                ref={fileInput}
                hidden
                type="file"
                accept={MODEL_THUMBNAIL_ACCEPT}
                disabled={disabled}
                onChange={(event) => {
                    void handleFileSelect(event.currentTarget.files?.[0] || null);
                    event.currentTarget.value = '';
                }}
            />
            <Field>
                <div className="flex items-center justify-between gap-2">
                    <FieldLabel className="m-0">Ảnh bìa mô hình</FieldLabel>
                    <div className="flex items-center gap-1.5">
                        {canReset && (
                            <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                className="h-6 px-1.5 text-muted-foreground"
                                title="Khôi phục ảnh bìa cũ"
                                disabled={disabled}
                                onClick={onReset}
                            >
                                <RotateCcw className="size-3" aria-hidden="true" />
                                Hoàn tác
                            </Button>
                        )}
                        <span role="status">
                            {src ? (
                                <Badge tone={badge.tone}>{badge.label}</Badge>
                            ) : (
                                <span className="text-muted-foreground text-xs">{pendingText}</span>
                            )}
                        </span>
                    </div>
                </div>
                <fieldset
                    aria-label="Thao tác ảnh bìa mô hình"
                    className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl border border-border bg-surface p-3"
                >
                    {src ? (
                        <Button
                            variant="plain"
                            onClick={() => setPreviewOpen(true)}
                            aria-label="Xem phóng to ảnh bìa mô hình"
                            className="group/thumb relative size-[76px] cursor-zoom-in overflow-hidden rounded-lg border border-border bg-muted"
                        >
                            <img
                                src={src}
                                alt=""
                                className="size-full object-contain group-hover/thumb:scale-105 motion-safe:transition-transform motion-safe:duration-200"
                            />
                            <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 grid place-items-center bg-black/45 text-white opacity-0 group-hover/thumb:opacity-100 group-focus-visible/thumb:opacity-100 motion-safe:transition-opacity motion-safe:duration-150"
                            >
                                <ZoomIn className="size-5 drop-shadow-xs" />
                            </span>
                        </Button>
                    ) : (
                        <div
                            className="grid size-[76px] place-items-center rounded-lg border border-border border-dashed bg-muted text-muted-foreground"
                            aria-hidden="true"
                        >
                            <Box className="size-6" />
                        </div>
                    )}
                    <div className="grid min-w-0 gap-2">
                        <div className="-ml-0.5 flex flex-wrap items-center gap-x-1 gap-y-1.5">
                            <Button
                                size="xs"
                                variant="secondary"
                                className="h-8 gap-1.5 px-2 data-[captured=true]:bg-success data-[captured=true]:text-success-foreground data-[captured=true]:hover:not-disabled:bg-success motion-safe:transition-[scale,background-color,color] motion-safe:active:scale-[0.97]"
                                data-captured={captureConfirmed}
                                title="Chụp góc nhìn hiện tại"
                                disabled={disabled}
                                onClick={handleCapture}
                            >
                                {captureConfirmed ? (
                                    <Check className="size-4" aria-hidden="true" />
                                ) : (
                                    <Camera className="size-4" aria-hidden="true" />
                                )}
                                Chụp góc
                            </Button>
                            <Button
                                size="xs"
                                variant="ghost"
                                className="h-8 gap-1.5 px-2"
                                disabled={disabled}
                                onClick={() => fileInput.current?.click()}
                            >
                                <ImagePlus className="size-4" aria-hidden="true" />
                                Chọn ảnh…
                            </Button>
                        </div>
                        {!disabled && (
                            <p className="m-0 text-muted-foreground text-xs leading-4">
                                {hintText}
                            </p>
                        )}
                    </div>
                </fieldset>
            </Field>
            {src && (
                <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
                    <DialogContent
                        className="max-w-[min(540px,calc(100vw-24px))] gap-4 p-5 sm:p-6"
                        onEscapeKeyDown={(event) => event.stopPropagation()}
                    >
                        <DialogHeader className="gap-1 pr-8">
                            <div className="flex flex-wrap items-center gap-2">
                                <DialogTitle className="m-0">Ảnh bìa mô hình 3D</DialogTitle>
                                <Badge tone={badge.tone}>{badge.label}</Badge>
                            </div>
                            <DialogDescription className="m-0">
                                Ảnh thu nhỏ (500 × 500 px) hiển thị trong thư viện và danh sách tài
                                nguyên.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="mx-auto aspect-square w-full max-w-[400px] overflow-hidden rounded-xl border border-border bg-muted shadow-xs">
                            <img
                                src={src}
                                alt="Xem phóng to ảnh bìa mô hình 3D"
                                className="size-full object-contain"
                            />
                        </div>
                        <DialogFooter className="flex-row justify-end gap-2">
                            {!disabled && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => fileInput.current?.click()}
                                >
                                    <ImagePlus data-icon="inline-start" aria-hidden="true" />
                                    Chọn ảnh khác…
                                </Button>
                            )}
                            <Button type="button" size="sm" onClick={() => setPreviewOpen(false)}>
                                Đóng
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}
        </>
    );
}
