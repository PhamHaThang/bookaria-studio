/** The authored SVG returns to its opening idle pose every 4.8 seconds. */
export const LOADING_CYCLE_MS = 4800;
/** At 4.1s (keyTime 0.8542) the progress ring has fully morphed back into Boki. */
export const LOADING_COMPLETE_MS = 4100;
export const FADE_OUT_MS = 180;

export function finishLoadingAnimation(host: HTMLElement | null, done: () => void) {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clean = () => {
        clearTimeout(timer);
        media.removeEventListener('change', skip);
        document.removeEventListener('visibilitychange', skip);
        host?.removeAttribute('data-loading-completing');
    };
    const complete = () => {
        clean();
        done();
    };
    const skip = () => {
        if (media.matches || document.hidden) complete();
    };
    const image =
        host &&
        [...host.querySelectorAll<HTMLImageElement>('img')].find(
            (item) =>
                item.src.endsWith('loading-loop.svg') &&
                item.getClientRects().length &&
                getComputedStyle(item).display !== 'none',
        );
    const started = Number(image?.dataset.loadingStarted);
    if (!image || !Number.isFinite(started) || media.matches || document.hidden) {
        done();
        return clean;
    }
    media.addEventListener('change', skip);
    document.addEventListener('visibilitychange', skip);
    const elapsed = Math.max(0, performance.now() - started);
    const phase = elapsed % LOADING_CYCLE_MS;
    const waitMs = phase < LOADING_COMPLETE_MS ? LOADING_COMPLETE_MS - phase : 0;
    const startFade = () => {
        host?.setAttribute('data-loading-completing', '');
        timer = setTimeout(complete, FADE_OUT_MS);
    };
    if (waitMs <= 0) {
        startFade();
    } else {
        timer = setTimeout(startFade, waitMs);
    }
    return clean;
}
