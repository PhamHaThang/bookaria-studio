import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSceneApi } from '../src/features/scene/api/scene-api.ts';
import { aiPlanState, stageAiPlan } from '../src/features/scene/model/ai-proposal.ts';
import {
    InteractionRuleSchema,
    PageSettingsSchema,
    SceneSchema,
} from '../src/shared/contracts/scene.schema.ts';

const page = { id: '11111111-1111-4111-8111-111111111111', revision: 2 };
const scene = SceneSchema.parse({
    schemaVersion: 1,
    objects: [{ id: 'card', type: 'text', text: 'Rùa', transform: {}, style: {} }],
});
const rule = InteractionRuleSchema.parse({
    id: 'new-rule',
    trigger: { type: 'onPageEnter' },
    actions: [{ type: 'setVisible', objectId: 'card', value: true }],
});
const add = { rules: [{ rule }], variables: [] };
test('AI plans resolve references without overwriting existing rules', () => {
    const { scene: next } = stageAiPlan(scene, [], add);
    assert.equal(scene.interactions.length, 0);
    assert.equal(next.interactions.length, 1);
    assert.throws(() => stageAiPlan(next, [], add), /đã được áp dụng/);
    assert.throws(() => stageAiPlan({ ...scene, objects: [] }, [], add), /đã xoá/);
});
test('AI API uses a bounded timeout/cancellation and refuses response for a different revision', async () => {
    const controller = new AbortController();
    let seen;
    const api = createSceneApi({
        post: async (...args) => {
            seen = args;
            return {
                status: 200,
                data: {
                    data: {
                        status: 'proposal',
                        rule,
                        revision: 3,
                        usage: {
                            model: 'test',
                            promptVersion: 'bookaria-interactions-v1',
                            attempts: 1,
                            latencyMs: 10,
                            inputTokens: 20,
                            outputTokens: 10,
                        },
                    },
                },
            };
        },
    });
    await assert.rejects(
        api.propose(
            page.id,
            { revision: 2, scene, instruction: 'Khi vào trang hiện thẻ' },
            controller.signal,
        ),
    );
    assert.equal(seen[0], `/pages/${page.id}/interaction-proposals`);
    assert.equal(seen[2].signal, controller.signal);
    assert.equal(seen[2].timeout, 250000);
});

test('application status follows shared Undo and Redo and accepts subsequent manual edits', () => {
    const original = stageAiPlan(scene, [], add);
    const applied = original.scene.interactions[0];
    const revised = { ...rule, id: 'new-generated-id', actions: [{ type: 'wait', ms: 5000 }] };
    const update = { rules: [{ rule: revised, replaceId: applied.id }], variables: [] };
    const { scene: next, edit } = stageAiPlan(original.scene, [], update);
    assert.equal(next.interactions.length, 1);
    assert.equal(next.interactions[0].id, applied.id);
    assert.equal(next.interactions[0].actions[0].ms, 5000);
    const unrelated = { ...rule, id: 'another' };
    const withUnrelated = { ...next, interactions: [...next.interactions, unrelated] };
    assert.equal(aiPlanState(withUnrelated, [], edit), 'applied');
    assert.equal(aiPlanState(original.scene, [], edit), 'undone');
    assert.equal(aiPlanState(next, [], edit), 'applied');
    assert.equal(aiPlanState(scene, [], original.edit), 'undone');
    const manual = { ...next, interactions: [{ ...next.interactions[0], name: 'Sửa tay' }] };
    assert.equal(aiPlanState(manual, [], edit), 'changed');
    assert.doesNotThrow(() => stageAiPlan(manual, [], update));
    const definitions = [{ key: 'score', name: 'Điểm', type: 'number', initialValue: 0 }];
    const removed = stageAiPlan(scene, [], {
        rules: [],
        variables: definitions,
        removeObjectIds: ['card'],
    });
    assert.equal(aiPlanState(removed.scene, removed.variables, removed.edit), 'applied');
    assert.equal(aiPlanState(scene, [], removed.edit), 'undone');
    assert.equal(aiPlanState(scene, definitions, removed.edit), 'changed');
});

test('moving an object updates every affected loop in the same application and Undo status', () => {
    const loop = InteractionRuleSchema.parse({
        id: 'motion',
        trigger: { type: 'onPageEnter' },
        actions: [{ type: 'transformTo', objectId: 'card', position: [0.5, 0, 0] }],
        editorLayout: [
            { id: 'start', x: 40, y: 80 },
            { id: 'out', x: 340, y: 80 },
        ],
        workflow: { version: 1, edges: [{ source: 'start', target: 'out', port: 'next' }] },
        movementLoop: { startId: 'out', endId: 'out', initial: scene.objects[0].transform },
    });
    const before = SceneSchema.parse({
        ...scene,
        objects: [...scene.objects, { ...scene.objects[0], id: 'other' }],
        interactions: [
            loop,
            { ...loop, id: 'second-loop' },
            { ...loop, id: 'unrelated', actions: [{ ...loop.actions[0], objectId: 'other' }] },
        ],
    });
    const plan = {
        rules: [],
        variables: [],
        objectEdits: [{ objectId: 'card', transform: { position: [0.2, 0, 0] } }],
    };
    const { scene: next, edit } = stageAiPlan(before, [], plan);
    assert.deepEqual(
        edit.rules.map(({ after }) => after.id),
        ['motion', 'second-loop'],
    );
    for (const rule of next.interactions.slice(0, 2)) {
        assert.deepEqual(rule.movementLoop.initial.position, [0.2, 0, 0]);
        assert.deepEqual(rule.actions, loop.actions);
        assert.deepEqual(rule.workflow, loop.workflow);
        assert.deepEqual(rule.editorLayout, loop.editorLayout);
    }
    assert.equal(next.interactions[2], before.interactions[2]);
    assert.deepEqual(before.interactions[0].movementLoop.initial.position, [0, 0, 0]);
    assert.equal(aiPlanState(next, [], edit), 'applied');
    assert.equal(aiPlanState(before, [], edit), 'undone');
    assert.equal(aiPlanState({ ...next, interactions: before.interactions }, [], edit), 'changed');
    assert.equal(
        stageAiPlan(next, [], {
            rules: [],
            variables: [],
            objectEdits: [{ objectId: 'card', name: 'Tên mới' }],
        }).edit.rules.length,
        0,
    );
    const removed = stageAiPlan(before, [], { ...plan, removeRuleIds: ['motion'] });
    assert.deepEqual(
        removed.edit.rules.map(({ after }) => after.id),
        ['second-loop'],
    );
});

test('chat sessions persist safely to sessionStorage and survive module reloads', async () => {
    const store = new Map();
    const originalStorage = globalThis.sessionStorage;
    Object.defineProperty(globalThis, 'sessionStorage', {
        configurable: true,
        value: {
            getItem: (key) => store.get(key) ?? null,
            setItem: (key, value) => {
                store.set(key, String(value));
            },
            removeItem: (key) => {
                store.delete(key);
            },
        },
    });
    try {
        const mod1 = await import(`../src/features/scene/model/ai-chat.ts?v=${Date.now()}-1`);
        const sessionKey = 'bookaria:workflow-draft:u1:p1';
        mod1.saveChat(sessionKey, {
            input: 'Bản nháp giữ lại',
            messages: [
                { id: 'm1', role: 'user', content: 'Xin chào' },
                {
                    id: 'm2',
                    role: 'assistant',
                    content: 'Scene có 1 mô hình.',
                    trace: {
                        roundTripMs: 420,
                        scope: 'page',
                        visionSent: true,
                        canvasSnapshotBytes: 12000,
                        historyCount: 0,
                        staleHistoryCount: 0,
                        objectCount: 1,
                        objectNames: ['Rùa (model)'],
                        interactionCount: 0,
                        instruction: 'Hiện scene có gì',
                    },
                },
            ],
        });
        const mod2 = await import(`../src/features/scene/model/ai-chat.ts?v=${Date.now()}-2`);
        const restored = mod2.readChat(sessionKey);
        assert.equal(restored.input, 'Bản nháp giữ lại');
        assert.equal(restored.messages.length, 2);
        assert.equal(restored.messages[0].content, 'Xin chào');
        assert.equal(restored.messages[1].trace.objectCount, 1);
        assert.equal(restored.messages[1].trace.visionSent, true);

        // Debounced writes update in-memory cache immediately and persist on flushChat.
        mod2.saveChat(
            sessionKey,
            {
                input: 'Đang gõ nhanh',
                messages: restored.messages,
            },
            { debounceMs: 500 },
        );
        assert.equal(mod2.readChat(sessionKey).input, 'Đang gõ nhanh');
        assert.equal(
            JSON.parse(store.get(`bookaria:ai-chat:v1:${sessionKey}`)).input,
            'Bản nháp giữ lại',
        );
        mod2.flushChat(sessionKey);
        assert.equal(
            JSON.parse(store.get(`bookaria:ai-chat:v1:${sessionKey}`)).input,
            'Đang gõ nhanh',
        );
    } finally {
        if (originalStorage === undefined) {
            delete globalThis.sessionStorage;
        } else {
            Object.defineProperty(globalThis, 'sessionStorage', {
                configurable: true,
                value: originalStorage,
            });
        }
    }
});

test('pageSettings and pageTitle plans track applied, undone and manual edit states', () => {
    const bgmId = '11111111-1111-4111-8111-111111111111';
    const baseSettings = PageSettingsSchema.parse({});
    const current = { settings: baseSettings, title: 'Trang cũ' };
    const plan = {
        rules: [],
        variables: [],
        pageTitle: 'Khu rừng',
        pageSettings: { lighting: 'warm', backgroundAudioAssetId: bgmId, backgroundLoop: false },
    };
    const staged = stageAiPlan(scene, [], plan, current);
    assert.equal(staged.title, 'Khu rừng');
    assert.deepEqual(staged.settings, {
        ...baseSettings,
        lighting: 'warm',
        backgroundAudioAssetId: bgmId,
        backgroundLoop: false,
    });
    assert.equal(
        aiPlanState(staged.scene, staged.variables, staged.edit, {
            settings: staged.settings,
            title: staged.title,
        }),
        'applied',
    );
    assert.equal(aiPlanState(scene, [], staged.edit, current), 'undone');
    assert.equal(
        aiPlanState(staged.scene, staged.variables, staged.edit, {
            settings: { ...staged.settings, lighting: 'cool' },
            title: staged.title,
        }),
        'changed',
    );
});

test('collectReferencedAssetIds prioritizes current selections and newest turns within 16 ids', async () => {
    const { collectReferencedAssetIds } = await import(
        `../src/features/scene/model/ai-chat.ts?v=${Date.now()}-refs`
    );
    const oldIds = Array.from(
        { length: 18 },
        (_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    );
    const currentId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const pickedId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const recentClarificationId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const history = [
        {
            id: 'old-turn',
            role: 'user',
            content: 'Rất cũ',
            referencedAssetIds: oldIds.slice(0, 4),
        },
        ...Array.from({ length: 7 }, (_, index) => ({
            id: `turn-${index}`,
            role: 'user',
            content: `Lượt ${index}`,
            referencedAssetIds: oldIds.slice(4 + index * 2, 6 + index * 2),
        })),
        {
            id: 'clarify',
            role: 'assistant',
            content: 'Bạn muốn mẫu nào?',
            result: {
                status: 'needs_clarification',
                message: 'Bạn muốn mẫu nào?',
                choiceAssets: [
                    {
                        id: recentClarificationId,
                        type: 'MODEL',
                        name: 'Mẫu gần nhất',
                        thumbnailUrl: null,
                    },
                ],
            },
        },
    ];

    const collected = collectReferencedAssetIds({
        selectedAssetIds: [currentId],
        pickedAssetId: pickedId,
        history,
        knownAssetIds: new Set([...oldIds, currentId, pickedId, recentClarificationId]),
    });

    assert.equal(collected.length <= 16, true);
    assert.equal(collected[0], pickedId);
    assert.equal(collected[1], currentId);
    assert.equal(collected[2], recentClarificationId);
    // Oldest references beyond the 16-id budget are evicted first.
    assert.equal(collected.includes(oldIds[0]), false);

    // References from earlier turns inside the 20-message window remain available when under 16 ids.
    const withinWindow = collectReferencedAssetIds({
        selectedAssetIds: [],
        history: [
            { id: 'too-old', role: 'user', content: 'Quá cũ', referencedAssetIds: [oldIds[0]] },
            {
                id: 'in-window',
                role: 'user',
                content: 'Trong 20 tin',
                referencedAssetIds: [oldIds[1]],
            },
            ...Array.from({ length: 19 }, (_, index) => ({
                id: `filler-${index}`,
                role: 'assistant',
                content: `Trả lời ${index}`,
            })),
        ],
        knownAssetIds: new Set(oldIds),
    });
    assert.equal(withinWindow.includes(oldIds[1]), true);
    assert.equal(withinWindow.includes(oldIds[0]), false);

    // Unpicked choiceAssets from older clarification turns are not re-sent.
    const staleChoiceId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const withStaleClarification = collectReferencedAssetIds({
        selectedAssetIds: [],
        history: [
            {
                id: 'older-clarify',
                role: 'assistant',
                content: 'Chọn mẫu cũ?',
                result: {
                    status: 'needs_clarification',
                    message: 'Chọn mẫu cũ?',
                    choiceAssets: [
                        { id: staleChoiceId, type: 'MODEL', name: 'Mẫu cũ', thumbnailUrl: null },
                    ],
                },
            },
            { id: 'later-turn', role: 'user', content: 'Đổi tiêu đề trang' },
        ],
        knownAssetIds: new Set([staleChoiceId]),
    });
    assert.equal(withStaleClarification.includes(staleChoiceId), false);
});
