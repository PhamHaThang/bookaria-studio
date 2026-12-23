import { expect, test } from '@playwright/test';

async function open(page, query, theme = 'light') {
    await page.addInitScript((value) => localStorage.setItem('bookaria.theme', value), theme);
    await page.goto(`/tests/browser/editor-pages.html?${query}`);
    await expect(page.locator('.scene-editor')).toBeVisible();
}
async function remove(page, number) {
    await page.getByRole('button', { name: `Tùy chọn trang ${number}`, exact: true }).click();
    await page.getByRole('menuitem', { name: 'Xóa trang', exact: true }).click();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Xóa trang', exact: true })
        .click();
}
async function selectedTitle(page) {
    return page.evaluate(() => {
        const { store, router } = window.__editorPages;
        return store.getPage(router.state.location.pathname.split('/').at(-1))?.title;
    });
}

test('exports a design file and imports its pages into the editor as one undo step', async ({
    page,
}) => {
    await open(page, 'pages=2');
    await page.getByRole('button', { name: 'Tác vụ trang' }).click();
    await page.getByRole('menuitem', { name: 'Xuất bản thiết kế…' }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Xuất JSON' }).click();
    const path = await (await download).path();
    await page.getByRole('button', { name: 'Tác vụ trang' }).click();
    await page.getByRole('menuitem', { name: 'Nhập bản thiết kế…' }).click();
    await page.getByLabel('Tệp bản thiết kế').setInputFiles(path);
    await page.getByRole('button', { name: 'Thêm 2 trang' }).click();
    await expect(page.getByRole('dialog', { name: 'Nhập bản thiết kế' })).toBeHidden();
    await expect
        .poll(() =>
            page.evaluate(() => window.__editorPages.store.getSnapshot().working.pages.length),
        )
        .toBe(4);
    await page.keyboard.press('Control+z');
    await expect
        .poll(() =>
            page.evaluate(() => window.__editorPages.store.getSnapshot().working.pages.length),
        )
        .toBe(2);
});
test('chooses a replacement for missing narration before applying the blueprint', async ({
    page,
}) => {
    await open(page, 'pages=1&audio=1');
    await page.getByRole('button', { name: 'Tác vụ trang' }).click();
    await page.getByRole('menuitem', { name: 'Nhập bản thiết kế…' }).click();
    const key = '139ae5f9-003d-4441-a7f5-500e1a087a65';
    const file = {
        format: 'bookaria.blueprint',
        version: 1,
        geometry: { pageFormat: 'A4', pageAspect: Math.SQRT2, pageWidthMm: 210 },
        workflowVariables: [],
        assets: [{ key, name: 'Lời kể đã mất', type: 'AUDIO' }],
        pages: [
            {
                key: '3ba802df-5ade-4530-bd69-b2fb925c68d9',
                title: 'Trang nhập thử',
                imageAssetId: null,
                settings: { narrationAssetId: key },
                scene: { schemaVersion: 1, objects: [] },
            },
        ],
    };
    await page.getByLabel('Tệp bản thiết kế').setInputFiles({
        name: 'test.bookaria.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(file)),
    });
    const apply = page.getByRole('button', { name: 'Thêm 1 trang', exact: true });
    await expect(apply).toBeDisabled();
    await page.getByRole('button', { name: 'Chọn thay thế' }).click();
    await page.getByRole('button', { name: 'Xem Nhạc rừng', exact: true }).click();
    await page.getByRole('button', { name: 'Dùng tài nguyên này', exact: true }).click();
    await expect(apply).toBeEnabled();
    await apply.click();
    await expect.poll(() => selectedTitle(page)).toBe('Trang nhập thử');
    const id = await page.evaluate(() => {
        const { store, router } = window.__editorPages;
        return store.getPage(router.state.location.pathname.split('/').at(-1)).settings
            .narrationAssetId;
    });
    expect(id).toBeTruthy();
    expect(id).not.toBe(key);
});
test('imports a blueprint from the empty book editor and opens the new page', async ({ page }) => {
    await open(page, 'pages=0&start=edit');
    await expect(page.getByRole('heading', { name: 'Sách chưa có trang' })).toBeVisible();
    await page.getByRole('button', { name: 'Nhập bản thiết kế…' }).click();
    const file = {
        format: 'bookaria.blueprint',
        version: 1,
        geometry: { pageFormat: 'A4', pageAspect: Math.SQRT2, pageWidthMm: 210 },
        workflowVariables: [],
        assets: [],
        pages: [
            {
                key: '7b538749-5f05-4176-b4be-d9e4d3a7c82a',
                title: 'Trang khôi phục từ sách trống',
                imageAssetId: null,
                settings: {},
                scene: { schemaVersion: 1, objects: [] },
            },
        ],
    };
    await page.getByLabel('Tệp bản thiết kế').setInputFiles({
        name: 'empty-restore.bookaria.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(file)),
    });
    await page.getByRole('button', { name: 'Thêm 1 trang', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Nhập bản thiết kế' })).toBeHidden();
    await expect.poll(() => selectedTitle(page)).toBe('Trang khôi phục từ sách trống');
});
test('overwrites a CUSTOM_MARKER page while keeping its existing background image', async ({
    page,
}) => {
    await open(page, 'pages=1&marker=1');
    await page.getByRole('button', { name: 'Đóng thiết lập AR Marker' }).click();
    await page.getByRole('button', { name: 'Tác vụ trang' }).click();
    await page.getByRole('menuitem', { name: 'Nhập bản thiết kế…' }).click();
    const file = {
        format: 'bookaria.blueprint',
        version: 1,
        geometry: { pageFormat: 'A4', pageAspect: Math.SQRT2, pageWidthMm: 210 },
        workflowVariables: [],
        assets: [],
        pages: [
            {
                key: '81d8d4a0-a0bc-4e3f-9d9b-423b4f903aa5',
                title: 'Trang ghi đè giữ nền',
                imageAssetId: null,
                settings: { lighting: 'warm' },
                scene: {
                    schemaVersion: 1,
                    objects: [
                        {
                            id: 'label1',
                            type: 'text',
                            text: 'Nội dung mới',
                            transform: {
                                position: [0, 0, 0],
                                rotation: [0, 0, 0],
                                scale: [1, 1, 1],
                            },
                        },
                    ],
                },
            },
        ],
    };
    await page.getByLabel('Tệp bản thiết kế').setInputFiles({
        name: 'overwrite-marker.bookaria.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(file)),
    });
    await page.getByLabel(/Thay nội dung trang đang mở/).check();
    await expect(page.getByLabel(/Giữ nguyên ảnh nền/)).toBeChecked();
    await page.getByRole('button', { name: 'Thay nội dung trang', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Nhập bản thiết kế' })).toBeHidden();
    await expect.poll(() => selectedTitle(page)).toBe('Trang ghi đè giữ nền');
    const state = await page.evaluate(() => {
        const { store, router } = window.__editorPages;
        const p = store.getPage(router.state.location.pathname.split('/').at(-1));
        return {
            markerMode: p?.markerMode,
            imageUrl: p?.image.url,
            text: p?.scene.objects[0]?.text,
        };
    });
    expect(state.markerMode).toBe('CUSTOM_MARKER');
    expect(state.imageUrl).toContain('/tests/browser/page.png');
    expect(state.text).toBe('Nội dung mới');
});
test('opening pages in the same book reuses the design canvas', async ({ page }) => {
    await open(page, 'pages=2');
    const canvas = page.locator('.scene-three-host canvas');
    await expect(canvas).toBeVisible();
    const original = await canvas.elementHandle();
    for (const number of [2, 1]) {
        const link = page.getByRole('link', { name: new RegExp(`^Trang ${number}:`) });
        await link.click();
        await expect(link).toHaveAttribute('aria-current', 'page');
        await expect(canvas).toBeVisible();
        expect(await canvas.evaluate((current, first) => current === first, original)).toBe(true);
    }
    const context = await original.evaluateHandle(
        (element) => element.getContext('webgl2') || element.getContext('webgl'),
    );
    await page.evaluate(() => window.__editorPages.router.navigate('/books'));
    await expect.poll(() => context.evaluate((gl) => gl.isContextLost())).toBe(true);
});

test('focusing a page thumbnail prepares its data before navigation', async ({ page }) => {
    await open(page, 'pages=2');
    const link = page.getByRole('link', { name: /^Trang 2:/ });
    const id = (await link.getAttribute('href')).split('/').at(-1);
    await link.focus();
    await expect
        .poll(() => page.evaluate((id) => Boolean(window.__editorPages.store.getPage(id)), id))
        .toBe(true);
    await expect(page.getByRole('link', { name: /^Trang 1:/ })).toHaveAttribute(
        'aria-current',
        'page',
    );
    await link.press('Enter');
    await expect(link).toHaveAttribute('aria-current', 'page');
});

test('the canvas loading status aligns with the toolbar and clears the page strip', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.route('**/skinned-transform.gltf', () => {});
    await open(page, 'pages=8&transform=1');
    const status = page.locator('.canvas-loading');
    const toolbar = page.getByRole('toolbar', { name: 'Công cụ canvas' });
    await expect(status).toBeVisible();
    const viewport = await page.locator('.canvas-viewport').boundingBox();
    const badge = await status.boundingBox();
    expect(badge.x).toBeCloseTo((await toolbar.boundingBox()).x, 0);
    expect(viewport.y + viewport.height - badge.y - badge.height).toBeCloseTo(16, 0);

    await page.setViewportSize({ width: 900, height: 768 });
    await expect
        .poll(async () => {
            const badge = await status.boundingBox();
            const dock = await page.locator('.page-strip-region').boundingBox();
            return dock.y - (badge.y + badge.height);
        })
        .toBeGreaterThanOrEqual(11);
});

test('page settings no longer offers text-to-speech generation', async ({ page }) => {
    await open(page, 'pages=1');
    await page.getByRole('button', { name: 'Thiết lập trang', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Tạo âm thanh', exact: true })).toHaveCount(0);
});

test('audio can be picked and played from the design canvas while the reader player is off', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, 'pages=1&audio=1');
    await page.getByRole('button', { name: 'Âm thanh', exact: true }).click();
    const library = page.getByRole('dialog', { name: 'Thư viện âm thanh', exact: true });
    await library.getByRole('button', { name: 'Xem Nhạc rừng', exact: true }).click();
    await page
        .getByRole('dialog', { name: 'Nhạc rừng', exact: true })
        .getByRole('button', { name: 'Thêm vào trang', exact: true })
        .click();

    const player = page.getByRole('switch', { name: 'Hiện nút phát cho người đọc' });
    await expect(player).not.toBeChecked();
    const listen = page.getByRole('button', { name: 'Nghe thử', exact: true });
    await expect(listen).toBeEnabled();
    await listen.click();
    await expect(page.getByRole('button', { name: 'Tạm dừng', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Tạm dừng', exact: true }).click();

    const canvas = page.locator('.scene-three-host canvas');
    await canvas.focus();
    await page.keyboard.press('Escape');
    await expect(player).toBeHidden();
    const bounds = await canvas.boundingBox();
    await canvas.click({ position: { x: bounds.width * 0.44, y: bounds.height * 0.43 } });
    await expect(player).toBeVisible();
    await expect(player).not.toBeChecked();
    await page.getByRole('button', { name: 'Tạm dừng', exact: true }).click();

    await page.getByRole('checkbox', { name: 'Tự phát khi đọc trang' }).check();
    await page.evaluate(() => {
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            if (this.src.endsWith('/maichi.mp3')) window.testPreviewAudio = this;
            return play.call(this);
        };
    });
    await page.getByRole('radio', { name: 'Xem trước', exact: true }).click();
    await page.getByRole('button', { name: 'Bắt đầu xem', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.testPreviewAudio?.paused)).toBe(false);
});

test('losing pointer capture ends middle-button canvas zoom and allows the next gesture', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, 'pages=1');
    const canvas = page.locator('.scene-three-host canvas');
    await expect(canvas).toBeVisible();
    const { x, y, width, height } = await canvas.boundingBox();
    const point = { x: x + width * 0.4, y: y + height * 0.4 };
    await canvas.evaluate((element) => {
        window.addEventListener(
            'pointerdown',
            (event) => {
                element.dataset.testPointerId = String(event.pointerId);
            },
            { capture: true, once: true },
        );
    });
    await page.mouse.move(point.x, point.y);
    await page.mouse.down({ button: 'middle' });
    await expect(canvas).toHaveCSS('cursor', 'ns-resize');
    await page.mouse.move(point.x, point.y + 1);
    const captured = await canvas.evaluate((element) => {
        const id = Number(element.dataset.testPointerId);
        if (!element.hasPointerCapture(id)) return false;
        element.releasePointerCapture(id);
        return true;
    });
    expect(captured).toBe(true);
    await page.mouse.move(point.x, point.y + 8);
    await expect.poll(() => canvas.evaluate((element) => element.style.cursor)).toBe('');
    await page.mouse.up({ button: 'middle' });
    await page.mouse.down({ button: 'middle' });
    await expect(canvas).toHaveCSS('cursor', 'ns-resize');
    await page.mouse.up({ button: 'middle' });
    await expect.poll(() => canvas.evaluate((element) => element.style.cursor)).toBe('');
});

test('interaction mode shows control hints and hides the page strip', async ({ page }) => {
    await open(page, 'pages=2');
    await page.getByRole('radio', { name: 'Tương tác', exact: true }).click();
    const ai = page.getByRole('button', { name: 'Trợ lý Boki', exact: true });
    const pages = page.getByRole('navigation', { name: 'Các trang trong sách' });
    const hints = page.getByRole('note', { name: 'Hướng dẫn điều khiển tương tác' });
    await expect(ai.locator('[data-boki-state]')).toBeVisible();
    await expect(pages).toBeHidden();
    const buttonBounds = await ai.boundingBox();
    expect(buttonBounds.width).toBe(buttonBounds.height);
    await expect(hints.getByText('Cuộn để thu phóng')).toBeInViewport();
    expect(buttonBounds.y + buttonBounds.height).toBeLessThan((await hints.boundingBox()).y);
    await page.getByRole('radio', { name: 'Thiết kế', exact: true }).click();
    await expect(pages).toBeVisible();
});

test('chat docks beside the editor and keeps separate drafts when changing pages', async ({
    page,
}, info) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, 'pages=2');
    const showChat = async () => {
        await page.getByRole('radio', { name: 'Tương tác', exact: true }).click();
        await page.getByRole('button', { name: 'Trợ lý Boki', exact: true }).click();
    };
    await showChat();
    const chat = page.getByRole('complementary', { name: 'Trợ lý Boki' });
    await expect(chat).toBeVisible();
    await page.getByLabel('Yêu cầu cho trợ lý').fill('Lời đọc cho trang đầu');
    const hints = await page
        .getByRole('note', { name: 'Hướng dẫn điều khiển tương tác' })
        .boundingBox();
    const bounds = await chat.boundingBox();
    expect(bounds.width).toBe(400);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(hints.y);
    await page.screenshot({ path: info.outputPath('chat-desktop.png') });
    await page.getByRole('radio', { name: 'Thiết kế', exact: true }).click();
    await expect(chat).toBeHidden();
    await page.getByRole('button', { name: 'Trợ lý Boki', exact: true }).click();
    await expect(chat.getByText('Thiết kế trang', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Yêu cầu cho trợ lý')).toHaveValue('Lời đọc cho trang đầu');
    await page.getByRole('link', { name: /^Trang 2:/ }).click();
    await showChat();
    await expect(page.getByLabel('Yêu cầu cho trợ lý')).toHaveValue('');
    await page.getByLabel('Yêu cầu cho trợ lý').fill('Lời đọc cho trang thứ hai');
    await page.getByRole('radio', { name: 'Thiết kế', exact: true }).click();
    await page.getByRole('link', { name: /^Trang 1:/ }).click();
    await showChat();
    await expect(page.getByLabel('Yêu cầu cho trợ lý')).toHaveValue('Lời đọc cho trang đầu');
});

test('design assistant edits the page and carries its proposal and undo across both tabs', async ({
    page,
}, info) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await open(page, 'pages=2&repair', 'dark');
    const launcher = page.getByRole('button', { name: 'Trợ lý Boki', exact: true });
    const objects = page.getByRole('button', { name: /^Đối tượng \(/ });
    await expect(launcher).toHaveText('');
    await expect(launcher.locator('[data-boki-state]')).toBeVisible();
    await expect
        .poll(async () => {
            const ai = await launcher.boundingBox();
            const layers = await objects.boundingBox();
            return (
                Math.abs(ai.x - layers.x - layers.width - 6) < 1 &&
                Math.abs(ai.y + ai.height - (layers.y + layers.height) - 7) < 1
            );
        })
        .toBe(true);
    await page.screenshot({ path: info.outputPath('assistant-design-launcher.png') });
    await launcher.click();
    const chat = page.getByRole('complementary', { name: 'Trợ lý Boki' });
    await expect(chat.getByText('Thiết kế trang', { exact: true })).toBeVisible();
    await expect(chat.getByRole('button', { name: 'Ẩn đối tượng khi mở trang' })).toBeVisible();
    const bounds = await chat.boundingBox();
    const toggle = page.getByRole('button', { name: 'Thu gọn trợ lý AI', exact: true });
    await expect(toggle.locator('[data-boki-state]')).toBeVisible();
    await expect(toggle).toHaveText('');
    const toggleBounds = await toggle.boundingBox();
    const dock = page.getByRole('navigation', { name: 'Các trang trong sách' });
    const dockBounds = await dock.boundingBox();
    expect(toggleBounds.y - bounds.y - bounds.height).toBeCloseTo(12, 0);
    expect(
        bounds.x >= dockBounds.x + dockBounds.width || bounds.y + bounds.height <= dockBounds.y,
    ).toBe(true);
    await page.screenshot({ path: info.outputPath('assistant-design-desktop.png') });
    await chat.getByRole('button', { name: 'Mở rộng chat', exact: true }).click();
    await expect
        .poll(async () => {
            const expanded = await chat.boundingBox();
            return (
                expanded.x >= dockBounds.x + dockBounds.width ||
                expanded.y + expanded.height <= dockBounds.y
            );
        })
        .toBe(true);
    await chat.getByRole('button', { name: 'Thu nhỏ chat', exact: true }).click();

    await page.getByLabel('Yêu cầu cho trợ lý').fill('Đổi nội dung thẻ Thông tin thành Rùa biển');
    await chat.getByRole('button', { name: 'Gửi tin nhắn' }).click();
    const proposal = chat.getByRole('region', { name: 'Đề xuất chỉnh sửa' });
    await expect(proposal.getByText('Rùa biển', { exact: true })).toBeVisible();
    const readText = () =>
        page.evaluate(() => {
            const { store, router } = window.__editorPages;
            return store
                .getPage(router.state.location.pathname.split('/').at(-1))
                ?.scene.objects.find((item) => item.id === 'target')?.text;
        });
    await expect.poll(readText).toBe('Nội dung thông tin');
    await proposal.getByRole('button', { name: 'Áp dụng thay đổi' }).click();
    await expect.poll(readText).toBe('Rùa biển');
    await objects.click();
    await page
        .locator('#scene-object-layers')
        .getByRole('button', { name: 'Chọn Thông tin', exact: true })
        .click();
    const textField = page.getByRole('textbox', { name: 'Nội dung chữ', exact: true });
    await textField.fill('Rùa biển sửa tay');
    await textField.press('Tab');
    await expect.poll(readText).toBe('Rùa biển sửa tay');
    await launcher.click();
    await expect(
        proposal.getByText('Đã áp dụng · Có chỉnh sửa tiếp', { exact: true }),
    ).toBeVisible();
    await page.getByTestId('scene-history-undo').click();
    await expect.poll(readText).toBe('Rùa biển');
    await page.getByTestId('scene-history-undo').click();
    await expect.poll(readText).toBe('Nội dung thông tin');
    await expect(proposal.getByText('Đã hoàn tác', { exact: true })).toBeVisible();
    await page.getByTestId('scene-history-redo').click();
    await expect.poll(readText).toBe('Rùa biển');
    await page.getByRole('radio', { name: 'Tương tác', exact: true }).click();
    await expect(chat).toBeHidden();
    await page.getByRole('button', { name: 'Trợ lý Boki', exact: true }).click();
    await expect(chat.getByText('Tương tác', { exact: true })).toBeVisible();
    await expect(proposal.getByText('Đã áp dụng vào bản nháp')).toBeVisible();
    await page.getByTestId('scene-history-undo').click();
    await expect.poll(readText).toBe('Nội dung thông tin');
});

test('design assistant and Objects stay together around a wide page strip', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await open(page, 'pages=9');
    const launcher = page.getByRole('button', { name: 'Trợ lý Boki', exact: true });
    const objects = page.getByRole('button', { name: /^Đối tượng \(/ });
    await expect(launcher).toBeVisible();
    await expect
        .poll(async () => {
            const ai = await launcher.boundingBox();
            const layers = await objects.boundingBox();
            return (
                Math.abs(ai.x - layers.x - layers.width - 6) < 1 &&
                Math.abs(ai.y + ai.height - (layers.y + layers.height) - 7) < 1
            );
        })
        .toBe(true);
    const dock = await page.locator('.page-strip-region').boundingBox();
    const ai = await launcher.boundingBox();
    expect(ai.x >= dock.x + dock.width || ai.y + ai.height <= dock.y).toBe(true);
    await launcher.click();
    await expect(
        page.getByRole('button', { name: 'Thu gọn trợ lý AI' }).locator('[data-boki-state]'),
    ).toBeVisible();
    await expect(page.getByLabel('Yêu cầu cho trợ lý')).toBeVisible();
});

test('chat yields to design and interaction inspectors and keeps the typed draft', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, 'pages=2&repair');
    const launcher = page.getByRole('button', { name: 'Trợ lý Boki', exact: true });
    const chat = page.getByRole('complementary', { name: 'Trợ lý Boki', exact: true });
    const objects = page.getByRole('button', { name: /^Đối tượng \(/ });
    const layers = page.locator('#scene-object-layers');
    const inspector = page.locator('aside[aria-label="Bảng chỉnh sửa"]');
    const input = page.getByLabel('Yêu cầu cho trợ lý');

    await objects.click();
    await expect(layers).toBeVisible();
    await launcher.click();
    await expect(layers).toBeHidden();
    await input.fill('Giữ nội dung đang nhập');
    await objects.click();
    await expect(chat).toBeHidden();
    await layers.getByRole('button', { name: 'Chọn Thông tin', exact: true }).click();
    await expect(inspector).toHaveAttribute('aria-hidden', 'false');
    await launcher.click();
    await expect(inspector).toHaveAttribute('aria-hidden', 'true');
    await expect(layers).toBeHidden();
    await expect(input).toHaveValue('Giữ nội dung đang nhập');
    await page.locator('.scene-three-host canvas').focus();
    await page.keyboard.press('Control+a');
    await expect(chat).toBeHidden();
    await expect(inspector).toHaveAttribute('aria-hidden', 'false');

    await page.getByRole('radio', { name: 'Tương tác', exact: true }).click();
    const workflow = page.getByRole('region', { name: 'Workspace tương tác', exact: true });
    await workflow.getByRole('button', { name: /^Hiện thông tin Khi chạm/ }).click();
    const stepInspector = page.getByRole('complementary', {
        name: 'Thiết lập bước tương tác',
        exact: true,
    });
    const block = page.locator('[data-workflow-step="action-0"] .workflow-drag');
    await block.click();
    await expect(stepInspector).toBeVisible();
    await launcher.click();
    await expect(stepInspector).toBeHidden();
    await expect(input).toHaveValue('Giữ nội dung đang nhập');
    await block.click();
    await expect(chat).toBeHidden();
    await expect(stepInspector).toBeVisible();
    await launcher.click();
    await workflow.getByRole('tab', { name: /^Ghi nhớ/ }).click();
    await expect(chat).toBeHidden();
    await expect(workflow.getByRole('tab', { name: /^Ghi nhớ/ })).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await launcher.click();
    await expect(workflow.getByRole('tab', { name: 'Luồng', exact: true })).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await expect(input).toHaveValue('Giữ nội dung đang nhập');
});

for (const [theme, width, height] of [
    ['light', 1366, 768],
    ['dark', 1920, 1080],
]) {
    test(`last page ${theme}: keeps editor and +, restores with undo, and can add again`, async ({
        page,
    }, info) => {
        await page.setViewportSize({ width, height });
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await open(page, 'pages=1', theme);
        await remove(page, 1);
        await expect(page.getByRole('heading', { name: 'Sách chưa có trang' })).toBeVisible();
        await expect
            .poll(() => page.evaluate(() => window.__editorPages.router.state.location.pathname))
            .toMatch(/\/edit$/);
        await expect(page.getByRole('navigation', { name: 'Các trang trong sách' })).toBeVisible();
        await expect(page.getByRole('complementary', { name: 'Công cụ editor' })).toBeVisible();
        await expect(
            page.getByRole('button', { name: 'Thiết lập trang', exact: true }),
        ).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Thêm trang', exact: true })).toBeEnabled();
        await expect(page.getByRole('button', { name: 'Lưu sách', exact: true })).toBeEnabled();
        await expect(page.getByRole('note', { name: 'Hướng dẫn điều khiển canvas' })).toBeVisible();
        await expect(page.getByText('Kéo trái: xoay', { exact: true })).toBeVisible();
        await expect(page.getByText('Cuộn: zoom', { exact: true })).toBeVisible();
        const alignment = await page.evaluate(() => {
            const workspace = document.querySelector('.scene-workspace').getBoundingClientRect();
            const strip = document.querySelector('.page-strip-region').getBoundingClientRect();
            const add = document.querySelector('.strip-add-page').getBoundingClientRect();
            const title = document.getElementById('empty-book-heading').getBoundingClientRect();
            const hints = document
                .querySelector('[data-canvas-hints-host]')
                .getBoundingClientRect();
            return {
                stripCenter: Math.abs(
                    strip.x + strip.width / 2 - (workspace.x + workspace.width / 2),
                ),
                addCenterX: Math.abs(add.x + add.width / 2 - (strip.x + strip.width / 2)),
                addCenterY: Math.abs(add.y + add.height / 2 - (strip.y + strip.height / 2)),
                titleCenter: Math.abs(
                    title.x + title.width / 2 - (workspace.x + workspace.width / 2),
                ),
                hintsGap: hints.top - strip.bottom,
                hintsBottom: hints.bottom,
            };
        });
        expect(alignment.stripCenter).toBeLessThanOrEqual(1);
        expect(alignment.addCenterX).toBeLessThanOrEqual(1);
        expect(alignment.addCenterY).toBeLessThanOrEqual(1);
        expect(alignment.titleCenter).toBeLessThanOrEqual(1);
        expect(alignment.hintsGap).toBeGreaterThanOrEqual(15);
        expect(alignment.hintsGap).toBeLessThanOrEqual(17);
        expect(alignment.hintsBottom).toBe(height);
        expect(
            await page.evaluate(() => ({
                x: document.documentElement.scrollWidth > innerWidth,
                y: document.documentElement.scrollHeight > innerHeight,
            })),
        ).toEqual({ x: false, y: false });
        await page.screenshot({ path: info.outputPath(`empty-editor-${theme}.png`) });
        await page.getByRole('button', { name: 'Lưu sách', exact: true }).click();
        await expect
            .poll(() => page.evaluate(() => window.__editorPages.store.getSnapshot().dirty))
            .toBe(false);
        if (theme === 'dark') await page.keyboard.press('Control+z');
        else await page.getByTestId('scene-history-undo').click();
        await expect.poll(() => selectedTitle(page)).toBe('Nội dung 1');
        await expect(page.locator('[data-empty-book]')).toHaveCount(0);
        await remove(page, 1);
        await page.getByRole('button', { name: 'Thêm trang', exact: true }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page
            .getByRole('dialog')
            .getByRole('button', { name: 'Thêm trang trắng', exact: true })
            .click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page.locator('[data-empty-book]')).toHaveCount(0);
        await expect
            .poll(() =>
                page.evaluate(() => window.__editorPages.store.getSnapshot().working.pages.length),
            )
            .toBe(1);
        expect(errors).toEqual([]);
    });
}
test('deleting a middle page selects the next one; deleting the last selects the preceding one', async ({
    page,
}) => {
    await open(page, 'pages=3&start=1');
    await remove(page, 2);
    await expect.poll(() => selectedTitle(page)).toBe('Nội dung 3');
    await remove(page, 2);
    await expect.poll(() => selectedTitle(page)).toBe('Nội dung 1');
});
test('deleting a different page keeps the open page', async ({ page }) => {
    await open(page, 'pages=3&start=1');
    await remove(page, 1);
    await expect.poll(() => selectedTitle(page)).toBe('Nội dung 2');
});
test('an empty book enters the editor, keeps an active add dialog, and opens a page after closing it', async ({
    page,
}) => {
    await open(page, 'pages=0&start=edit');
    await expect(page.locator('[data-empty-book]')).toBeVisible();
    await page.getByRole('button', { name: 'Thêm trang', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.evaluate(() => window.__editorPages.store.addBlankPage());
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.locator('[data-empty-book]')).toBeVisible();
    await page.getByRole('button', { name: 'Hủy', exact: true }).click();
    await expect(page.locator('[data-empty-book]')).toHaveCount(0);
    await expect(page.getByText('Chọn trang để tiếp tục', { exact: true })).toHaveCount(0);
});
test('shows a mouse-wheel scroll hint on the page strip from 2 pages onward and scrolls when overflowing', async ({
    page,
}, info) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await open(page, 'pages=0&start=edit');
    await expect(page.getByText('Lăn chuột để cuộn danh sách trang', { exact: true })).toHaveCount(
        0,
    );

    await open(page, 'pages=3');
    await expect(
        page.getByText('Lăn chuột để cuộn danh sách trang', { exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: info.outputPath('page-strip-scroll-hint-3.png') });

    await open(page, 'pages=20');
    const hint = page.getByText('Lăn chuột để cuộn danh sách trang', { exact: true });
    await expect(hint).toBeVisible();
    const scroller = page.locator('[data-page-scroll]');
    const before = await scroller.evaluate((el) => el.scrollLeft);
    const box = await hint.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 320);
    await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(before);
    await page.screenshot({ path: info.outputPath('page-strip-scroll-hint.png') });
});
