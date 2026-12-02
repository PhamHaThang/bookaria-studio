import { MODEL_THUMBNAIL_DATA_URL_MAX_LENGTH } from '../../../shared/contracts/api/assets.schema';

export const MODEL_THUMBNAIL_SIZE = 500;
export const MODEL_THUMBNAIL_DEFAULT_QUALITY = 0.88;
export const MODEL_THUMBNAIL_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MODEL_THUMBNAIL_ACCEPT = 'image/jpeg,image/png,image/webp';

const THUMBNAIL_MIME_BY_EXT: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
};
const ALLOWED_THUMBNAIL_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const JPEG_QUALITIES = [MODEL_THUMBNAIL_DEFAULT_QUALITY, 0.8, 0.7, 0.58];

export function squareCropRect(width: number, height: number) {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        throw new Error('Khung xem 3D chưa sẵn sàng để chụp ảnh.');
    }
    const size = Math.min(width, height);
    return {
        sx: Math.floor((width - size) / 2),
        sy: Math.floor((height - size) / 2),
        size: Math.floor(size),
    };
}

export function fitContainRect(
    srcWidth: number,
    srcHeight: number,
    targetSize = MODEL_THUMBNAIL_SIZE,
) {
    if (
        !Number.isFinite(srcWidth) ||
        !Number.isFinite(srcHeight) ||
        srcWidth <= 0 ||
        srcHeight <= 0
    ) {
        throw new Error('Không đọc được kích thước ảnh đã chọn.');
    }
    const scale = Math.min(targetSize / srcWidth, targetSize / srcHeight);
    const width = Math.max(1, Math.round(srcWidth * scale));
    const height = Math.max(1, Math.round(srcHeight * scale));
    return {
        dx: Math.floor((targetSize - width) / 2),
        dy: Math.floor((targetSize - height) / 2),
        width,
        height,
    };
}

function encodeSquareCanvasJpeg(
    source: CanvasImageSource,
    drawRect: {
        sx: number;
        sy: number;
        sw: number;
        sh: number;
        dx: number;
        dy: number;
        dw: number;
        dh: number;
    },
    background = '#ffffff',
): string {
    const out = document.createElement('canvas');
    out.width = MODEL_THUMBNAIL_SIZE;
    out.height = MODEL_THUMBNAIL_SIZE;
    const ctx = out.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ tạo ảnh thu nhỏ.');
    ctx.fillStyle = background || '#ffffff';
    ctx.fillRect(0, 0, MODEL_THUMBNAIL_SIZE, MODEL_THUMBNAIL_SIZE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
        source,
        drawRect.sx,
        drawRect.sy,
        drawRect.sw,
        drawRect.sh,
        drawRect.dx,
        drawRect.dy,
        drawRect.dw,
        drawRect.dh,
    );
    for (const quality of JPEG_QUALITIES) {
        const dataUrl = out.toDataURL('image/jpeg', quality);
        if (dataUrl.length <= MODEL_THUMBNAIL_DATA_URL_MAX_LENGTH) return dataUrl;
    }
    throw new Error('Ảnh thu nhỏ quá lớn. Hãy chọn góc nhìn hoặc ảnh đơn giản hơn.');
}

/** Captures a clean 1:1 center-cropped JPEG from the active 3D canvas. */
export function captureCanvasSquareThumbnail(
    canvas: HTMLCanvasElement,
    renderClean: () => (() => void) | undefined,
    background: string,
): string {
    const restore = renderClean();
    try {
        const { sx, sy, size } = squareCropRect(canvas.width, canvas.height);
        return encodeSquareCanvasJpeg(
            canvas,
            {
                sx,
                sy,
                sw: size,
                sh: size,
                dx: 0,
                dy: 0,
                dw: MODEL_THUMBNAIL_SIZE,
                dh: MODEL_THUMBNAIL_SIZE,
            },
            background,
        );
    } finally {
        restore?.();
    }
}

/** Validates, normalizes, and compresses a user-selected cover image into a 500×500 JPEG data URL. */
export async function encodeUploadedThumbnailFile(file: File): Promise<string> {
    if (file.size <= 0) throw new Error('Ảnh thu nhỏ trống. Hãy chọn tệp khác.');
    if (file.size > MODEL_THUMBNAIL_MAX_FILE_BYTES) {
        throw new Error('Ảnh thu nhỏ vượt quá 10 MB.');
    }
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const mime = (file.type || THUMBNAIL_MIME_BY_EXT[ext] || '').toLowerCase();
    if (!ALLOWED_THUMBNAIL_MIMES.has(mime)) {
        throw new Error('Ảnh thu nhỏ chỉ hỗ trợ định dạng JPG, PNG hoặc WebP.');
    }
    const objectUrl = URL.createObjectURL(file);
    try {
        const image = await new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('Không đọc được nội dung ảnh đã chọn.'));
            img.src = objectUrl;
        });
        const fit = fitContainRect(image.naturalWidth, image.naturalHeight);
        return encodeSquareCanvasJpeg(
            image,
            {
                sx: 0,
                sy: 0,
                sw: image.naturalWidth,
                sh: image.naturalHeight,
                dx: fit.dx,
                dy: fit.dy,
                dw: fit.width,
                dh: fit.height,
            },
            '#ffffff',
        );
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}
