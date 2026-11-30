import { z } from 'zod';
import { BookDraftSnapshotSchema } from '@/shared/contracts/api/book-draft.schema';
import { IdSchema } from '@/shared/contracts/common.schema';
import type { Asset, Page } from '@/shared/contracts/dto.schema';
import { type AssetType, AssetTypeSchema } from '@/shared/contracts/enums.schema';
import {
    findSceneReferenceIssues,
    PageSettingsSchema,
    SceneSchema,
    sceneAssetIds,
    type WorkflowVariable,
    WorkflowVariablesSchema,
} from '@/shared/contracts/scene.schema';

const pageSchema = z.object({
    key: IdSchema,
    title: z.string().max(200).nullable(),
    imageAssetId: IdSchema.nullable(),
    settings: PageSettingsSchema,
    scene: SceneSchema,
});
const blueprintSchema = z.object({
    format: z.literal('bookaria.blueprint'),
    version: z.literal(1),
    geometry: BookDraftSnapshotSchema.shape.geometry,
    assets: z.array(
        z.object({
            key: IdSchema,
            name: z.string().min(1),
            type: AssetTypeSchema,
            scope: z.enum(['mine', 'library']).optional(),
        }),
    ),
    pages: z.array(pageSchema).min(1).max(1000),
    workflowVariables: WorkflowVariablesSchema,
});
export type Blueprint = z.infer<typeof blueprintSchema>;
export type BlueprintPage = Blueprint['pages'][number];
export type BlueprintAsset = Blueprint['assets'][number];
export function pageSceneAssetKeys(page: BlueprintPage) {
    return [...new Set(sceneAssetIds(page.scene, page.settings))];
}
export function pageAssetKeys(page: BlueprintPage) {
    return [
        ...new Set([
            ...pageSceneAssetKeys(page),
            ...(page.imageAssetId ? [page.imageAssetId] : []),
        ]),
    ];
}
export function parseBlueprint(input: unknown): Blueprint {
    const result = blueprintSchema.safeParse(input);
    if (!result.success) {
        const issue = result.error.issues[0];
        throw new Error(
            `Bản thiết kế không hợp lệ tại ${issue.path.join('.') || 'nội dung tệp'}: ${issue.message}`,
        );
    }
    const file = result.data;
    for (const rows of [file.pages, file.assets]) {
        if (new Set(rows.map((row) => row.key)).size !== rows.length)
            throw new Error('Tệp có mã trang hoặc tài nguyên bị trùng.');
    }
    const assets = new Set(file.assets.map((row) => row.key));
    for (const [i, page] of file.pages.entries()) {
        if (pageAssetKeys(page).some((key) => !assets.has(key)))
            throw new Error(`Trang ${i + 1} tham chiếu tài nguyên chưa khai báo.`);
    }
    return file;
}

export async function exportBlueprint(options: {
    geometry: Blueprint['geometry'];
    workflowVariables: WorkflowVariable[];
    pageIds: string[];
    loadPage: (id: string) => Promise<Page>;
    loadAsset: (id: string) => Promise<Asset>;
}) {
    const pages: BlueprintPage[] = [];
    const assets = new Map<string, BlueprintAsset>();
    for (const id of options.pageIds) {
        const page = await options.loadPage(id);
        const entry = {
            key: id,
            title: page.title,
            imageAssetId: page.image.assetId ?? null,
            scene: page.scene,
            settings: page.settings,
        };
        for (const key of pageAssetKeys(entry)) {
            if (assets.has(key)) continue;
            const asset = await options.loadAsset(key);
            assets.set(key, { key, name: asset.name, type: asset.type, scope: asset.scope });
        }
        pages.push(entry);
    }
    return parseBlueprint({
        format: 'bookaria.blueprint',
        version: 1,
        geometry: options.geometry,
        workflowVariables: options.workflowVariables,
        assets: [...assets.values()],
        pages,
    });
}

export function matchAssets(references: BlueprintAsset[], candidates: Asset[]) {
    const byType = new Map<string, Asset[]>();
    for (const asset of candidates) {
        if (asset.status !== 'READY') continue;
        const key = `${asset.type}/${asset.name}`;
        const group = byType.get(key);
        if (group) group.push(asset);
        else byType.set(key, [asset]);
    }
    const matches: Record<string, Asset> = {};
    for (const ref of references) {
        const found = byType.get(`${ref.type}/${ref.name}`);
        if (found?.length === 1) matches[ref.key] = found[0];
    }
    return matches;
}

export type AssetDiagnostic = {
    status:
        | 'matched-id'
        | 'matched-name'
        | 'matched-library'
        | 'duplicate'
        | 'unavailable'
        | 'missing';
    asset?: Asset;
    candidates: Asset[];
    unavailableStatus?: Asset['status'];
};

export function diagnoseAssets(
    references: BlueprintAsset[],
    mineCatalog: Asset[],
    libraryCatalog: Asset[] = [],
    directMatches: Record<string, Asset> = {},
): Record<string, AssetDiagnostic> {
    const readyMineByName = new Map<string, Asset[]>();
    const allMineByName = new Map<string, Asset[]>();
    const readyById = new Map<string, Asset>();
    for (const asset of mineCatalog) {
        const key = `${asset.type}/${asset.name}`;
        allMineByName.set(key, [...(allMineByName.get(key) ?? []), asset]);
        if (asset.status === 'READY') {
            readyMineByName.set(key, [...(readyMineByName.get(key) ?? []), asset]);
            readyById.set(asset.id, asset);
        }
    }
    const readyLibraryByName = new Map<string, Asset[]>();
    for (const asset of libraryCatalog) {
        if (asset.status !== 'READY') continue;
        const key = `${asset.type}/${asset.name}`;
        readyLibraryByName.set(key, [...(readyLibraryByName.get(key) ?? []), asset]);
        if (!readyById.has(asset.id)) readyById.set(asset.id, asset);
    }

    const result: Record<string, AssetDiagnostic> = {};
    for (const ref of references) {
        const groupKey = `${ref.type}/${ref.name}`;
        const mineReady = readyMineByName.get(groupKey) ?? [];
        const libReady = readyLibraryByName.get(groupKey) ?? [];
        const direct = directMatches[ref.key] ?? readyById.get(ref.key);
        if (
            direct &&
            direct.type === ref.type &&
            direct.name === ref.name &&
            direct.status === 'READY'
        ) {
            const candidates =
                direct.scope === 'library'
                    ? libReady.length
                        ? libReady
                        : [direct]
                    : mineReady.length
                      ? mineReady
                      : [direct];
            result[ref.key] = { status: 'matched-id', asset: direct, candidates };
            continue;
        }
        if (mineReady.length === 1) {
            result[ref.key] = {
                status: 'matched-name',
                asset: mineReady[0],
                candidates: mineReady,
            };
            continue;
        }
        if (mineReady.length > 1) {
            result[ref.key] = { status: 'duplicate', candidates: mineReady };
            continue;
        }
        if (libReady.length === 1) {
            result[ref.key] = {
                status: 'matched-library',
                asset: libReady[0],
                candidates: libReady,
            };
            continue;
        }
        if (libReady.length > 1) {
            result[ref.key] = { status: 'duplicate', candidates: libReady };
            continue;
        }
        const mineAll = allMineByName.get(groupKey) ?? [];
        if (mineAll.length > 0) {
            result[ref.key] = {
                status: 'unavailable',
                candidates: [],
                unavailableStatus: mineAll[0].status,
            };
            continue;
        }
        result[ref.key] = { status: 'missing', candidates: [] };
    }
    return result;
}

export function mergeVariables(current: WorkflowVariable[], incoming: WorkflowVariable[]) {
    const merged = new Map(current.map((item) => [item.key, item]));
    for (const item of incoming) {
        const old = merged.get(item.key);
        if (
            old &&
            (old.type !== item.type ||
                old.name !== item.name ||
                old.initialValue !== item.initialValue)
        )
            throw new Error(`Biến “${item.name}” có cùng mã nhưng khác định nghĩa trong sách.`);
        merged.set(item.key, item);
    }
    return WorkflowVariablesSchema.parse([...merged.values()]);
}

export type ClipIssue = {
    assetKey: string;
    clip: string;
    required: boolean;
    contexts: string[];
};

export type BlueprintMapOptions = {
    skipBackground?: boolean;
    clipReplacements?: Record<string, Record<string, string | null>>;
    stripMissingOptionalClips?: boolean;
};

export function findMissingModelClips(
    pages: BlueprintPage[],
    assets: Record<string, Asset | undefined>,
    options: Pick<BlueprintMapOptions, 'clipReplacements' | 'stripMissingOptionalClips'> = {},
): ClipIssue[] {
    const map = new Map<string, ClipIssue>();
    const check = (
        assetKey: string,
        clip: string | undefined,
        required: boolean,
        context: string,
    ) => {
        if (!clip) return;
        const asset = assets[assetKey];
        if (asset?.type !== 'MODEL' || asset.status !== 'READY') return;
        const override = options.clipReplacements?.[assetKey]?.[clip];
        if (override === null && !required) return;
        const resolvedClip = typeof override === 'string' ? override : clip;
        if (override === undefined && options.stripMissingOptionalClips && !required) return;
        if (asset.meta.animations?.includes(resolvedClip)) return;
        const id = `${assetKey}:${clip}`;
        const existing = map.get(id);
        if (existing) {
            existing.required = existing.required || required;
            if (!existing.contexts.includes(context)) existing.contexts.push(context);
        } else {
            map.set(id, { assetKey, clip, required, contexts: [context] });
        }
    };
    for (const page of pages) {
        const modelKeys = new Map<string, string>();
        for (const obj of page.scene.objects) {
            if (obj.type !== 'model') continue;
            modelKeys.set(obj.id, obj.assetId);
            const label = obj.name || obj.id;
            check(obj.assetId, obj.animation?.clip, false, label);
            check(obj.assetId, obj.controls?.idleClip, false, label);
            check(obj.assetId, obj.controls?.moveClip, false, label);
        }
        for (const rule of page.scene.interactions) {
            const label = rule.name || rule.id;
            if (rule.trigger.type === 'onAnimationEnd') {
                const key = modelKeys.get(rule.trigger.objectId);
                if (key) check(key, rule.trigger.clip, false, label);
            }
            for (const action of rule.actions) {
                if (action.type === 'playAnimation') {
                    const key = modelKeys.get(action.objectId);
                    if (key) check(key, action.clip, true, label);
                }
            }
        }
    }
    return [...map.values()];
}

export function findMissingNavigationTargets(
    pages: BlueprintPage[],
    selectedKeys: Set<string>,
    existingPageIds: Set<string>,
): { pageTitle: string; ruleName: string; targetKey: string }[] {
    const missing: { pageTitle: string; ruleName: string; targetKey: string }[] = [];
    for (const page of pages) {
        if (!selectedKeys.has(page.key)) continue;
        for (const rule of page.scene.interactions) {
            for (const action of rule.actions) {
                if (
                    action.type === 'navigate' &&
                    action.navigation.target === 'page' &&
                    action.navigation.pageId &&
                    !selectedKeys.has(action.navigation.pageId) &&
                    !existingPageIds.has(action.navigation.pageId)
                ) {
                    missing.push({
                        pageTitle: page.title || page.key,
                        ruleName: rule.name || rule.id,
                        targetKey: action.navigation.pageId,
                    });
                }
            }
        }
    }
    return missing;
}

// Object IDs and workflow node IDs are local to each scene. Only external references change.
export function mapBlueprintPage(
    source: BlueprintPage,
    assets: Record<string, Asset>,
    destinations: Map<string, string>,
    existing: Set<string>,
    variables: WorkflowVariable[],
    options: BlueprintMapOptions = {},
) {
    const page = structuredClone(source);
    const label = page.title || page.key;
    const fail = (message: string): never => {
        throw new Error(`Trang “${label}”: ${message}`);
    };
    function resolve(key: string, type: AssetType) {
        const asset = assets[key];
        if (!asset || asset.type !== type || asset.status !== 'READY')
            return fail(`chọn tài nguyên ${type} sẵn sàng cho ${key}.`);
        return asset;
    }
    const issues = findSceneReferenceIssues(page.scene);
    if (issues.length) fail(`luồng ${issues[0].interactionId}: ${issues[0].message}`);
    const models = new Map<string, { assetKey: string; asset: Asset }>();
    function resolveClip(
        objectId: string,
        name: string | undefined,
        required: boolean,
        context: string,
    ): string | undefined {
        if (!name) return undefined;
        const entry = models.get(objectId);
        if (!entry) return name;
        const animations = entry.asset.meta.animations ?? [];
        const override = options.clipReplacements?.[entry.assetKey]?.[name];
        if (override === null) {
            if (required)
                fail(`${context} cần hoạt ảnh “${name}”. Hãy chọn mô hình có hoạt ảnh này.`);
            return undefined;
        }
        const candidate = typeof override === 'string' ? override : name;
        if (animations.includes(candidate)) return candidate;
        if (override === undefined && !required && options.stripMissingOptionalClips)
            return undefined;
        return fail(`${context} cần hoạt ảnh “${name}”. Hãy chọn mô hình có hoạt ảnh này.`);
    }
    for (const obj of page.scene.objects) {
        if ('assetId' in obj) {
            const sourceKey = obj.assetId;
            const asset = resolve(
                sourceKey,
                ({ model: 'MODEL', image: 'IMAGE', audio: 'AUDIO', video: 'VIDEO' } as const)[
                    obj.type
                ],
            );
            obj.assetId = asset.id;
            if (obj.type === 'model') {
                models.set(obj.id, { assetKey: sourceKey, asset });
                const objectLabel = obj.name || obj.id;
                if (obj.animation) {
                    const nextClip = resolveClip(obj.id, obj.animation.clip, false, objectLabel);
                    if (nextClip) obj.animation.clip = nextClip;
                    else delete obj.animation;
                }
                if (obj.controls) {
                    const nextIdle = resolveClip(obj.id, obj.controls.idleClip, false, objectLabel);
                    if (nextIdle) obj.controls.idleClip = nextIdle;
                    else delete obj.controls.idleClip;
                    const nextMove = resolveClip(obj.id, obj.controls.moveClip, false, objectLabel);
                    if (nextMove) obj.controls.moveClip = nextMove;
                    else delete obj.controls.moveClip;
                }
            }
        } else if (
            (obj.type === 'text' || obj.type === 'label') &&
            obj.presentation?.kind === 'screen' &&
            obj.presentation.imageAssetId
        ) {
            obj.presentation.imageAssetId = resolve(obj.presentation.imageAssetId, 'IMAGE').id;
        }
    }
    const definitions = new Map(variables.map((item) => [item.key, item]));
    for (const rule of page.scene.interactions) {
        if (rule.trigger.type === 'onAnimationEnd' && rule.trigger.clip) {
            const nextClip = resolveClip(
                rule.trigger.objectId,
                rule.trigger.clip,
                false,
                rule.name || rule.id,
            );
            if (nextClip) rule.trigger.clip = nextClip;
            else delete rule.trigger.clip;
        }
        for (const action of [rule.trigger, ...rule.actions]) {
            if (action.type === 'playAnimation') {
                action.clip = resolveClip(
                    action.objectId,
                    action.clip,
                    true,
                    rule.name || rule.id,
                ) as string;
            }
            if ((action.type === 'playAudio' || action.type === 'stopAudio') && action.assetId)
                action.assetId = resolve(action.assetId, 'AUDIO').id;
            if (
                action.type === 'navigate' &&
                action.navigation.target === 'page' &&
                action.navigation.pageId
            ) {
                const key = action.navigation.pageId;
                action.navigation.pageId =
                    destinations.get(key) ??
                    (existing.has(key)
                        ? key
                        : fail(
                              `luồng “${rule.name || rule.id}” liên kết tới trang chưa có trong sách. Hãy nhập cả trang đích.`,
                          ));
            }
            const variable =
                action.type === 'setState'
                    ? action
                    : 'test' in action && action.test.type === 'variable'
                      ? action.test
                      : null;
            if (
                variable &&
                definitions.has(variable.key) &&
                definitions.get(variable.key)?.type !== typeof variable.value
            )
                fail(
                    `kiểu của biến ${variable.key} không phù hợp với luồng “${rule.name || rule.id}”.`,
                );
        }
    }
    for (const key of ['backgroundAudioAssetId', 'narrationAssetId'] as const) {
        const id = page.settings[key];
        if (id) page.settings[key] = resolve(id, 'AUDIO').id;
    }
    if (!options.skipBackground && page.imageAssetId)
        page.imageAssetId = resolve(page.imageAssetId, 'IMAGE').id;
    return page;
}
