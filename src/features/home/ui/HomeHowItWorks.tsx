import { Accordion } from '@animate-ui/react/primitives/radix-ui/accordion';
import { useMotionTokens, useShouldReduceMotion } from '@animate-ui/react/utils/motion';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { type MotionValue, motion, useMotionValue, useTransform } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthRequiredLink } from '@/features/auth/ui/AuthDialogLink';
import { Button } from '@/shared/ui/Button';
import { SCROLL_TO_TOP_EVENT } from '@/shared/ui/FloatingScrollToTop';
import {
    computeTrackProgress,
    HOW_IT_WORKS_STEPS,
    scrollTargetForStep,
    stepIndexForProgress,
} from '../model/how-it-works-scroll';
import { HomeScrollReveal } from './HomeScrollReveal';
import { HomeWorkflowPreview, type WorkflowStep } from './HomeWorkflowPreview';

const DESKTOP_STICKY_QUERY = '(min-width: 1024px) and (min-height: 700px)';

function readHeaderSpace(element: HTMLElement) {
    const raw = getComputedStyle(element).getPropertyValue('--public-header-space').trim();
    if (raw.endsWith('px')) {
        const px = Number.parseFloat(raw);
        if (Number.isFinite(px)) return px;
    }
    if (raw.endsWith('rem')) {
        const rem = Number.parseFloat(raw);
        const rootFontSize =
            Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
        if (Number.isFinite(rem)) return rem * rootFontSize;
    }
    return 76;
}

function ScrollMouseCue({
    reduceMotion,
    isLastStep,
    onActivate,
}: {
    reduceMotion: boolean;
    isLastStep: boolean;
    onActivate: () => void;
}) {
    return (
        <button
            type="button"
            data-how-scroll-cue=""
            aria-label={isLastStep ? 'Cuộn xuống xem Bookaria Studio' : 'Cuộn xuống bước tiếp theo'}
            onClick={onActivate}
            className="hidden cursor-pointer flex-col items-center gap-0.5 rounded-2xl px-2.5 py-1 text-muted-foreground transition-colors hover:bg-hover/70 hover:text-foreground focus-visible:outline-offset-2 motion-reduce:transition-none lg:[@media(min-height:700px)]:absolute lg:[@media(min-height:700px)]:bottom-4 lg:[@media(min-height:700px)]:left-1/2 lg:[@media(min-height:700px)]:z-20 lg:[@media(min-height:700px)]:inline-flex lg:[@media(min-height:700px)]:-translate-x-1/2 lg:[@media(min-height:820px)]:bottom-6"
        >
            <span
                aria-hidden="true"
                className="relative inline-flex h-7 w-[19px] shrink-0 justify-center rounded-full border-[1.5px] border-current pt-1.5"
            >
                {reduceMotion ? (
                    <span className="block h-1.5 w-0.5 rounded-full bg-current" />
                ) : (
                    <motion.span
                        className="block h-1.5 w-0.5 rounded-full bg-current"
                        animate={{
                            y: [0, 7, 7],
                            opacity: [0.95, 0.95, 0],
                        }}
                        transition={{
                            duration: 1.55,
                            repeat: Number.POSITIVE_INFINITY,
                            ease: 'easeInOut',
                            times: [0, 0.65, 1],
                        }}
                    />
                )}
            </span>
            <span aria-hidden="true" className="flex flex-col -space-y-2.5">
                {[0, 0.22].map((delay) =>
                    reduceMotion ? (
                        <ChevronDown
                            key={delay}
                            className="size-3.5 opacity-70"
                            strokeWidth={1.75}
                        />
                    ) : (
                        <motion.span
                            key={delay}
                            className="inline-flex"
                            animate={{
                                y: [-1, 2, -1],
                                opacity: [0.25, 1, 0.25],
                            }}
                            transition={{
                                duration: 1.35,
                                delay,
                                repeat: Number.POSITIVE_INFINITY,
                                ease: 'easeInOut',
                            }}
                        >
                            <ChevronDown className="size-3.5" strokeWidth={1.75} />
                        </motion.span>
                    ),
                )}
            </span>
        </button>
    );
}

function StepProgressBar({
    progress,
    start,
    end,
    isActive,
}: {
    progress: MotionValue<number>;
    start: number;
    end: number;
    isActive: boolean;
}) {
    const scaleX = useTransform(progress, [start, end], [0.08, 1], { clamp: true });

    if (!isActive) return null;

    return (
        <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-0.5 bg-border/70 motion-reduce:hidden lg:[@media(min-height:700px)]:block"
        >
            <motion.div className="h-full origin-left bg-foreground/75" style={{ scaleX }} />
        </div>
    );
}

export function HomeHowItWorks() {
    const { transition } = useMotionTokens();
    const reduceMotion = useShouldReduceMotion();
    const [step, setStep] = useState<WorkflowStep>('import');
    const stepRef = useRef<WorkflowStep>(step);
    stepRef.current = step;

    const trackRef = useRef<HTMLDivElement>(null);
    const progress = useMotionValue(0);
    const programmaticLockRef = useRef<{ targetY: number; expiresAt: number } | null>(null);

    const activeIndex = HOW_IT_WORKS_STEPS.findIndex((item) => item.id === step);

    useEffect(() => {
        const track = trackRef.current;
        if (!track) return;
        const media = window.matchMedia(DESKTOP_STICKY_QUERY);

        const syncFromScroll = () => {
            if (!media.matches) return;
            const rect = track.getBoundingClientRect();
            const headerSpace = readHeaderSpace(track);
            const nextProgress = computeTrackProgress(
                rect.top,
                rect.height,
                window.innerHeight,
                headerSpace,
            );
            progress.set(nextProgress);

            const lock = programmaticLockRef.current;
            if (lock) {
                const arrived =
                    lock.targetY === 0
                        ? window.scrollY <= 0
                        : Math.abs(window.scrollY - lock.targetY) <= 6;
                if (arrived || performance.now() >= lock.expiresAt) {
                    programmaticLockRef.current = null;
                } else {
                    return;
                }
            }

            const currentIndex = HOW_IT_WORKS_STEPS.findIndex(
                (item) => item.id === stepRef.current,
            );
            const nextIndex = stepIndexForProgress(nextProgress, currentIndex);
            if (nextIndex !== currentIndex) {
                setStep(HOW_IT_WORKS_STEPS[nextIndex].id);
            }
        };

        const cancelProgrammaticLock = () => {
            programmaticLockRef.current = null;
        };

        const lockForScrollToTop = () => {
            const instant = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            programmaticLockRef.current = {
                targetY: 0,
                expiresAt: performance.now() + (instant ? 60 : 2500),
            };
        };

        const observer = new ResizeObserver(syncFromScroll);
        observer.observe(track);
        media.addEventListener('change', syncFromScroll);
        window.addEventListener(SCROLL_TO_TOP_EVENT, lockForScrollToTop);
        window.addEventListener('scroll', syncFromScroll, { passive: true });
        window.addEventListener('scrollend', syncFromScroll, { passive: true });
        window.addEventListener('resize', syncFromScroll, { passive: true });
        window.addEventListener('wheel', cancelProgrammaticLock, { passive: true });
        window.addEventListener('touchstart', cancelProgrammaticLock, { passive: true });
        syncFromScroll();

        return () => {
            observer.disconnect();
            media.removeEventListener('change', syncFromScroll);
            window.removeEventListener(SCROLL_TO_TOP_EVENT, lockForScrollToTop);
            window.removeEventListener('scroll', syncFromScroll);
            window.removeEventListener('scrollend', syncFromScroll);
            window.removeEventListener('resize', syncFromScroll);
            window.removeEventListener('wheel', cancelProgrammaticLock);
            window.removeEventListener('touchstart', cancelProgrammaticLock);
        };
    }, [progress]);

    const selectStep = useCallback(
        (nextId: WorkflowStep, syncScroll: boolean) => {
            const index = HOW_IT_WORKS_STEPS.findIndex((item) => item.id === nextId);
            if (index < 0) return;
            setStep(nextId);

            if (!syncScroll || !window.matchMedia(DESKTOP_STICKY_QUERY).matches) return;
            const track = trackRef.current;
            if (!track) return;
            const rect = track.getBoundingClientRect();
            const targetY = scrollTargetForStep(
                index,
                window.scrollY,
                rect.top,
                rect.height,
                window.innerHeight,
                readHeaderSpace(track),
            );
            if (targetY === null) return;

            programmaticLockRef.current = {
                targetY,
                expiresAt: performance.now() + (reduceMotion ? 60 : 900),
            };
            window.scrollTo({
                top: targetY,
                behavior: reduceMotion ? 'instant' : 'smooth',
            });
        },
        [reduceMotion],
    );

    const scrollPastTrack = useCallback(() => {
        const track = trackRef.current;
        if (!track) return;
        const targetY = Math.max(
            0,
            window.scrollY + track.getBoundingClientRect().bottom - readHeaderSpace(track) + 16,
        );
        window.scrollTo({
            top: targetY,
            behavior: reduceMotion ? 'instant' : 'smooth',
        });
    }, [reduceMotion]);

    return (
        <section
            id="how-it-works"
            aria-labelledby="how-it-works-heading"
            className="scroll-mt-[var(--public-header-space,4.75rem)] bg-background pb-[clamp(3rem,8dvh,6rem)] text-foreground"
        >
            <div
                ref={trackRef}
                data-scroll-skip-track=""
                className="lg:[@media(min-height:700px)]:h-[calc(310dvh-var(--public-header-space,4.75rem))]"
            >
                <div
                    data-scroll-skip-sticky=""
                    className="relative mx-auto w-full max-w-[1328px] px-6 sm:px-8 lg:[@media(min-height:700px)]:sticky lg:[@media(min-height:700px)]:top-[var(--public-header-space,4.75rem)] lg:[@media(min-height:700px)]:z-[15] lg:[@media(min-height:700px)]:flex lg:[@media(min-height:700px)]:h-[calc(100dvh-var(--public-header-space,4.75rem))] lg:[@media(min-height:700px)]:flex-col lg:[@media(min-height:700px)_and_(max-height:819px)]:pb-[5.75rem] lg:[@media(min-height:700px)_and_(max-height:979px)]:pt-2 lg:[@media(min-height:820px)_and_(max-height:979px)]:pb-[5rem] lg:[@media(min-height:980px)]:pb-[4rem]"
                >
                    <div className="w-full lg:[@media(min-height:700px)]:my-auto">
                        <HomeScrollReveal className="text-center">
                            <p className="m-0 mb-3 font-medium text-muted-foreground text-sm lg:[@media(min-height:700px)]:mb-1.5 lg:[@media(min-height:820px)]:mb-2.5">
                                Cách hoạt động
                            </p>
                            <h2
                                id="how-it-works-heading"
                                className="m-0 text-balance font-semibold text-[clamp(2.125rem,4vw,3.5rem)] leading-[1.1] tracking-[-0.05em] lg:[@media(min-height:700px)]:text-[clamp(1.75rem,3vw,3rem)]"
                            >
                                Từ trang sách đến{' '}
                                <span className="block text-muted-foreground">trải nghiệm AR.</span>
                            </h2>
                        </HomeScrollReveal>

                        <div className="mt-10 grid items-center gap-6 sm:mt-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-10 xl:gap-14 lg:[@media(min-height:700px)]:mt-4 xl:[@media(min-height:700px)]:mt-6 lg:[@media(min-height:820px)]:mt-7 xl:[@media(min-height:820px)]:mt-9">
                            <HomeScrollReveal className="min-w-0">
                                <Accordion.Root
                                    type="single"
                                    value={step}
                                    onValueChange={(value) => {
                                        const selected = HOW_IT_WORKS_STEPS.find(
                                            (item) => item.id === value,
                                        );
                                        if (selected) selectStep(selected.id, true);
                                    }}
                                    className="grid gap-2"
                                >
                                    {HOW_IT_WORKS_STEPS.map(
                                        ({ id, title, description, start, end }, index) => (
                                            <Accordion.Item
                                                key={id}
                                                value={id}
                                                data-how-step=""
                                                className="relative overflow-hidden rounded-[var(--radius-card)] border border-transparent transition-colors data-[state=open]:border-border data-[state=open]:bg-surface data-[state=open]:shadow-sm motion-reduce:transition-none"
                                            >
                                                <Accordion.Header className="m-0">
                                                    <Accordion.Trigger className="group grid min-h-16 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-[var(--radius-card)] px-3 py-3 text-left text-muted-foreground transition-colors focus-visible:outline-offset-2 data-[state=open]:cursor-default data-[state=open]:text-foreground data-[state=closed]:hover:bg-hover data-[state=closed]:hover:text-foreground motion-reduce:transition-none sm:gap-4 sm:px-5 sm:py-3.5 lg:[@media(min-height:700px)]:min-h-13 lg:[@media(min-height:700px)]:py-2.5">
                                                        <span
                                                            aria-hidden="true"
                                                            className="grid size-9 place-items-center rounded-full border border-border font-medium text-xs tabular-nums transition-colors group-data-[state=open]:border-primary group-data-[state=open]:bg-primary group-data-[state=open]:text-primary-foreground motion-reduce:transition-none"
                                                        >
                                                            {String(index + 1).padStart(2, '0')}
                                                        </span>
                                                        <span className="font-semibold text-base leading-snug sm:text-lg">
                                                            {title}
                                                        </span>
                                                        <ChevronDown
                                                            aria-hidden="true"
                                                            className="size-4 -rotate-90 transition-transform group-data-[state=open]:rotate-0 motion-reduce:transition-none"
                                                        />
                                                    </Accordion.Trigger>
                                                </Accordion.Header>
                                                <Accordion.Content
                                                    transition={transition.disclosure}
                                                    className="overflow-hidden"
                                                >
                                                    <p className="m-0 text-pretty pr-4 pb-5 pl-15 text-muted-foreground text-sm leading-[1.65] sm:pr-10 sm:pb-6 sm:pl-18 sm:text-[0.9375rem] lg:[@media(min-height:700px)]:pb-4">
                                                        {description}
                                                    </p>
                                                </Accordion.Content>
                                                <StepProgressBar
                                                    progress={progress}
                                                    start={start}
                                                    end={end}
                                                    isActive={step === id}
                                                />
                                            </Accordion.Item>
                                        ),
                                    )}
                                </Accordion.Root>

                                <div className="mt-3 flex min-h-8 items-center justify-between gap-3 px-2">
                                    <p className="m-0 text-muted-foreground text-xs">
                                        <span className="hidden lg:[@media(min-height:700px)]:inline">
                                            {activeIndex < HOW_IT_WORKS_STEPS.length - 1
                                                ? 'Cuộn để chuyển bước tiếp theo'
                                                : 'Đã xong 3 bước — cuộn tiếp để xem Studio'}
                                        </span>
                                        <span className="lg:[@media(min-height:700px)]:hidden">
                                            Bước {activeIndex + 1} / {HOW_IT_WORKS_STEPS.length}
                                        </span>
                                    </p>
                                    {activeIndex < HOW_IT_WORKS_STEPS.length - 1 && (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={() =>
                                                selectStep(
                                                    HOW_IT_WORKS_STEPS[activeIndex + 1].id,
                                                    true,
                                                )
                                            }
                                        >
                                            Bước tiếp theo
                                            <ArrowRight aria-hidden="true" data-icon="inline-end" />
                                        </Button>
                                    )}
                                </div>
                            </HomeScrollReveal>

                            <HomeScrollReveal className="min-w-0">
                                <HomeWorkflowPreview
                                    step={step}
                                    className="lg:[@media(min-height:700px)]:mx-auto lg:[@media(min-height:700px)]:max-w-[max(23rem,min(100%,calc((100dvh-var(--public-header-space,4.75rem)-25.5rem)*1.5)))]"
                                />
                            </HomeScrollReveal>
                        </div>

                        <div className="mt-8 flex justify-center sm:mt-10 lg:[@media(min-height:700px)]:mt-4 xl:[@media(min-height:700px)]:mt-5 lg:[@media(min-height:820px)]:mt-7 xl:[@media(min-height:820px)]:mt-8">
                            <Button size="hero" asChild className="max-sm:w-full">
                                <AuthRequiredLink to="/books/new">
                                    Tạo cuốn sách đầu tiên{' '}
                                    <ArrowRight aria-hidden="true" data-icon="inline-end" />
                                </AuthRequiredLink>
                            </Button>
                        </div>
                    </div>

                    <ScrollMouseCue
                        reduceMotion={reduceMotion}
                        isLastStep={activeIndex === HOW_IT_WORKS_STEPS.length - 1}
                        onActivate={() => {
                            if (activeIndex < HOW_IT_WORKS_STEPS.length - 1) {
                                selectStep(HOW_IT_WORKS_STEPS[activeIndex + 1].id, true);
                                return;
                            }
                            scrollPastTrack();
                        }}
                    />
                </div>
            </div>
        </section>
    );
}
