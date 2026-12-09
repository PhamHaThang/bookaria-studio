import {
    ArrowLeft,
    ArrowRight,
    Check,
    Keyboard,
    Lightbulb,
    ListChecks,
    Play,
    X,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/primitives/button';
import { Kbd, KbdGroup } from '@/shared/ui/primitives/kbd';
import { Separator } from '@/shared/ui/primitives/separator';
import {
    computeGuideCardPosition,
    type EditorGuideStep,
    type GuideActionId,
    type GuideRect,
    markGuideTourCompleted,
    measureGuideTarget,
} from '../model/editor-guide';

const CARD_WIDTH = 380;
const DEFAULT_CARD_HEIGHT = 272;
const ACTION_BTN_CLASS = 'h-8 min-h-8 gap-1.5 rounded-lg px-2.5 py-0 text-xs';
const ICON_BTN_CLASS = 'size-7 min-h-7 rounded-lg p-0 text-muted-foreground hover:text-foreground';

export function EditorGuideTour({
    steps,
    stepIndex,
    onStepChange,
    onClose,
    onOpenShortcuts,
    onOpenChecklist,
    onRunAction,
    returnFocus,
}: {
    steps: readonly EditorGuideStep[];
    stepIndex: number;
    onStepChange: (next: number) => void;
    onClose: () => void;
    onOpenShortcuts?: () => void;
    onOpenChecklist?: () => void;
    onRunAction?: (action: GuideActionId) => void;
    returnFocus: HTMLElement | null;
}) {
    const reducedMotion = useReducedMotion();
    const maskId = useId();
    const cardRef = useRef<HTMLDivElement>(null);
    const step = steps[stepIndex] ?? steps[0];
    const isFirst = stepIndex <= 0;
    const isLast = stepIndex >= steps.length - 1;
    const [targetRect, setTargetRect] = useState<GuideRect | null>(null);
    const [cardHeight, setCardHeight] = useState(DEFAULT_CARD_HEIGHT);
    const [viewport, setViewport] = useState(() => ({
        width: typeof window === 'undefined' ? 1280 : window.innerWidth,
        height: typeof window === 'undefined' ? 800 : window.innerHeight,
    }));

    const finish = useCallback(
        (completed = false) => {
            if (completed) markGuideTourCompleted();
            onClose();
            if (returnFocus?.isConnected) {
                window.requestAnimationFrame(() => returnFocus.focus({ preventScroll: true }));
            }
        },
        [onClose, returnFocus],
    );

    const goPrev = useCallback(() => {
        if (stepIndex > 0) onStepChange(stepIndex - 1);
    }, [onStepChange, stepIndex]);

    const goNext = useCallback(() => {
        if (stepIndex < steps.length - 1) onStepChange(stepIndex + 1);
        else finish(true);
    }, [finish, onStepChange, stepIndex, steps.length]);

    const syncGeometry = useCallback(() => {
        if (!step) return;
        setViewport({ width: window.innerWidth, height: window.innerHeight });
        setTargetRect(measureGuideTarget(step.selector, step.padding ?? 6));
        if (cardRef.current) {
            const measured = cardRef.current.getBoundingClientRect().height;
            if (measured > 0) setCardHeight(measured);
        }
    }, [step]);

    useLayoutEffect(() => {
        syncGeometry();
        const frame = window.requestAnimationFrame(syncGeometry);
        // Re-measure after the left sidebar finishes its 240ms expand/collapse transition.
        const settledTimer = window.setTimeout(syncGeometry, 270);
        window.addEventListener('resize', syncGeometry);
        window.addEventListener('scroll', syncGeometry, true);
        const resizeObserver =
            typeof ResizeObserver !== 'undefined' && cardRef.current
                ? new ResizeObserver(syncGeometry)
                : null;
        if (resizeObserver && cardRef.current) resizeObserver.observe(cardRef.current);
        return () => {
            window.cancelAnimationFrame(frame);
            window.clearTimeout(settledTimer);
            window.removeEventListener('resize', syncGeometry);
            window.removeEventListener('scroll', syncGeometry, true);
            resizeObserver?.disconnect();
        };
    }, [syncGeometry]);

    useEffect(() => {
        cardRef.current?.focus({ preventScroll: true });
    }, []);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                finish(false);
            } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                goNext();
            } else if (event.key === 'ArrowLeft') {
                event.preventDefault();
                goPrev();
            }
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [finish, goNext, goPrev]);

    if (!step) return null;

    const actualWidth = Math.min(CARD_WIDTH, Math.max(280, viewport.width - 32));
    const position = computeGuideCardPosition(
        targetRect,
        { width: actualWidth, height: cardHeight },
        viewport,
        step.placement,
    );

    const motionTransition = reducedMotion
        ? { duration: 0 }
        : { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const };

    const quickActionId = step.actionId;

    return createPortal(
        <div className="fixed inset-0 z-[60]" data-editor-guide-tour>
            <button
                type="button"
                tabIndex={-1}
                aria-label="Đóng hướng dẫn"
                onClick={() => finish(false)}
                className="fixed inset-0 cursor-default border-0 bg-transparent p-0"
            />
            {/* Dimmed backdrop with smooth rounded spotlight cutout */}
            <svg
                aria-hidden="true"
                className="pointer-events-none fixed inset-0 size-full"
                width={viewport.width}
                height={viewport.height}
            >
                <defs>
                    <mask id={maskId}>
                        <rect width="100%" height="100%" fill="white" />
                        {targetRect && (
                            <motion.rect
                                initial={false}
                                animate={{
                                    x: targetRect.left,
                                    y: targetRect.top,
                                    width: targetRect.width,
                                    height: targetRect.height,
                                }}
                                transition={motionTransition}
                                rx={12}
                                ry={12}
                                fill="black"
                            />
                        )}
                    </mask>
                </defs>
                <rect
                    width="100%"
                    height="100%"
                    fill="rgba(15, 15, 18, 0.54)"
                    mask={`url(#${maskId})`}
                />
            </svg>

            {/* Crisp neutral spotlight focus ring */}
            {targetRect && (
                <motion.div
                    aria-hidden="true"
                    initial={false}
                    animate={{
                        left: targetRect.left,
                        top: targetRect.top,
                        width: targetRect.width,
                        height: targetRect.height,
                    }}
                    transition={motionTransition}
                    className="pointer-events-none fixed rounded-xl ring-2 ring-primary ring-offset-2 ring-offset-surface/90"
                />
            )}

            {/* Interactive step card matching Bookaria dialog & popover surfaces */}
            <motion.div
                ref={cardRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="editor-guide-title"
                aria-describedby="editor-guide-description"
                tabIndex={-1}
                initial={reducedMotion ? false : { opacity: 0, scale: 0.97 }}
                animate={{
                    opacity: 1,
                    scale: 1,
                    left: position.left,
                    top: position.top,
                }}
                transition={motionTransition}
                style={{ width: actualWidth }}
                className="fixed overflow-hidden rounded-2xl border border-border bg-surface text-foreground shadow-[var(--shadow-popover)] outline-none"
                onClick={(event) => event.stopPropagation()}
            >
                {/* Top bar */}
                <div className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-2.5">
                    <div className="flex items-center gap-2">
                        <span className="inline-flex h-5 items-center rounded-md bg-selected/80 px-2 font-medium text-[11px] text-foreground leading-none">
                            {step.badge}
                        </span>
                        <span className="font-medium text-muted-foreground text-xs tabular-nums">
                            {stepIndex + 1} / {steps.length}
                        </span>
                    </div>
                    <div className="flex items-center gap-0.5">
                        {onOpenChecklist && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="h-7 min-h-7 gap-1.5 rounded-lg px-2 py-0 text-muted-foreground text-xs hover:text-foreground"
                                onClick={() => {
                                    onClose();
                                    onOpenChecklist();
                                }}
                                title="Chuyển sang Checklist thực hành"
                            >
                                <ListChecks
                                    className="size-3.5"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                />
                                Checklist
                            </Button>
                        )}
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            className={ICON_BTN_CLASS}
                            aria-label="Đóng hướng dẫn"
                            title="Đóng (Esc)"
                            onClick={() => finish(false)}
                        >
                            <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                    </div>
                </div>

                {/* Body */}
                <div className="px-4 pb-4">
                    <motion.div
                        key={step.id}
                        initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={reducedMotion ? { duration: 0 } : { duration: 0.16 }}
                    >
                        <h2
                            id="editor-guide-title"
                            className="m-0 font-semibold text-[15px] text-foreground leading-snug"
                        >
                            {step.title}
                        </h2>
                        <p
                            id="editor-guide-description"
                            className="mt-1.5 mb-0 text-[13px] text-muted-foreground leading-relaxed"
                        >
                            {step.description}
                        </p>

                        {step.tip && (
                            <div className="mt-3 flex items-start gap-2 rounded-xl border border-border/80 bg-muted/60 px-3 py-2 text-muted-foreground text-xs leading-relaxed">
                                <Lightbulb
                                    className="mt-0.5 size-3.5 shrink-0 text-foreground/75"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                />
                                <span>{step.tip}</span>
                            </div>
                        )}

                        {(quickActionId && onRunAction && step.actionLabel) ||
                        (step.showShortcutsAction && onOpenShortcuts) ? (
                            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                                {quickActionId && onRunAction && step.actionLabel && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="xs"
                                        className={ACTION_BTN_CLASS}
                                        onClick={() => {
                                            onClose();
                                            onRunAction(quickActionId);
                                        }}
                                    >
                                        <Play
                                            className="size-3.5"
                                            strokeWidth={1.75}
                                            aria-hidden="true"
                                        />
                                        {step.actionLabel}
                                    </Button>
                                )}
                                {step.showShortcutsAction && onOpenShortcuts && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="xs"
                                        className={ACTION_BTN_CLASS}
                                        onClick={() => {
                                            onClose();
                                            onOpenShortcuts();
                                        }}
                                    >
                                        <Keyboard
                                            className="size-3.5"
                                            strokeWidth={1.75}
                                            aria-hidden="true"
                                        />
                                        Xem bảng phím tắt
                                    </Button>
                                )}
                            </div>
                        ) : null}
                    </motion.div>

                    {/* Clickable monochrome step rail */}
                    <div
                        className="mt-4 flex items-center gap-1.5"
                        role="tablist"
                        aria-label="Chọn bước hướng dẫn"
                    >
                        {steps.map((item, idx) => {
                            const active = idx === stepIndex;
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    aria-label={`Bước ${idx + 1}: ${item.title}`}
                                    title={`Bước ${idx + 1}: ${item.title}`}
                                    onClick={() => onStepChange(idx)}
                                    className={cn(
                                        'h-1.5 rounded-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                        active
                                            ? 'flex-1 bg-foreground'
                                            : idx < stepIndex
                                              ? 'w-4 bg-foreground/35 hover:bg-foreground/60'
                                              : 'w-2.5 bg-border hover:bg-muted-foreground/45',
                                    )}
                                />
                            );
                        })}
                    </div>
                </div>

                <Separator />

                {/* Footer */}
                <div className="flex items-center justify-between gap-2 bg-muted/35 px-4 py-2.5">
                    <div className="flex items-center gap-2">
                        {isFirst ? (
                            <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className={cn(
                                    ACTION_BTN_CLASS,
                                    'text-muted-foreground hover:text-foreground',
                                )}
                                onClick={() => finish(false)}
                            >
                                Bỏ qua
                            </Button>
                        ) : (
                            <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                className={cn(ACTION_BTN_CLASS, 'bg-surface')}
                                onClick={goPrev}
                            >
                                <ArrowLeft
                                    className="size-3.5"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                />
                                Quay lại
                            </Button>
                        )}
                    </div>

                    <div className="flex items-center gap-2.5">
                        <KbdGroup className="hidden text-muted-foreground sm:inline-flex">
                            <Kbd>←</Kbd>
                            <Kbd>→</Kbd>
                        </KbdGroup>
                        <Button
                            type="button"
                            size="xs"
                            className={cn(ACTION_BTN_CLASS, 'px-3!')}
                            onClick={goNext}
                        >
                            {isLast ? (
                                <>
                                    <Check
                                        className="size-3.5"
                                        strokeWidth={1.75}
                                        aria-hidden="true"
                                    />
                                    Hoàn tất
                                </>
                            ) : (
                                <>
                                    Tiếp theo
                                    <ArrowRight
                                        className="size-3.5"
                                        strokeWidth={1.75}
                                        aria-hidden="true"
                                    />
                                </>
                            )}
                        </Button>
                    </div>
                </div>
            </motion.div>
        </div>,
        document.body,
    );
}
