import { useMotionTokens, useShouldReduceMotion } from '@animate-ui/react/utils/motion';
import { ArrowUp } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Button } from './primitives/button';
import { Tooltip, TooltipContent, TooltipTrigger } from './primitives/tooltip';

const SCROLL_TOP_THRESHOLD = 240;

function scrollToTop(keyboardActivated: boolean) {
    window.scrollTo({
        top: 0,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 'instant'
            : 'smooth',
    });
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
export function FloatingScrollToTop() {
    const reduceMotion = useShouldReduceMotion();
    const { transition } = useMotionTokens();
    const [visible, setVisible] = useState(() => window.scrollY > SCROLL_TOP_THRESHOLD);

    useEffect(() => {
        const update = () => setVisible(window.scrollY > SCROLL_TOP_THRESHOLD);
        window.addEventListener('scroll', update, { passive: true });
        window.addEventListener('resize', update, { passive: true });
        update();
        return () => {
            window.removeEventListener('scroll', update);
            window.removeEventListener('resize', update);
        };
    }, []);

    if (reduceMotion) {
        return visible ? (
            <div
                data-slot="floating-scroll-to-top"
                className="fixed right-6 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-30"
            >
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
                    className="fixed right-6 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-30"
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
