import { ArrowUpRight, Check, Copy, RotateCcw, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { useOpenAppQr } from '@/features/discovery/useOpenAppQr';
import { Button } from '@/shared/ui/Button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/primitives/popover';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/primitives/tooltip';

interface OpenAppQrPopoverProps {
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    preventCloseFocus?: boolean;
}

export function OpenAppQrPopover({
    open: controlledOpen,
    onOpenChange,
    preventCloseFocus = false,
}: OpenAppQrPopoverProps = {}) {
    const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
    const open = controlledOpen ?? uncontrolledOpen;
    const setOpen = onOpenChange ?? setUncontrolledOpen;
    const { url, qr, copied, copyLink } = useOpenAppQr(open);

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <Tooltip>
                <TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Quét QR mở ứng dụng Bookaria"
                            className="shrink-0 rounded-full text-foreground/80 hover:text-foreground focus-visible:text-foreground data-[state=open]:bg-hover data-[state=open]:text-foreground [&_svg]:size-5"
                        >
                            <Smartphone aria-hidden="true" />
                        </Button>
                    </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent sideOffset={6}>Quét QR mở ứng dụng Bookaria</TooltipContent>
            </Tooltip>

            <PopoverContent
                align="end"
                sideOffset={10}
                collisionPadding={16}
                aria-label="Quét mã QR để mở ứng dụng Bookaria"
                className="w-76 max-w-[calc(100vw-32px)] rounded-2xl p-4"
                onCloseAutoFocus={(event) => {
                    if (preventCloseFocus) event.preventDefault();
                }}
            >
                <div className="flex flex-col items-center gap-3 text-center">
                    <div className="space-y-1">
                        <h3 className="m-0 font-semibold text-foreground text-sm">
                            Mở ứng dụng Bookaria
                        </h3>
                        <p className="m-0 text-muted-foreground text-xs leading-relaxed">
                            Quét mã QR bằng điện thoại để khám phá sách 3D, AR và lưu đọc ngoại
                            tuyến.
                        </p>
                    </div>

                    <div className="flex size-44 items-center justify-center rounded-xl border border-border bg-white p-2.5 shadow-xs">
                        {qr.isPending ? (
                            <Skeleton
                                className="size-full rounded-lg bg-neutral-200"
                                aria-label="Đang tạo mã QR"
                            />
                        ) : qr.isError ? (
                            <div className="flex flex-col items-center gap-2 px-2">
                                <p className="m-0 text-muted-foreground text-xs">
                                    Chưa tạo được mã QR.
                                </p>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="xs"
                                    onClick={() => void qr.refetch()}
                                >
                                    <RotateCcw data-icon="inline-start" aria-hidden="true" />
                                    Thử lại
                                </Button>
                            </div>
                        ) : (
                            <img
                                src={qr.data}
                                width={160}
                                height={160}
                                alt="Mã QR mở ứng dụng Bookaria"
                                className="block size-full rounded-md"
                            />
                        )}
                    </div>

                    <p className="m-0 text-[11px] text-muted-foreground leading-relaxed">
                        Cài trực tiếp từ trình duyệt — không cần App Store hay CH Play.
                    </p>

                    <div className="grid w-full grid-cols-2 gap-2 pt-0.5">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="w-full"
                            onClick={() => void copyLink()}
                        >
                            {copied ? (
                                <Check data-icon="inline-start" aria-hidden="true" />
                            ) : (
                                <Copy data-icon="inline-start" aria-hidden="true" />
                            )}
                            {copied ? 'Đã sao chép' : 'Sao chép'}
                        </Button>
                        <Button variant="default" size="sm" className="w-full" asChild>
                            <a href={url} target="_blank" rel="noopener noreferrer">
                                Mở ngay
                                <ArrowUpRight data-icon="inline-end" aria-hidden="true" />
                            </a>
                        </Button>
                    </div>
                </div>
            </PopoverContent>
        </Popover>
    );
}
