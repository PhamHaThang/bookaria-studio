import { expect, test } from '@playwright/test';

async function open(page, path = '/books') {
    await page.goto(`/tests/browser/studio-navigation.html?path=${encodeURIComponent(path)}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

test('Studio recovers from a failed overview import and renders its chart after reload', async ({
    page,
}) => {
    await page.route('**/api/v1/**', (route) => {
        const { pathname, searchParams } = new URL(route.request().url());
        const reply = (data) => route.fulfill({ json: { data } });
        switch (pathname) {
            case '/api/v1/auth/refresh':
                return reply({ accessToken: 'test-token', expiresIn: 3600 });
            case '/api/v1/me':
                return reply({
                    id: '11111111-1111-4111-8111-111111111111',
                    email: 'author@example.test',
                    displayName: 'Tác giả kiểm thử',
                    avatarUrl: null,
                    organization: null,
                    bio: null,
                    role: 'AUTHOR',
                    emailVerified: true,
                    storage: { usedBytes: 0, quotaBytes: 500000000 },
                    createdAt: '2026-11-20T00:00:00Z',
                });
            case '/api/v1/studio/reading-stats':
                return reply({
                    opensLast7Days: 3,
                    opensPrevious7Days: 0,
                    opensByDay: Array.from({ length: 14 }, (_, index) => ({
                        date: `2026-11-${index + 10}`,
                        opens: index === 13 ? 3 : 0,
                    })),
                    topBooks: [],
                });
            case '/api/v1/books':
            case '/api/v1/assets':
            case '/api/v1/me/notifications':
                return route.fulfill({
                    json: {
                        data: [],
                        meta: {
                            page: 1,
                            limit: Number(searchParams.get('limit') || 12),
                            total: 0,
                            totalPages: 0,
                        },
                    },
                });
            default:
                return route.abort();
        }
    });
    await page.route(
        /\/StudioOverviewPage(?:\.tsx|-[\w-]+\.js)(?:\?|$)/,
        (route) => route.abort(),
        { times: 1 },
    );
    await page.goto('/studio');
    await expect(page.getByRole('heading', { name: 'Không mở được trang' })).toBeVisible();
    await page.getByRole('button', { name: 'Tải lại trang' }).click();
    await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
    await expect(
        page.getByLabel('Biểu đồ lượt mở sách theo ngày').locator('svg.recharts-surface').first(),
    ).toBeVisible();
});

test('unverified authors must confirm email before returning to a Studio deep link', async ({
    page,
}) => {
    await page.goto('/tests/browser/studio-navigation.html?unverified&path=%2Fassets');
    const dialog = page.getByRole('dialog', { name: 'Kiểm tra email của bạn' });
    await expect(dialog).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tài nguyên', exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Tôi đã xác minh' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Gửi lại email', exact: true }).click();
    const toasts = page.locator('[data-sonner-toast]');
    await expect(toasts.getByText('Đã gửi email xác minh.')).toBeVisible();
    await page.evaluate(() => {
        window.dispatchEvent(new Event('verify-fixture-email'));
        window.dispatchEvent(new Event('focus'));
    });
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Tài nguyên', exact: true })).toBeVisible();
});

test('the resource library opens email verification and restores its search after verification', async ({
    page,
}) => {
    const path = encodeURIComponent('/resources?q=demo');
    await page.goto(`/tests/browser/studio-navigation.html?unverified&path=${path}`);
    const dialog = page.getByRole('dialog', { name: 'Kiểm tra email của bạn' });
    const search = page.getByPlaceholder('Tìm theo tên tài nguyên');
    await expect(dialog).toBeVisible();
    await expect(search).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Gửi lại email', exact: true }).click();
    await expect(
        page.locator('[data-sonner-toast]').getByText('Đã gửi email xác minh.'),
    ).toBeVisible();
    await page.evaluate(() => {
        window.dispatchEvent(new Event('verify-fixture-email'));
        window.dispatchEvent(new Event('focus'));
    });
    await expect(dialog).toBeHidden();
    await expect(
        page.getByRole('heading', { name: 'Thư viện tài nguyên', exact: true }),
    ).toBeVisible();
    await expect(search).toHaveValue('demo');
});

test('avatar upload prompts for verification without discarding profile edits', async ({
    page,
}) => {
    await page.goto('/tests/browser/studio-navigation.html?unverified&path=%2Fprofile');
    const name = page.getByLabel('Họ tên');
    await name.fill('Tên đang chỉnh sửa');
    const choose = page.getByRole('button', { name: 'Chọn ảnh đại diện', exact: true });
    await choose.click();
    const dialog = page.getByRole('dialog', { name: 'Kiểm tra email của bạn' });
    await expect(dialog).toContainText('để tải ảnh đại diện');
    await dialog.getByRole('button', { name: 'Gửi lại email', exact: true }).click();
    await expect(
        page.locator('[data-sonner-toast]').getByText('Đã gửi email xác minh.'),
    ).toBeVisible();
    await page.evaluate(() => {
        window.dispatchEvent(new Event('verify-fixture-email'));
        window.dispatchEvent(new Event('focus'));
    });
    await expect(dialog).toBeHidden();
    await expect(name).toHaveValue('Tên đang chỉnh sửa');
    await expect(page.getByText('Email đã được xác minh.', { exact: true })).toBeVisible();
    await Promise.all([page.waitForEvent('filechooser'), choose.click()]);
});

test('opening the verification link submits the token once and opens Studio', async ({ page }) => {
    let requests = 0;
    await page.route('**/api/v1/auth/verify-email', async (route) => {
        requests++;
        expect(route.request().method()).toBe('POST');
        expect(route.request().postDataJSON()).toEqual({ token: 'fixture-email-token' });
        await page.evaluate(() => window.dispatchEvent(new Event('verify-fixture-email')));
        await route.fulfill({ json: { data: { emailVerified: true } } });
    });
    const link = encodeURIComponent('/verify-email?token=fixture-email-token&next=%2Fassets');
    await page.goto(`/tests/browser/studio-navigation.html?strict&unverified&path=${link}`);
    await expect(page.getByRole('heading', { name: 'Tài nguyên', exact: true })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(requests).toBe(1);
});

test('an unsuccessful verification link reports the error and lets the user sign out', async ({
    page,
}) => {
    await page.route('**/api/v1/auth/verify-email', (route) =>
        route.fulfill({
            status: 400,
            json: {
                error: {
                    code: 'TOKEN_INVALID',
                    message: 'Liên kết xác minh đã hết hạn.',
                    requestId: 'test',
                },
            },
        }),
    );
    const link = encodeURIComponent('/verify-email?token=expired-fixture');
    await page.goto(`/tests/browser/studio-navigation.html?unverified&path=${link}`);
    const dialog = page.getByRole('dialog', { name: 'Chưa xác minh được email' });
    const resend = dialog.getByRole('button', { name: 'Gửi lại email', exact: true });
    await expect(resend).toBeEnabled();
    const error = 'Liên kết xác minh đã hết hạn.';
    await expect(page.locator('[data-sonner-toast]').getByText(error)).toBeVisible();
    await expect(dialog.getByText(error)).toHaveCount(0);
    await resend.click();
    await expect(
        page.locator('[data-sonner-toast]').getByText('Đã gửi email xác minh.'),
    ).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Gửi lại sau/ })).toBeDisabled();
    await page.route('**/api/v1/auth/logout', (route) => route.fulfill({ status: 204 }));
    const logout = page.waitForRequest((request) => request.url().endsWith('/auth/logout'));
    await dialog.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    expect((await logout).method()).toBe('POST');
    await expect(dialog).toBeHidden();
});

test('a verification link without a session offers login before requesting another email', async ({
    page,
}) => {
    const path = encodeURIComponent('/verify-email');
    await page.goto(`/tests/browser/studio-navigation.html?anonymous&path=${path}`);
    const dialog = page.getByRole('dialog', { name: 'Chưa xác minh được email' });
    await dialog.getByRole('link', { name: 'Đăng nhập để gửi lại email' }).click();
    await expect(page.getByRole('dialog', { name: 'Chào mừng trở lại' })).toBeVisible();
});

test('email verification respects the server retry time before allowing another send', async ({
    page,
}) => {
    let requests = 0;
    await page.route('**/api/v1/auth/resend-verification', (route) => {
        requests++;
        return requests === 1
            ? route.fulfill({
                  status: 429,
                  json: {
                      error: {
                          code: 'RATE_LIMITED',
                          message: 'Vui lòng đợi.',
                          details: { retryAfterSeconds: 12 },
                          requestId: 'test',
                      },
                  },
              })
            : route.fulfill({ status: 204 });
    });
    await page.clock.install();
    await page.goto(
        '/tests/browser/studio-navigation.html?unverified&mock-resend-http&path=%2Fassets',
    );
    const dialog = page.getByRole('dialog', { name: 'Kiểm tra email của bạn' });
    const resend = dialog.getByRole('button', { name: 'Gửi lại email', exact: true });
    await resend.click();
    await expect(dialog.getByRole('button', { name: /Gửi lại sau 12 giây/ })).toBeDisabled();
    await page.clock.fastForward(12_000);
    await resend.click();
    await expect(
        page.locator('[data-sonner-toast]').getByText('Đã gửi email xác minh.'),
    ).toBeVisible();
    expect(requests).toBe(2);
});

test('a registration email failure keeps the account in the verification dialog', async ({
    page,
}) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.route('**/api/v1/auth/register', (route) =>
        route.fulfill({
            status: 201,
            json: {
                data: {
                    user: {
                        id: '11111111-1111-4111-8111-111111111111',
                        displayName: 'Tác giả',
                        email: 'author@example.test',
                        role: 'AUTHOR',
                        emailVerified: false,
                    },
                    accessToken: 'fixture-access-token',
                    expiresIn: 600,
                    verificationEmailSent: false,
                },
            },
        }),
    );
    const location = encodeURIComponent('/?auth=register&next=%2Fstudio');
    await page.goto(`/tests/browser/studio-navigation.html?anonymous&unverified&path=${location}`);
    const register = page.getByRole('dialog', { name: 'Tạo tài khoản', exact: true });
    await expect(register).toBeVisible();
    expect(
        await register.evaluate((dialog) => dialog.scrollHeight - dialog.clientHeight),
    ).toBeLessThanOrEqual(1);
    await register.getByLabel('Họ tên').fill('Tác giả');
    await register.getByLabel('Email', { exact: true }).fill('author@example.test');
    await register.getByLabel('Mật khẩu', { exact: true }).fill('Fixture-password-12');
    await register.getByLabel('Nhập lại mật khẩu').fill('Fixture-password-12');
    await register.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
    const verify = page.getByRole('dialog', { name: 'Kiểm tra email của bạn' });
    const error = 'Chưa gửi được email xác minh.';
    await expect(
        page.locator('[data-sonner-toast]').getByText(error, { exact: false }),
    ).toBeVisible();
    await expect(verify.getByText(error, { exact: false })).toHaveCount(0);
    const resend = verify.getByRole('button', { name: 'Gửi lại email', exact: true });
    await resend.click();
    await expect(
        page.locator('[data-sonner-toast]').getByText('Đã gửi email xác minh.'),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tổng quan Studio' })).toHaveCount(0);
    await page.route('**/api/v1/auth/logout', (route) => route.fulfill({ status: 204 }));
    const logout = page.waitForRequest((request) => request.url().endsWith('/auth/logout'));
    await verify.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    expect((await logout).method()).toBe('POST');
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

for (const reducedMotion of ['no-preference', 'reduce']) {
    test(`Studio bottom navigation shows accessible icons without animation: ${reducedMotion}`, async ({
        page,
    }) => {
        await page.setViewportSize({ width: 639, height: 900 });
        await page.emulateMedia({ reducedMotion });
        await open(page);
        const nav = page.getByRole('navigation', { name: 'Điều hướng Studio dưới', exact: true });
        await expect(nav.getByRole('link')).toHaveCount(5);
        for (const link of await nav.getByRole('link').all()) {
            expect(await link.getAttribute('aria-label')).toBeTruthy();
            expect((await link.textContent()).trim()).toBe('');
            await expect(link.locator('svg')).toBeVisible();
            await expect(link).toHaveCSS('transition-duration', '0s');
        }
        const books = nav.getByRole('link', { name: 'Sách của tôi', exact: true });
        const assets = nav.getByRole('link', { name: 'Tài nguyên', exact: true });
        for (const link of [assets, books, assets]) {
            await link.click();
            await expect(link).toHaveAttribute('aria-current', 'page');
        }
        await assets.hover();
        await page.mouse.down();
        try {
            await expect(assets).toHaveCSS('transform', 'none');
            await expect(assets).toHaveCSS('scale', 'none');
            expect(await nav.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
        } finally {
            await page.mouse.up();
        }
        const tabs = await nav.locator('[data-slot="studio-bottom-tabs"]').boundingBox();
        const bar = await nav.boundingBox();
        expect(Math.abs(tabs.width - bar.width)).toBeLessThan(1);
        expect(tabs.width).toBeGreaterThan(512);
    });
}

for (const theme of ['light', 'dark']) {
    for (const width of [320, 677, 1280]) {
        for (const path of ['/studio', '/books', '/assets', '/stats', '/books/trash']) {
            test(`Studio page controls fit their content: ${theme} ${width} ${path}`, async ({
                page,
            }) => {
                await page.setViewportSize({ width, height: 900 });
                await page.emulateMedia({ reducedMotion: 'reduce' });
                await page.addInitScript(
                    (theme) => localStorage.setItem('bookaria.theme', theme),
                    theme,
                );
                const errors = [];
                page.on('pageerror', (error) => errors.push(error.message));
                await page.goto(
                    `/tests/browser/studio-navigation.html?real=1&path=${encodeURIComponent(path)}`,
                );
                const header = page.locator('[data-slot="studio-page-header"]');
                await expect(header.getByRole('heading', { level: 1 })).toBeVisible();
                const bounds = await page.locator('.studio-main').boundingBox();
                const title = await header.getByRole('heading', { level: 1 }).boundingBox();
                expect(title.x).toBeGreaterThanOrEqual(bounds.x);
                expect(title.x + title.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
                if (width >= 640 && width < 1280) {
                    const card = page
                        .locator('[data-slot="studio-storage-summary"]')
                        .getByRole('region', { name: 'Dung lượng tài nguyên' });
                    await expect(card).toBeVisible();
                    await expect(card.getByRole('progressbar')).toBeVisible();
                    const cardBox = await card.boundingBox();
                    expect(Math.abs(cardBox.width - bounds.width)).toBeLessThan(1);
                    const heading = await header.boundingBox();
                    expect(
                        Math.abs(cardBox.x + cardBox.width - bounds.x - bounds.width),
                    ).toBeLessThan(1);
                    expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(heading.y);
                }
                const actions = header.locator('[data-slot="studio-page-actions"]');
                const actionRows = await actions
                    .locator(':scope > a, :scope > button')
                    .evaluateAll((items) =>
                        items.map((item) => ({
                            text: item.textContent,
                            box: item.getBoundingClientRect().toJSON(),
                            wrap: getComputedStyle(item).whiteSpace,
                        })),
                    );
                for (const action of actionRows) {
                    expect(action.box.height, action.text).toBeGreaterThanOrEqual(44);
                    expect(action.box.x, action.text).toBeGreaterThanOrEqual(bounds.x);
                    expect(action.box.right, action.text).toBeLessThanOrEqual(
                        bounds.x + bounds.width + 1,
                    );
                    expect(action.wrap, action.text).toBe('nowrap');
                }
                for (let i = 0; i < actionRows.length; i++)
                    for (let j = i + 1; j < actionRows.length; j++) {
                        const a = actionRows[i].box,
                            b = actionRows[j].box;
                        expect(
                            a.right <= b.x + 1 ||
                                b.right <= a.x + 1 ||
                                a.bottom <= b.y + 1 ||
                                b.bottom <= a.y + 1,
                        ).toBe(true);
                    }
                const filter = page.locator('[data-slot="filter-bar"]');
                if (path !== '/studio') {
                    await expect(filter.getByRole('status')).toContainText(
                        path === '/assets'
                            ? '9 tài nguyên'
                            : path === '/books/trash'
                              ? '0 cuốn sách'
                              : '1 cuốn sách',
                    );
                    const chips = await filter.getByRole('radiogroup').boundingBox();
                    const count = await filter.getByRole('status').boundingBox();
                    expect(count.x).toBeGreaterThanOrEqual(bounds.x);
                    expect(count.x + count.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
                    if (bounds.width < 704) {
                        expect(count.y).toBeGreaterThanOrEqual(chips.y + chips.height);
                        expect(Math.abs(count.x - chips.x)).toBeLessThan(2);
                    }
                    for (const chip of await filter.getByRole('radio').all()) {
                        expect((await chip.boundingBox()).height).toBeGreaterThanOrEqual(44);
                    }
                }
                if (path === '/assets') {
                    await page.getByRole('radio', { name: 'Hình ảnh', exact: true }).click();
                    await expect(
                        page.getByRole('radio', { name: 'Hình ảnh', exact: true }),
                    ).toHaveAttribute('data-state', 'on');
                    await expect(filter.getByRole('status')).toContainText('9 tài nguyên');
                }
                const size = await page.evaluate(() => ({
                    scroll: document.documentElement.scrollWidth,
                    available: document.documentElement.clientWidth,
                }));
                expect(size.scroll).toBeLessThanOrEqual(size.available);
                expect(errors).toEqual([]);
            });
        }
    }
}

for (const theme of ['light', 'dark']) {
    for (const width of [320, 390, 639, 640, 768, 1024, 1279, 1280, 1440]) {
        test(`Studio navigation responds without hiding destinations: ${theme} ${width}`, async ({
            page,
        }) => {
            await page.setViewportSize({ width, height: 900 });
            const errors = [];
            page.on('pageerror', (error) => errors.push(error.message));
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await page.addInitScript(
                (theme) => localStorage.setItem('bookaria.theme', theme),
                theme,
            );
            await open(page);
            const side = page.getByRole('navigation', { name: 'Điều hướng Studio', exact: true });
            const bottom = page.getByRole('navigation', {
                name: 'Điều hướng Studio dưới',
                exact: true,
            });
            if (width < 640) {
                await expect(side).toBeHidden();
                await expect(bottom).toBeVisible();
                const barBox = await bottom.boundingBox();
                const tabsBox = await bottom
                    .locator('[data-slot="studio-bottom-tabs"]')
                    .boundingBox();
                expect(Math.abs(tabsBox.width - barBox.width)).toBeLessThan(1);
                await expect(bottom.getByRole('link')).toHaveCount(5);
                await expect(
                    bottom.getByRole('link', { name: 'Sách của tôi', exact: true }),
                ).toHaveAttribute('aria-current', 'page');
                for (const control of await bottom.getByRole('link').all()) {
                    const box = await control.boundingBox();
                    expect(box.width).toBe(48);
                    expect(box.height).toBe(48);
                    const icon = control.locator('svg');
                    await expect(icon).toHaveCSS('width', '22px');
                    await expect(icon).toHaveCSS('stroke-width', '1.8px');
                    const iconBox = await icon.boundingBox();
                    expect(
                        Math.abs(iconBox.x + iconBox.width / 2 - box.x - box.width / 2),
                    ).toBeLessThan(0.5);
                    expect(
                        Math.abs(iconBox.y + iconBox.height / 2 - box.y - box.height / 2),
                    ).toBeLessThan(0.5);
                }
                await bottom.getByRole('link', { name: 'Tài nguyên', exact: true }).click();
                await expect(
                    page.getByRole('heading', { name: 'Tài nguyên', exact: true }),
                ).toBeVisible();
                const trash = bottom.getByRole('link', { name: 'Thùng rác', exact: true });
                await trash.click();
                await expect(
                    page.getByRole('heading', { name: 'Thùng rác', exact: true }),
                ).toBeVisible();
                await expect(trash).toHaveAttribute('aria-current', 'page');
                await expect(trash).toHaveCSS(
                    'background-color',
                    theme === 'dark' ? 'rgb(229, 229, 229)' : 'rgb(36, 36, 36)',
                );
                await expect(
                    page.getByRole('button', { name: 'Thêm trong Studio', exact: true }),
                ).toHaveCount(0);
                await expect(
                    page.locator('main').getByRole('region', { name: 'Dung lượng tài nguyên' }),
                ).toBeVisible();
                const storage = await page
                    .locator('main')
                    .getByRole('region', { name: 'Dung lượng tài nguyên' })
                    .boundingBox();
                const heading = await page.getByRole('heading', { level: 1 }).boundingBox();
                expect(storage.y + storage.height).toBeLessThanOrEqual(heading.y);
                await page
                    .getByRole('button', { name: 'Cuối trang thử nghiệm', exact: true })
                    .scrollIntoViewIfNeeded();
                await page.evaluate(() =>
                    window.scrollTo(0, document.documentElement.scrollHeight),
                );
                const last = await page
                    .getByRole('button', { name: 'Cuối trang thử nghiệm', exact: true })
                    .boundingBox();
                const nav = await bottom.boundingBox();
                const scrollTop = await page
                    .locator('[data-slot="floating-scroll-to-top"]')
                    .boundingBox();
                expect(last.y + last.height).toBeLessThanOrEqual(nav.y);
                expect(scrollTop.y + scrollTop.height).toBeLessThanOrEqual(nav.y - 8);
            } else {
                await expect(bottom).toBeHidden();
                await expect(side).toBeVisible();
                const box = await page.locator('[data-slot="sidebar"]').boundingBox();
                expect(box.width).toBe(width < 1280 ? 44 : 224);
                await expect(side.getByRole('link')).toHaveCount(5);
                await expect(
                    side.getByRole('link', { name: 'Sách của tôi', exact: true }),
                ).toHaveAttribute('aria-current', 'page');
                if (width < 1280) {
                    const rail = page.locator('[data-slot="sidebar"]');
                    await expect(rail).toHaveCSS('padding-left', '0px');
                    await expect(rail).toHaveCSS('padding-right', '0px');
                    const logo = await page
                        .locator('.site-header')
                        .getByRole('link', { name: 'Bookaria - Trang chủ', exact: true })
                        .boundingBox();
                    expect(Math.abs(box.x - logo.x)).toBeLessThan(1);
                    await expect(
                        side.getByRole('button', {
                            name: 'Xem dung lượng tài nguyên',
                            exact: true,
                        }),
                    ).toHaveCount(0);
                    const storage = page
                        .locator('main')
                        .getByRole('region', { name: 'Dung lượng tài nguyên' });
                    await expect(storage).toBeVisible();
                    await expect(storage).toContainText('10 MB / 500 MB');
                    await expect(storage.getByRole('progressbar')).toBeVisible();
                    const storageBox = await storage.boundingBox();
                    const mainBox = await page.locator('.studio-main').boundingBox();
                    expect(
                        Math.abs(storageBox.x + storageBox.width - mainBox.x - mainBox.width),
                    ).toBeLessThan(1);
                    expect(Math.abs(storageBox.y - mainBox.y)).toBeLessThan(1);
                    const controls = await side.getByRole('link').all();
                    const boxes = await Promise.all(
                        controls.map((control) => control.boundingBox()),
                    );
                    for (let index = 0; index < boxes.length; index++) {
                        expect(boxes[index].width).toBe(44);
                        expect(boxes[index].height).toBe(44);
                        await expect(controls[index].locator('svg')).toHaveCSS('width', '20px');
                        if (index) {
                            expect(Math.abs(boxes[index].y - boxes[index - 1].y - 50)).toBeLessThan(
                                1,
                            );
                            expect(Math.abs(boxes[index].x - boxes[index - 1].x)).toBeLessThan(1);
                        }
                    }
                    await expect(side.getByRole('link').first().locator('span')).toHaveCSS(
                        'position',
                        'absolute',
                    );
                    await side.getByRole('link', { name: 'Thống kê', exact: true }).hover();
                    await expect(page.getByRole('tooltip')).toHaveText('Thống kê');
                } else {
                    const storageFooter = await page
                        .locator('[data-slot="sidebar-footer"]')
                        .boundingBox();
                    const navBox = await side.boundingBox();
                    expect(storageFooter.y).toBeGreaterThanOrEqual(navBox.y + navBox.height);
                    await expect(side.getByRole('link').first().locator('span')).toHaveCSS(
                        'position',
                        'static',
                    );
                    await expect(
                        page.getByRole('region', { name: 'Dung lượng tài nguyên' }),
                    ).toBeVisible();
                }
                await side.getByRole('link', { name: 'Thống kê', exact: true }).click();
                await expect(
                    page.getByRole('heading', { name: 'Thống kê', exact: true }),
                ).toBeVisible();
            }
            const size = await page.evaluate(() => ({
                scroll: document.documentElement.scrollWidth,
                available: document.documentElement.clientWidth,
            }));
            expect(size.scroll).toBeLessThanOrEqual(size.available);
            expect(errors).toEqual([]);
        });
    }
}

test('Studio keeps storage cards visible across breakpoints and excludes them from the editor', async ({
    page,
}) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await open(page);
    const summary = page.locator('[data-slot="studio-storage-summary"]');
    await expect(summary.getByRole('region', { name: 'Dung lượng tài nguyên' })).toBeVisible();
    await page.setViewportSize({ width: 800, height: 900 });
    await expect(summary.getByRole('progressbar')).toBeVisible();
    const mainBox = await page.locator('.studio-main').boundingBox();
    const storageBox = await summary
        .getByRole('region', { name: 'Dung lượng tài nguyên' })
        .boundingBox();
    expect(Math.abs(storageBox.width - mainBox.width)).toBeLessThan(1);
    await expect(
        page.getByRole('button', { name: 'Xem dung lượng tài nguyên', exact: true }),
    ).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(summary).toBeHidden();
    await expect(
        page
            .locator('[data-slot="sidebar-footer"]')
            .getByRole('region', { name: 'Dung lượng tài nguyên' }),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 900 });
    await expect(summary.getByRole('progressbar')).toBeVisible();
    await page.getByRole('link', { name: 'Mở editor thử nghiệm', exact: true }).click();
    await expect(
        page.getByRole('heading', { name: 'Editor thử nghiệm', exact: true }),
    ).toBeVisible();
    await expect(
        page.getByRole('navigation', { name: 'Điều hướng Studio dưới', exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Dung lượng tài nguyên' })).toHaveCount(0);
    await expect(page.locator('.studio-editor-root')).toBeVisible();
});

for (const reducedMotion of ['no-preference', 'reduce']) {
    for (const width of [390, 1280]) {
        test(`header theme toggle and floating scroll-to-top button work across scroll states: ${reducedMotion} ${width}`, async ({
            page,
        }) => {
            await page.setViewportSize({ width, height: 900 });
            await page.emulateMedia({ reducedMotion });
            await open(page);
            const header = page.locator('.site-header');
            const bellButton = header.getByRole('button', { name: /^Thông báo/ });
            const themeButton = header.getByRole('button', {
                name: /Chuyển sang giao diện (tối|sáng)/,
            });
            const floating = page.locator('[data-slot="floating-scroll-to-top"]');
            const scrollTopButton = floating.getByRole('button', {
                name: 'Về đầu trang',
                exact: true,
            });
            await expect(themeButton).toBeVisible();
            await expect(scrollTopButton).toHaveCount(0);

            const [headerBox, bellBox, themeBox] = await Promise.all([
                header.boundingBox(),
                bellButton.boundingBox(),
                themeButton.boundingBox(),
            ]);
            expect(themeBox.x).toBeGreaterThanOrEqual(bellBox.x + bellBox.width);
            if (width >= 1024) {
                const accountBox = await header
                    .getByRole('button', { name: /^Tài khoản của / })
                    .boundingBox();
                expect(themeBox.x + themeBox.width).toBeLessThanOrEqual(accountBox.x);
            } else {
                const menuBox = await header
                    .getByRole('button', { name: 'Mở điều hướng', exact: true })
                    .boundingBox();
                expect(themeBox.x + themeBox.width).toBeLessThanOrEqual(menuBox.x);
            }
            expect(themeBox.y).toBeGreaterThanOrEqual(headerBox.y);
            expect(themeBox.y + themeBox.height).toBeLessThanOrEqual(
                headerBox.y + headerBox.height,
            );

            await themeButton.click();
            await expect(page.locator('html')).toHaveClass(/\bdark\b/);

            await page.evaluate(() =>
                window.scrollTo({
                    top: document.documentElement.scrollHeight,
                    behavior: 'instant',
                }),
            );
            await expect(scrollTopButton).toBeVisible();
            await expect
                .poll(async () => {
                    const topBox = await scrollTopButton.boundingBox();
                    return Boolean(topBox && topBox.width === 44 && topBox.height === 44);
                })
                .toBe(true);

            if (width < 640) {
                const navBox = await page
                    .getByRole('navigation', { name: 'Điều hướng Studio dưới', exact: true })
                    .boundingBox();
                const topBox = await scrollTopButton.boundingBox();
                expect(topBox.y + topBox.height).toBeLessThanOrEqual(navBox.y - 8);
            }

            await scrollTopButton.click();
            await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
            await expect(scrollTopButton).toHaveCount(0);

            await page.evaluate(() =>
                window.scrollTo({
                    top: document.documentElement.scrollHeight,
                    behavior: 'instant',
                }),
            );
            await expect(scrollTopButton).toBeVisible();
            await scrollTopButton.focus();
            await page.keyboard.press('Enter');
            await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
            await expect(scrollTopButton).toHaveCount(0);
            await expect(
                header.getByRole('link', { name: 'Bookaria - Trang chủ', exact: true }),
            ).toBeFocused();
        });
    }
}

for (const width of [390, 1280]) {
    test(`public footer places copyright on the left, social links on the right, and omits back-to-top: ${width}`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.route('**/api/v1/**', (route) => route.fulfill({ status: 401 }));
        await page.goto('/');
        const header = page.locator('.site-header');
        const guestThemeButton = header.getByRole('button', {
            name: /Chuyển sang giao diện (tối|sáng)/,
        });
        await expect(guestThemeButton).toBeVisible();
        if (width >= 1024) {
            const [themeBox, loginBox] = await Promise.all([
                guestThemeButton.boundingBox(),
                header.getByRole('link', { name: 'Đăng nhập', exact: true }).boundingBox(),
            ]);
            expect(themeBox.x + themeBox.width).toBeLessThanOrEqual(loginBox.x);
        }
        const footer = page.locator('footer');
        await expect(footer).toBeVisible();
        await expect(footer.getByRole('button', { name: 'Về đầu trang' })).toHaveCount(0);

        const copyright = footer.getByText(/© \d{4} Bookaria\. All rights reserved\./);
        const socialNav = footer.getByRole('navigation', {
            name: 'Mạng xã hội Bookaria',
            exact: true,
        });
        await expect(copyright).toBeVisible();
        await expect(socialNav).toBeVisible();

        const expectedSocial = [
            ['Facebook', 'https://www.facebook.com'],
            ['YouTube', 'https://www.youtube.com'],
            ['Instagram', 'https://www.instagram.com'],
        ];
        for (const [label, href] of expectedSocial) {
            const link = socialNav.getByRole('link', { name: label, exact: true });
            await expect(link).toHaveAttribute('href', href);
            await expect(link).toHaveAttribute('target', '_blank');
            await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
        }

        await page.evaluate(() =>
            window.scrollTo({
                top: document.documentElement.scrollHeight,
                behavior: 'instant',
            }),
        );
        const floating = page.locator('[data-slot="floating-scroll-to-top"]');
        const scrollTopButton = floating.getByRole('button', {
            name: 'Về đầu trang',
            exact: true,
        });
        await expect(scrollTopButton).toBeVisible();

        const [copyBox, socialBox, floatingBox] = await Promise.all([
            copyright.boundingBox(),
            socialNav.boundingBox(),
            floating.boundingBox(),
        ]);
        if (width >= 640) {
            expect(copyBox.x + copyBox.width).toBeLessThanOrEqual(socialBox.x);
        }
        expect(socialBox.x + socialBox.width).toBeLessThanOrEqual(floatingBox.x + 1);
    });
}
