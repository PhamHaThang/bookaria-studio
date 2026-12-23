import { Mouse } from 'lucide-react';
import { type RefObject, useEffect, useState } from 'react';

/**
 * Maps vertical or horizontal wheel input on `wheelRef` (falling back to `scrollRef`)
 * into horizontal scrolling on `scrollRef` and reports whether content overflows.
 */
export function useHorizontalWheelScroll({
    scrollRef,
    wheelRef,
    onScroll,
}: {
    scrollRef: RefObject<HTMLElement | null>;
    wheelRef?: RefObject<HTMLElement | null>;
    onScroll?: () => void;
}) {
    const [canScroll, setCanScroll] = useState(false);

    useEffect(() => {
        const scroll = scrollRef.current;
        if (!scroll) return;

        const update = () => {
            const next = Math.ceil(scroll.scrollWidth) > Math.ceil(scroll.clientWidth) + 1;
            setCanScroll((previous) => (previous === next ? previous : next));
        };
        update();

        const resizeObserver = new ResizeObserver(update);
        resizeObserver.observe(scroll);
        const mutationObserver = new MutationObserver(update);
        mutationObserver.observe(scroll, {
            childList: true,
            attributes: true,
            attributeFilter: ['hidden'],
        });
        window.addEventListener('resize', update);
        return () => {
            resizeObserver.disconnect();
            mutationObserver.disconnect();
            window.removeEventListener('resize', update);
        };
    }, [scrollRef]);

    useEffect(() => {
        const scroll = scrollRef.current;
        const target = wheelRef?.current ?? scroll;
        if (!scroll || !target) return;

        const handleWheel = (event: WheelEvent) => {
            if (
                event.defaultPrevented ||
                event.ctrlKey ||
                event.metaKey ||
                scroll.scrollWidth <= scroll.clientWidth
            )
                return;
            const delta =
                Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
            if (!delta) return;
            const unit =
                event.deltaMode === WheelEvent.DOM_DELTA_LINE
                    ? Number.parseFloat(getComputedStyle(scroll).lineHeight) || 16
                    : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
                      ? scroll.clientWidth
                      : 1;
            event.preventDefault();
            event.stopPropagation();
            scroll.scrollLeft += delta * unit;
            onScroll?.();
        };

        target.addEventListener('wheel', handleWheel, { passive: false });
        return () => target.removeEventListener('wheel', handleWheel);
    }, [scrollRef, wheelRef, onScroll]);

    return { canScroll };
}

export function HorizontalScrollHint({ id, visible }: { id?: string; visible: boolean }) {
    if (!visible) return null;
    return (
        <p
            id={id}
            className="m-0 flex select-none items-center justify-start gap-1.5 px-2 pt-1 text-left text-[11px] text-muted-foreground leading-4"
        >
            <Mouse className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Lăn chuột để cuộn danh sách trang</span>
        </p>
    );
}
