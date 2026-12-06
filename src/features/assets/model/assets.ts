import { apiClient } from '../../../shared/api/client';
import { createAssetsApi } from '../api/assets-api';

export const assetsApi = createAssetsApi(apiClient);
export const assetKeys = {
    all: ['assets'] as const,
    generationJobs: (userId: string) => ['assets', userId, 'generation-jobs'] as const,
    lists: (userId: string) => ['assets', userId, 'list'] as const,
    list: (userId: string, query: object) => ['assets', userId, 'list', query] as const,
    detail: (userId: string, id: string) => ['assets', userId, 'detail', id] as const,
    usages: (userId: string, id: string) => ['assets', userId, 'usages', id] as const,
    categories: (userId: string) => ['assets', userId, 'categories'] as const,
    narrationVoices: (userId: string) => ['assets', userId, 'narration-voices'] as const,
};
export function assetProcessingError(reason: string | null | undefined): string {
    return reason?.trim() || 'Hãy thử lại sau. Nếu lỗi lặp lại, hãy liên hệ bộ phận hỗ trợ.';
}

export const assetTypeLabels = {
    MODEL: 'Mô hình 3D',
    IMAGE: 'Hình ảnh',
    AUDIO: 'Âm thanh',
    VIDEO: 'Video',
};
export const assetStatusLabels = {
    PROCESSING: 'Đang xử lý',
    READY: 'Sẵn sàng',
    FAILED: 'Xử lý thất bại',
};
