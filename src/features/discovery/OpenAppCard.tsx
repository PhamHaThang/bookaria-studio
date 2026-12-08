import { ArrowUpRight, Check, Copy, RotateCcw } from 'lucide-react';
import { useOpenAppQr } from '@/features/discovery/useOpenAppQr';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/Button';
import { Skeleton } from '@/shared/ui/primitives/skeleton';

interface OpenAppCardProps {
    headingId?: string;
    headingLevel?: 'h2' | 'h3';
    className?: string;
}

export function OpenAppCard({
    headingId = 'app-heading',
    headingLevel = 'h2',
    className,
}: OpenAppCardProps) {
    const { url, qr, copied, copyLink } = useOpenAppQr();
    const Heading = headingLevel;

    return (
        <div
            data-theme-scope="dark"
            className={cn(
                'rounded-2xl border border-border bg-surface-dark p-6 text-foreground sm:rounded-3xl sm:p-8',
                className,
            )}
        >
            <div className="grid items-center gap-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-8">
                <div className="flex min-w-0 flex-col items-start">
                    <Heading
                        id={headingId}
                        className="m-0 text-balance font-semibold text-xl leading-snug tracking-tight sm:text-2xl"
                    >
                        Quét mã để mở ứng dụng trên điện thoại
                    </Heading>
                    <p className="m-0 mt-2 max-w-[48ch] text-pretty text-muted-foreground text-sm leading-relaxed">
                        Khám phá sách 3D, quét AR và lưu đọc ngoại tuyến. Có thể thêm trực tiếp ra
                        màn hình chính mà không cần App Store hay CH Play.
                    </p>
                    <div className="mt-5 flex w-full flex-col gap-2.5 min-[420px]:flex-row min-[420px]:flex-wrap min-[420px]:items-center">
                        <Button size="sm" asChild className="whitespace-nowrap max-[419px]:w-full">
                            <a href={url} target="_blank" rel="noopener noreferrer">
                                Mở ứng dụng
                                <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
                            </a>
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="whitespace-nowrap max-[419px]:w-full"
                            onClick={() => void copyLink()}
                        >
                            {copied ? (
                                <Check aria-hidden="true" data-icon="inline-start" />
                            ) : (
                                <Copy aria-hidden="true" data-icon="inline-start" />
                            )}
                            {copied ? 'Đã sao chép' : 'Sao chép liên kết'}
                        </Button>
                    </div>
                </div>

                <div className="flex flex-col items-center gap-2 max-sm:pt-2">
                    <div className="flex size-32 items-center justify-center rounded-2xl bg-white p-2 sm:size-36">
                        {qr.isPending ? (
                            <Skeleton
                                className="size-full rounded-lg bg-neutral-200"
                                aria-label="Đang tạo mã QR mở ứng dụng"
                            />
                        ) : qr.isError ? (
                            <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() => void qr.refetch()}
                            >
                                <RotateCcw aria-hidden="true" data-icon="inline-start" />
                                Thử lại
                            </Button>
                        ) : (
                            <img
                                src={qr.data}
                                width={128}
                                height={128}
                                alt="Mã QR mở ứng dụng Bookaria trên điện thoại"
                                className="block size-full rounded-md"
                            />
                        )}
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                        Quét bằng camera điện thoại
                    </span>
                </div>
            </div>
        </div>
    );
}
