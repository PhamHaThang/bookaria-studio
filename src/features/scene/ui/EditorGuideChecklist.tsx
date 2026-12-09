import {
    ArrowRight,
    Check,
    CheckCircle2,
    ChevronRight,
    CircleHelp,
    Compass,
    Keyboard,
    LocateFixed,
    Minus,
    X,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/primitives/button';
import { Separator } from '@/shared/ui/primitives/separator';
import {
    type ChecklistProgressInput,
    type ChecklistStepId,
    type ChecklistStepState,
    evaluateChecklist,
    type GuideActionId,
    type GuideBeaconTarget,
    type GuideDockMode,
} from '../model/editor-guide';

const ACTION_BTN_CLASS = 'h-7 min-h-7! gap-1.5 rounded-lg! px-2.5! py-0! text-xs!';
const ICON_BTN_CLASS =
    'size-7 min-h-7! rounded-lg! p-0! text-muted-foreground hover:text-foreground';
const BADGE_BASE_CLASS =
    'inline-flex h-5 shrink-0 items-center justify-center rounded-md px-2 font-medium text-[11px] leading-none';

function ProgressRing({ completed, total }: { completed: number; total: number }) {
    const size = 18;
    const stroke = 2.25;
    const radius = (size - stroke) / 2;
    const circumference = 2 * Math.PI * radius;
    const ratio = total > 0 ? completed / total : 0;
    const dashOffset = circumference * (1 - ratio);

    return (
        <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            className="shrink-0 -rotate-90"
            aria-hidden="true"
        >
            <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth={stroke}
                className="text-border"
            />
            <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="text-foreground transition-[stroke-dashoffset] duration-300 ease-out"
            />
        </svg>
    );
}

/**
 * Trung tâm hướng dẫn kết hợp (Hybrid In-app Guidance) đồng bộ theo ngôn ngữ thiết kế Bookaria:
 * - Dạng thu gọn (pill): khớp hình thái rounded-xl & shadow của SceneCanvasToolbar ở góc dưới trái.
 * - Dạng mở rộng (expanded): khớp bề mặt SceneObjectsPanel với thanh tiến độ 5 đoạn trung tính,
 *   nút thao tác trực tiếp, nút "Chỉ vị trí" (beacon) và lối vào Spotlight Tour + Phím tắt.
 */
export function EditorGuideChecklist({
    mode,
    progress,
    hidden,
    onModeChange,
    onDismiss,
    onStartTour,
    onOpenShortcuts,
    onRunAction,
    onLocate,
}: {
    mode: GuideDockMode;
    progress: ChecklistProgressInput;
    hidden?: boolean;
    onModeChange: (next: GuideDockMode) => void;
    onDismiss: () => void;
    onStartTour: () => void;
    onOpenShortcuts: () => void;
    onRunAction: (action: GuideActionId) => void;
    onLocate: (target: GuideBeaconTarget) => void;
}) {
    const reducedMotion = useReducedMotion();
    const checklist = evaluateChecklist(progress);
    const [openStepId, setOpenStepId] = useState<ChecklistStepId | null>(
        checklist.nextStepId ?? 'create-page',
    );
    const prevNextRef = useRef<ChecklistStepId | null>(checklist.nextStepId);

    useEffect(() => {
        if (checklist.nextStepId !== prevNextRef.current) {
            prevNextRef.current = checklist.nextStepId;
            setOpenStepId(checklist.nextStepId);
        }
    }, [checklist.nextStepId]);

    useEffect(() => {
        if (hidden || mode !== 'expanded') return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            if (
                document.querySelector(
                    '[role="dialog"],[role="alertdialog"],[role="menu"],[data-editor-guide-tour]',
                )
            ) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            onModeChange('pill');
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [hidden, mode, onModeChange]);

    const visible = !hidden && mode !== 'hidden';

    const morphTransition = reducedMotion
        ? { duration: 0 }
        : {
              layout: { type: 'spring' as const, stiffness: 420, damping: 34, mass: 0.85 },
              opacity: { duration: 0.16 },
              scale: { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const },
              y: { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const },
          };

    const handleStepLocate = (step: ChecklistStepState) => {
        onLocate({
            id: `${step.id}:${Date.now()}`,
            selector: step.beaconSelector,
            label: step.beaconLabel,
            placement: step.beaconPlacement,
            expandSidebar: step.expandSidebar,
            padding: 6,
        });
    };

    const remainingCount = checklist.totalCount - checklist.completedCount;

    return (
        <div
            data-editor-guide-dock
            className="pointer-events-none absolute bottom-[calc(var(--canvas-hints-height,2.5rem)_+_16px)] left-[18px] z-25 translate-x-[var(--sidebar-toolbar-offset,0px)] transition-[translate] duration-(--sidebar-motion-duration) ease-(--sidebar-motion-ease) motion-reduce:transition-none"
        >
            <AnimatePresence>
                {visible && (
                    <motion.div
                        key="guide-shell"
                        layout={!reducedMotion}
                        initial={reducedMotion ? false : { opacity: 0, y: 8, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={reducedMotion ? undefined : { opacity: 0, y: 6, scale: 0.96 }}
                        transition={morphTransition}
                        style={{ transformOrigin: 'bottom left' }}
                        className={cn(
                            'pointer-events-auto overflow-hidden border border-border bg-surface text-foreground',
                            mode === 'pill'
                                ? 'rounded-xl p-1 shadow-[0_4px_14px_#00000014]'
                                : 'flex max-h-[min(548px,calc(100dvh_-_152px))] w-[min(376px,calc(100vw_-_112px))] flex-col rounded-2xl shadow-[var(--shadow-popover)]',
                        )}
                    >
                        <AnimatePresence mode="popLayout" initial={false}>
                            {mode === 'pill' ? (
                                <motion.div
                                    key="pill"
                                    layout="position"
                                    initial={reducedMotion ? false : { opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    exit={reducedMotion ? undefined : { opacity: 0 }}
                                    transition={
                                        reducedMotion ? { duration: 0 } : { duration: 0.14 }
                                    }
                                    className="flex items-center"
                                >
                                    <button
                                        type="button"
                                        onClick={() => onModeChange('expanded')}
                                        className="flex h-8 items-center gap-2 rounded-lg pr-1.5 pl-2 text-left font-medium text-[13px] text-foreground transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        aria-label={`Mở hướng dẫn tạo sách, đã hoàn thành ${checklist.completedCount} trên ${checklist.totalCount} bước`}
                                    >
                                        {checklist.allDone ? (
                                            <CheckCircle2
                                                className="size-4 shrink-0 text-foreground"
                                                strokeWidth={2}
                                                aria-hidden="true"
                                            />
                                        ) : (
                                            <ProgressRing
                                                completed={checklist.completedCount}
                                                total={checklist.totalCount}
                                            />
                                        )}
                                        <span className="whitespace-nowrap">Hướng dẫn</span>
                                        <span
                                            className={cn(
                                                BADGE_BASE_CLASS,
                                                'tabular-nums',
                                                checklist.allDone
                                                    ? 'bg-primary text-primary-foreground'
                                                    : 'bg-selected/80 text-foreground',
                                            )}
                                        >
                                            {checklist.completedCount}/{checklist.totalCount}
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={onDismiss}
                                        aria-label="Ẩn thanh hướng dẫn"
                                        title="Ẩn (mở lại ở mục Hướng dẫn bên trái)"
                                        className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        <X
                                            className="size-3.5"
                                            strokeWidth={1.75}
                                            aria-hidden="true"
                                        />
                                    </button>
                                </motion.div>
                            ) : (
                                <motion.section
                                    key="expanded"
                                    layout="position"
                                    aria-labelledby="editor-guide-checklist-heading"
                                    initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={reducedMotion ? undefined : { opacity: 0, y: 4 }}
                                    transition={
                                        reducedMotion
                                            ? { duration: 0 }
                                            : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
                                    }
                                    className="flex min-h-0 w-[min(376px,calc(100vw_-_112px))] flex-col"
                                >
                                    {/* Header */}
                                    <div className="shrink-0 px-4 pt-3.5 pb-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <h2
                                                id="editor-guide-checklist-heading"
                                                className="m-0 flex min-w-0 items-center gap-2 font-semibold text-foreground text-sm leading-snug"
                                            >
                                                <CircleHelp
                                                    className="size-4 shrink-0 text-muted-foreground"
                                                    strokeWidth={1.75}
                                                    aria-hidden="true"
                                                />
                                                <span className="truncate">
                                                    Hướng dẫn tạo sách AR
                                                </span>
                                            </h2>
                                            <div className="flex shrink-0 items-center gap-0.5">
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon-xs"
                                                    className={ICON_BTN_CLASS}
                                                    aria-label="Thu gọn hướng dẫn"
                                                    title="Thu gọn (Esc)"
                                                    onClick={() => onModeChange('pill')}
                                                >
                                                    <Minus
                                                        className="size-3.5"
                                                        strokeWidth={1.75}
                                                        aria-hidden="true"
                                                    />
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon-xs"
                                                    className={ICON_BTN_CLASS}
                                                    aria-label="Đóng hướng dẫn"
                                                    title="Đóng (mở lại ở mục Hướng dẫn)"
                                                    onClick={onDismiss}
                                                >
                                                    <X
                                                        className="size-3.5"
                                                        strokeWidth={1.75}
                                                        aria-hidden="true"
                                                    />
                                                </Button>
                                            </div>
                                        </div>

                                        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                                            <p className="m-0 text-muted-foreground">
                                                {checklist.allDone
                                                    ? 'Đã hoàn thành quy trình cơ bản'
                                                    : `Còn ${remainingCount} bước để hoàn thiện sách`}
                                            </p>
                                            <span
                                                className={cn(
                                                    BADGE_BASE_CLASS,
                                                    'tabular-nums',
                                                    checklist.allDone
                                                        ? 'bg-primary text-primary-foreground'
                                                        : 'bg-selected/80 text-foreground',
                                                )}
                                            >
                                                {checklist.completedCount}/{checklist.totalCount}
                                            </span>
                                        </div>

                                        {/* Segmented 5-step progress track */}
                                        <div
                                            className="mt-2.5 grid grid-cols-5 gap-1.5"
                                            role="progressbar"
                                            aria-valuenow={checklist.completedCount}
                                            aria-valuemin={0}
                                            aria-valuemax={checklist.totalCount}
                                            aria-label="Tiến độ tạo sách"
                                        >
                                            {checklist.steps.map((step) => {
                                                const isNext = checklist.nextStepId === step.id;
                                                return (
                                                    <span
                                                        key={step.id}
                                                        className={cn(
                                                            'h-1.5 rounded-full transition-colors duration-300',
                                                            step.done
                                                                ? 'bg-foreground'
                                                                : isNext
                                                                  ? 'bg-foreground/30'
                                                                  : 'bg-border',
                                                        )}
                                                    />
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <Separator />

                                    {/* Checklist items */}
                                    <ol className="m-0 flex min-h-0 flex-1 list-none flex-col gap-1 overflow-y-auto overscroll-contain p-2 [scrollbar-width:thin]">
                                        {checklist.steps.map((step, index) => {
                                            const isOpen = openStepId === step.id;
                                            const isNext = checklist.nextStepId === step.id;
                                            const actionId = step.actionId;
                                            const secondaryActionId = step.secondaryActionId;
                                            return (
                                                <li
                                                    key={step.id}
                                                    className={cn(
                                                        'rounded-xl border transition-colors duration-150',
                                                        isOpen
                                                            ? 'border-border bg-muted/55'
                                                            : 'border-transparent hover:bg-hover/70',
                                                    )}
                                                >
                                                    <button
                                                        type="button"
                                                        aria-expanded={isOpen}
                                                        onClick={() =>
                                                            setOpenStepId(isOpen ? null : step.id)
                                                        }
                                                        className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                    >
                                                        <span
                                                            className={cn(
                                                                'flex size-5 shrink-0 items-center justify-center rounded-full font-semibold text-[11px] tabular-nums transition-colors',
                                                                step.done
                                                                    ? 'bg-primary text-primary-foreground'
                                                                    : isNext
                                                                      ? 'border-[1.5px] border-foreground bg-surface text-foreground'
                                                                      : 'border border-border bg-surface text-muted-foreground',
                                                            )}
                                                            aria-hidden="true"
                                                        >
                                                            {step.done ? (
                                                                <Check
                                                                    className="size-3"
                                                                    strokeWidth={2.5}
                                                                />
                                                            ) : (
                                                                index + 1
                                                            )}
                                                        </span>
                                                        <span
                                                            className={cn(
                                                                'min-w-0 flex-1 truncate font-medium text-[13px] leading-snug',
                                                                step.done
                                                                    ? 'text-muted-foreground line-through decoration-muted-foreground/45'
                                                                    : step.available
                                                                      ? 'text-foreground'
                                                                      : 'text-muted-foreground',
                                                            )}
                                                        >
                                                            {step.title}
                                                        </span>
                                                        {isNext && !step.done ? (
                                                            <span
                                                                className={cn(
                                                                    BADGE_BASE_CLASS,
                                                                    'bg-selected text-foreground',
                                                                )}
                                                            >
                                                                Tiếp theo
                                                            </span>
                                                        ) : (
                                                            <ChevronRight
                                                                className={cn(
                                                                    'size-3.5 shrink-0 text-muted-foreground/75 transition-transform duration-150',
                                                                    isOpen && 'rotate-90',
                                                                )}
                                                                aria-hidden="true"
                                                            />
                                                        )}
                                                    </button>

                                                    <AnimatePresence initial={false}>
                                                        {isOpen && (
                                                            <motion.div
                                                                initial={
                                                                    reducedMotion
                                                                        ? false
                                                                        : { height: 0, opacity: 0 }
                                                                }
                                                                animate={{
                                                                    height: 'auto',
                                                                    opacity: 1,
                                                                }}
                                                                exit={
                                                                    reducedMotion
                                                                        ? undefined
                                                                        : { height: 0, opacity: 0 }
                                                                }
                                                                transition={
                                                                    reducedMotion
                                                                        ? { duration: 0 }
                                                                        : {
                                                                              duration: 0.16,
                                                                              ease: [
                                                                                  0.22, 1, 0.36, 1,
                                                                              ],
                                                                          }
                                                                }
                                                                className="overflow-hidden"
                                                            >
                                                                <div className="px-2.5 pt-0.5 pb-2.5 pl-10">
                                                                    <p className="m-0 text-muted-foreground text-xs leading-relaxed">
                                                                        {step.summary}
                                                                    </p>
                                                                    {!step.available ? (
                                                                        <p className="mt-2 mb-0 font-medium text-[11px] text-muted-foreground">
                                                                            Tạo trang ở bước 1 để mở
                                                                            khóa bước này.
                                                                        </p>
                                                                    ) : (
                                                                        <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5">
                                                                            {secondaryActionId &&
                                                                                step.secondaryActionLabel &&
                                                                                !step.done && (
                                                                                    <Button
                                                                                        type="button"
                                                                                        size="xs"
                                                                                        variant="outline"
                                                                                        className={
                                                                                            ACTION_BTN_CLASS
                                                                                        }
                                                                                        onClick={() =>
                                                                                            onRunAction(
                                                                                                secondaryActionId,
                                                                                            )
                                                                                        }
                                                                                    >
                                                                                        {
                                                                                            step.secondaryActionLabel
                                                                                        }
                                                                                    </Button>
                                                                                )}

                                                                            {actionId && (
                                                                                <Button
                                                                                    type="button"
                                                                                    size="xs"
                                                                                    variant="ghost"
                                                                                    className={cn(
                                                                                        ACTION_BTN_CLASS,
                                                                                        'text-muted-foreground hover:text-foreground',
                                                                                    )}
                                                                                    title="Nháy sáng vị trí nút trên giao diện"
                                                                                    onClick={() =>
                                                                                        handleStepLocate(
                                                                                            step,
                                                                                        )
                                                                                    }
                                                                                >
                                                                                    <LocateFixed
                                                                                        className="size-3.5"
                                                                                        strokeWidth={
                                                                                            1.75
                                                                                        }
                                                                                        aria-hidden="true"
                                                                                    />
                                                                                    Chỉ vị trí
                                                                                </Button>
                                                                            )}

                                                                            {actionId ? (
                                                                                <Button
                                                                                    type="button"
                                                                                    size="xs"
                                                                                    variant={
                                                                                        step.done
                                                                                            ? 'outline'
                                                                                            : 'default'
                                                                                    }
                                                                                    className={
                                                                                        ACTION_BTN_CLASS
                                                                                    }
                                                                                    onClick={() =>
                                                                                        onRunAction(
                                                                                            actionId,
                                                                                        )
                                                                                    }
                                                                                >
                                                                                    {
                                                                                        step.actionLabel
                                                                                    }
                                                                                    <ArrowRight
                                                                                        className="size-3.5"
                                                                                        strokeWidth={
                                                                                            1.75
                                                                                        }
                                                                                        aria-hidden="true"
                                                                                    />
                                                                                </Button>
                                                                            ) : (
                                                                                <Button
                                                                                    type="button"
                                                                                    size="xs"
                                                                                    variant={
                                                                                        step.done
                                                                                            ? 'outline'
                                                                                            : 'default'
                                                                                    }
                                                                                    className={
                                                                                        ACTION_BTN_CLASS
                                                                                    }
                                                                                    onClick={() =>
                                                                                        handleStepLocate(
                                                                                            step,
                                                                                        )
                                                                                    }
                                                                                >
                                                                                    <LocateFixed
                                                                                        className="size-3.5"
                                                                                        strokeWidth={
                                                                                            1.75
                                                                                        }
                                                                                        aria-hidden="true"
                                                                                    />
                                                                                    {
                                                                                        step.actionLabel
                                                                                    }
                                                                                </Button>
                                                                            )}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </motion.div>
                                                        )}
                                                    </AnimatePresence>
                                                </li>
                                            );
                                        })}
                                    </ol>

                                    {/* Completion callout */}
                                    {checklist.allDone && (
                                        <div className="mx-2.5 mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/65 px-3 py-2 text-foreground text-xs">
                                            <div className="flex min-w-0 items-center gap-2">
                                                <CheckCircle2
                                                    className="size-4 shrink-0 text-foreground"
                                                    strokeWidth={2}
                                                    aria-hidden="true"
                                                />
                                                <span className="truncate font-medium">
                                                    Sách AR đã sẵn sàng chia sẻ!
                                                </span>
                                            </div>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="xs"
                                                className={cn(
                                                    ACTION_BTN_CLASS,
                                                    'text-muted-foreground hover:text-foreground',
                                                )}
                                                onClick={onDismiss}
                                            >
                                                Ẩn
                                            </Button>
                                        </div>
                                    )}

                                    <Separator />

                                    {/* Footer: Shortcuts & Tour */}
                                    <div className="flex shrink-0 items-center justify-between gap-2 bg-muted/35 px-2.5 py-2">
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="xs"
                                            className={cn(
                                                ACTION_BTN_CLASS,
                                                'text-muted-foreground hover:text-foreground',
                                            )}
                                            onClick={onOpenShortcuts}
                                            title="Xem bảng phím tắt"
                                        >
                                            <Keyboard
                                                className="size-3.5"
                                                strokeWidth={1.75}
                                                aria-hidden="true"
                                            />
                                            Phím tắt
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="default"
                                            size="xs"
                                            className={ACTION_BTN_CLASS}
                                            onClick={onStartTour}
                                        >
                                            <Compass
                                                className="size-3.5"
                                                strokeWidth={1.75}
                                                aria-hidden="true"
                                            />
                                            Tham quan
                                        </Button>
                                    </div>
                                </motion.section>
                            )}
                        </AnimatePresence>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
