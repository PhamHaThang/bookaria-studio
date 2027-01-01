import { Wrench } from 'lucide-react';
import { type Ref, useEffect, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Boki } from '@/shared/ui/Boki';

export type LauncherReaction = { state: 'success' | 'error'; id: string };

/** The launcher reacts; chat author portraits stay still and front-facing. */
export function AssistantLauncher({
    ref,
    open,
    disabled,
    maintenance = false,
    className,
    onToggle,
    reaction,
}: {
    ref: Ref<HTMLButtonElement>;
    open: boolean;
    disabled: boolean;
    maintenance?: boolean;
    className?: string;
    onToggle: () => void;
    reaction?: LauncherReaction;
}) {
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const [attentive, setAttentive] = useState(false);
    const [pressed, setPressed] = useState(false);
    const [feedback, setFeedback] = useState<'success' | 'error'>();
    const release = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => {
        const watching = hovered || focused;
        if (!watching) {
            setAttentive(false);
            return;
        }
        const timer = setTimeout(() => setAttentive(true), 120);
        return () => clearTimeout(timer);
    }, [hovered, focused]);
    useEffect(() => {
        if (!reaction) return;
        setFeedback(reaction.state);
        const timer = setTimeout(
            () => setFeedback(undefined),
            reaction.state === 'success' ? 1800 : 2400,
        );
        return () => clearTimeout(timer);
    }, [reaction]);
    useEffect(() => () => clearTimeout(release.current), []);
    const state = disabled
        ? 'disabled'
        : feedback
          ? feedback
          : pressed
            ? 'pressed'
            : attentive
              ? 'hover'
              : 'idle';
    const label = open
        ? 'Thu gọn trợ lý AI'
        : maintenance
          ? 'Trợ lý Boki (Đang bảo trì)'
          : 'Trợ lý Boki';
    return (
        <button
            ref={ref}
            type="button"
            data-assistant-launcher
            aria-label={label}
            title={label}
            aria-expanded={open}
            disabled={disabled}
            className={cn(
                'pointer-events-auto relative inline-flex size-16 shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-0 text-foreground shadow-none outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
                className,
            )}
            onPointerEnter={(event) => {
                if (event.pointerType === 'mouse') {
                    setFocused(false);
                    setHovered(true);
                }
            }}
            onPointerLeave={() => {
                setHovered(false);
                setAttentive(false);
                clearTimeout(release.current);
                release.current = setTimeout(() => setPressed(false), 760);
            }}
            onPointerDown={() => {
                clearTimeout(release.current);
                setPressed(true);
            }}
            onPointerUp={() => {
                release.current = setTimeout(() => setPressed(false), 760);
            }}
            onPointerCancel={() => setPressed(false)}
            onFocus={(event) => setFocused(event.currentTarget.matches(':focus-visible'))}
            onBlur={() => {
                setFocused(false);
            }}
            onClick={() => {
                clearTimeout(release.current);
                setPressed(true);
                release.current = setTimeout(() => setPressed(false), 760);
                onToggle();
            }}
        >
            <Boki
                className="pointer-events-none"
                state={state}
                size={64}
                animate
                paused={disabled}
                followPointer={!disabled}
            />
            {maintenance && !open && (
                <span
                    aria-hidden="true"
                    data-maintenance-dot
                    className="pointer-events-none absolute top-0 right-0 grid size-5 place-items-center rounded-full border border-warning-foreground/25 bg-warning text-warning-foreground ring-2 ring-surface"
                >
                    <Wrench className="size-3" strokeWidth={2} />
                </span>
            )}
        </button>
    );
}
