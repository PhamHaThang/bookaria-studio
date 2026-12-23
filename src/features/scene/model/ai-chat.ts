import type { InteractionAiResult } from '@/shared/contracts/api/interaction-ai.schema';
import type { Asset } from '@/shared/contracts/dto.schema';
import type { AppliedAiPlan } from './ai-proposal';

export type ChatMessageTrace = {
    roundTripMs: number;
    scope: 'page' | 'rule' | 'object';
    visionSent: boolean;
    canvasSnapshotBytes?: number;
    historyCount: number;
    staleHistoryCount: number;
    objectCount: number;
    objectNames: string[];
    interactionCount: number;
    instruction: string;
    error?: string;
};

export type ChatMessage = {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    wireContent?: string;
    referencedAssetIds?: string[];
    failed?: boolean;
    result?: InteractionAiResult;
    trace?: ChatMessageTrace;
    snapshot?: string;
    targetRuleId?: string;
    targetObjectId?: string;
    application?: AppliedAiPlan;
};
export const MAX_EDITOR_ASSET_IDS = 16;
const RECENT_ASSET_HISTORY_TURNS = 20;

/**
 * Collects library asset IDs for `editor.assetIds`, prioritizing the current
 * message selection first and then walking recent turns from newest to oldest.
 */
export function collectReferencedAssetIds({
    selectedAssetIds,
    pickedAssetId,
    history,
    knownAssetIds,
    limit = MAX_EDITOR_ASSET_IDS,
}: {
    selectedAssetIds: readonly string[];
    pickedAssetId?: string | undefined;
    history: readonly ChatMessage[];
    knownAssetIds: ReadonlySet<string>;
    limit?: number;
}): string[] {
    const collected: string[] = [];
    const seen = new Set<string>();
    const push = (id: string | undefined) => {
        if (!id || seen.has(id) || collected.length >= limit) return;
        seen.add(id);
        collected.push(id);
    };

    push(pickedAssetId);
    for (const id of selectedAssetIds) push(id);

    const recentHistory = history.slice(-RECENT_ASSET_HISTORY_TURNS);
    for (let index = recentHistory.length - 1; index >= 0 && collected.length < limit; index--) {
        const message = recentHistory[index];
        if (!message) continue;
        for (const id of message.referencedAssetIds ?? []) push(id);
        // Only carry unpicked clarification candidates from the immediately preceding turn
        // so stale unchosen suggestions do not consume budget or fail if later deleted.
        if (
            index === recentHistory.length - 1 &&
            message.result?.status === 'needs_clarification'
        ) {
            for (const asset of message.result.choiceAssets ?? []) push(asset.id);
        }
        if (!message.referencedAssetIds?.length && message.wireContent) {
            for (const id of knownAssetIds) {
                if (message.wireContent.includes(id)) push(id);
            }
        }
    }
    return collected;
}
export type ChatReference = { key: string; start: number; end: number };
export type ChatSession = {
    messages: ChatMessage[];
    input: string;
    targetRuleId?: string;
    targetObjectId?: string;
    visionBySurface?: { design?: boolean; interactions?: boolean };
    references?: ChatReference[];
    libraryAssets?: Asset[];
};

export function replaceChatInput(session: ChatSession, start: number, end: number, text: string) {
    const offset = text.length - (end - start);
    return {
        ...session,
        input: session.input.slice(0, start) + text + session.input.slice(end),
        references: (session.references ?? []).flatMap((reference) => {
            if (reference.end <= start) return [reference];
            if (reference.start >= end)
                return [
                    { ...reference, start: reference.start + offset, end: reference.end + offset },
                ];
            return [];
        }),
    };
}

export function editChatInput(session: ChatSession, input: string): ChatSession {
    if (!session.references?.length || input === session.input) return { ...session, input };
    const previous = session.input;
    let start = 0;
    while (start < previous.length && start < input.length && previous[start] === input[start])
        start++;
    let end = previous.length;
    let nextEnd = input.length;
    while (end > start && nextEnd > start && previous[end - 1] === input[nextEnd - 1]) {
        end--;
        nextEnd--;
    }
    return replaceChatInput(session, start, end, input.slice(start, nextEnd));
}

// shortcut: keep up to 50 conversations in memory and 30 in sessionStorage across refreshes.
const sessions = new Map<string, ChatSession>();
const pendingPersist = new Map<
    string,
    { timer: ReturnType<typeof setTimeout>; session: ChatSession }
>();
const STORAGE_PREFIX = 'bookaria:ai-chat:v1:';
const STORAGE_INDEX_KEY = `${STORAGE_PREFIX}index`;
const MAX_PERSISTED_SESSIONS = 30;
let flushListenerRegistered = false;

function registerFlushListener() {
    if (flushListenerRegistered || typeof window === 'undefined') return;
    flushListenerRegistered = true;
    window.addEventListener('pagehide', () => {
        flushChat();
    });
}

function chatStorage(): Storage | undefined {
    try {
        return typeof sessionStorage !== 'undefined' ? sessionStorage : undefined;
    } catch {
        return undefined;
    }
}

function readPersisted(key: string): ChatSession | undefined {
    const storage = chatStorage();
    if (!storage) return undefined;
    try {
        const raw = storage.getItem(`${STORAGE_PREFIX}${key}`);
        if (!raw) return undefined;
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== 'object') return undefined;
        const record = parsed as Partial<ChatSession>;
        if (!Array.isArray(record.messages) || typeof record.input !== 'string') return undefined;
        return record as ChatSession;
    } catch {
        return undefined;
    }
}

function writePersisted(key: string, session: ChatSession) {
    const storage = chatStorage();
    if (!storage) return;
    const compact: ChatSession = {
        ...session,
        messages: session.messages.slice(-40),
    };
    let serialized: string;
    try {
        serialized = JSON.stringify(compact);
    } catch {
        return;
    }
    const readIndex = () => {
        try {
            const raw = storage.getItem(STORAGE_INDEX_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed)
                ? parsed.filter((item): item is string => typeof item === 'string')
                : [];
        } catch {
            return [];
        }
    };
    const updateIndex = (index: string[]) => {
        const next = [...index.filter((item) => item !== key), key];
        while (next.length > MAX_PERSISTED_SESSIONS) {
            const evicted = next.shift();
            if (evicted) storage.removeItem(`${STORAGE_PREFIX}${evicted}`);
        }
        storage.setItem(STORAGE_INDEX_KEY, JSON.stringify(next));
        return next;
    };
    try {
        storage.setItem(`${STORAGE_PREFIX}${key}`, serialized);
        updateIndex(readIndex());
    } catch {
        // Evict oldest stored drafts if sessionStorage hits quota, then retry once.
        try {
            const index = readIndex();
            while (index.length > 0) {
                const evicted = index.shift();
                if (evicted) storage.removeItem(`${STORAGE_PREFIX}${evicted}`);
                try {
                    storage.setItem(`${STORAGE_PREFIX}${key}`, serialized);
                    updateIndex(index);
                    return;
                } catch {
                    /* keep freeing older drafts */
                }
            }
        } catch {
            /* ignore unavailable storage */
        }
    }
}

export function readChat(key: string): ChatSession {
    const cached = sessions.get(key);
    if (cached) return cached;
    const restored = readPersisted(key);
    if (restored) {
        sessions.set(key, restored);
        return restored;
    }
    return { messages: [], input: '' };
}
export function flushChat(key?: string) {
    if (key !== undefined) {
        const entry = pendingPersist.get(key);
        if (!entry) return;
        clearTimeout(entry.timer);
        pendingPersist.delete(key);
        writePersisted(key, entry.session);
        return;
    }
    for (const [pendingKey, entry] of pendingPersist) {
        clearTimeout(entry.timer);
        pendingPersist.delete(pendingKey);
        writePersisted(pendingKey, entry.session);
    }
}

export function saveChat(key: string, session: ChatSession, options?: { debounceMs?: number }) {
    sessions.delete(key);
    sessions.set(key, session);
    if (sessions.size > 50) {
        const oldest = sessions.keys().next().value;
        if (oldest) {
            flushChat(oldest);
            sessions.delete(oldest);
        }
    }
    const debounceMs = options?.debounceMs ?? 0;
    if (debounceMs <= 0) {
        const existing = pendingPersist.get(key);
        if (existing) {
            clearTimeout(existing.timer);
            pendingPersist.delete(key);
        }
        writePersisted(key, session);
        return;
    }
    registerFlushListener();
    const existing = pendingPersist.get(key);
    if (existing) clearTimeout(existing.timer);
    const timer = setTimeout(() => {
        pendingPersist.delete(key);
        writePersisted(key, session);
    }, debounceMs);
    pendingPersist.set(key, { timer, session });
}
