export type AiServiceFlags = {
    assistant: boolean;
    model3d: boolean;
    narration: boolean;
};

type RawEnv = Record<string, string | boolean | undefined>;

const DISABLED_VALUES = new Set(['false', '0', 'off', 'no']);

/** Treats services as enabled unless explicitly disabled via env (false/0/off/no). */
export function parseServiceEnabled(value: string | boolean | undefined): boolean {
    if (typeof value === 'boolean') return value;
    if (typeof value !== 'string') return true;
    const normalized = value.trim().toLowerCase();
    if (!normalized) return true;
    return !DISABLED_VALUES.has(normalized);
}

export function resolveAiServiceFlags(env?: RawEnv): AiServiceFlags {
    return {
        assistant: parseServiceEnabled(env?.VITE_AI_ASSISTANT_ENABLED),
        model3d: parseServiceEnabled(env?.VITE_AI_MODEL_3D_ENABLED),
        narration: parseServiceEnabled(env?.VITE_AI_NARRATION_ENABLED),
    };
}

const runtimeEnv: RawEnv | undefined =
    typeof import.meta !== 'undefined' && import.meta.env ? (import.meta.env as RawEnv) : undefined;

export const aiServices: AiServiceFlags = resolveAiServiceFlags(runtimeEnv);
