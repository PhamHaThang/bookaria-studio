import type { WorkflowStep } from '../ui/HomeWorkflowPreview';

export const HOW_IT_WORKS_STEPS: readonly {
    id: WorkflowStep;
    title: string;
    description: string;
    start: number;
    end: number;
    target: number;
}[] = [
    {
        id: 'import',
        title: 'Chuẩn bị trang sách',
        description:
            'Bắt đầu với trang trắng hoặc nhập PDF và ảnh có sẵn. Chọn các trang bạn muốn dùng rồi sắp xếp theo thứ tự đọc.',
        start: 0,
        end: 0.3,
        target: 0.14,
    },
    {
        id: 'edit',
        title: 'Thêm nội dung tương tác',
        description:
            'Thêm mô hình 3D, video hoặc âm thanh vào từng trang. Dùng các khối kéo thả để thiết lập phản hồi khi người đọc chạm vào đối tượng.',
        start: 0.3,
        end: 0.62,
        target: 0.46,
    },
    {
        id: 'publish',
        title: 'Xuất bản và chia sẻ',
        description:
            'Gửi liên kết hoặc mã QR để người đọc mở sách trong trình duyệt. Với bản in, họ có thể quét các trang đã thiết lập để xem nội dung AR.',
        start: 0.62,
        end: 1,
        target: 0.8,
    },
];

/** Compute [0, 1] scroll progress while the desktop sticky track stays pinned. */
export function computeTrackProgress(
    rectTop: number,
    rectHeight: number,
    viewportHeight: number,
    headerSpace: number,
) {
    const travel = rectHeight - (viewportHeight - headerSpace);
    if (!Number.isFinite(travel) || travel <= 1) return 0;
    const raw = (headerSpace - rectTop) / travel;
    return Math.min(1, Math.max(0, raw));
}

/** Pick active step index with subtle boundary hysteresis to avoid jitter on trackpads/wheels. */
export function stepIndexForProgress(progress: number, currentIndex: number, hysteresis = 0.03) {
    const clamped = Math.min(1, Math.max(0, progress));
    const step2Start = HOW_IT_WORKS_STEPS[1].start;
    const step3Start = HOW_IT_WORKS_STEPS[2].start;
    if (currentIndex <= 0) {
        if (clamped >= step3Start) return 2;
        if (clamped >= step2Start) return 1;
        return 0;
    }
    if (currentIndex === 1) {
        if (clamped < step2Start - hysteresis) return 0;
        if (clamped >= step3Start) return 2;
        return 1;
    }
    if (clamped < step2Start - hysteresis) return 0;
    if (clamped < step3Start - hysteresis) return 1;
    return 2;
}

/** Compute window scrollY target to center a clicked step inside the desktop sticky track. */
export function scrollTargetForStep(
    stepIndex: number,
    currentScrollY: number,
    rectTop: number,
    rectHeight: number,
    viewportHeight: number,
    headerSpace: number,
) {
    const travel = rectHeight - (viewportHeight - headerSpace);
    if (!Number.isFinite(travel) || travel <= 1) return null;
    const step = HOW_IT_WORKS_STEPS[stepIndex];
    if (!step) return null;
    return Math.max(0, currentScrollY + (rectTop - headerSpace) + step.target * travel);
}
