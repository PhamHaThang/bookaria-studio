import { useEffect, useId, useRef } from 'react';
import type { PageSummary } from '@/shared/contracts/dto.schema';
import { HorizontalScrollHint, useHorizontalWheelScroll } from '@/shared/ui/HorizontalWheelHint';
import { Button as PrimitiveButton } from '@/shared/ui/primitives/button';
import { Spinner } from '@/shared/ui/primitives/spinner';

export function PreviewPageStrip({
    pages,
    currentPageId,
    loading,
    onSelect,
}: {
    pages: PageSummary[];
    currentPageId: string;
    loading: boolean;
    onSelect: (id: string) => void;
}) {
    const regionRef = useRef<HTMLDivElement>(null);
    const scroll = useRef<HTMLDivElement>(null);
    const selected = useRef<HTMLButtonElement>(null);
    const scrollHintId = useId();
    useEffect(() => {
        void currentPageId;
        selected.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [currentPageId]);
    const { canScroll } = useHorizontalWheelScroll({
        scrollRef: scroll,
        wheelRef: regionRef,
    });
    const showScrollHint = canScroll || pages.length >= 2;
    return (
        <div
            ref={regionRef}
            className="pointer-events-auto w-max max-w-[min(100%,40rem)] rounded-2xl border border-border bg-surface p-2.5"
        >
            <nav
                aria-label="Các trang xem trước"
                className="flex min-w-0 max-w-full items-center gap-1"
            >
                <div
                    ref={scroll}
                    data-preview-page-scroll
                    aria-describedby={showScrollHint ? scrollHintId : undefined}
                    className="no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain p-1"
                >
                    {pages.map((page, pageIndex) => (
                        <PrimitiveButton
                            key={page.id}
                            variant="plain"
                            ref={page.id === currentPageId ? selected : undefined}
                            aria-label={`Xem trang ${pageIndex + 1}${page.title ? `: ${page.title}` : ''}`}
                            aria-current={page.id === currentPageId ? 'page' : undefined}
                            title={page.title || `Trang ${pageIndex + 1}`}
                            className="relative flex size-14 shrink-0 items-center justify-center rounded-xl border border-border bg-surface p-1 transition-[border-color,box-shadow] duration-150 hover:border-input aria-[current=page]:border-primary aria-[current=page]:ring-1 aria-[current=page]:ring-primary motion-reduce:transition-none"
                            onClick={() => onSelect(page.id)}
                        >
                            <img
                                src={page.thumbnailUrl}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                draggable={false}
                                className="size-full min-h-0 min-w-0 rounded-lg object-contain"
                            />
                            {loading && page.id === currentPageId && (
                                <span className="absolute inset-0 grid place-items-center rounded-xl bg-surface/80">
                                    <Spinner />
                                </span>
                            )}
                            <span
                                aria-hidden="true"
                                className="absolute right-0.5 bottom-0.5 rounded-sm bg-surface px-1 text-[10px] text-foreground tabular-nums leading-4"
                            >
                                {pageIndex + 1}
                            </span>
                        </PrimitiveButton>
                    ))}
                </div>
            </nav>
            <HorizontalScrollHint id={scrollHintId} visible={showScrollHint} />
        </div>
    );
}
