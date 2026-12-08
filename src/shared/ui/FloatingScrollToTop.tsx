import { useMotionTokens, useShouldReduceMotion } from '@animate-ui/react/utils/motion';
import { ArrowUp } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Button } from './primitives/button';
import { Tooltip, TooltipContent, TooltipTrigger } from './primitives/tooltip';

const SCROLL_TOP_THRESHOLD = 240;
export const SCROLL_TO_TOP_EVENT = 'bookaria:scroll-to-top';

interface StickyDeadZone {
    start: number;
    end: number;
}

let activeScrollCleanup: (() => void) | null = null;

function findStickyDeadZone(startY: number): StickyDeadZone | null {
    const track = document.querySelector<HTMLElement>('[data-scroll-skip-track]');
    const sticky = track?.querySelector<HTMLElement>('[data-scroll-skip-sticky]');
    if (!track || !sticky) return null;

    const style = getComputedStyle(sticky);
    if (style.position !== 'sticky') return null;

    const stickyTop = Number.parseFloat(style.top) || 0;
    const trackRect = track.getBoundingClientRect();
    const stickyHeight = sticky.getBoundingClientRect().height;
    const start = Math.max(0, Math.round(trackRect.top + startY - stickyTop));
    const end = Math.max(start, Math.round(trackRect.bottom + startY - stickyHeight - stickyTop));

    if (end - start <= 16 || startY <= start) return null;
    return { start, end };
}

function animateScrollToTopSkippingZone(startY: number, zone: StickyDeadZone) {
    activeScrollCleanup?.();

    const gap = zone.end - zone.start;
    const virtualStart = startY >= zone.end ? startY - gap : zone.start;
    const duration = Math.min(720, Math.max(420, virtualStart * 0.2));
    const startedAt = performance.now();
    let rafId = 0;

    const cleanup = () => {
        if (rafId) cancelAnimationFrame(rafId);
        window.removeEventListener('wheel', cleanup);
        window.removeEventListener('touchstart', cleanup);
        window.removeEventListener('keydown', onKeyDown);
        if (activeScrollCleanup === cleanup) activeScrollCleanup = null;
    };

    const onKeyDown = (event: KeyboardEvent) => {
        if (
            event.key === 'ArrowUp' ||
            event.key === 'ArrowDown' ||
            event.key === 'PageUp' ||
            event.key === 'PageDown' ||
            event.key === 'Home' ||
            event.key === 'End' ||
            event.key === ' '
        ) {
            cleanup();
        }
    };

    activeScrollCleanup = cleanup;
    window.addEventListener('wheel', cleanup, { passive: true });
    window.addEventListener('touchstart', cleanup, { passive: true });
    window.addEventListener('keydown', onKeyDown, { passive: true });

    const tick = (now: number) => {
        const elapsed = Math.min(1, (now - startedAt) / duration);
        // Smooth ease-out cubic curve across the visible scroll distance (excluding sticky hold).
        const eased = 1 - (1 - elapsed) ** 3;
        const virtualY = virtualStart * (1 - eased);
        const nextY = virtualY > zone.start ? virtualY + gap : virtualY;
        window.scrollTo(0, Math.max(0, Math.round(nextY)));

        if (elapsed < 1) {
            rafId = requestAnimationFrame(tick);
        } else {
            window.scrollTo(0, 0);
            cleanup();
        }
    };

    rafId = requestAnimationFrame(tick);
}

function scrollToTop(keyboardActivated: boolean) {
    activeScrollCleanup?.();
    window.dispatchEvent(new CustomEvent(SCROLL_TO_TOP_EVENT));

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
        window.scrollTo({ top: 0, behavior: 'instant' });
    } else {
        const startY = window.scrollY;
        const zone = findStickyDeadZone(startY);
        if (zone) {
            animateScrollToTopSkippingZone(startY, zone);
        } else {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }

    if (keyboardActivated) {
        document
            .querySelector<HTMLElement>('header a[href="/"], #main')
            ?.focus({ preventScroll: true });
    }
}

function ScrollToTopButton() {
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    data-slot="scroll-to-top"
                    className="size-11 rounded-[9999px] bg-surface shadow-[var(--shadow-popover)] hover:not-disabled:bg-hover active:not-disabled:bg-hover"
                    aria-label="Về đầu trang"
                    onClick={(event) => scrollToTop(event.detail === 0)}
                >
                    <ArrowUp aria-hidden="true" />
                </Button>
            </TooltipTrigger>
            <TooltipContent side="left" sideOffset={8}>
                Về đầu trang
            </TooltipContent>
        </Tooltip>
    );
}

/** Floating back-to-top button shown in the bottom-right corner after scrolling down. */
export function FloatingScrollToTop({ liftOnMobile = false }: { liftOnMobile?: boolean } = {}) {
    const reduceMotion = useShouldReduceMotion();
    const { transition } = useMotionTokens();
    const [visible, setVisible] = useState(() => window.scrollY > SCROLL_TOP_THRESHOLD);
    const positionClass = cn(
        'fixed right-6 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-30',
        liftOnMobile && 'max-sm:right-4 max-sm:bottom-[calc(5rem+env(safe-area-inset-bottom))]',
    );

    useEffect(() => {
        const update = () => setVisible(window.scrollY > SCROLL_TOP_THRESHOLD);
        window.addEventListener('scroll', update, { passive: true });
        window.addEventListener('resize', update, { passive: true });
        update();
        return () => {
            window.removeEventListener('scroll', update);
            window.removeEventListener('resize', update);
            activeScrollCleanup?.();
        };
    }, []);

    if (reduceMotion) {
        return visible ? (
            <div data-slot="floating-scroll-to-top" className={positionClass}>
                <ScrollToTopButton />
            </div>
        ) : null;
    }

    return (
        <AnimatePresence initial={false}>
            {visible && (
                <motion.div
                    key="floating-scroll-to-top"
                    data-slot="floating-scroll-to-top"
                    className={positionClass}
                    initial={{ opacity: 0, scale: 0.85, y: 8 }}
                    animate={{ opacity: 1, scale: 1, y: 0, pointerEvents: 'auto' }}
                    exit={{ opacity: 0, scale: 0.85, y: 8, pointerEvents: 'none' }}
                    transition={transition.fade}
                >
                    <ScrollToTopButton />
                </motion.div>
            )}
        </AnimatePresence>
    );
}
