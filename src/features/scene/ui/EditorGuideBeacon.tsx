import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    computeGuideCardPosition,
    type GuideBeaconTarget,
    type GuideRect,
    measureGuideTarget,
} from '../model/editor-guide';

const LABEL_MAX_WIDTH = 272;
const LABEL_HEIGHT = 34;
const AUTO_DISMISS_MS = 4500;

/**
 * Vòng sáng nhấn không chặn thao tác (non-blocking beacon) dùng bảng màu trung tính của Bookaria
 * để nổi bật rõ trên cả nền sáng và nền tối.
 */
export function EditorGuideBeacon({
    target,
    onDismiss,
}: {
    target: GuideBeaconTarget | null;
    onDismiss: () => void;
}) {
    const reducedMotion = useReducedMotion();
    const [rect, setRect] = useState<GuideRect | null>(null);
    const [viewport, setViewport] = useState(() => ({
        width: typeof window === 'undefined' ? 1280 : window.innerWidth,
        height: typeof window === 'undefined' ? 800 : window.innerHeight,
    }));

    const sync = useCallback(() => {
        if (!target) {
            setRect(null);
            return;
        }
        setViewport({ width: window.innerWidth, height: window.innerHeight });
        setRect(measureGuideTarget(target.selector, target.padding ?? 6));
    }, [target]);

    useLayoutEffect(() => {
        if (!target) {
            setRect(null);
            return;
        }
        sync();
        const frame = window.requestAnimationFrame(sync);
        const settledTimer = window.setTimeout(sync, 270);
        window.addEventListener('resize', sync);
        window.addEventListener('scroll', sync, true);
        return () => {
            window.cancelAnimationFrame(frame);
            window.clearTimeout(settledTimer);
            window.removeEventListener('resize', sync);
            window.removeEventListener('scroll', sync, true);
        };
    }, [sync, target]);

    useEffect(() => {
        if (!target) return;
        const timer = window.setTimeout(onDismiss, AUTO_DISMISS_MS);
        const dismissOnPointer = (event: PointerEvent) => {
            const node = event.target as HTMLElement | null;
            if (node?.closest('[data-editor-guide-dock]')) return;
            onDismiss();
        };
        const dismissOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onDismiss();
        };
        window.addEventListener('pointerdown', dismissOnPointer, true);
        window.addEventListener('keydown', dismissOnEscape, true);
        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('pointerdown', dismissOnPointer, true);
            window.removeEventListener('keydown', dismissOnEscape, true);
        };
    }, [onDismiss, target]);

    if (typeof document === 'undefined') return null;

    const labelPos =
        target && rect
            ? computeGuideCardPosition(
                  rect,
                  { width: LABEL_MAX_WIDTH, height: LABEL_HEIGHT },
                  viewport,
                  target.placement,
                  10,
                  12,
              )
            : null;

    return createPortal(
        <AnimatePresence>
            {target && rect && labelPos && (
                <div
                    key={target.id}
                    aria-hidden="true"
                    data-editor-guide-beacon
                    className="pointer-events-none fixed inset-0 z-[55]"
                >
                    <motion.div
                        initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
                        animate={{
                            opacity: 1,
                            scale: 1,
                            left: rect.left,
                            top: rect.top,
                            width: rect.width,
                            height: rect.height,
                        }}
                        exit={reducedMotion ? undefined : { opacity: 0, scale: 0.98 }}
                        transition={
                            reducedMotion
                                ? { duration: 0 }
                                : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
                        }
                        className="fixed rounded-xl ring-2 ring-foreground ring-offset-2 ring-offset-surface/90"
                    >
                        {!reducedMotion && (
                            <motion.span
                                initial={{ opacity: 0.5, scale: 1 }}
                                animate={{ opacity: 0, scale: 1.07 }}
                                transition={{
                                    duration: 1.35,
                                    repeat: Number.POSITIVE_INFINITY,
                                    ease: 'easeOut',
                                }}
                                className="absolute -inset-1 rounded-[14px] border-2 border-foreground/70"
                            />
                        )}
                    </motion.div>

                    <motion.div
                        initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0, left: labelPos.left, top: labelPos.top }}
                        exit={reducedMotion ? undefined : { opacity: 0, y: 4 }}
                        transition={
                            reducedMotion
                                ? { duration: 0 }
                                : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
                        }
                        style={{ maxWidth: LABEL_MAX_WIDTH }}
                        className="fixed flex items-center gap-2 rounded-lg border border-white/10 bg-surface-dark px-3 py-1.5 font-medium text-on-dark text-xs shadow-[var(--shadow-popover)]"
                    >
                        <span className="size-1.5 shrink-0 rounded-full bg-on-dark" />
                        <span className="truncate">{target.label}</span>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>,
        document.body,
    );
}
