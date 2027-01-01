import assert from 'node:assert/strict';
import test from 'node:test';
import { parseServiceEnabled, resolveAiServiceFlags } from '../src/shared/lib/ai-services.ts';

test('parseServiceEnabled defaults to true and disables only explicit falsy values', () => {
    assert.equal(parseServiceEnabled(undefined), true);
    assert.equal(parseServiceEnabled(''), true);
    assert.equal(parseServiceEnabled('   '), true);
    assert.equal(parseServiceEnabled('true'), true);
    assert.equal(parseServiceEnabled('1'), true);
    assert.equal(parseServiceEnabled('yes'), true);
    assert.equal(parseServiceEnabled(true), true);

    assert.equal(parseServiceEnabled('false'), false);
    assert.equal(parseServiceEnabled('FALSE'), false);
    assert.equal(parseServiceEnabled('  False '), false);
    assert.equal(parseServiceEnabled('0'), false);
    assert.equal(parseServiceEnabled('off'), false);
    assert.equal(parseServiceEnabled('no'), false);
    assert.equal(parseServiceEnabled(false), false);
});

test('resolveAiServiceFlags configures each AI service independently', () => {
    assert.deepEqual(resolveAiServiceFlags(undefined), {
        assistant: true,
        model3d: true,
        narration: true,
    });

    assert.deepEqual(
        resolveAiServiceFlags({
            VITE_AI_ASSISTANT_ENABLED: 'false',
            VITE_AI_MODEL_3D_ENABLED: 'true',
            VITE_AI_NARRATION_ENABLED: '0',
        }),
        {
            assistant: false,
            model3d: true,
            narration: false,
        },
    );
});
