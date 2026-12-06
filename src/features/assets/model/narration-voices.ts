export interface BundledNarrationVoice {
    id: string;
    name: string;
    description: string;
    color: string;
}

/**
 * Matches the pinned ZeroTTS model revision (`MODEL_REVISION` in `bookaria-zerotts/server.py`).
 * Bump this tag whenever `generate_samples.py` regenerates the bundled MP3 samples or avatars
 * so browsers and CDNs do not keep stale files.
 */
export const VOICE_SAMPLE_VERSION = '18d66815';

export const DEFAULT_NARRATION_VOICE_ID = 'maichi';

export const BUNDLED_NARRATION_VOICES: readonly BundledNarrationVoice[] = [
    {
        id: 'baotrang',
        name: 'Bảo Trang',
        description: 'Nữ, trưởng thành, rõ ràng, trung tính',
        color: '#be185d',
    },
    {
        id: 'giahuy',
        name: 'Gia Huy',
        description: 'Nam, trẻ, kể chuyện, trầm ấm',
        color: '#047857',
    },
    {
        id: 'hamy',
        name: 'Hà My',
        description: 'Nữ, trẻ, hoạt hình, biểu cảm',
        color: '#b45309',
    },
    {
        id: 'huuduc',
        name: 'Hữu Đức',
        description: 'Nam, lớn tuổi, trầm, điềm đạm',
        color: '#9f1239',
    },
    {
        id: 'kimoanh',
        name: 'Kim Oanh',
        description: 'Nữ, trung niên, ấm áp, truyền cảm',
        color: '#a21caf',
    },
    {
        id: 'maichi',
        name: 'Mai Chi',
        description: 'Nữ, trẻ, nhẹ nhàng, thân thiện',
        color: '#6d28d9',
    },
    {
        id: 'quangminh',
        name: 'Quang Minh',
        description: 'Nam, trẻ, rõ ràng, dứt khoát',
        color: '#0e7490',
    },
    {
        id: 'tiendat',
        name: 'Tiến Đạt',
        description: 'Nam, trẻ, sôi nổi, năng lượng cao',
        color: '#1d4ed8',
    },
];

const voiceCatalogMap = new Map(BUNDLED_NARRATION_VOICES.map((voice) => [voice.id, voice]));

export function getBundledVoice(voiceId: string): BundledNarrationVoice | undefined {
    return voiceCatalogMap.get(voiceId);
}

export function voiceSampleUrl(voiceId: string): string {
    return `${import.meta.env.BASE_URL}audio/voice-samples/${voiceId}.mp3?v=${VOICE_SAMPLE_VERSION}`;
}

export function voiceAvatarUrl(voiceId: string): string {
    return `${import.meta.env.BASE_URL}images/voice-avatars/${voiceId}.jpg?v=${VOICE_SAMPLE_VERSION}`;
}
