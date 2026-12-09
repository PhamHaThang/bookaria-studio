import assert from 'node:assert/strict';
import test from 'node:test';
import { finishLoadingAnimation } from '../src/shared/ui/loading-completion.ts';

test('loading finishes the Boki loading morph, fades cleanly, and cancels safely', (t) => {
    const media = new EventTarget();
    media.matches = false;
    const doc = new EventTarget();
    doc.hidden = false;
    let now = 2000;
    t.mock.method(globalThis, 'setTimeout', () => 1);
    t.mock.method(globalThis, 'clearTimeout', () => {});
    t.mock.method(performance, 'now', () => now);
    const old = {
        document: globalThis.document,
        matchMedia: globalThis.matchMedia,
        getComputedStyle: globalThis.getComputedStyle,
    };
    Object.assign(globalThis, {
        document: doc,
        matchMedia: () => media,
        getComputedStyle: () => ({ display: 'block' }),
    });
    t.after(() => Object.assign(globalThis, old));
    const image = {
        src: '/light-loading-loop.svg',
        dataset: { loadingStarted: '1000' },
        getClientRects: () => [1],
    };
    const host = {
        querySelectorAll: () => [image],
        setAttribute: t.mock.fn(),
        removeAttribute: t.mock.fn(),
    };
    let done = 0;

    // 1. Mid-loading (elapsed 1000ms < 4100ms): waits 3100ms until loading ring morphs back to Boki, then fades 180ms.
    const cancel = finishLoadingAnimation(host, () => done++);
    assert.equal(setTimeout.mock.calls[0].arguments[1], 3100);
    setTimeout.mock.calls[0].arguments[0]();
    assert.equal(host.setAttribute.mock.callCount(), 1);
    assert.equal(setTimeout.mock.calls[1].arguments[1], 180);
    assert.equal(done, 0);
    setTimeout.mock.calls[1].arguments[0]();
    assert.equal(done, 1);
    cancel();

    // 2. Resting window (elapsed 4300ms >= 4100ms): already back to Boki, fades immediately (180ms) without starting another loop.
    now = 5300;
    const restCancel = finishLoadingAnimation(host, () => done++);
    assert.equal(setTimeout.mock.calls[2].arguments[1], 180);
    setTimeout.mock.calls[2].arguments[0]();
    assert.equal(done, 2);
    restCancel();

    // 3. Cancel removes listeners and pending completion.
    now = 2000;
    const abandoned = finishLoadingAnimation(host, () => done++);
    abandoned();
    media.matches = true;
    media.dispatchEvent(new Event('change'));
    assert.equal(done, 2, 'cancel removes listeners and its pending completion');

    // 4. Reduced motion, hidden tab, and unstarted images complete immediately.
    finishLoadingAnimation(host, () => done++);
    assert.equal(done, 3, 'reduced motion completes immediately');
    media.matches = false;
    finishLoadingAnimation(host, () => done++);
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(done, 4, 'hidden documents never wait for throttled animation');
    doc.hidden = false;
    delete image.dataset.loadingStarted;
    finishLoadingAnimation(host, () => done++);
    assert.equal(done, 5, 'a fast load without a running animation completes immediately');
});
