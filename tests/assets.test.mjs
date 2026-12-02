import assert from 'node:assert/strict';
import { test } from 'node:test';
import axios from 'axios';
import { createAssetsApi } from '../src/features/assets/api/assets-api.ts';
import { uploadFile } from '../src/features/assets/api/upload-file.ts';
import { assetInUse } from '../src/features/assets/model/errors.ts';
import {
    completeAssetForm,
    updateAssetForm,
    uploadRequest,
} from '../src/features/assets/model/form.ts';
import {
    libraryAssetLocation,
    readAssetSearch,
    updateAssetSearch,
} from '../src/features/assets/model/search.ts';
import { runAssetUpload } from '../src/features/assets/model/upload.ts';
import { fitContainRect, squareCropRect } from '../src/features/scene/model/model-thumbnail.ts';
import { ContractError } from '../src/shared/api/contract.ts';

const id = '11111111-1111-4111-8111-111111111111';
const jobId = '22222222-2222-4222-8222-222222222222';
const asset = {
    id,
    type: 'IMAGE',
    name: 'Ảnh',
    status: 'READY',
    sizeBytes: 100,
    format: 'png',
    url: 'https://example.com/image.png',
    thumbnailUrl: null,
    meta: { width: 10, height: 10 },
    tags: [],
    license: null,
    authorName: null,
    sourceUrl: null,
    scope: 'mine',
    categoryId: null,
    createdAt: '2026-10-22T00:00:00Z',
};
const signature = {
    assetId: id,
    uploadUrl: 'https://account.r2.cloudflarestorage.com/bookaria-test/review/file',
    method: 'PUT',
    objectKey: 'review/file',
    headers: { 'Content-Type': 'application/octet-stream', 'If-None-Match': '*' },
    expiresAt: '2099-01-01T00:00:00Z',
};
function fixture(body, status = 200) {
    const calls = [];
    const http = axios.create({
        timeout: 15_000,
        adapter: async (config) => {
            calls.push(config);
            return { data: body, status, statusText: '', headers: {}, config };
        },
    });
    return { api: createAssetsApi(http), calls };
}
function form(values) {
    const result = new FormData();
    for (const [key, value] of Object.entries(values)) result.set(key, value);
    return result;
}
function pipeline(overrides = {}) {
    const calls = [];
    let saved = null;
    const options = {
        api: {
            signature: async () => {
                calls.push('signature');
                return signature;
            },
            complete: async (_id, metadata) => {
                calls.push(['complete', metadata]);
                return { processing: false, asset };
            },
        },
        transfer: async () => {
            calls.push('file');
        },
        file: new File(['sample'], 'anh.png', { type: 'image/png' }),
        metadata: { name: 'Bài học', tags: ['mẫu'] },
        signal: new AbortController().signal,
        checkpoint: null,
        onCheckpoint: (value) => {
            saved = value;
        },
        onStage: () => {},
        onProgress: () => {},
        ...overrides,
    };
    return { options, calls, checkpoint: () => saved };
}

test('asset list validates pagination and serializes an already parsed animation filter', async () => {
    const { api, calls } = fixture({
        data: [asset],
        meta: { page: 1, limit: 12, total: 1, totalPages: 1 },
    });
    const result = await api.list({ scope: 'mine', hasAnimation: true, q: ' ảnh ', limit: 12 });
    assert.equal(result.data[0].id, id);
    assert.equal(calls[0].params.hasAnimation, true);
    assert.equal(calls[0].params.q, 'ảnh');
});
test('asset list refuses malformed metadata and unsafe asset URLs', async () => {
    await assert.rejects(
        fixture({ data: [asset], meta: { total: 'bad' } }).api.list({}),
        ContractError,
    );
    await assert.rejects(
        fixture({ data: { ...asset, url: 'javascript:alert(1)' } }).api.detail(id),
        ContractError,
    );
});
test('invalid UUID and metadata do not reach HTTP', async () => {
    const { api, calls } = fixture({ data: asset });
    await assert.rejects(api.detail('bad'));
    await assert.rejects(api.update(id, { name: ' ' }));
    await assert.rejects(api.update(id, { sourceUrl: 'javascript:alert(1)' }));
    assert.equal(calls.length, 0);
});
test('asset detail, categories, usages and update use the expected DTO contracts', async () => {
    const detail = fixture({ data: asset });
    assert.equal((await detail.api.detail(id)).scope, 'mine');
    await detail.api.update(id, { name: ' Tên mới ', tags: ['mới'] });
    assert.equal(JSON.parse(detail.calls[1].data).name, 'Tên mới');
    const categories = fixture({
        data: [{ id, name: 'Thiên nhiên', parentId: null, sortOrder: 1 }],
    });
    assert.equal((await categories.api.categories())[0].id, id);
    assert.equal(categories.calls[0].url, '/asset-categories');
    const usage = { bookId: id, pageId: jobId, bookTitle: 'Sách', pageNumber: 1 };
    assert.deepEqual(await fixture({ data: [usage] }).api.usages(id), [usage]);
});
test('delete accepts only the documented empty 204', async () => {
    await fixture(undefined, 204).api.remove(id);
    await assert.rejects(fixture({ data: asset }, 200).api.remove(id), ContractError);
});
test('upload signature validates outgoing input and incoming signed fields', async () => {
    const { api, calls } = fixture({ data: signature });
    assert.equal(
        (
            await api.signature({
                purpose: 'ASSET',
                fileName: 'a.png',
                mimeType: 'image/png',
                sizeBytes: 1,
            })
        ).assetId,
        id,
    );
    await assert.rejects(
        api.signature({ purpose: 'ASSET', fileName: '', mimeType: 'image/png', sizeBytes: 0 }),
    );
    assert.equal(calls.length, 1);
    await assert.rejects(
        fixture({
            data: {
                ...signature,
                method: 'POST',
                objectKey: 'image',
                headers: { 'Content-Type': 'application/octet-stream', 'If-None-Match': '*' },
            },
        }).api.signature({
            purpose: 'ASSET',
            fileName: 'a.png',
            mimeType: 'image/png',
            sizeBytes: 1,
        }),
        ContractError,
    );
});
test('complete distinguishes full 200 from partial 202 and rejects other shapes/statuses', async () => {
    assert.equal((await fixture({ data: { asset } }, 200).api.complete(id, {})).processing, false);
    const partial = { id, type: 'MODEL', status: 'PROCESSING', sizeBytes: 100 };
    const result = await fixture({ data: { asset: partial, jobId } }, 202).api.complete(id, {});
    assert.equal(result.processing, true);
    assert.equal(result.jobId, jobId);
    await assert.rejects(
        fixture({ data: { asset: partial } }, 200).api.complete(id, {}),
        ContractError,
    );
    await assert.rejects(
        fixture({ data: { asset: partial } }, 202).api.complete(id, {}),
        ContractError,
    );
    await assert.rejects(fixture({ data: { asset } }, 201).api.complete(id, {}), ContractError);
});
test('only completion extends the API timeout and keeps cancellation', async () => {
    const { api, calls } = fixture({ data: { asset } });
    const signal = new AbortController().signal;
    await api.complete(id, {}, signal);
    assert.equal(calls[0].timeout, 120_000);
    assert.equal(calls[0].signal, signal);
    const detail = fixture({ data: asset });
    await detail.api.detail(id, signal);
    assert.equal(detail.calls[0].timeout, 15_000);
});

test('file validation applies shared backend limits and empty MIME fallback', () => {
    assert.equal(
        uploadRequest({ name: 'MODEL.GLB', type: '', size: 10 }).mimeType,
        'model/gltf-binary',
    );
    assert.equal(uploadRequest({ name: 'ảnh.PNG', type: '', size: 10 }).mimeType, 'image/png');
    assert.throws(() => uploadRequest({ name: 'a.png', type: 'image/png', size: 0 }), /trống/);
    assert.throws(
        () => uploadRequest({ name: 'a.png', type: 'image/png', size: 10 * 1024 ** 2 + 1 }),
        /giới hạn/,
    );
    assert.throws(
        () => uploadRequest({ name: 'a.mp4', type: 'video/mp4', size: 100 * 1024 ** 2 + 1 }),
        /giới hạn/,
    );
    assert.throws(
        () => uploadRequest({ name: 'a.svg', type: 'image/svg+xml', size: 10 }),
        /Chọn GLB/,
    );
});
test('upload form normalizes tags while enforcing backend field limits', () => {
    const result = completeAssetForm(form({ name: ' Mẫu ', tags: ' Mèo, mèo,  tự nhiên, ' }));
    assert.deepEqual(result, { name: 'Mẫu', tags: ['mèo', 'tự nhiên'] });
    assert.throws(() => completeAssetForm(form({ tags: 'a'.repeat(31) })));
    assert.throws(() =>
        completeAssetForm(
            form({ tags: Array.from({ length: 21 }, (_, i) => `tag${i}`).join(',') }),
        ),
    );
    assert.deepEqual(
        updateAssetForm(
            form({ name: 'Ảnh', tags: '', sourceUrl: '', license: '', authorName: '' }),
        ),
        { name: 'Ảnh', tags: [], sourceUrl: null, license: null, authorName: null },
    );
});
test('URL filters fall back safely and preserve scope/filter values across pages', () => {
    const query = readAssetSearch(
        new URLSearchParams('scope=evil&type=bad&page=-1&categoryId=bad&hasAnimation=oops'),
    );
    assert.equal(query.scope, 'mine');
    assert.equal(query.type, undefined);
    assert.equal(query.page, 1);
    assert.equal(query.hasAnimation, undefined);
    const current = new URLSearchParams('scope=library&type=MODEL&q=meo&page=3');
    const next = updateAssetSearch(current, { q: 'mèo' });
    assert.equal(next.get('scope'), 'library');
    assert.equal(next.has('page'), false);
    assert.equal(current.get('page'), '3');
    assert.equal(updateAssetSearch(current, { page: '2' }).get('type'), 'MODEL');
});
test('direct uploads reject other hosts and headers that could expose API credentials', async () => {
    const file = new File(['a'], 'a.png', { type: 'image/png' });
    const signal = new AbortController().signal;
    await assert.rejects(
        uploadFile({ ...signature, uploadUrl: 'https://evil.test/upload' }, file, signal, () => {}),
        /Địa chỉ/,
    );
    await assert.rejects(
        uploadFile(
            { ...signature, headers: { Authorization: 'Bearer private' } },
            file,
            signal,
            () => {},
        ),
        /Tham số/,
    );
});

test('upload pipeline runs signature then transfer then completion', async () => {
    const fixture = pipeline();
    const result = await runAssetUpload(fixture.options);
    assert.equal(result.asset.id, id);
    assert.deepEqual(fixture.calls, ['signature', 'file', ['complete', fixture.options.metadata]]);
    assert.equal(fixture.checkpoint().uploaded, true);
});
test('failed completion retries the same id and metadata without another file upload', async () => {
    let attempts = 0;
    const fixture = pipeline();
    fixture.options.api.complete = async (assetId, metadata) => {
        attempts++;
        assert.equal(assetId, id);
        assert.deepEqual(metadata, fixture.options.metadata);
        if (attempts === 1) throw new Error('network');
        return { processing: false, asset };
    };
    await assert.rejects(runAssetUpload(fixture.options));
    await runAssetUpload({ ...fixture.options, checkpoint: fixture.checkpoint() });
    assert.equal(attempts, 2);
    assert.deepEqual(fixture.calls, ['signature', 'file']);
});
test('a discarded or missing upload clears its checkpoint and retries with a fresh signature', async () => {
    for (const code of ['QUOTA_EXCEEDED', 'FILE_TOO_LARGE', 'FILE_TYPE_NOT_ALLOWED', 'NOT_FOUND']) {
        const fixture = pipeline();
        const complete = fixture.options.api.complete;
        fixture.options.api.complete = async () => {
            throw new axios.AxiosError('upload rejected', undefined, undefined, undefined, {
                data: { error: { code, message: 'Tải lại tệp.', requestId: 'test-request' } },
            });
        };
        await assert.rejects(runAssetUpload(fixture.options));
        assert.equal(fixture.checkpoint(), null);
        fixture.options.api.complete = complete;
        await runAssetUpload({ ...fixture.options, checkpoint: fixture.checkpoint() });
        assert.deepEqual(fixture.calls.slice(0, 4), ['signature', 'file', 'signature', 'file']);
    }
});
test('failed file transfer never calls complete and an expired unused signature is renewed', async () => {
    const fixture = pipeline({
        transfer: async () => {
            throw new Error('offline');
        },
    });
    await assert.rejects(runAssetUpload(fixture.options));
    assert.equal(fixture.checkpoint().uploaded, false);
    assert.deepEqual(fixture.calls, ['signature']);
    const retry = pipeline({
        checkpoint: {
            signature: { ...signature, expiresAt: '2020-01-01T00:00:00Z' },
            uploaded: false,
        },
    });
    await runAssetUpload(retry.options);
    assert.equal(retry.calls[0], 'signature');
});
test('completed transfer keeps its id even after the signature expires', async () => {
    const fixture = pipeline({
        checkpoint: {
            signature: { ...signature, expiresAt: '2020-01-01T00:00:00Z' },
            uploaded: true,
        },
    });
    await runAssetUpload(fixture.options);
    assert.deepEqual(fixture.calls, [['complete', fixture.options.metadata]]);
});
test('cancelled transfer never starts completion and cancelled entry never signs', async () => {
    const active = new AbortController();
    const fixture = pipeline({
        signal: active.signal,
        transfer: async () => {
            active.abort();
        },
    });
    await assert.rejects(runAssetUpload(fixture.options));
    assert.deepEqual(fixture.calls, ['signature']);
    const stopped = pipeline({ signal: AbortSignal.abort() });
    await assert.rejects(runAssetUpload(stopped.options));
    assert.equal(stopped.calls.length, 0);
});
test('invalid files are rejected before creating an upload intent', async () => {
    const fixture = pipeline({ file: new File(['svg'], 'a.svg', { type: 'image/svg+xml' }) });
    await assert.rejects(runAssetUpload(fixture.options));
    assert.equal(fixture.calls.length, 0);
});
test('asset in use details expose only validated book/page links', () => {
    const usage = { bookId: id, pageId: jobId, bookTitle: 'Sách', pageNumber: 2 };
    const error = new axios.AxiosError('conflict', 'ERR_BAD_REQUEST', undefined, undefined, {
        data: {
            error: {
                code: 'ASSET_IN_USE',
                message: 'Đang dùng',
                requestId: 'review-request',
                details: { usages: [usage] },
            },
        },
        status: 409,
    });
    assert.deepEqual(assetInUse(error), [usage]);
    error.response.data.error.details.usages[0].pageId = 'bad';
    assert.deepEqual(assetInUse(error), []);
    assert.deepEqual(assetInUse(new Error('other')), []);
});

test('asset filters ignore unsupported categories and retired tag filters', () => {
    const mine = readAssetSearch(new URLSearchParams(`categoryId=${id}&tag=mèo`));
    assert.equal(mine.categoryId, undefined);
    assert.equal(mine.tag, undefined);
    assert.equal(
        updateAssetSearch(new URLSearchParams('tag=mèo&q=xe'), { page: '2' }).has('tag'),
        false,
    );
    const library = readAssetSearch(new URLSearchParams(`scope=library&categoryId=${id}&tag=mèo`));
    assert.equal(library.categoryId, id);
    assert.equal(library.tag, undefined);
});

test('switching asset source clears hidden filters and pagination while preserving name and type', () => {
    const current = new URLSearchParams(
        `scope=library&categoryId=${id}&tag=mèo&q=xe&type=MODEL&page=4`,
    );
    const mine = updateAssetSearch(current, { scope: undefined });
    assert.equal(mine.has('categoryId'), false);
    assert.equal(mine.has('tag'), false);
    assert.equal(mine.has('page'), false);
    assert.equal(mine.has('scope'), false);
    assert.equal(mine.get('q'), 'xe');
    assert.equal(mine.get('type'), 'MODEL');
    const library = updateAssetSearch(current, { scope: 'library' });
    assert.equal(library.get('scope'), 'library');
    assert.equal(library.has('tag'), false);
    assert.equal(library.has('categoryId'), false);
    assert.equal(current.get('page'), '4');
});

test('animation filter only applies to models and is cleared when changing asset type', () => {
    for (const type of ['', 'IMAGE', 'AUDIO', 'VIDEO', 'bad']) {
        const params = new URLSearchParams({ type, hasAnimation: 'true' });
        assert.equal(readAssetSearch(params).hasAnimation, undefined);
        assert.equal(updateAssetSearch(params, { q: 'test' }).has('hasAnimation'), false);
    }
    assert.equal(
        updateAssetSearch(new URLSearchParams('type=IMAGE&hasAnimation=true'), {
            type: 'MODEL',
        }).has('hasAnimation'),
        false,
    );
    const model = new URLSearchParams('type=MODEL&hasAnimation=true');
    assert.equal(readAssetSearch(model).hasAnimation, true);
    assert.equal(updateAssetSearch(model, { q: 'xe' }).get('hasAnimation'), 'true');
    assert.equal(updateAssetSearch(model, { type: 'IMAGE' }).has('hasAnimation'), false);
    assert.equal(updateAssetSearch(model, { type: undefined }).has('hasAnimation'), false);
});

test('old shared-library links move to resources with valid filters and pagination', () => {
    const target = new URL(
        libraryAssetLocation(
            new URLSearchParams({
                scope: 'library',
                type: 'MODEL',
                q: ' mèo ',
                categoryId: id,
                hasAnimation: 'true',
                page: '3',
                tag: 'retired',
                ignored: 'value',
            }),
        ),
        'https://bookaria.example',
    );
    assert.equal(target.pathname, '/resources');
    assert.deepEqual(Object.fromEntries(target.searchParams), {
        type: 'MODEL',
        q: 'mèo',
        categoryId: id,
        hasAnimation: 'true',
        page: '3',
    });
});

test('old shared-library links do not carry stale animation or invalid filters', () => {
    assert.equal(
        libraryAssetLocation(
            new URLSearchParams(
                'scope=library&type=IMAGE&hasAnimation=true&page=bad&categoryId=invalid',
            ),
        ),
        '/resources?type=IMAGE',
    );
    assert.equal(
        libraryAssetLocation(new URLSearchParams('type=UNKNOWN&tag=hidden')),
        '/resources',
    );
});

test('model thumbnail helpers validate dimensions, center-crop squares, and attach optional captures cleanly', () => {
    assert.deepEqual(squareCropRect(800, 400), { sx: 200, sy: 0, size: 400 });
    assert.deepEqual(squareCropRect(400, 800), { sx: 0, sy: 200, size: 400 });
    assert.throws(() => squareCropRect(0, 400));
    assert.deepEqual(fitContainRect(1000, 500, 500), { dx: 0, dy: 125, width: 500, height: 250 });

    const validThumb = 'data:image/jpeg;base64,/9j/4AAQ';
    assert.deepEqual(completeAssetForm(form({ name: 'Robot', tags: '3D' }), validThumb), {
        name: 'Robot',
        tags: ['3d'],
        thumbnail: validThumb,
    });
    assert.throws(() =>
        completeAssetForm(form({ name: 'Robot', tags: '' }), 'data:image/svg+xml;base64,AAAA'),
    );
    assert.throws(() =>
        completeAssetForm(
            form({ name: 'Robot', tags: '' }),
            `data:image/jpeg;base64,${'A'.repeat(500_000)}`,
        ),
    );
    assert.deepEqual(updateAssetForm(form({ name: 'Robot', tags: '3D' }), validThumb), {
        name: 'Robot',
        tags: ['3d'],
        sourceUrl: null,
        license: null,
        authorName: null,
        thumbnail: validThumb,
    });
    assert.throws(() =>
        updateAssetForm(form({ name: 'Robot', tags: '' }), 'data:image/svg+xml;base64,AAAA'),
    );
});
