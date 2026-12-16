import type { AvatarCharacter } from '@bible-strong/avatar-core';
import { Avatar } from '@bible-strong/avatar-react';
import { useEffect, useRef } from 'react';
import { characters, library } from './data';
import { launcherLibrary } from './launcher-library';
import type { MascotState } from './motion';
import { pointerLook } from './pointer-look';

// `tests/mascot.test.mjs` validates `characters` against `readCharacter`; skip Ajv's runtime Function() eval under CSP.
const resolvedCharacters: Record<'light' | 'dark', AvatarCharacter> = {
    light: structuredClone(characters.light) as unknown as AvatarCharacter,
    dark: structuredClone(characters.dark) as unknown as AvatarCharacter,
};

const GAZE_RECENTER_STATES = new Set<MascotState>(['pressed', 'success', 'error', 'disabled']);

export default function BokiAnimation({
    theme,
    state,
    size,
    followPointer = false,
    paused = false,
    muted = false,
}: {
    theme: 'light' | 'dark';
    state: MascotState;
    size: number;
    followPointer?: boolean;
    paused?: boolean;
    muted?: boolean;
}) {
    const host = useRef<HTMLSpanElement>(null);
    const gazeEnabled = followPointer && !paused && !GAZE_RECENTER_STATES.has(state);

    useEffect(() => {
        const node = host.current;
        return () => {
            const face = node?.querySelector<SVGGElement>('[data-part="face"]');
            face?.style.removeProperty('transition');
            face?.style.removeProperty('transform');
        };
    }, []);

    useEffect(() => {
        if (!host.current) return;
        const node = host.current;
        if (!gazeEnabled) {
            const face = node.querySelector<SVGGElement>('[data-part="face"]');
            if (face) {
                face.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
                face.style.transform = '';
            }
            return;
        }
        let currentFace: SVGGElement | null = null;
        const resolveFace = () => {
            const next = node.querySelector<SVGGElement>('[data-part="face"]');
            if (next && next !== currentFace) {
                currentFace?.style.removeProperty('transition');
                currentFace?.style.removeProperty('transform');
                // Move just the eyes. Feeding each pointer sample into Avatar wakes the entire renderer.
                next.style.transition = 'transform 140ms ease-out';
                currentFace = next;
            }
            return next;
        };
        let frame: number | undefined;
        let point: { x: number; y: number } | undefined;
        const update = () => {
            frame = undefined;
            if (!point) return;
            const face = resolveFace();
            if (!face) return;
            const [x, y] = pointerLook(point.x, point.y, node.getBoundingClientRect(), {
                width: innerWidth,
                height: innerHeight,
            });
            // SVG user units before the native pose scale. Quantize subpixel jitter.
            const target = `translate(${Math.round(x * 32)}px, ${Math.round(-y * 32)}px)`;
            if (face.style.transform !== target) face.style.transform = target;
        };
        const move = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
            point = { x: event.clientX, y: event.clientY };
            if (frame === undefined) frame = requestAnimationFrame(update);
        };
        const reset = () => {
            if (frame !== undefined) cancelAnimationFrame(frame);
            frame = undefined;
            point = undefined;
            const face = currentFace ?? node.querySelector<SVGGElement>('[data-part="face"]');
            face?.style.removeProperty('transform');
        };
        window.addEventListener('pointermove', move, { passive: true });
        window.addEventListener('blur', reset);
        document.documentElement.addEventListener('pointerleave', reset);
        return () => {
            if (frame !== undefined) cancelAnimationFrame(frame);
            window.removeEventListener('pointermove', move);
            window.removeEventListener('blur', reset);
            document.documentElement.removeEventListener('pointerleave', reset);
        };
    }, [gazeEnabled]);
    const character = resolvedCharacters[theme];
    return (
        <span ref={host} className="inline-flex size-full">
            <Avatar
                character={character}
                library={followPointer ? launcherLibrary : library}
                state={`boki-${state}`}
                size={size}
                seed={22}
                ariaLabel="Boki"
                followPointer={false}
                paused={paused}
                muted={muted}
                settleAfterMs={followPointer ? 2800 : 0}
            />
        </span>
    );
}
