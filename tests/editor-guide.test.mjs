import assert from 'node:assert/strict';
import test from 'node:test';
import {
    computeGuideCardPosition,
    EDITOR_GUIDE_STEPS,
    EMPTY_BOOK_GUIDE_STEPS,
    evaluateChecklist,
    GUIDE_CHECKLIST_STEPS,
} from '../src/features/scene/model/editor-guide.ts';

test('editor and empty-book guide steps define unique ids, Vietnamese copy, and valid placements', () => {
    const validPlacements = new Set(['top', 'bottom', 'left', 'right']);
    for (const list of [EDITOR_GUIDE_STEPS, EMPTY_BOOK_GUIDE_STEPS]) {
        assert.ok(list.length >= 4);
        const ids = new Set();
        for (const step of list) {
            assert.ok(!ids.has(step.id), `duplicate guide step id: ${step.id}`);
            ids.add(step.id);
            assert.ok(step.title.trim().length > 0);
            assert.ok(step.description.trim().length > 0);
            assert.ok(step.selector.trim().length > 0);
            assert.ok(validPlacements.has(step.placement));
            if (step.actionId) {
                assert.ok(
                    step.actionLabel && step.actionLabel.trim().length > 0,
                    `missing actionLabel for ${step.id}`,
                );
            }
        }
    }
});

test('checklist steps define unique ids and evaluate progress accurately across book lifecycle', () => {
    assert.equal(GUIDE_CHECKLIST_STEPS.length, 5);
    const ids = new Set(GUIDE_CHECKLIST_STEPS.map((step) => step.id));
    assert.equal(ids.size, GUIDE_CHECKLIST_STEPS.length);

    const empty = evaluateChecklist({
        pageCount: 0,
        objectCount: 0,
        interactionCount: 0,
        previewVisited: false,
        isPublished: false,
    });
    assert.equal(empty.completedCount, 0);
    assert.equal(empty.nextStepId, 'create-page');
    assert.equal(empty.allDone, false);
    assert.equal(empty.steps[0].available, true);
    assert.equal(empty.steps[1].available, false);

    const mid = evaluateChecklist({
        pageCount: 2,
        objectCount: 3,
        interactionCount: 0,
        previewVisited: true,
        isPublished: false,
    });
    assert.equal(mid.completedCount, 3);
    assert.equal(mid.nextStepId, 'add-interaction');
    assert.equal(mid.allDone, false);
    assert.equal(mid.steps.find((s) => s.id === 'preview-book')?.done, true);

    const published = evaluateChecklist({
        pageCount: 2,
        objectCount: 3,
        interactionCount: 1,
        previewVisited: false,
        isPublished: true,
    });
    assert.equal(published.completedCount, 5);
    assert.equal(published.nextStepId, null);
    assert.equal(published.allDone, true);
});

test('computeGuideCardPosition centers cleanly when target is missing', () => {
    const pos = computeGuideCardPosition(
        null,
        { width: 360, height: 240 },
        { width: 1280, height: 800 },
        'bottom',
    );
    assert.equal(pos.placement, 'center');
    assert.equal(pos.left, 460);
    assert.equal(pos.top, 280);
});

test('computeGuideCardPosition prefers requested side when it fits and flips when near an edge', () => {
    const topTarget = { left: 400, top: 10, width: 300, height: 48 };
    const below = computeGuideCardPosition(
        topTarget,
        { width: 360, height: 220 },
        { width: 1280, height: 800 },
        'bottom',
    );
    assert.equal(below.placement, 'bottom');
    assert.ok(below.top >= topTarget.top + topTarget.height);

    const bottomTarget = { left: 400, top: 730, width: 300, height: 50 };
    const flipped = computeGuideCardPosition(
        bottomTarget,
        { width: 360, height: 220 },
        { width: 1280, height: 800 },
        'bottom',
    );
    assert.equal(flipped.placement, 'top');
    assert.ok(flipped.top + 220 <= bottomTarget.top);
});
