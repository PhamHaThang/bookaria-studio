export type GuidePlacement = 'top' | 'bottom' | 'left' | 'right';

export type GuideRect = {
    left: number;
    top: number;
    width: number;
    height: number;
};

export type GuideActionId =
    | 'add-model'
    | 'open-ar-marker'
    | 'open-interactions'
    | 'open-preview'
    | 'open-publish'
    | 'open-import'
    | 'open-shortcuts';

export type EditorGuideStep = {
    id: string;
    badge: string;
    title: string;
    description: string;
    tip?: string;
    selector: string;
    placement: GuidePlacement;
    expandSidebar?: boolean;
    ensureDesignPanel?: boolean;
    padding?: number;
    showShortcutsAction?: boolean;
    actionId?: GuideActionId;
    actionLabel?: string;
};

export type ChecklistStepId =
    | 'create-page'
    | 'add-object'
    | 'add-interaction'
    | 'preview-book'
    | 'publish-book';

export type ChecklistStepDefinition = {
    id: ChecklistStepId;
    title: string;
    summary: string;
    actionLabel: string;
    actionId?: GuideActionId;
    secondaryActionLabel?: string;
    secondaryActionId?: GuideActionId;
    beaconSelector: string;
    beaconLabel: string;
    beaconPlacement: GuidePlacement;
    expandSidebar?: boolean;
    requiresPage?: boolean;
};

export type ChecklistProgressInput = {
    pageCount: number;
    objectCount: number;
    interactionCount: number;
    previewVisited: boolean;
    isPublished: boolean;
};

export type ChecklistStepState = ChecklistStepDefinition & {
    done: boolean;
    available: boolean;
};

export type GuideBeaconTarget = {
    id: string;
    selector: string;
    label: string;
    placement: GuidePlacement;
    expandSidebar?: boolean;
    padding?: number;
};

export type GuideDockMode = 'pill' | 'expanded' | 'hidden';

export type BookGuideMilestones = {
    interactionCreated?: boolean;
    previewVisited?: boolean;
};

type PersistedGuideState = {
    dockDismissed?: boolean;
    tourCompleted?: boolean;
    books?: Record<string, BookGuideMilestones>;
};

const STORAGE_KEY = 'bookaria:editor-guide:v1';

export const GUIDE_CHECKLIST_STEPS: readonly ChecklistStepDefinition[] = [
    {
        id: 'create-page',
        title: 'Tạo trang đầu tiên',
        summary:
            'Bấm nút + ở thanh trang phía dưới để tạo trang trắng, tải ảnh trang sách hoặc nhập từ tệp PDF.',
        actionLabel: 'Chỉ nút thêm trang',
        secondaryActionLabel: 'Nhập bản thiết kế',
        secondaryActionId: 'open-import',
        beaconSelector: '[data-page-dock] > div > *',
        beaconLabel: 'Bấm + ở thanh trang để thêm trang mới',
        beaconPlacement: 'top',
    },
    {
        id: 'add-object',
        title: 'Thêm đối tượng lên trang',
        summary:
            'Thêm mô hình 3D, hình ảnh, văn bản, video hoặc âm thanh từ thanh công cụ bên trái lên mặt trang.',
        actionLabel: 'Thêm mô hình 3D',
        actionId: 'add-model',
        beaconSelector: '[data-tour="sidebar-add"]',
        beaconLabel: 'Chọn loại đối tượng cần đặt tại đây',
        beaconPlacement: 'right',
        expandSidebar: true,
        requiresPage: true,
    },
    {
        id: 'add-interaction',
        title: 'Tạo tương tác',
        summary:
            'Chuyển sang tab Tương tác để cài sự kiện chạm vào vật thể: phát hoạt ảnh, bật âm thanh hoặc hiện câu hỏi.',
        actionLabel: 'Mở Tương tác',
        actionId: 'open-interactions',
        beaconSelector: '[data-tour="sidebar-interactions"]',
        beaconLabel: 'Mở trình tạo tương tác không cần code',
        beaconPlacement: 'right',
        expandSidebar: true,
        requiresPage: true,
    },
    {
        id: 'preview-book',
        title: 'Xem trước sách',
        summary:
            'Chạy thử trang sách ở góc nhìn người đọc để kiểm tra bố cục 3D, ánh sáng và các tương tác trước khi phát hành.',
        actionLabel: 'Mở Xem trước',
        actionId: 'open-preview',
        beaconSelector: '[data-tour="mode-preview"]',
        beaconLabel: 'Bấm Xem trước để kiểm tra thực tế',
        beaconPlacement: 'bottom',
        requiresPage: true,
    },
    {
        id: 'publish-book',
        title: 'Xuất bản & chia sẻ',
        summary:
            'Khi trang sách đã ưng ý, bấm Xuất bản ở góc trên phải để phát hành liên kết đọc và mã QR cho sách.',
        actionLabel: 'Xuất bản sách',
        actionId: 'open-publish',
        beaconSelector: '[data-tour="publish-actions"]',
        beaconLabel: 'Lưu và xuất bản sách tại đây',
        beaconPlacement: 'bottom',
        requiresPage: true,
    },
];

export function evaluateChecklist(input: ChecklistProgressInput): {
    steps: ChecklistStepState[];
    completedCount: number;
    totalCount: number;
    nextStepId: ChecklistStepId | null;
    allDone: boolean;
} {
    const hasPages = input.pageCount > 0;
    const doneById: Record<ChecklistStepId, boolean> = {
        'create-page': hasPages,
        'add-object': hasPages && input.objectCount > 0,
        'add-interaction': hasPages && input.interactionCount > 0,
        'preview-book': hasPages && (input.previewVisited || input.isPublished),
        'publish-book': hasPages && input.isPublished,
    };

    const steps: ChecklistStepState[] = GUIDE_CHECKLIST_STEPS.map((step) => ({
        ...step,
        done: doneById[step.id],
        available: !step.requiresPage || hasPages,
    }));

    const completedCount = steps.filter((step) => step.done).length;
    const next = steps.find((step) => !step.done) ?? null;

    return {
        steps,
        completedCount,
        totalCount: steps.length,
        nextStepId: next?.id ?? null,
        allDone: completedCount === steps.length,
    };
}

function readStorage(): PersistedGuideState {
    if (typeof window === 'undefined') return {};
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as PersistedGuideState;
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function writeStorage(next: PersistedGuideState): void {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
        // Ignore storage quota or private-mode restrictions.
    }
}

export function getInitialGuideDockMode(allDone: boolean): GuideDockMode {
    if (allDone) return 'hidden';
    const state = readStorage();
    return state.dockDismissed ? 'hidden' : 'pill';
}

export function setGuideDockDismissed(dismissed: boolean): void {
    const state = readStorage();
    writeStorage({ ...state, dockDismissed: dismissed });
}

export function markGuideTourCompleted(): void {
    const state = readStorage();
    writeStorage({ ...state, tourCompleted: true });
}

export function readBookGuideMilestones(bookId: string): BookGuideMilestones {
    const state = readStorage();
    return state.books?.[bookId] ?? {};
}

export function recordBookGuideMilestone(
    bookId: string,
    patch: BookGuideMilestones,
): BookGuideMilestones {
    const state = readStorage();
    const current = state.books?.[bookId] ?? {};
    const merged: BookGuideMilestones = { ...current, ...patch };
    if (
        current.interactionCreated === merged.interactionCreated &&
        current.previewVisited === merged.previewVisited
    ) {
        return current;
    }
    const books = { ...(state.books ?? {}), [bookId]: merged };
    // Keep stored book map bounded so localStorage stays lean.
    const keys = Object.keys(books);
    if (keys.length > 40) {
        for (const oldKey of keys.slice(0, keys.length - 40)) {
            delete books[oldKey];
        }
    }
    writeStorage({ ...state, books });
    return merged;
}

export const EDITOR_GUIDE_STEPS: readonly EditorGuideStep[] = [
    {
        id: 'modes',
        badge: 'Bước khởi đầu',
        title: 'Ba chế độ làm việc chính',
        description:
            'Bắt đầu ở Thiết kế để sắp xếp nội dung 3D lên trang, chuyển sang Tương tác để tạo kịch bản chạm hoặc hỏi đáp, và mở Xem trước để kiểm tra trải nghiệm đọc thực tế.',
        tip: 'Bạn có thể dùng phím mũi tên ← → để chuyển bước hoặc Esc để đóng hướng dẫn bất cứ lúc nào.',
        selector: '[data-tour="mode-switcher"]',
        placement: 'bottom',
        padding: 6,
    },
    {
        id: 'add-objects',
        badge: 'Nội dung trang',
        title: 'Thêm mô hình 3D & đa phương tiện',
        description:
            'Chọn Mô hình 3D, Hình ảnh, Văn bản/Chú thích, Video, Âm thanh hoặc Điểm chạm ở thanh công cụ trái để đặt trực tiếp lên trang sách.',
        tip: 'Với Mô hình 3D, bạn có thể chọn từ thư viện dùng chung, tài nguyên cá nhân, nhập từ Sketchfab hoặc tạo 3D từ ảnh.',
        selector: '[data-tour="sidebar-add"]',
        placement: 'right',
        expandSidebar: true,
        ensureDesignPanel: true,
        padding: 8,
        actionId: 'add-model',
        actionLabel: 'Thử thêm mô hình 3D',
    },
    {
        id: 'canvas-controls',
        badge: 'Không gian 3D',
        title: 'Căn chỉnh & quan sát trên khung 3D',
        description:
            'Kéo chuột trái để xoay góc nhìn, cuộn để thu phóng. Nhấp vào vật thể rồi dùng phím W (di chuyển), E (xoay), R (kích thước) hoặc đổi góc nhìn Mặt trang / Phối cảnh tại thanh này.',
        tip: 'Bật Snap và Lưới giúp đặt các vật thể thẳng hàng và đúng tỉ lệ thực tế trên mặt giấy.',
        selector: '[data-tour="canvas-toolbar"]',
        placement: 'bottom',
        ensureDesignPanel: true,
        padding: 6,
        showShortcutsAction: true,
    },
    {
        id: 'layers-inspector',
        badge: 'Quản lý đối tượng',
        title: 'Danh sách đối tượng & bảng thuộc tính',
        description:
            'Mở nút Đối tượng để tìm nhanh, ẩn/hiện, khóa hoặc chọn nhiều vật thể. Khi chọn một vật thể, bảng Thuộc tính bên phải sẽ mở ra để chỉnh vị trí, hoạt ảnh và âm thanh chi tiết.',
        tip: 'Nhấn phím F để đưa vật thể đang chọn vào chính giữa khung nhìn.',
        selector: '[data-tour="layers-button"]',
        placement: 'top',
        ensureDesignPanel: true,
        padding: 6,
    },
    {
        id: 'ar-settings',
        badge: 'Trang & AR',
        title: 'Thiết lập AR Marker & nền trang',
        description:
            'Chọn AR Marker để cấu hình mã nhận diện cho trang sách in (Bookaria hoặc ảnh trang tùy chỉnh). Chọn Thiết lập trang ngay bên dưới để đổi ảnh trang, nhạc nền và ánh sáng 3D.',
        tip: 'Trang chỉ dùng để đọc thường không cần AR có thể tắt nhận diện AR trong mục AR Marker.',
        selector: '[data-tour="sidebar-ar-settings"]',
        placement: 'right',
        expandSidebar: true,
        ensureDesignPanel: true,
        padding: 8,
        actionId: 'open-ar-marker',
        actionLabel: 'Mở thiết lập AR Marker',
    },
    {
        id: 'interactions',
        badge: 'Tương tác',
        title: 'Tạo kịch bản tương tác không cần code',
        description:
            'Mở Tương tác để nối các sự kiện và hành động: chạm vào vật thể để phát hoạt ảnh, bật âm thanh, hiện chú thích, đặt câu hỏi trắc nghiệm hoặc chuyển sang trang khác.',
        tip: 'Trong trình biên soạn tương tác có sẵn các mẫu làm nhanh và bảng Chạy thử trực tiếp.',
        selector: '[data-tour="sidebar-interactions"]',
        placement: 'right',
        expandSidebar: true,
        ensureDesignPanel: true,
        padding: 6,
        actionId: 'open-interactions',
        actionLabel: 'Mở trình Tương tác',
    },
    {
        id: 'boki-assistant',
        badge: 'Trợ lý AI',
        title: 'Nhờ Trợ lý Boki hỗ trợ nhanh',
        description:
            'Nhấn vào Boki để mô tả ý tưởng bằng tiếng Việt — Boki có thể gợi ý bố cục, đặt đối tượng 3D, tạo luồng tương tác hoặc chỉnh sửa nội dung trên trang kèm xem thử và hoàn tác an toàn.',
        selector: '[data-assistant-launcher]',
        placement: 'left',
        ensureDesignPanel: true,
        padding: 8,
    },
    {
        id: 'pages-publish',
        badge: 'Hoàn thiện',
        title: 'Lưu bản nháp & xuất bản sách',
        description:
            'Dùng thanh trang ở cạnh dưới để thêm hoặc sắp xếp trang. Editor tự lưu bản nháp sau 5 giây ngừng thao tác (hoặc Ctrl + S). Khi sẵn sàng, bấm Xuất bản để tạo liên kết đọc và mã QR.',
        tip: 'Bấm Xem trước trước khi xuất bản để kiểm tra toàn bộ sách giống như người đọc thực tế.',
        selector: '[data-tour="publish-actions"]',
        placement: 'bottom',
        padding: 6,
        actionId: 'open-preview',
        actionLabel: 'Mở Xem trước',
    },
];

export const EMPTY_BOOK_GUIDE_STEPS: readonly EditorGuideStep[] = [
    {
        id: 'empty-add-page',
        badge: 'Bước 1',
        title: 'Thêm trang đầu tiên cho sách',
        description:
            'Bấm nút + ở thanh trang phía dưới để tạo trang trắng mới, tải ảnh trang sách hoặc nhập trực tiếp từ tệp PDF.',
        tip: 'Mỗi trang sẽ có không gian 3D, cài đặt ánh sáng và kịch bản tương tác riêng.',
        selector: '[data-page-dock] > div > *',
        placement: 'top',
        padding: 8,
    },
    {
        id: 'empty-import',
        badge: 'Tùy chọn',
        title: 'Hoặc nhập nhanh bản thiết kế có sẵn',
        description:
            'Nếu bạn đã xuất bản thiết kế (.json) từ sách khác, bấm Nhập bản thiết kế để dựng lại toàn bộ trang và đối tượng chỉ trong một bước.',
        selector: '[data-tour="empty-import"]',
        placement: 'top',
        padding: 8,
        actionId: 'open-import',
        actionLabel: 'Mở nhập bản thiết kế',
    },
    {
        id: 'empty-book-info',
        badge: 'Thông tin sách',
        title: 'Chỉnh tên, ảnh bìa & mô tả sách',
        description:
            'Nhấp vào tiêu đề sách ở góc trên trái bất cứ lúc nào để cập nhật tên sách, mô tả, ảnh bìa và chế độ hiển thị.',
        selector: '[data-tour="book-info"]',
        placement: 'bottom',
        padding: 6,
    },
    {
        id: 'empty-publish',
        badge: 'Hoàn thiện',
        title: 'Lưu & xuất bản sau khi biên soạn',
        description:
            'Sau khi đã có trang và nội dung 3D, bạn có thể lưu bản nháp và bấm Xuất bản tại đây để tạo liên kết chia sẻ và mã QR cho người đọc.',
        selector: '[data-tour="publish-actions"]',
        placement: 'bottom',
        padding: 6,
    },
];

function clamp(value: number, min: number, max: number): number {
    if (max < min) return min;
    return Math.min(Math.max(value, min), max);
}

function candidatePosition(
    target: GuideRect,
    card: { width: number; height: number },
    placement: GuidePlacement,
    gap: number,
): { left: number; top: number } {
    switch (placement) {
        case 'bottom':
            return {
                left: target.left + target.width / 2 - card.width / 2,
                top: target.top + target.height + gap,
            };
        case 'top':
            return {
                left: target.left + target.width / 2 - card.width / 2,
                top: target.top - card.height - gap,
            };
        case 'right':
            return {
                left: target.left + target.width + gap,
                top: target.top + target.height / 2 - card.height / 2,
            };
        case 'left':
            return {
                left: target.left - card.width - gap,
                top: target.top + target.height / 2 - card.height / 2,
            };
    }
}

const OPPOSITE: Record<GuidePlacement, GuidePlacement> = {
    top: 'bottom',
    bottom: 'top',
    left: 'right',
    right: 'left',
};

const ALL_PLACEMENTS: readonly GuidePlacement[] = ['bottom', 'right', 'top', 'left'];

/**
 * Đo tọa độ một phần tử DOM đang hiển thị theo selector để căn spotlight hoặc beacon.
 */
export function measureGuideTarget(selector: string, padding = 6): GuideRect | null {
    if (typeof document === 'undefined' || typeof window === 'undefined') return null;
    const candidates = [...document.querySelectorAll<HTMLElement>(selector)];
    const element = candidates.find((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && getComputedStyle(node).visibility !== 'hidden';
    });
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const left = Math.max(4, rect.left - padding);
    const top = Math.max(4, rect.top - padding);
    const right = Math.min(window.innerWidth - 4, rect.right + padding);
    const bottom = Math.min(window.innerHeight - 4, rect.bottom + padding);
    if (right <= left || bottom <= top) return null;
    return { left, top, width: right - left, height: bottom - top };
}

/**
 * Tính vị trí tối ưu cho thẻ hướng dẫn cạnh vùng spotlight sao cho không che mục tiêu và không tràn màn hình.
 */
export function computeGuideCardPosition(
    target: GuideRect | null,
    card: { width: number; height: number },
    viewport: { width: number; height: number },
    preferred: GuidePlacement,
    gap = 14,
    margin = 16,
): { left: number; top: number; placement: GuidePlacement | 'center' } {
    if (!target || target.width <= 0 || target.height <= 0) {
        return {
            left: Math.round(
                clamp(
                    (viewport.width - card.width) / 2,
                    margin,
                    viewport.width - card.width - margin,
                ),
            ),
            top: Math.round(
                clamp(
                    (viewport.height - card.height) / 2,
                    margin,
                    viewport.height - card.height - margin,
                ),
            ),
            placement: 'center',
        };
    }

    const order: GuidePlacement[] = [
        preferred,
        OPPOSITE[preferred],
        ...ALL_PLACEMENTS.filter((item) => item !== preferred && item !== OPPOSITE[preferred]),
    ];

    const fitsOnAxis = (pos: { left: number; top: number }, placement: GuidePlacement) => {
        if (placement === 'bottom') return pos.top + card.height <= viewport.height - margin;
        if (placement === 'top') return pos.top >= margin;
        if (placement === 'right') return pos.left + card.width <= viewport.width - margin;
        return pos.left >= margin;
    };

    for (const placement of order) {
        const raw = candidatePosition(target, card, placement, gap);
        if (fitsOnAxis(raw, placement)) {
            return {
                left: Math.round(clamp(raw.left, margin, viewport.width - card.width - margin)),
                top: Math.round(clamp(raw.top, margin, viewport.height - card.height - margin)),
                placement,
            };
        }
    }

    const fallback = candidatePosition(target, card, preferred, gap);
    return {
        left: Math.round(clamp(fallback.left, margin, viewport.width - card.width - margin)),
        top: Math.round(clamp(fallback.top, margin, viewport.height - card.height - margin)),
        placement: preferred,
    };
}
