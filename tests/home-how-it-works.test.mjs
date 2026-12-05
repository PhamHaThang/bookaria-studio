import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    computeTrackProgress,
    HOW_IT_WORKS_STEPS,
    scrollTargetForStep,
    stepIndexForProgress,
} from '../src/features/home/model/how-it-works-scroll.ts';

test('computeTrackProgress maps sticky pin start and unpin end across [0, 1]', () => {
    const viewport = 800;
    const header = 72;
    const trackHeight = 3.1 * viewport - header; // 2408px
    const travel = trackHeight - (viewport - header); // 1680px

    assert.equal(computeTrackProgress(header + 200, trackHeight, viewport, header), 0);
    assert.equal(computeTrackProgress(header, trackHeight, viewport, header), 0);
    assert.ok(
        Math.abs(computeTrackProgress(header - travel * 0.5, trackHeight, viewport, header) - 0.5) <
            1e-9,
    );
    assert.equal(computeTrackProgress(header - travel, trackHeight, viewport, header), 1);
    assert.equal(computeTrackProgress(header - travel - 120, trackHeight, viewport, header), 1);
});

test('stepIndexForProgress advances on thresholds and resists reverse boundary jitter via hysteresis', () => {
    assert.equal(stepIndexForProgress(0, 0), 0);
    assert.equal(stepIndexForProgress(0.29, 0), 0);
    assert.equal(stepIndexForProgress(0.3, 0), 1);
    assert.equal(stepIndexForProgress(0.285, 1), 1);
    assert.equal(stepIndexForProgress(0.265, 1), 0);
    assert.equal(stepIndexForProgress(0.62, 1), 2);
    assert.equal(stepIndexForProgress(0.6, 2), 2);
    assert.equal(stepIndexForProgress(0.585, 2), 1);
    assert.equal(stepIndexForProgress(0.1, 2), 0);
});

test('scrollTargetForStep places clicked steps cleanly inside their own sticky progress band', () => {
    const viewport = 900;
    const header = 72;
    const trackHeight = 3.1 * viewport - header;
    const currentScrollY = 1000;
    const rectTop = header;

    for (let index = 0; index < HOW_IT_WORKS_STEPS.length; index++) {
        const targetY = scrollTargetForStep(
            index,
            currentScrollY,
            rectTop,
            trackHeight,
            viewport,
            header,
        );
        assert.notEqual(targetY, null);
        const landedRectTop = rectTop - (targetY - currentScrollY);
        const progress = computeTrackProgress(landedRectTop, trackHeight, viewport, header);
        assert.equal(stepIndexForProgress(progress, 0), index);
    }

    assert.equal(scrollTargetForStep(0, currentScrollY, header, 500, viewport, header), null);
});
