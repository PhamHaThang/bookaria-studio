import { cn } from '@/shared/lib/cn';
import { Button } from './Button';
import { Spinner } from './primitives/spinner';

export interface LoadMoreButtonProps {
    hasMore: boolean;
    loading: boolean;
    loadedCount: number;
    totalCount?: number;
    label?: string;
    unit?: string;
    error?: boolean;
    onLoadMore: () => void;
    className?: string;
}

export function LoadMoreButton({
    hasMore,
    loading,
    loadedCount,
    totalCount,
    label = 'Xem thêm',
    unit,
    error = false,
    onLoadMore,
    className,
}: LoadMoreButtonProps) {
    if (!hasMore) return null;

    return (
        <div className={cn('mt-8 flex flex-col items-center gap-2', className)}>
            <Button
                type="button"
                variant="outline"
                disabled={loading}
                aria-busy={loading || undefined}
                className="min-w-44 rounded-full"
                onClick={onLoadMore}
            >
                {loading && <Spinner data-icon="inline-start" aria-hidden="true" />}
                {loading ? 'Đang tải thêm…' : error ? 'Thử tải thêm lại' : label}
            </Button>
            {totalCount !== undefined && totalCount > 0 && (
                <p className="m-0 text-muted-foreground text-xs tabular-nums">
                    Đang hiển thị {loadedCount.toLocaleString('vi-VN')} /{' '}
                    {totalCount.toLocaleString('vi-VN')}
                    {unit ? ` ${unit}` : ''}
                </p>
            )}
        </div>
    );
}
