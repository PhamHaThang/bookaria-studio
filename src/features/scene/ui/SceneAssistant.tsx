import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
    ArrowUp,
    AtSign,
    AudioLines,
    Box,
    Bug,
    Check,
    ChevronDown,
    ChevronRight,
    CircleHelp,
    Copy,
    Eye,
    EyeOff,
    Image,
    Maximize2,
    Minimize2,
    Minus,
    MousePointer2,
    NotepadText,
    Play,
    Plus,
    RotateCcw,
    Search,
    Square,
    Tag,
    Trash2,
    Type,
    Video,
    Volume2,
    Workflow,
    X,
} from 'lucide-react';
import {
    type ComponentProps,
    Fragment,
    memo,
    type Ref,
    useCallback,
    useDeferredValue,
    useEffect,
    useId,
    useImperativeHandle,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { createPortal } from 'react-dom';
import { SketchfabImportModal } from '@/features/admin/components/SketchfabImportModal';
import { apiClient } from '@/shared/api/client';
import { errorMessage } from '@/shared/api/errors';
import type {
    AiChoiceAsset,
    InteractionAiPlan,
    InteractionAiResult,
} from '@/shared/contracts/api/interaction-ai.schema';
import type { AssetRef } from '@/shared/contracts/asset.schema';
import type { Asset, BookDetail, Page } from '@/shared/contracts/dto.schema';
import { pageWidthMm } from '@/shared/contracts/marker.schema';
import type {
    InteractionRule,
    PageSettings,
    Scene,
    SceneObject,
    WorkflowVariable,
} from '@/shared/contracts/scene.schema';
import { useIsMobile } from '@/shared/hooks/use-mobile';
import { cn } from '@/shared/lib/cn';
import { Boki } from '@/shared/ui/Boki';
import { Alert, AlertDescription } from '@/shared/ui/primitives/alert';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/shared/ui/primitives/alert-dialog';
import { Badge } from '@/shared/ui/primitives/badge';
import { Bubble, BubbleContent } from '@/shared/ui/primitives/bubble';
import { Button } from '@/shared/ui/primitives/button';
import {
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
} from '@/shared/ui/primitives/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from '@/shared/ui/primitives/dialog';
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyTitle,
} from '@/shared/ui/primitives/empty';
import { Field, FieldLabel } from '@/shared/ui/primitives/field';
import {
    InputGroup,
    InputGroupAddon,
    InputGroupButton,
    InputGroupInput,
    InputGroupTextarea,
} from '@/shared/ui/primitives/input-group';
import { Kbd } from '@/shared/ui/primitives/kbd';
import { Message, MessageContent, MessageHeader } from '@/shared/ui/primitives/message';
import {
    MessageScroller,
    MessageScrollerButton,
    MessageScrollerContent,
    MessageScrollerItem,
    MessageScrollerProvider,
    MessageScrollerViewport,
    useMessageScroller,
} from '@/shared/ui/primitives/message-scroller';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/primitives/popover';
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
} from '@/shared/ui/primitives/select';
import { Separator } from '@/shared/ui/primitives/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/primitives/tooltip';
import { assetsApi, assetTypeLabels } from '../../assets';
import { NarrationGenerator } from '../../assets/ui/NarrationGenerator';
import { useAuth } from '../../auth';
import { createSceneApi } from '../api/scene-api';
import {
    type ChatMessage,
    type ChatMessageTrace,
    type ChatReference,
    type ChatSession,
    editChatInput,
    flushChat,
    readChat,
    replaceChatInput,
    saveChat,
} from '../model/ai-chat';
import { aiPlanState, proposalSnapshot, stageAiPlan } from '../model/ai-proposal';
import { ruleTriggerLabel } from '../model/interaction-scope';
import { actionSummary, objectName } from '../model/interaction-templates';
import { sceneObjectLabel, searchable } from '../model/object-list';
import { AssetMediaPreview } from './AssetMediaPreview';
import { AssistantActivity, type AssistantActivityHandle } from './AssistantActivity';
import { AssistantLauncher, type LauncherReaction } from './AssistantLauncher';
import { AssistantTurn } from './AssistantTurn';
import { InteractionTestPanel } from './InteractionTestPanel';

const api = createSceneApi(apiClient);
const referenceIcons = {
    model: Box,
    image: Image,
    audio: Volume2,
    video: Video,
    text: Type,
    label: Tag,
    hotspot: MousePointer2,
};
const libraryIcons = { MODEL: Box, IMAGE: Image, VIDEO: Video, AUDIO: Volume2 };
type AssistantAssetPatch = Pick<Asset, 'id' | 'type' | 'url' | 'thumbnailUrl' | 'meta'>;

function collectRememberedChoiceAssets(messages: ChatMessage[]): Map<string, AiChoiceAsset> {
    const map = new Map<string, AiChoiceAsset>();
    for (const message of messages) {
        const list =
            message.result && 'choiceAssets' in message.result
                ? message.result.choiceAssets
                : undefined;
        if (!list?.length) continue;
        for (const item of list) map.set(item.id, item);
    }
    return map;
}

function canPreviewChoiceAsset(asset: AiChoiceAsset): boolean {
    return Boolean(asset.url || asset.thumbnailUrl);
}

function ChoiceAssetCards({
    assets,
    canPick,
    disabled,
    onPick,
    onPreview,
}: {
    assets: AiChoiceAsset[];
    canPick: boolean;
    disabled: boolean;
    onPick: (asset: AiChoiceAsset) => void;
    onPreview: (asset: AiChoiceAsset) => void;
}) {
    return (
        <div className="grid grid-cols-2 gap-2 max-[340px]:grid-cols-1">
            {assets.map((asset) => {
                const Icon = libraryIcons[asset.type];
                const thumb = asset.thumbnailUrl || (asset.type === 'IMAGE' ? asset.url : null);
                const previewable = canPreviewChoiceAsset(asset);
                return (
                    <div
                        key={asset.id}
                        className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
                    >
                        <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-muted/60">
                            {thumb ? (
                                <img
                                    src={thumb}
                                    alt={asset.name}
                                    loading="lazy"
                                    className="size-full object-cover"
                                />
                            ) : (
                                <Icon className="size-7 text-muted-foreground" aria-hidden="true" />
                            )}
                            <Badge
                                variant="secondary"
                                className="absolute top-1.5 left-1.5 px-1.5 py-0 text-[10px] leading-4 backdrop-blur-xs"
                            >
                                {assetTypeLabels[asset.type]}
                            </Badge>
                        </div>
                        <div className="flex flex-1 flex-col gap-2 p-2">
                            <p
                                className="m-0 line-clamp-2 font-medium text-foreground text-xs leading-snug"
                                title={asset.name}
                            >
                                {asset.name}
                            </p>
                            {(previewable || canPick) && (
                                <div className="mt-auto flex items-center gap-1.5">
                                    {previewable && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="xs"
                                            aria-label={`Xem ${asset.name}`}
                                            onClick={() => onPreview(asset)}
                                        >
                                            <Eye className="size-3.5" />
                                            Xem
                                        </Button>
                                    )}
                                    {canPick && (
                                        <Button
                                            type="button"
                                            size="xs"
                                            className="flex-1"
                                            disabled={disabled}
                                            aria-label={`Chọn ${asset.name}`}
                                            onClick={() => onPick(asset)}
                                        >
                                            Chọn
                                        </Button>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

const ReferenceHighlights = memo(function ReferenceHighlights({
    input,
    references,
    mirrorRef,
}: {
    input: string;
    references: ChatReference[];
    mirrorRef: Ref<HTMLDivElement>;
}) {
    if (!references.length) return null;
    let position = 0;
    return (
        <div
            ref={mirrorRef}
            aria-hidden="true"
            className="wrap-break-word no-scrollbar pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap px-4 py-2 font-normal text-[length:var(--text-md)] text-transparent leading-[var(--leading-normal)] [scrollbar-gutter:stable]"
        >
            {references
                .toSorted((a, b) => a.start - b.start)
                .map(({ start, end }) => {
                    const preceding = input.slice(position, start);
                    position = end;
                    return (
                        <Fragment key={start}>
                            {preceding}
                            <mark className="rounded-sm bg-selected text-transparent ring-1 ring-selected">
                                {input.slice(start, end)}
                            </mark>
                        </Fragment>
                    );
                })}
            {input.slice(position)}
            {'\u200b'}
        </div>
    );
});

function resultPlan(result?: InteractionAiResult): InteractionAiPlan | undefined {
    if (result?.status === 'edit_plan') return result.plan;
    if (result?.status === 'proposal') return { rules: [{ rule: result.rule }], variables: [] };
}

function isVisionEnabled(
    targetRuleId: string | undefined,
    visionBySurface: ChatSession['visionBySurface'],
    surface: 'design' | 'interactions',
) {
    return !targetRuleId && (visionBySurface?.[surface] ?? false);
}

const lightingLabels: Record<PageSettings['lighting'], string> = {
    neutral: 'Trung tính',
    warm: 'Ấm',
    cool: 'Lạnh',
};

function summarizePlanForHistory(
    result: InteractionAiResult,
    objects: SceneObject[],
): string | undefined {
    const plan = resultPlan(result);
    if (!plan) return undefined;
    const parts: string[] = [];
    if (plan.pageTitle !== undefined) {
        parts.push(`tiêu đề trang: ${plan.pageTitle || 'trống'}`);
    }
    if (plan.pageSettings) {
        const settingsParts = [
            plan.pageSettings.lighting && `ánh sáng ${lightingLabels[plan.pageSettings.lighting]}`,
            plan.pageSettings.backgroundAudioAssetId !== undefined &&
                (plan.pageSettings.backgroundAudioAssetId ? 'đặt âm thanh nền' : 'bỏ âm thanh nền'),
            plan.pageSettings.backgroundLoop !== undefined &&
                `lặp nền ${plan.pageSettings.backgroundLoop ? 'bật' : 'tắt'}`,
            plan.pageSettings.narrationAssetId !== undefined &&
                (plan.pageSettings.narrationAssetId ? 'đặt lời thuyết minh' : 'bỏ thuyết minh'),
        ].filter(Boolean);
        if (settingsParts.length) parts.push(`thiết lập trang: ${settingsParts.join(', ')}`);
    }
    if (plan.objectAdds?.length) {
        parts.push(`thêm đối tượng: ${plan.objectAdds.map((obj) => objectName(obj)).join(', ')}`);
    }
    if (plan.objectEdits?.length) {
        parts.push(
            `sửa đối tượng: ${plan.objectEdits
                .map(({ objectId, name }) => {
                    const current = objects.find((item) => item.id === objectId);
                    return name ?? (current ? objectName(current) : objectId);
                })
                .join(', ')}`,
        );
    }
    if (plan.removeObjectIds?.length) parts.push(`xóa ${plan.removeObjectIds.length} đối tượng`);
    if (plan.rules.length) {
        const previewObjects = [...objects, ...(plan.objectAdds ?? [])];
        parts.push(
            `luồng: ${plan.rules
                .map(
                    ({ rule, replaceId }) =>
                        `${replaceId ? 'cập nhật' : 'thêm'} "${rule.name}" (${rule.actions.map((a) => actionSummary(a, previewObjects)).join(' -> ')})`,
                )
                .join('; ')}`,
        );
    }
    if (plan.removeRuleIds?.length) parts.push(`xóa ${plan.removeRuleIds.length} luồng`);
    if (plan.variables.length) {
        parts.push(`biến: ${plan.variables.map((v) => v.key).join(', ')}`);
    }
    return `Đã đề xuất (${parts.join(' | ')})`.slice(0, 800);
}

function RemovedItems({
    plan,
    objects,
    rules,
}: {
    plan: InteractionAiPlan;
    objects: SceneObject[];
    rules: InteractionRule[];
}) {
    return (
        <ul className="mt-1 mb-0 max-h-40 list-disc space-y-1 overflow-y-auto pl-4 text-sm">
            {plan.removeObjectIds?.map((id) => {
                const object = objects.find((item) => item.id === id);
                return (
                    <li key={`object:${id}`}>{object ? objectName(object) : 'Đối tượng đã xóa'}</li>
                );
            })}
            {plan.removeRuleIds?.map((id) => (
                <li key={`rule:${id}`}>
                    {rules.find((item) => item.id === id)?.name || 'Luồng tương tác'}
                </li>
            ))}
        </ul>
    );
}

const settingLabels: Record<string, string> = {
    opacity: 'Độ hiện ảnh',
    autoplay: 'Tự phát',
    loop: 'Lặp',
    muted: 'Tắt tiếng',
    volume: 'Âm lượng',
    audioKind: 'Loại âm thanh',
    size: 'Kích thước',
    showHint: 'Gợi ý vùng chạm',
    target: 'Đầu mũi chỉ',
    controls: 'Điều khiển',
    animation: 'Hoạt cảnh',
    clip: 'Clip',
    enabled: 'Bật',
    speed: 'Tốc độ',
    bounds: 'Giới hạn',
    autoRotate: 'Tự xoay',
    forwardAxis: 'Hướng mặt trước',
    idleClip: 'Clip đứng yên',
    moveClip: 'Clip di chuyển',
    border: 'Viền',
    color: 'Màu viền',
    width: 'Độ dày',
    titleStyle: 'Chữ tiêu đề',
    bodyStyle: 'Chữ nội dung',
    buttonStyle: 'Chữ nút',
    weight: 'Độ đậm',
    align: 'Căn chữ',
    depth: 'Độ nổi',
    imageAssetId: 'Ảnh thẻ',
    buttonLabel: 'Nhãn nút',
    buttonUrl: 'Liên kết nút',
    pointer: 'Hướng đuôi',
    pointerPosition: 'Vị trí đuôi',
    shape: 'Kiểu chú thích',
    connectorSide: 'Cạnh nối',
    labelOffset: 'Độ lệch nhãn',
};

function settingRows(patch: object, prior?: object, group?: string): (string | undefined)[][] {
    const current = prior as Record<string, unknown> | undefined;
    return Object.entries(patch).flatMap(([key, value]) => {
        const label = settingLabels[key];
        if (!label || value === undefined) return [];
        const name = group ? `${group} · ${label}` : label;
        const before = current?.[key];
        if (value && typeof value === 'object' && !Array.isArray(value))
            return settingRows(
                value,
                before && typeof before === 'object' ? before : undefined,
                name,
            );
        const format = (item: unknown) => {
            if (item === undefined) return undefined;
            if (item === null) return 'Bỏ thiết lập';
            if (typeof item === 'boolean') return item ? 'Bật' : 'Tắt';
            if (typeof item === 'number' && (key === 'opacity' || key === 'volume'))
                return `${Math.round(item * 100)}%`;
            if (key === 'imageAssetId') return 'Ảnh đã chọn';
            if (Array.isArray(item)) return item.join(' / ');
            return String(item);
        };
        return [[name, format(before), format(value)]];
    });
}

function PlanDetails({
    plan,
    scene,
    variables,
    beforeObjects,
    beforeRules,
    libraryAssets,
    assets,
    page,
    widthMm,
}: {
    plan: InteractionAiPlan;
    scene: Scene;
    variables: WorkflowVariable[];
    beforeObjects?: SceneObject[];
    beforeRules?: InteractionRule[];
    libraryAssets: Map<string, Asset>;
    assets: Record<string, AssetRef>;
    page: Page;
    widthMm: number;
}) {
    const objects = [...scene.objects, ...(plan.objectAdds ?? [])];
    const audioName = (id: string | null | undefined) => {
        if (id === undefined) return undefined;
        if (id === null) return 'Không chọn';
        return (
            libraryAssets.get(id)?.name ??
            scene.objects.find((object) => 'assetId' in object && object.assetId === id)?.name ??
            (assets[id] ? 'Âm thanh đã chọn' : 'Âm thanh')
        );
    };
    const pageRows = [
        plan.pageTitle !== undefined
            ? ['Tiêu đề trang', page.title || 'Chưa đặt', plan.pageTitle || 'Chưa đặt']
            : null,
        plan.pageSettings?.lighting
            ? [
                  'Ánh sáng trang',
                  lightingLabels[page.settings.lighting],
                  lightingLabels[plan.pageSettings.lighting],
              ]
            : null,
        plan.pageSettings?.backgroundAudioAssetId !== undefined
            ? [
                  'Âm thanh nền trang',
                  audioName(page.settings.backgroundAudioAssetId),
                  plan.pageSettings.backgroundAudioAssetId === null
                      ? 'Bỏ âm thanh nền'
                      : audioName(plan.pageSettings.backgroundAudioAssetId),
              ]
            : null,
        plan.pageSettings?.backgroundLoop !== undefined
            ? [
                  'Lặp âm thanh nền',
                  page.settings.backgroundLoop ? 'Bật' : 'Tắt',
                  plan.pageSettings.backgroundLoop ? 'Bật' : 'Tắt',
              ]
            : null,
        plan.pageSettings?.narrationAssetId !== undefined
            ? [
                  'Lời thuyết minh trang',
                  audioName(page.settings.narrationAssetId),
                  plan.pageSettings.narrationAssetId === null
                      ? 'Bỏ lời thuyết minh'
                      : audioName(plan.pageSettings.narrationAssetId),
              ]
            : null,
    ].filter((row): row is [string, string | undefined, string | undefined] => row !== null);
    return (
        <div className="flex flex-col gap-3">
            {pageRows.length > 0 && (
                <div className="rounded-lg bg-muted/50 px-3 py-2.5">
                    <p className="m-0 font-medium">Thiết lập trang</p>
                    <dl className="mt-2 mb-0 grid gap-2 text-xs [overflow-wrap:anywhere]">
                        {pageRows.map(([label, from, to]) => (
                            <div key={label}>
                                <dt className="text-muted-foreground">{label}</dt>
                                <dd className="m-0">
                                    {from && from !== to && (
                                        <span className="text-muted-foreground">
                                            <span className="sr-only">Trước: </span>
                                            {from}
                                            <span aria-hidden="true"> → </span>
                                            <span className="sr-only">Sau: </span>
                                        </span>
                                    )}
                                    <span className="font-medium">{to || 'Trống'}</span>
                                </dd>
                            </div>
                        ))}
                    </dl>
                </div>
            )}
            {!!plan.objectAdds?.length && (
                <div className="rounded-lg bg-muted/50 px-3 py-2.5">
                    <p className="m-0 font-medium">Thêm vào trang</p>
                    <ul className="mt-1 mb-0 list-disc space-y-1 pl-4 text-sm">
                        {plan.objectAdds.map((object) => (
                            <li key={object.id}>
                                {objectName(object)}{' '}
                                <span className="text-muted-foreground">
                                    · {sceneObjectLabel(object)}
                                </span>
                                {'text' in object && (
                                    <div className="space-y-1 text-muted-foreground text-xs">
                                        <p className="wrap-break-word m-0">{object.text}</p>
                                        <span className="inline-flex items-center gap-1.5">
                                            <span
                                                aria-hidden="true"
                                                className="size-3 rounded-sm border border-border"
                                                style={{ backgroundColor: object.style.color }}
                                            />
                                            Màu chữ {object.style.color}
                                        </span>
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {!!(plan.removeObjectIds?.length || plan.removeRuleIds?.length) && (
                <div className="rounded-lg border border-border px-3 py-2.5">
                    <p className="m-0 flex items-center gap-2 font-medium">
                        <Trash2 aria-hidden="true" className="size-3.5" /> Xóa khỏi trang
                    </p>
                    <RemovedItems
                        plan={plan}
                        objects={beforeObjects ?? scene.objects}
                        rules={beforeRules ?? scene.interactions}
                    />
                </div>
            )}
            {plan.objectEdits?.map(
                ({
                    objectId,
                    name,
                    visible,
                    text,
                    style,
                    presentation,
                    properties,
                    transform,
                    assetId,
                    billboard,
                    snapToPaper,
                }) => {
                    const before = (beforeObjects ?? scene.objects).find(
                        (item) => item.id === objectId,
                    );
                    const vector = (values?: number[]) =>
                        values?.map((value) => Number(value.toFixed(4))).join(' / ');
                    const visibility = (value?: boolean) =>
                        value === undefined ? undefined : value ? 'Hiện' : 'Ẩn';
                    const currentText = before && 'style' in before ? before : undefined;
                    const appearance = currentText?.presentation;
                    const card = appearance?.kind === 'screen' || appearance?.kind === 'bubble';
                    const size = (value?: number) =>
                        value === undefined
                            ? undefined
                            : `${Number((value * widthMm * (card ? 16 : 1)).toFixed(2))} mm`;
                    const fontLabels = { sans: 'Không chân', serif: 'Có chân', rounded: 'Bo tròn' };
                    const font = (value?: keyof typeof fontLabels) => value && fontLabels[value];
                    const weight = (value?: boolean) =>
                        value === undefined ? undefined : value ? 'Đậm' : 'Thường';
                    const rows = [
                        ['Tên', before?.name, name],
                        ['Hiển thị ban đầu', visibility(before?.visible), visibility(visible)],
                        [
                            'Bám mặt giấy',
                            before?.snapToPaper ? 'Bật' : 'Tắt',
                            snapToPaper === undefined ? undefined : snapToPaper ? 'Bật' : 'Tắt',
                        ],
                        ['Nội dung', before && 'text' in before ? before.text : undefined, text],
                        ['Màu chữ', currentText?.style.color, style?.color],
                        [
                            card ? 'Chiều rộng thẻ' : 'Cỡ chữ',
                            size(currentText?.style.size),
                            size(style?.size),
                        ],
                        ['Kiểu chữ', font(currentText?.style.font), font(style?.font)],
                        ['Độ đậm', weight(currentText?.style.bold), weight(style?.bold)],
                        [
                            'Màu nền',
                            appearance && 'background' in appearance
                                ? appearance.background
                                : undefined,
                            presentation && 'background' in presentation
                                ? presentation.background
                                : undefined,
                        ],
                        [
                            'Tiêu đề',
                            card ? appearance.title : undefined,
                            presentation && 'title' in presentation
                                ? presentation.title
                                : undefined,
                        ],
                        [
                            'Màu nút',
                            appearance?.kind === 'screen'
                                ? (appearance.buttonBackground ?? currentText?.style.color)
                                : undefined,
                            presentation?.kind === 'screen'
                                ? presentation.buttonBackground === null
                                    ? 'Theo màu chữ'
                                    : presentation.buttonBackground
                                : undefined,
                        ],
                        [
                            'Mô tả',
                            appearance?.kind === 'annotation' ? appearance.description : undefined,
                            presentation?.kind === 'annotation'
                                ? presentation.description
                                : undefined,
                        ],
                        [
                            'Màu chữ mô tả',
                            appearance?.kind === 'annotation'
                                ? appearance.descriptionColor
                                : undefined,
                            presentation?.kind === 'annotation'
                                ? presentation.descriptionColor
                                : undefined,
                        ],
                        [
                            'Màu nền mô tả',
                            appearance?.kind === 'annotation'
                                ? appearance.descriptionBackground
                                : undefined,
                            presentation?.kind === 'annotation'
                                ? presentation.descriptionBackground
                                : undefined,
                        ],
                        [
                            'Tài nguyên',
                            before && 'assetId' in before
                                ? libraryAssets.get(before.assetId)?.name
                                : undefined,
                            assetId
                                ? (libraryAssets.get(assetId)?.name ?? 'Tài nguyên đã chọn')
                                : undefined,
                        ],
                        [
                            'Luôn hướng về camera',
                            before?.billboard === undefined
                                ? undefined
                                : before.billboard
                                  ? 'Bật'
                                  : 'Tắt',
                            billboard === undefined ? undefined : billboard ? 'Bật' : 'Tắt',
                        ],
                        [
                            'Vị trí (X/Y/Z)',
                            vector(before?.transform.position),
                            vector(transform?.position),
                        ],
                        [
                            'Góc xoay (°)',
                            vector(before?.transform.rotation),
                            vector(transform?.rotation),
                        ],
                        [
                            'Tỉ lệ (X/Y/Z)',
                            vector(before?.transform.scale),
                            vector(transform?.scale),
                        ],
                        ...(properties ? settingRows(properties, before) : []),
                        ...(presentation ? settingRows(presentation, appearance) : []),
                        ...(presentation === null
                            ? [['Kiểu trình bày', undefined, 'Văn bản thường']]
                            : []),
                    ];
                    return (
                        <div key={objectId} className="rounded-lg bg-muted/50 px-3 py-2.5">
                            <p className="m-0 flex items-center gap-2 font-medium [overflow-wrap:anywhere]">
                                <Box
                                    aria-hidden="true"
                                    className="size-3.5 shrink-0 text-muted-foreground"
                                />
                                {before ? objectName(before) : name || 'Đối tượng'}
                            </p>
                            <dl className="mt-2 mb-0 grid gap-2 text-xs [overflow-wrap:anywhere]">
                                {rows.map(
                                    ([label, from, to]) =>
                                        to !== undefined && (
                                            <div key={label}>
                                                <dt className="text-muted-foreground">{label}</dt>
                                                <dd className="m-0">
                                                    {from && from !== to && (
                                                        <span className="text-muted-foreground">
                                                            <span className="sr-only">Trước: </span>
                                                            {from}
                                                            <span aria-hidden="true"> → </span>
                                                            <span className="sr-only">Sau: </span>
                                                        </span>
                                                    )}
                                                    {label?.startsWith('Màu') && (
                                                        <span
                                                            aria-hidden="true"
                                                            className="me-1 inline-block size-3 rounded-sm border border-border align-middle"
                                                            style={{ backgroundColor: to }}
                                                        />
                                                    )}
                                                    <span className="font-medium">
                                                        {to || 'Trống'}
                                                    </span>
                                                </dd>
                                            </div>
                                        ),
                                )}
                            </dl>
                        </div>
                    );
                },
            )}
            {plan.variables.length > 0 && (
                <p className="m-0 text-muted-foreground text-xs">
                    Thêm ghi nhớ:{' '}
                    {plan.variables
                        .map((variable) => `${variable.name} = ${variable.initialValue}`)
                        .join(', ')}
                </p>
            )}
            {plan.rules.map(({ rule, replaceId }, index) => {
                const layout = rule.editorLayout ?? [];
                const prior = (beforeRules ?? scene.interactions).find(
                    (item) => item.id === replaceId,
                );
                const changed =
                    prior &&
                    [
                        prior.name !== rule.name && 'Tên luồng',
                        JSON.stringify(prior.trigger) !== JSON.stringify(rule.trigger) && 'Sự kiện',
                        JSON.stringify(prior.actions) !== JSON.stringify(rule.actions) &&
                            'Các bước',
                        prior.workflow &&
                            JSON.stringify(prior.workflow) !== JSON.stringify(rule.workflow) &&
                            'Dây nối',
                        JSON.stringify(prior.movementLoop) !== JSON.stringify(rule.movementLoop) &&
                            'Lặp vô hạn',
                        (prior.enabled !== rule.enabled ||
                            prior.onRetrigger !== rule.onRetrigger) &&
                            'Cách kích hoạt',
                    ].filter(Boolean);
                const describe = (item: InteractionRule) =>
                    item.actions.map((action) => actionSummary(action, objects)).join(' → ');
                return (
                    <details
                        key={rule.id}
                        open={index === 0}
                        className="group/flow border-border border-t pt-3"
                    >
                        <summary className="flex min-h-8 cursor-pointer list-none items-start justify-between gap-2 rounded-sm focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                            <span className="min-w-0">
                                <span className="block font-medium">
                                    {rule.name || 'Tương tác'}
                                </span>
                                <span className="block text-muted-foreground text-xs">
                                    {replaceId ? 'Cập nhật luồng' : 'Thêm luồng'}
                                </span>
                            </span>
                            <ChevronDown
                                aria-hidden="true"
                                className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open/flow:rotate-180 motion-reduce:transition-none"
                            />
                        </summary>
                        <p className="mt-2 mb-1 text-muted-foreground text-xs">
                            {ruleTriggerLabel(rule, objects, [...variables, ...plan.variables])}
                        </p>
                        {!prior && rule.movementLoop && (
                            <p className="my-1 text-muted-foreground text-xs">
                                Lặp vô hạn · nghỉ{' '}
                                {(rule.movementLoop.pauseMs / 1000).toLocaleString('vi-VN')} giây
                            </p>
                        )}
                        {!!changed?.length && (
                            <p className="my-1 text-xs">Thay đổi · {changed.join(', ')}</p>
                        )}
                        {prior && (
                            <details className="text-muted-foreground text-xs">
                                <summary className="cursor-pointer">Luồng hiện tại</summary>
                                {prior.name && <p className="m-0">{prior.name}</p>}
                                {describe(prior)}
                            </details>
                        )}
                        <ol className="m-0 flex list-decimal flex-col gap-1 pl-5 leading-relaxed marker:text-muted-foreground">
                            {rule.actions.map((action, index) => {
                                const links = rule.workflow?.edges.filter(
                                    (edge) => edge.source === layout[index + 1]?.id,
                                );
                                return (
                                    <li key={layout[index + 1]?.id ?? index}>
                                        {actionSummary(action, objects)}
                                        {links?.length && action.type === 'condition' ? (
                                            <span className="block text-muted-foreground text-xs">
                                                {links
                                                    .map(
                                                        (edge) =>
                                                            `${edge.port === 'true' ? 'Đúng' : 'Sai'} → bước ${layout.findIndex((node) => node.id === edge.target)}`,
                                                    )
                                                    .join(' · ')}
                                            </span>
                                        ) : null}
                                    </li>
                                );
                            })}
                        </ol>
                    </details>
                );
            })}
        </div>
    );
}
export function SceneAssistant({
    surface,
    active = true,
    open,
    onOpenChange,
    designLauncherHost,
    ...props
}: Omit<
    ComponentProps<typeof AssistantChat>,
    'open' | 'sessionKey' | 'canInspectAi' | 'onClose' | 'onReaction'
> & {
    active?: boolean;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    designLauncherHost?: HTMLElement | null;
}) {
    const launcher = useRef<HTMLButtonElement>(null);
    const [reaction, setReaction] = useState<LauncherReaction>();
    const reactToResult = useCallback((state: LauncherReaction['state']) => {
        setReaction({ state, id: crypto.randomUUID() });
    }, []);
    const { user } = useAuth();
    const canInspectAi = user?.role === 'ADMIN';
    const sessionKey = `bookaria:workflow-draft:${user?.id || 'local'}:${props.page.id}`;
    const inDesignFooter = surface === 'design' && designLauncherHost !== undefined;
    const button = (
        <AssistantLauncher
            ref={launcher}
            className={cn(
                !inDesignFooter && 'absolute right-(--assistant-edge) bottom-(--assistant-bottom)',
            )}
            open={open}
            reaction={reaction}
            disabled={!open && props.disabled}
            onToggle={() => onOpenChange(!open)}
        />
    );

    return (
        <div
            hidden={!active}
            className={cn(
                'pointer-events-none absolute inset-0 z-30 col-start-1 col-end-2 row-start-1 row-end-2 [--assistant-bottom:calc(1rem_-_7px)] [--assistant-edge:1rem] [--assistant-panel-bottom:calc(var(--assistant-bottom)_+_4.5rem)]',
                surface === 'design' &&
                    'right-[var(--inspector-offset,0px)] [--assistant-bottom:8rem] [--assistant-edge:18px] [--assistant-panel-bottom:var(--scene-assistant-panel-bottom,12rem)]',
            )}
        >
            {inDesignFooter
                ? active && designLauncherHost && createPortal(button, designLauncherHost)
                : button}
            <AssistantChat
                key={sessionKey}
                {...props}
                surface={surface}
                open={active && open}
                sessionKey={sessionKey}
                canInspectAi={canInspectAi}
                onReaction={reactToResult}
                onClose={() => {
                    onOpenChange(false);
                    requestAnimationFrame(() => launcher.current?.focus());
                }}
            />
        </div>
    );
}

function messageSlotId(messages: ChatMessage[], index: number) {
    const message = messages[index];
    if (!message) return undefined;
    if (message.id === 'notice' && messages[index - 1]?.role !== 'user') return 'notice';
    if (message.role === 'user') return message.id;
    return `reply-${messages[index - 1]?.id ?? message.id}`;
}

function FollowLatestMessage({ messageId }: { messageId: string | undefined }) {
    const { scrollToEnd } = useMessageScroller();
    useEffect(() => {
        if (messageId)
            scrollToEnd({
                behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
                    ? 'auto'
                    : 'smooth',
            });
    }, [messageId, scrollToEnd]);
    return null;
}

type ComposerDraft = { input: string; references: ChatReference[] };
type ComposerChoice = {
    key: string;
    label: string;
    mention: string;
    id: string;
    kind: 'object' | 'audio' | 'asset';
    description: string;
    icon: typeof Box;
    thumbnail: string | null | undefined;
    url: string | undefined;
};
type AssistantComposerHandle = {
    focus: () => void;
    syncDraft: (draft: ComposerDraft) => void;
    applyDraft: (
        draft: ComposerDraft,
        options?: { focus?: boolean; openLibraryPicker?: boolean },
    ) => void;
    insertAssetReference: (asset: Asset) => void;
};

const AI_INSPECTOR_STORAGE_KEY = 'bookaria:ai-inspector:v1';

function readInspectorEnabled(): boolean {
    try {
        return typeof localStorage !== 'undefined'
            ? localStorage.getItem(AI_INSPECTOR_STORAGE_KEY) === '1'
            : false;
    } catch {
        return false;
    }
}

function writeInspectorEnabled(enabled: boolean) {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(AI_INSPECTOR_STORAGE_KEY, enabled ? '1' : '0');
        }
    } catch {
        /* ignore unavailable storage */
    }
}

function formatInspectorMs(ms: number): string {
    if (!Number.isFinite(ms)) return '—';
    return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(2)}s`;
}

function formatInspectorTokens(tokens: number): string {
    return tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(tokens);
}

const INSPECTOR_STATUS_META: Record<
    string,
    { label: string; variant: 'success' | 'info' | 'warning' | 'danger' | 'neutral' }
> = {
    edit_plan: { label: 'edit_plan', variant: 'success' },
    proposal: { label: 'proposal', variant: 'success' },
    answer: { label: 'answer', variant: 'info' },
    needs_clarification: { label: 'needs_clarification', variant: 'warning' },
    unsupported: { label: 'unsupported', variant: 'danger' },
    invalid: { label: 'invalid', variant: 'danger' },
    error: { label: 'error', variant: 'danger' },
};

const SCOPE_LABELS: Record<ChatMessageTrace['scope'], string> = {
    page: 'Trang hiện tại',
    rule: 'Luồng đang chọn',
    object: 'Đối tượng đang chọn',
};

type DebugSummary = {
    turns: number;
    repairs: number;
    invalidOrErrors: number;
    totalInputTokens: number;
    totalOutputTokens: number;
};

function summarizeDebugResult(result: InteractionAiResult): {
    badges: { label: string; variant: 'neutral' | 'info' | 'success' | 'warning' }[];
    highlights: string[];
    text?: string;
} {
    if (result.status === 'edit_plan') {
        const { plan } = result;
        const badges: { label: string; variant: 'neutral' | 'info' | 'success' | 'warning' }[] = [];
        const highlights: string[] = [];
        if (plan.objectAdds?.length) {
            badges.push({ label: `+${plan.objectAdds.length} đối tượng`, variant: 'success' });
            for (const item of plan.objectAdds.slice(0, 3)) {
                highlights.push(`+ ${item.name}`);
            }
        }
        if (plan.objectEdits?.length) {
            badges.push({ label: `~${plan.objectEdits.length} sửa`, variant: 'info' });
            for (const item of plan.objectEdits.slice(0, 3)) {
                highlights.push(`~ ${item.name ?? item.objectId}`);
            }
        }
        if (plan.rules.length) {
            badges.push({ label: `${plan.rules.length} luồng`, variant: 'info' });
            for (const item of plan.rules.slice(0, 3)) {
                highlights.push(`${item.replaceId ? '↻' : '+'} ${item.rule.name}`);
            }
        }
        if (plan.variables.length) {
            badges.push({ label: `${plan.variables.length} biến`, variant: 'neutral' });
        }
        if (plan.pageSettings || plan.pageTitle !== undefined) {
            badges.push({ label: 'Cài đặt trang', variant: 'neutral' });
        }
        const removedCount =
            (plan.removeObjectIds?.length ?? 0) + (plan.removeRuleIds?.length ?? 0);
        if (removedCount > 0) {
            badges.push({ label: `−${removedCount} xóa`, variant: 'warning' });
        }
        return { badges, highlights };
    }
    if (result.status === 'proposal') {
        return {
            badges: [
                { label: '1 luồng', variant: 'success' },
                { label: `${result.rule.actions.length} bước`, variant: 'neutral' },
            ],
            highlights: [`+ ${result.rule.name}`],
        };
    }
    const badges: { label: string; variant: 'neutral' | 'info' | 'success' | 'warning' }[] = [];
    if ('choices' in result && result.choices?.length) {
        badges.push({ label: `${result.choices.length} gợi ý`, variant: 'info' });
    }
    if ('choiceAssets' in result && result.choiceAssets?.length) {
        badges.push({ label: `${result.choiceAssets.length} tài nguyên`, variant: 'info' });
    }
    if ('sketchfabQuery' in result && result.sketchfabQuery) {
        badges.push({ label: `Sketchfab: ${result.sketchfabQuery}`, variant: 'neutral' });
    }
    return { badges, highlights: [], text: result.message };
}

const AssistantDebugPanel = memo(function AssistantDebugPanel({
    turns,
    selectedTurnId,
    summary,
    sceneObjectCount,
    interactionCount,
    visionEnabled,
    surface,
    copiedSession,
    hideHeader,
    onSelectTurn,
    onCopySession,
    onClose,
}: {
    turns: ChatMessage[];
    selectedTurnId: string | undefined;
    summary: DebugSummary;
    sceneObjectCount: number;
    interactionCount: number;
    visionEnabled: boolean;
    surface: 'design' | 'interactions';
    copiedSession: boolean;
    hideHeader?: boolean;
    onSelectTurn: (id: string) => void;
    onCopySession: () => void;
    onClose: () => void;
}) {
    const [copiedKey, setCopiedKey] = useState<string | null>(null);
    const [viewMode, setViewMode] = useState<'overview' | 'json'>('overview');
    const [jsonScope, setJsonScope] = useState<'all' | 'request' | 'response'>('all');
    const activeTurn =
        (selectedTurnId ? turns.find((turn) => turn.id === selectedTurnId) : undefined) ??
        turns.at(-1);
    const result = activeTurn?.result;
    const trace = activeTurn?.trace;
    const usage = result?.usage;
    const statusKey =
        result?.status ?? (trace?.error || activeTurn?.id === 'notice' ? 'error' : '');
    const statusMeta = INSPECTOR_STATUS_META[statusKey] ?? {
        label: statusKey || 'info',
        variant: 'neutral' as const,
    };
    const resultSummary = useMemo(() => (result ? summarizeDebugResult(result) : null), [result]);

    const payloadJson = useMemo(() => {
        if (!activeTurn) return '';
        if (jsonScope === 'request') {
            return trace ? JSON.stringify(trace, null, 2) : '// Không có request trace ở lượt này';
        }
        if (jsonScope === 'response') {
            return result
                ? JSON.stringify(result, null, 2)
                : '// Không có response JSON ở lượt này';
        }
        return JSON.stringify(
            {
                ...(trace ? { request: trace } : {}),
                ...(result ? { response: result } : {}),
            },
            null,
            2,
        );
    }, [activeTurn, trace, result, jsonScope]);
    const copyId = activeTurn ? `${activeTurn.id}:${jsonScope}` : '';
    const copiedJson = Boolean(copyId && copiedKey === copyId);

    async function copyPayload() {
        if (!payloadJson || !copyId) return;
        try {
            await navigator.clipboard.writeText(payloadJson);
            setCopiedKey(copyId);
            window.setTimeout(
                () => setCopiedKey((current) => (current === copyId ? null : current)),
                1800,
            );
        } catch {
            setCopiedKey(null);
        }
    }

    const networkOverheadMs =
        usage && trace ? Math.max(0, trace.roundTripMs - usage.latencyMs) : undefined;
    const totalTokens =
        usage && (usage.inputTokens !== null || usage.outputTokens !== null)
            ? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)
            : null;
    const visibleObjects = useMemo(() => {
        if (!trace?.objectNames.length) return [];
        const counts = new Map<string, number>();
        return trace.objectNames.slice(0, 6).map((name) => {
            const seen = (counts.get(name) ?? 0) + 1;
            counts.set(name, seen);
            return { key: `${name}#${seen}`, name };
        });
    }, [trace?.objectNames]);
    const hiddenObjectCount = trace ? Math.max(0, trace.objectNames.length - 6) : 0;

    return (
        <section
            className="flex min-h-0 flex-1 flex-col bg-muted/20 text-xs"
            aria-label="Kiểm tra hoạt động AI"
        >
            {!hideHeader && (
                <>
                    <div className="flex min-h-14 shrink-0 items-center justify-between gap-2 bg-surface px-3 py-2">
                        <div className="flex min-w-0 items-center gap-2">
                            <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-foreground">
                                <Bug className="size-3.5" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                    <p className="m-0 font-semibold text-foreground text-xs">
                                        AI Debug
                                    </p>
                                    <span className="hidden truncate text-[11px] text-muted-foreground tabular-nums sm:inline">
                                        {summary.turns} lượt ·{' '}
                                        {formatInspectorTokens(
                                            summary.totalInputTokens + summary.totalOutputTokens,
                                        )}{' '}
                                        tok
                                        {summary.repairs > 0 ? ` · ${summary.repairs} sửa` : ''}
                                        {summary.invalidOrErrors > 0
                                            ? ` · ${summary.invalidOrErrors} lỗi`
                                            : ''}
                                    </span>
                                </div>
                                <p className="m-0 truncate text-[11px] text-muted-foreground tabular-nums">
                                    Live: {sceneObjectCount} obj · {interactionCount} luồng ·{' '}
                                    {visionEnabled ? 'Vision ON' : 'Vision OFF'} ·{' '}
                                    {surface === 'design' ? 'Thiết kế' : 'Tương tác'}
                                </p>
                            </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                            <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="h-7 gap-1 px-2 text-[11px]"
                                onClick={onCopySession}
                            >
                                {copiedSession ? (
                                    <Check className="size-3 text-[var(--status-success-text)]" />
                                ) : (
                                    <Copy className="size-3" />
                                )}
                                {copiedSession ? 'Đã chép' : 'Chép trace'}
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                title="Đóng tab AI Debug"
                                aria-label="Đóng tab AI Debug"
                                onClick={onClose}
                            >
                                <X />
                            </Button>
                        </div>
                    </div>
                    <Separator />
                </>
            )}

            {hideHeader && (
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-border border-b bg-muted/35 px-3 py-1.5 text-[11px] text-muted-foreground tabular-nums">
                    <span>
                        {summary.turns} lượt ·{' '}
                        {formatInspectorTokens(
                            summary.totalInputTokens + summary.totalOutputTokens,
                        )}{' '}
                        tok · {sceneObjectCount} obj · {visionEnabled ? 'Vision ON' : 'OFF'}
                    </span>
                    <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-6 gap-1 px-1.5 text-[11px]"
                        onClick={onCopySession}
                    >
                        {copiedSession ? (
                            <Check className="size-3 text-[var(--status-success-text)]" />
                        ) : (
                            <Copy className="size-3" />
                        )}
                        {copiedSession ? 'Đã chép' : 'Chép trace'}
                    </Button>
                </div>
            )}

            {turns.length > 0 && (
                <div className="flex shrink-0 items-center justify-between gap-2 border-border border-b bg-surface/70 px-3 py-1.5">
                    <div
                        role="tablist"
                        aria-label="Chọn lượt AI"
                        className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
                    >
                        {turns.map((turn, index) => {
                            const isSelected = turn.id === activeTurn?.id;
                            const isErrorTurn =
                                turn.id === 'notice' ||
                                Boolean(turn.trace?.error) ||
                                turn.result?.status === 'invalid' ||
                                turn.result?.status === 'unsupported';
                            return (
                                <Button
                                    key={turn.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={isSelected}
                                    variant={isSelected ? 'secondary' : 'ghost'}
                                    size="xs"
                                    className={cn(
                                        'h-6 shrink-0 gap-1 rounded-md px-2 text-[11px] tabular-nums',
                                        isErrorTurn && !isSelected && 'text-danger-foreground',
                                    )}
                                    onClick={() => onSelectTurn(turn.id)}
                                >
                                    {turn.id === 'notice' ? 'Lỗi' : `#${index + 1}`}
                                    {turn.result?.usage && (
                                        <span className="text-[10px] text-muted-foreground">
                                            {formatInspectorMs(turn.result.usage.latencyMs)}
                                        </span>
                                    )}
                                </Button>
                            );
                        })}
                    </div>
                    <div
                        role="tablist"
                        aria-label="Chế độ xem lượt debug"
                        className="flex shrink-0 items-center rounded-md border border-border bg-muted/50 p-0.5"
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'overview'}
                            onClick={() => setViewMode('overview')}
                            className={cn(
                                'rounded px-2 py-0.5 font-medium text-[11px] transition-colors',
                                viewMode === 'overview'
                                    ? 'bg-surface text-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            Chi tiết
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'json'}
                            onClick={() => setViewMode('json')}
                            className={cn(
                                'rounded px-2 py-0.5 font-medium text-[11px] transition-colors',
                                viewMode === 'json'
                                    ? 'bg-surface text-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            JSON
                        </button>
                    </div>
                </div>
            )}

            {activeTurn ? (
                viewMode === 'overview' ? (
                    <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            <div className="rounded-lg border border-border bg-surface p-2">
                                <p className="m-0 text-[10px] text-muted-foreground uppercase tracking-wide">
                                    Trạng thái
                                </p>
                                <div className="mt-1 flex flex-wrap items-center gap-1">
                                    <Badge
                                        variant={statusMeta.variant}
                                        className="px-1.5 py-0 text-[10px]"
                                    >
                                        {statusMeta.label}
                                    </Badge>
                                    {usage && usage.attempts > 1 && (
                                        <Badge
                                            variant="warning"
                                            className="px-1.5 py-0 text-[10px]"
                                        >
                                            {usage.attempts}x
                                        </Badge>
                                    )}
                                </div>
                                {result && (
                                    <p className="mt-1 mb-0 text-[10px] text-muted-foreground tabular-nums">
                                        rev {result.revision}
                                    </p>
                                )}
                            </div>

                            <div className="rounded-lg border border-border bg-surface p-2">
                                <p className="m-0 text-[10px] text-muted-foreground uppercase tracking-wide">
                                    Model
                                </p>
                                <p
                                    className="mt-1 mb-0 truncate font-medium text-[11px] text-foreground"
                                    title={usage?.model ?? '—'}
                                >
                                    {usage?.model ?? '—'}
                                </p>
                                <p className="mt-1 mb-0 truncate text-[10px] text-muted-foreground">
                                    {usage?.promptVersion ?? '—'}
                                </p>
                            </div>

                            <div className="rounded-lg border border-border bg-surface p-2">
                                <p className="m-0 text-[10px] text-muted-foreground uppercase tracking-wide">
                                    Thời gian
                                </p>
                                <p className="mt-1 mb-0 font-medium text-[11px] text-foreground tabular-nums">
                                    {formatInspectorMs(usage?.latencyMs ?? trace?.roundTripMs ?? 0)}
                                </p>
                                <p className="mt-1 mb-0 truncate text-[10px] text-muted-foreground tabular-nums">
                                    {trace
                                        ? networkOverheadMs !== undefined
                                            ? `Net ${formatInspectorMs(trace.roundTripMs)} (+${formatInspectorMs(networkOverheadMs)})`
                                            : `Net ${formatInspectorMs(trace.roundTripMs)}`
                                        : '—'}
                                </p>
                            </div>

                            <div className="rounded-lg border border-border bg-surface p-2">
                                <p className="m-0 text-[10px] text-muted-foreground uppercase tracking-wide">
                                    Token
                                </p>
                                <p className="mt-1 mb-0 font-medium text-[11px] text-foreground tabular-nums">
                                    {usage &&
                                    (usage.inputTokens !== null || usage.outputTokens !== null)
                                        ? `${usage.inputTokens !== null ? formatInspectorTokens(usage.inputTokens) : '?'} → ${usage.outputTokens !== null ? formatInspectorTokens(usage.outputTokens) : '?'}`
                                        : '—'}
                                </p>
                                <p className="mt-1 mb-0 text-[10px] text-muted-foreground tabular-nums">
                                    {totalTokens !== null
                                        ? `Tổng ${formatInspectorTokens(totalTokens)}`
                                        : 'Không thống kê'}
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-2.5">
                                <p className="m-0 font-semibold text-[11px] text-foreground">
                                    Đầu vào gửi AI
                                </p>
                                {trace ? (
                                    <>
                                        <div className="rounded-md bg-muted/45 px-2 py-1.5">
                                            <p className="m-0 text-[10px] text-muted-foreground">
                                                Yêu cầu
                                            </p>
                                            <p
                                                className="mt-0.5 mb-0 line-clamp-3 break-words text-[11px] text-foreground leading-snug"
                                                title={trace.instruction}
                                            >
                                                {trace.instruction}
                                            </p>
                                        </div>
                                        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-1 text-[11px]">
                                            <dt className="text-muted-foreground">Phạm vi</dt>
                                            <dd className="m-0 text-foreground">
                                                {SCOPE_LABELS[trace.scope]}
                                            </dd>

                                            <dt className="text-muted-foreground">Vision</dt>
                                            <dd className="m-0 text-foreground">
                                                {trace.visionSent
                                                    ? trace.canvasSnapshotBytes
                                                        ? `Nền + 3D (${Math.round(trace.canvasSnapshotBytes / 1024)} KB)`
                                                        : 'Chỉ ảnh nền'
                                                    : 'Tắt'}
                                            </dd>

                                            <dt className="text-muted-foreground">History</dt>
                                            <dd className="m-0 text-foreground tabular-nums">
                                                {trace.historyCount} tin
                                                {trace.staleHistoryCount > 0
                                                    ? ` (${trace.staleHistoryCount} cũ)`
                                                    : ''}
                                            </dd>

                                            <dt className="text-muted-foreground">Scene</dt>
                                            <dd className="m-0 text-foreground tabular-nums">
                                                {trace.objectCount} obj · {trace.interactionCount}{' '}
                                                luồng
                                            </dd>
                                        </dl>
                                        {visibleObjects.length > 0 && (
                                            <div className="flex flex-wrap gap-1">
                                                {visibleObjects.map((item) => (
                                                    <span
                                                        key={item.key}
                                                        className="max-w-36 truncate rounded bg-muted px-1.5 py-0.5 text-[10px] text-foreground"
                                                        title={item.name}
                                                    >
                                                        {item.name}
                                                    </span>
                                                ))}
                                                {hiddenObjectCount > 0 && (
                                                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground tabular-nums">
                                                        +{hiddenObjectCount}
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </>
                                ) : (
                                    <p className="m-0 text-[11px] text-muted-foreground">
                                        Lượt cũ chưa ghi nhận request trace.
                                    </p>
                                )}
                            </div>

                            <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-2.5">
                                <p className="m-0 font-semibold text-[11px] text-foreground">
                                    Kết quả AI trả về
                                </p>
                                {trace?.error && (
                                    <div className="rounded-md border border-danger/30 bg-danger/10 px-2 py-1.5 text-[11px] text-danger-foreground">
                                        {trace.error}
                                    </div>
                                )}
                                {resultSummary ? (
                                    <>
                                        {resultSummary.badges.length > 0 && (
                                            <div className="flex flex-wrap gap-1">
                                                {resultSummary.badges.map((badge) => (
                                                    <Badge
                                                        key={badge.label}
                                                        variant={badge.variant}
                                                        className="px-1.5 py-0 text-[10px]"
                                                    >
                                                        {badge.label}
                                                    </Badge>
                                                ))}
                                            </div>
                                        )}
                                        {resultSummary.highlights.length > 0 && (
                                            <ul className="m-0 list-none space-y-1 p-0 text-[11px] text-foreground">
                                                {resultSummary.highlights.map((item) => (
                                                    <li
                                                        key={item}
                                                        className="truncate"
                                                        title={item}
                                                    >
                                                        {item}
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                        {resultSummary.text && (
                                            <p
                                                className="m-0 line-clamp-5 break-words text-[11px] text-foreground leading-relaxed"
                                                title={resultSummary.text}
                                            >
                                                {resultSummary.text}
                                            </p>
                                        )}
                                    </>
                                ) : (
                                    !trace?.error && (
                                        <p className="m-0 text-[11px] text-muted-foreground">
                                            Không có response chi tiết.
                                        </p>
                                    )
                                )}
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
                        <div className="flex shrink-0 items-center justify-between gap-2">
                            <div
                                role="tablist"
                                aria-label="Lọc JSON"
                                className="flex items-center gap-1 rounded-md border border-border bg-surface p-0.5"
                            >
                                {(
                                    [
                                        ['all', 'Tất cả'],
                                        ['request', 'Request'],
                                        ['response', 'Response'],
                                    ] as const
                                ).map(([key, label]) => (
                                    <button
                                        key={key}
                                        type="button"
                                        role="tab"
                                        aria-selected={jsonScope === key}
                                        onClick={() => setJsonScope(key)}
                                        className={cn(
                                            'rounded px-2 py-0.5 font-medium text-[11px] transition-colors',
                                            jsonScope === key
                                                ? 'bg-muted text-foreground'
                                                : 'text-muted-foreground hover:text-foreground',
                                        )}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                            <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                className="h-6 gap-1 px-2 text-[11px]"
                                onClick={() => void copyPayload()}
                            >
                                {copiedJson ? (
                                    <Check className="size-3 text-[var(--status-success-text)]" />
                                ) : (
                                    <Copy className="size-3" />
                                )}
                                {copiedJson ? 'Đã chép' : 'Chép JSON'}
                            </Button>
                        </div>
                        <pre className="m-0 min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-surface p-2.5 font-sans text-[11px] text-foreground leading-relaxed">
                            {payloadJson}
                        </pre>
                    </div>
                )
            ) : (
                <div className="flex min-h-0 flex-1 items-center justify-center p-4 text-center">
                    <div className="max-w-56 space-y-1.5">
                        <p className="m-0 font-medium text-foreground text-xs">
                            Chưa có lượt gọi AI nào
                        </p>
                        <p className="m-0 text-[11px] text-muted-foreground leading-relaxed">
                            Gửi một yêu cầu cho Boki để xem model, token, prompt và JSON trả về tại
                            đây.
                        </p>
                    </div>
                </div>
            )}
        </section>
    );
});

const AssistantTranscript = memo(function AssistantTranscript({
    chatMessages,
    showWelcome,
    emptyTitle,
    emptyDescription,
    suggestions,
    pending,
    disabled,
    pausedActivity,
    activityRef,
    freshReply,
    scene,
    variables,
    libraryAssets,
    assets,
    page,
    widthMm,
    pageState,
    proposalMessageId,
    plan,
    editingProposal,
    hasObjectEdits,
    hasPageEdits,
    objectCount,
    ruleCount,
    appliedMessage,
    appliedEdit,
    beforeRules,
    stale,
    sameScope,
    applicationState,
    canUseProposal,
    legacyTarget,
    lastMessageId,
    debugOpen,
    selectedDebugTurnId,
    onInspectTurn,
    onSelectSuggestion,
    onAcceptProposal,
    onPreviewAsset,
    onSendChoice,
    onOpenSketchfab,
}: {
    chatMessages: ChatMessage[];
    showWelcome: boolean;
    emptyTitle: string;
    emptyDescription: string;
    suggestions: { label: string; input: string; library?: boolean }[];
    pending: boolean;
    disabled: boolean;
    pausedActivity: boolean;
    activityRef: Ref<AssistantActivityHandle>;
    freshReply: string | undefined;
    scene: Scene;
    variables: WorkflowVariable[];
    libraryAssets: Map<string, Asset>;
    assets: Record<string, AssetRef>;
    page: Page;
    widthMm: number;
    pageState: { settings: PageSettings; title: string | null };
    proposalMessageId: string | undefined;
    plan: InteractionAiPlan | undefined;
    editingProposal: boolean;
    hasObjectEdits: boolean;
    hasPageEdits: boolean;
    objectCount: number;
    ruleCount: number;
    appliedMessage: boolean;
    appliedEdit: ChatMessage['application'];
    beforeRules: InteractionRule[] | undefined;
    stale: boolean;
    sameScope: boolean;
    applicationState: ReturnType<typeof aiPlanState> | undefined;
    canUseProposal: boolean;
    legacyTarget: string | undefined;
    lastMessageId: string | undefined;
    debugOpen: boolean;
    selectedDebugTurnId: string | undefined;
    onInspectTurn: (id: string) => void;
    onSelectSuggestion: (input: string, library?: boolean) => void;
    onAcceptProposal: (test: boolean) => void;
    onPreviewAsset: (asset: AiChoiceAsset) => void;
    onSendChoice: (text: string, pickedAsset?: AiChoiceAsset) => void;
    onOpenSketchfab: (query: string) => void;
}) {
    return (
        <div className="min-h-0 flex-1">
            <MessageScrollerProvider autoScroll defaultScrollPosition="end">
                <FollowLatestMessage
                    messageId={messageSlotId(chatMessages, chatMessages.length - 1)}
                />
                <MessageScroller>
                    <MessageScrollerViewport aria-label="Lịch sử trao đổi">
                        <MessageScrollerContent aria-busy={pending} className="gap-5 px-3 py-4">
                            {showWelcome && (
                                <MessageScrollerItem messageId="welcome">
                                    <Empty className="gap-5 px-0 pt-7 pb-2">
                                        <EmptyHeader className="gap-2 px-2">
                                            <EmptyTitle className="text-lg leading-tight">
                                                <h3>{emptyTitle}</h3>
                                            </EmptyTitle>
                                            <EmptyDescription className="text-xs">
                                                {emptyDescription}
                                            </EmptyDescription>
                                        </EmptyHeader>
                                        <EmptyContent className="max-w-none items-stretch gap-2 text-left">
                                            {suggestions.map(({ label, input, library }) => (
                                                <Button
                                                    key={label}
                                                    variant="outline"
                                                    className="h-auto min-h-10 justify-start whitespace-normal rounded-md text-left"
                                                    disabled={disabled}
                                                    onClick={() =>
                                                        onSelectSuggestion(input, library)
                                                    }
                                                >
                                                    <ChevronRight
                                                        data-icon="inline-start"
                                                        className="text-muted-foreground"
                                                    />
                                                    <span className="min-w-0 flex-1">{label}</span>
                                                </Button>
                                            ))}
                                        </EmptyContent>
                                    </Empty>
                                </MessageScrollerItem>
                            )}
                            {chatMessages.map((message, index) => {
                                const archived = resultPlan(message.result);
                                const isUser = message.role === 'user';
                                const isPending = message.id === 'pending';
                                const isNotice = message.id === 'notice';
                                const slotId = messageSlotId(chatMessages, index) ?? message.id;
                                return (
                                    <MessageScrollerItem
                                        key={slotId}
                                        messageId={slotId}
                                        className={
                                            isPending || message.id === freshReply
                                                ? '[content-visibility:visible]'
                                                : undefined
                                        }
                                    >
                                        <AssistantTurn pending={isPending}>
                                            {isPending ? (
                                                <AssistantActivity
                                                    ref={activityRef}
                                                    paused={pausedActivity}
                                                />
                                            ) : (
                                                <Message
                                                    align={isUser ? 'end' : 'start'}
                                                    className={
                                                        message.id === freshReply
                                                            ? 'fade-in slide-in-from-bottom-2 animate-in duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:animate-none'
                                                            : undefined
                                                    }
                                                    data-assistant-reply={
                                                        isUser || isNotice ? undefined : message.id
                                                    }
                                                    data-assistant-notice={isNotice || undefined}
                                                >
                                                    <MessageContent className="gap-2">
                                                        {!isUser && (
                                                            <MessageHeader className="gap-2 px-0">
                                                                <span
                                                                    aria-hidden="true"
                                                                    className="grid size-6 shrink-0 place-items-center"
                                                                >
                                                                    <Boki state="idle" size={24} />
                                                                </span>
                                                                Trợ lý Boki
                                                            </MessageHeader>
                                                        )}
                                                        {!archived && (
                                                            <Bubble
                                                                variant={
                                                                    isUser ? 'secondary' : 'ghost'
                                                                }
                                                            >
                                                                <BubbleContent
                                                                    className="whitespace-pre-wrap"
                                                                    role={
                                                                        isNotice
                                                                            ? 'alert'
                                                                            : undefined
                                                                    }
                                                                >
                                                                    {isUser && (
                                                                        <span className="sr-only">
                                                                            Bạn{' '}
                                                                        </span>
                                                                    )}
                                                                    {message.content}
                                                                </BubbleContent>
                                                            </Bubble>
                                                        )}
                                                        {plan &&
                                                            message.id === proposalMessageId && (
                                                                <Card
                                                                    size="sm"
                                                                    role="region"
                                                                    aria-label={
                                                                        editingProposal
                                                                            ? 'Đề xuất chỉnh sửa'
                                                                            : 'Đề xuất tương tác'
                                                                    }
                                                                    className="data-[size=sm]:[--card-spacing:--spacing(4)]"
                                                                >
                                                                    <CardHeader>
                                                                        <CardTitle className="flex items-center gap-2">
                                                                            {editingProposal
                                                                                ? 'Đề xuất chỉnh sửa'
                                                                                : 'Đề xuất tương tác'}
                                                                        </CardTitle>
                                                                        <CardDescription>
                                                                            {[
                                                                                hasPageEdits &&
                                                                                    'thiết lập trang',
                                                                                objectCount > 0 &&
                                                                                    `${objectCount} đối tượng`,
                                                                                ruleCount > 0 &&
                                                                                    `${ruleCount} luồng`,
                                                                            ]
                                                                                .filter(Boolean)
                                                                                .join(' · ')}
                                                                        </CardDescription>
                                                                    </CardHeader>
                                                                    <CardContent>
                                                                        <details
                                                                            open={!appliedMessage}
                                                                        >
                                                                            <summary
                                                                                hidden={
                                                                                    !appliedMessage
                                                                                }
                                                                                className="cursor-pointer text-muted-foreground text-xs"
                                                                            >
                                                                                Xem chi tiết thay
                                                                                đổi
                                                                            </summary>
                                                                            <PlanDetails
                                                                                plan={plan}
                                                                                scene={scene}
                                                                                variables={
                                                                                    variables
                                                                                }
                                                                                libraryAssets={
                                                                                    libraryAssets
                                                                                }
                                                                                assets={assets}
                                                                                page={page}
                                                                                widthMm={widthMm}
                                                                                beforeObjects={
                                                                                    appliedEdit
                                                                                        ? [
                                                                                              ...(appliedEdit.objects?.flatMap(
                                                                                                  ({
                                                                                                      before,
                                                                                                  }) =>
                                                                                                      before
                                                                                                          ? [
                                                                                                                before,
                                                                                                            ]
                                                                                                          : [],
                                                                                              ) ??
                                                                                                  []),
                                                                                              ...(appliedEdit.removedObjects?.map(
                                                                                                  ({
                                                                                                      item,
                                                                                                  }) =>
                                                                                                      item,
                                                                                              ) ??
                                                                                                  []),
                                                                                          ]
                                                                                        : undefined
                                                                                }
                                                                                beforeRules={
                                                                                    beforeRules
                                                                                }
                                                                            />
                                                                        </details>
                                                                        {stale &&
                                                                            !appliedMessage && (
                                                                                <Alert className="mt-3">
                                                                                    <AlertDescription>
                                                                                        {!sameScope
                                                                                            ? 'Phạm vi đã thay đổi. Gửi yêu cầu tiếp để tạo đề xuất cho phạm vi mới.'
                                                                                            : 'Trang hoặc tài nguyên đã thay đổi. Gửi yêu cầu tiếp để kiểm tra lại đề xuất.'}
                                                                                    </AlertDescription>
                                                                                </Alert>
                                                                            )}
                                                                    </CardContent>
                                                                    <CardFooter className="flex flex-wrap gap-2 border-border border-t bg-muted/30 px-4 py-3">
                                                                        {appliedMessage ? (
                                                                            <div className="flex flex-col gap-1.5">
                                                                                <Badge
                                                                                    variant={
                                                                                        applicationState ===
                                                                                        'undone'
                                                                                            ? 'neutral'
                                                                                            : 'success'
                                                                                    }
                                                                                >
                                                                                    {applicationState !==
                                                                                        'undone' && (
                                                                                        <Check />
                                                                                    )}
                                                                                    {applicationState ===
                                                                                    'undone'
                                                                                        ? 'Đã hoàn tác'
                                                                                        : applicationState ===
                                                                                            'changed'
                                                                                          ? 'Đã áp dụng · Có chỉnh sửa tiếp'
                                                                                          : 'Đã áp dụng vào bản nháp'}
                                                                                </Badge>
                                                                                <p className="m-0 text-muted-foreground text-xs">
                                                                                    {applicationState ===
                                                                                    'undone'
                                                                                        ? 'Dùng Redo để làm lại hoặc nhắn yêu cầu mới.'
                                                                                        : 'Dùng Undo trên thanh công cụ để lùi thay đổi gần nhất.'}
                                                                                </p>
                                                                            </div>
                                                                        ) : (
                                                                            <>
                                                                                <Button
                                                                                    variant="outline"
                                                                                    size="sm"
                                                                                    onClick={() =>
                                                                                        onAcceptProposal(
                                                                                            true,
                                                                                        )
                                                                                    }
                                                                                    disabled={
                                                                                        stale ||
                                                                                        disabled ||
                                                                                        pending ||
                                                                                        !canUseProposal
                                                                                    }
                                                                                >
                                                                                    <Play data-icon="inline-start" />
                                                                                    {hasObjectEdits ||
                                                                                    hasPageEdits
                                                                                        ? 'Xem thử'
                                                                                        : 'Chạy thử'}
                                                                                </Button>
                                                                                <Button
                                                                                    size="sm"
                                                                                    onClick={() =>
                                                                                        onAcceptProposal(
                                                                                            false,
                                                                                        )
                                                                                    }
                                                                                    disabled={
                                                                                        stale ||
                                                                                        disabled ||
                                                                                        pending ||
                                                                                        !canUseProposal
                                                                                    }
                                                                                >
                                                                                    {editingProposal ||
                                                                                    plan.rules
                                                                                        .length >
                                                                                        1 ||
                                                                                    plan.variables
                                                                                        .length > 0
                                                                                        ? 'Áp dụng thay đổi'
                                                                                        : plan
                                                                                                .rules[0]
                                                                                                ?.replaceId ||
                                                                                            legacyTarget
                                                                                          ? 'Cập nhật luồng'
                                                                                          : 'Thêm vào trang'}
                                                                                </Button>
                                                                            </>
                                                                        )}
                                                                    </CardFooter>
                                                                </Card>
                                                            )}
                                                        {archived &&
                                                            message.id !== proposalMessageId && (
                                                                <details className="rounded-lg border border-border px-3 py-2.5">
                                                                    <summary className="cursor-pointer text-muted-foreground text-xs">
                                                                        Xem đề xuất trước
                                                                        {message.application &&
                                                                            ` · ${aiPlanState(scene, variables, message.application, pageState) === 'undone' ? 'Đã hoàn tác' : 'Đã áp dụng'}`}
                                                                    </summary>
                                                                    <PlanDetails
                                                                        plan={archived}
                                                                        scene={scene}
                                                                        variables={variables}
                                                                        libraryAssets={
                                                                            libraryAssets
                                                                        }
                                                                        assets={assets}
                                                                        page={page}
                                                                        widthMm={widthMm}
                                                                    />
                                                                </details>
                                                            )}
                                                        {(() => {
                                                            const resultData = message.result;
                                                            if (
                                                                !resultData ||
                                                                resultData.status === 'proposal' ||
                                                                resultData.status === 'edit_plan'
                                                            ) {
                                                                return null;
                                                            }
                                                            const choiceAssets =
                                                                'choiceAssets' in resultData
                                                                    ? (resultData.choiceAssets ??
                                                                      [])
                                                                    : [];
                                                            const matchedChoices = new Set(
                                                                choiceAssets
                                                                    .map((item) =>
                                                                        item.choice
                                                                            ?.trim()
                                                                            .toLowerCase(),
                                                                    )
                                                                    .filter(
                                                                        (value): value is string =>
                                                                            Boolean(value),
                                                                    ),
                                                            );
                                                            const remainingChoices =
                                                                message.id === lastMessageId &&
                                                                'choices' in resultData
                                                                    ? (
                                                                          resultData.choices ?? []
                                                                      ).filter(
                                                                          (choice) =>
                                                                              !matchedChoices.has(
                                                                                  choice
                                                                                      .trim()
                                                                                      .toLowerCase(),
                                                                              ),
                                                                      )
                                                                    : [];
                                                            const sketchfabQuery =
                                                                'sketchfabQuery' in resultData
                                                                    ? resultData.sketchfabQuery
                                                                    : undefined;
                                                            if (
                                                                !choiceAssets.length &&
                                                                !remainingChoices.length &&
                                                                !sketchfabQuery
                                                            ) {
                                                                return null;
                                                            }
                                                            return (
                                                                <div className="flex flex-col gap-2">
                                                                    {choiceAssets.length > 0 && (
                                                                        <ChoiceAssetCards
                                                                            assets={choiceAssets}
                                                                            canPick={
                                                                                message.id ===
                                                                                lastMessageId
                                                                            }
                                                                            disabled={
                                                                                pending || disabled
                                                                            }
                                                                            onPreview={
                                                                                onPreviewAsset
                                                                            }
                                                                            onPick={(asset) =>
                                                                                onSendChoice(
                                                                                    asset.choice ??
                                                                                        asset.name,
                                                                                    asset,
                                                                                )
                                                                            }
                                                                        />
                                                                    )}
                                                                    {remainingChoices.length >
                                                                        0 && (
                                                                        <div className="flex flex-wrap gap-2">
                                                                            {remainingChoices.map(
                                                                                (choice) => (
                                                                                    <Button
                                                                                        key={choice}
                                                                                        variant="outline"
                                                                                        size="sm"
                                                                                        className="h-auto min-h-8 whitespace-normal text-left"
                                                                                        disabled={
                                                                                            pending ||
                                                                                            disabled
                                                                                        }
                                                                                        onClick={() =>
                                                                                            onSendChoice(
                                                                                                choice,
                                                                                            )
                                                                                        }
                                                                                    >
                                                                                        {choice}
                                                                                    </Button>
                                                                                ),
                                                                            )}
                                                                        </div>
                                                                    )}
                                                                    {sketchfabQuery && (
                                                                        <div className="flex flex-wrap gap-2">
                                                                            <Button
                                                                                type="button"
                                                                                variant="outline"
                                                                                size="sm"
                                                                                className="h-auto min-h-8 gap-1.5 whitespace-normal text-left"
                                                                                disabled={
                                                                                    pending ||
                                                                                    disabled
                                                                                }
                                                                                onClick={() =>
                                                                                    onOpenSketchfab(
                                                                                        sketchfabQuery,
                                                                                    )
                                                                                }
                                                                            >
                                                                                <Box
                                                                                    className="size-3.5 shrink-0"
                                                                                    aria-hidden="true"
                                                                                />
                                                                                Tìm “
                                                                                {sketchfabQuery}”
                                                                                trên Sketchfab
                                                                            </Button>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            );
                                                        })()}
                                                        {debugOpen &&
                                                            !isUser &&
                                                            (message.result ||
                                                                message.trace ||
                                                                isNotice) &&
                                                            (() => {
                                                                const statusKey =
                                                                    message.result?.status ??
                                                                    (message.trace?.error ||
                                                                    isNotice
                                                                        ? 'error'
                                                                        : '');
                                                                const meta = INSPECTOR_STATUS_META[
                                                                    statusKey
                                                                ] ?? {
                                                                    label: statusKey || 'info',
                                                                    variant: 'neutral' as const,
                                                                };
                                                                const latency =
                                                                    message.result?.usage
                                                                        ?.latencyMs ??
                                                                    message.trace?.roundTripMs;
                                                                const selected =
                                                                    selectedDebugTurnId ===
                                                                    message.id;
                                                                return (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            onInspectTurn(
                                                                                message.id,
                                                                            )
                                                                        }
                                                                        className={cn(
                                                                            'inline-flex w-fit items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] transition-colors',
                                                                            selected
                                                                                ? 'border-foreground/30 bg-muted text-foreground'
                                                                                : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground',
                                                                        )}
                                                                    >
                                                                        <Badge
                                                                            variant={meta.variant}
                                                                            className="px-1 py-0 text-[9px]"
                                                                        >
                                                                            {meta.label}
                                                                        </Badge>
                                                                        {latency !== undefined && (
                                                                            <span className="tabular-nums">
                                                                                {formatInspectorMs(
                                                                                    latency,
                                                                                )}
                                                                            </span>
                                                                        )}
                                                                        <span>Xem trace</span>
                                                                    </button>
                                                                );
                                                            })()}
                                                    </MessageContent>
                                                </Message>
                                            )}
                                        </AssistantTurn>
                                    </MessageScrollerItem>
                                );
                            })}
                        </MessageScrollerContent>
                    </MessageScrollerViewport>
                    <MessageScrollerButton aria-label="Đến tin nhắn mới nhất" />
                </MessageScroller>
            </MessageScrollerProvider>
        </div>
    );
});

const AssistantComposer = memo(function AssistantComposer({
    ref,
    open,
    sessionKey,
    surface,
    initialInput,
    initialReferences,
    hasMessages,
    disabled,
    pending,
    missingTarget,
    visionEnabled,
    expanded,
    targetRule,
    targetObject,
    targetRuleId,
    targetObjectId,
    objects,
    rules,
    pageChoices,
    rememberedLibraryAssets,
    onDraftChange,
    onLibraryData,
    onSend,
    onCancel,
    onToggleVision,
    onChangeScope,
    onOpenSketchfab,
    onOpenNarration,
    onError,
}: {
    ref: Ref<AssistantComposerHandle>;
    open: boolean;
    sessionKey: string;
    surface: 'design' | 'interactions';
    initialInput: string;
    initialReferences: ChatReference[];
    hasMessages: boolean;
    disabled: boolean;
    pending: boolean;
    missingTarget: boolean;
    visionEnabled: boolean;
    expanded: boolean;
    targetRule: InteractionRule | undefined;
    targetObject: SceneObject | undefined;
    targetRuleId: string | undefined;
    targetObjectId: string | undefined;
    objects: SceneObject[];
    rules: InteractionRule[];
    pageChoices: ComposerChoice[];
    rememberedLibraryAssets: Asset[];
    onDraftChange: (draft: ComposerDraft, addedAsset?: Asset) => void;
    onLibraryData: (assets: Asset[]) => void;
    onSend: () => void;
    onCancel: () => void;
    onToggleVision: () => void;
    onChangeScope: (value: string) => void;
    onOpenSketchfab: (query: string) => void;
    onOpenNarration: () => void;
    onError: (message: string) => void;
}) {
    const [draft, setDraft] = useState<ComposerDraft>(() => ({
        input: initialInput,
        references: initialReferences,
    }));
    const latestDraft = useRef(draft);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [pickerQuery, setPickerQuery] = useState('');
    const [pickerSource, setPickerSource] = useState<'page' | 'library'>('page');
    const [pickerPosition, setPickerPosition] = useState({ width: 320, offset: 8 });
    const [activeChoice, setActiveChoice] = useState(0);
    const composer = useRef<HTMLTextAreaElement>(null);
    const mirror = useRef<HTMLDivElement>(null);
    const prevInputLen = useRef(initialInput.length);
    const prevExpanded = useRef(expanded);
    const pickerSearch = useRef<HTMLInputElement>(null);
    const pickerList = useRef<HTMLDivElement>(null);
    const pickerListId = useId();
    const mentionCaret = useRef<number | null>(null);
    const replacingReference = useRef<ChatReference | undefined>(undefined);

    const libraryQuery = useDeferredValue(pickerQuery.trim().slice(0, 100));
    const library = useQuery({
        queryKey: ['assistant-library', sessionKey, libraryQuery],
        enabled: open && pickerOpen && pickerSource === 'library',
        queryFn: async ({ signal }) => {
            const pages = await Promise.all(
                (['mine', 'library'] as const).map((scope) =>
                    assetsApi.list({ scope, q: libraryQuery }, signal),
                ),
            );
            return pages.flatMap(({ data }) => data.filter((asset) => asset.status === 'READY'));
        },
    });
    useEffect(() => {
        if (library.data) onLibraryData(library.data);
    }, [library.data, onLibraryData]);

    const mergedLibraryAssets = useMemo(
        () =>
            new Map(
                [...rememberedLibraryAssets, ...(library.data ?? [])].map((asset) => [
                    asset.id,
                    asset,
                ]),
            ),
        [rememberedLibraryAssets, library.data],
    );
    const choices = useMemo<ComposerChoice[]>(
        () => [
            ...pageChoices,
            ...Array.from(mergedLibraryAssets.values(), (asset) => ({
                key: `asset:${asset.id}`,
                label: asset.name,
                mention: asset.name,
                id: asset.id,
                kind: 'asset' as const,
                description: `${assetTypeLabels[asset.type]} · ${asset.scope === 'mine' ? 'Của tôi' : 'Thư viện'}`,
                icon: libraryIcons[asset.type],
                thumbnail: asset.thumbnailUrl,
                url: undefined,
            })),
        ],
        [pageChoices, mergedLibraryAssets],
    );
    const filteredChoices = useMemo(() => {
        const query = searchable(pickerQuery);
        return choices.filter(
            (choice) =>
                (choice.kind === 'asset') === (pickerSource === 'library') &&
                searchable(`${choice.label} ${choice.description}`).includes(query),
        );
    }, [choices, pickerQuery, pickerSource]);
    const highlightedChoice = filteredChoices[activeChoice] ?? filteredChoices[0];

    const positionPicker = useCallback(() => {
        const bounds = composer.current
            ?.closest('[data-slot="input-group"]')
            ?.getBoundingClientRect();
        if (bounds) setPickerPosition({ width: bounds.width, offset: bounds.height + 16 });
    }, []);

    useLayoutEffect(() => {
        if (!pickerOpen) return;
        positionPicker();
        window.addEventListener('resize', positionPicker);
        return () => window.removeEventListener('resize', positionPicker);
    }, [pickerOpen, positionPicker]);

    // Auto-grow textarea height smoothly without intrinsic field-sizing layout thrash on every keystroke.
    useLayoutEffect(() => {
        const el = composer.current;
        if (!el) return;
        const value = draft.input;
        const prevLen = prevInputLen.current;
        const widthChanged = prevExpanded.current !== expanded;
        prevInputLen.current = value.length;
        prevExpanded.current = expanded;
        if (!value) {
            if (el.style.height) el.style.height = '';
        } else {
            if (el.style.height && (widthChanged || value.length < prevLen)) {
                el.style.height = '';
            }
            if (el.scrollHeight > el.clientHeight) {
                el.style.height = `${el.scrollHeight}px`;
            }
        }
        if (mirror.current) {
            mirror.current.scrollTop = el.scrollTop;
        }
    }, [draft.input, expanded]);

    useEffect(() => {
        if (!open) {
            setPickerOpen(false);
            setPickerQuery('');
            mentionCaret.current = null;
            replacingReference.current = undefined;
        }
    }, [open]);

    const updateDraft = useCallback(
        (next: ComposerDraft, addedAsset?: Asset) => {
            latestDraft.current = next;
            setDraft(next);
            onDraftChange(next, addedAsset);
        },
        [onDraftChange],
    );

    const openPicker = useCallback(
        (reference?: ChatReference, fromLibrary = false) => {
            if (pending) return;
            if (!reference && latestDraft.current.references.length >= 4) {
                onError('Bạn đã thêm 4 tham chiếu. Bấm vào một tham chiếu để thay đổi.');
                return;
            }
            replacingReference.current = reference;
            const source = fromLibrary || reference?.key.startsWith('asset:') ? 'library' : 'page';
            setPickerSource(source);
            setPickerQuery('');
            setActiveChoice(
                Math.max(
                    0,
                    choices
                        .filter(({ kind }) => (kind === 'asset') === (source === 'library'))
                        .findIndex((choice) => choice.key === reference?.key),
                ),
            );
            setPickerOpen(true);
        },
        [choices, onError, pending],
    );

    const insertReference = useCallback(
        (choice: Pick<ComposerChoice, 'key' | 'id' | 'mention' | 'kind'>, createdAsset?: Asset) => {
            const active = latestDraft.current;
            const replacing = replacingReference.current;
            if (!replacing && active.references.length >= 4) return;
            let start = replacing?.start ?? composer.current?.selectionStart ?? active.input.length;
            const end = replacing?.end ?? composer.current?.selectionEnd ?? start;
            if (start === end && active.input[start - 1] === '@') start--;
            const prefix = start > 0 && /\S/u.test(active.input[start - 1] ?? '') ? ' ' : '';
            const nextCharacter = active.input[end] ?? '';
            const suffix = !nextCharacter || /[^\s.,!?;:)]/u.test(nextCharacter) ? ' ' : '';
            const mention = `@${choice.mention}`;
            const next = replaceChatInput(
                { messages: [], input: active.input, references: active.references },
                start,
                end,
                `${prefix}${mention}${suffix}`,
            );
            if (next.input.length > 1200) {
                onError('Nội dung quá dài. Hãy rút gọn tin nhắn trước khi thêm tham chiếu.');
                return;
            }
            const mentionStart = start + prefix.length;
            const mentionEnd = mentionStart + mention.length;
            const asset = createdAsset ?? mergedLibraryAssets.get(choice.id);
            mentionCaret.current = mentionEnd + (suffix || nextCharacter === ' ' ? 1 : 0);
            updateDraft(
                {
                    input: next.input,
                    references: [
                        ...next.references,
                        { key: choice.key, start: mentionStart, end: mentionEnd },
                    ],
                },
                choice.kind === 'asset' ? asset : undefined,
            );
            onError('');
            setPickerOpen(false);
            setPickerQuery('');
            replacingReference.current = undefined;
        },
        [mergedLibraryAssets, onError, updateDraft],
    );

    useImperativeHandle(
        ref,
        () => ({
            focus: () => composer.current?.focus(),
            syncDraft: (next) => {
                latestDraft.current = next;
                setDraft(next);
            },
            applyDraft: (next, options) => {
                updateDraft(next);
                if (options?.focus) composer.current?.focus();
                if (options?.openLibraryPicker !== undefined && next.input.includes('@')) {
                    const start = next.input.indexOf('@');
                    openPicker({ key: '', start, end: start + 1 }, options.openLibraryPicker);
                }
            },
            insertAssetReference: (asset) => {
                insertReference(
                    {
                        key: `asset:${asset.id}`,
                        id: asset.id,
                        mention: asset.name,
                        kind: 'asset',
                    },
                    asset,
                );
                requestAnimationFrame(() => composer.current?.focus());
            },
        }),
        [insertReference, openPicker, updateDraft],
    );

    function referenceAtCaret() {
        const input = composer.current;
        if (!input || input.selectionStart !== input.selectionEnd) return;
        return draft.references.find(
            ({ start, end }) => start <= input.selectionStart && input.selectionStart <= end,
        );
    }

    function selectReference(key: string) {
        const choice = choices.find((item) => item.key === key);
        if (!choice) return;
        insertReference(choice);
    }

    const composerDisabled = disabled || pending;

    return (
        <div className="flex shrink-0 flex-col gap-2 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    onSend();
                }}
                className="flex flex-col gap-2"
            >
                <Field>
                    <FieldLabel htmlFor="ai-chat-input" className="sr-only">
                        Yêu cầu cho trợ lý
                    </FieldLabel>
                    <div className="w-full min-w-0">
                        <InputGroup
                            className={
                                composerDisabled
                                    ? 'bg-muted opacity-[var(--opacity-disabled)]'
                                    : 'has-disabled:bg-surface has-disabled:opacity-100'
                            }
                        >
                            <div className="relative min-w-0 flex-1">
                                <ReferenceHighlights
                                    input={draft.input}
                                    references={draft.references}
                                    mirrorRef={mirror}
                                />
                                <InputGroupTextarea
                                    ref={composer}
                                    id="ai-chat-input"
                                    rows={2}
                                    maxLength={1200}
                                    value={draft.input}
                                    disabled={composerDisabled}
                                    className="no-scrollbar relative max-h-40 min-h-20 overflow-y-auto [scrollbar-gutter:stable] placeholder:text-muted-foreground placeholder:opacity-100"
                                    placeholder={
                                        targetRule
                                            ? 'Sửa luồng hoặc hỏi cách hoạt động…'
                                            : targetObject
                                              ? 'Sửa đối tượng hoặc hỏi thuộc tính…'
                                              : hasMessages
                                                ? 'Chỉnh tiếp hoặc hỏi về đề xuất…'
                                                : surface === 'design'
                                                  ? 'Yêu cầu chỉnh sửa, hỏi cách làm hoặc gõ @…'
                                                  : 'Mô tả bố cục hoặc tương tác bạn muốn…'
                                    }
                                    aria-describedby="ai-chat-shortcuts"
                                    onScroll={(event) => {
                                        if (mirror.current)
                                            mirror.current.scrollTop =
                                                event.currentTarget.scrollTop;
                                    }}
                                    onClick={() => {
                                        const reference = referenceAtCaret();
                                        if (reference) openPicker(reference);
                                    }}
                                    onChange={(event) => {
                                        const { value, selectionStart } = event.currentTarget;
                                        const active = latestDraft.current;
                                        const nextSession = editChatInput(
                                            {
                                                messages: [],
                                                input: active.input,
                                                references: active.references,
                                            },
                                            value,
                                        );
                                        const next: ComposerDraft = {
                                            input: nextSession.input,
                                            references: nextSession.references ?? [],
                                        };
                                        updateDraft(next);
                                        if (
                                            value[selectionStart - 1] === '@' &&
                                            next.references.length < 4
                                        )
                                            openPicker();
                                    }}
                                    onKeyDown={(event) => {
                                        if (
                                            event.key === 'Enter' &&
                                            !event.shiftKey &&
                                            !event.nativeEvent.isComposing &&
                                            event.keyCode !== 229
                                        ) {
                                            event.preventDefault();
                                            event.currentTarget.form?.requestSubmit();
                                        }
                                    }}
                                />
                            </div>
                            <InputGroupAddon align="inline-end" className="self-end pb-1.5">
                                {pending ? (
                                    <InputGroupButton
                                        size="icon-xs"
                                        aria-label="Dừng phản hồi"
                                        onClick={(event) => {
                                            // The same button becomes submit after cancel; suppress this click's default action.
                                            event.preventDefault();
                                            onCancel();
                                        }}
                                    >
                                        <Square />
                                    </InputGroupButton>
                                ) : (
                                    <InputGroupButton
                                        type="submit"
                                        size="icon-xs"
                                        variant="default"
                                        aria-label="Gửi tin nhắn"
                                        disabled={disabled || missingTarget || !draft.input.trim()}
                                    >
                                        <ArrowUp />
                                    </InputGroupButton>
                                )}
                            </InputGroupAddon>
                        </InputGroup>
                    </div>
                </Field>
                <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
                    <Popover
                        open={pickerOpen}
                        onOpenChange={(next) => {
                            if (next) openPicker(referenceAtCaret());
                            else {
                                setPickerOpen(false);
                                setPickerQuery('');
                                replacingReference.current = undefined;
                            }
                        }}
                    >
                        <PopoverTrigger asChild>
                            <Button
                                variant="ghost"
                                size="xs"
                                className="gap-1 rounded-md px-2 font-normal text-muted-foreground hover:text-foreground [&_svg]:size-3.5"
                                aria-label="Chọn đối tượng hoặc âm thanh"
                                title="Tham chiếu đối tượng hoặc tài nguyên thư viện"
                                disabled={pending}
                            >
                                <AtSign aria-hidden="true" />
                                <span>Tham chiếu</span>
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent
                            side="top"
                            align="start"
                            sideOffset={pickerPosition.offset}
                            collisionPadding={12}
                            className="max-h-[min(24rem,var(--radix-popover-content-available-height))] max-w-[calc(100vw-2rem)] gap-0 overflow-hidden p-0"
                            style={{ width: pickerPosition.width }}
                            aria-label="Tham chiếu trên trang"
                            onOpenAutoFocus={(event) => {
                                event.preventDefault();
                                pickerSearch.current?.focus();
                            }}
                            onCloseAutoFocus={(event) => {
                                event.preventDefault();
                                composer.current?.focus();
                                if (mentionCaret.current !== null) {
                                    composer.current?.setSelectionRange(
                                        mentionCaret.current,
                                        mentionCaret.current,
                                    );
                                    mentionCaret.current = null;
                                }
                            }}
                        >
                            <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-3 pb-2">
                                <h3 className="m-0 font-semibold text-sm">
                                    {replacingReference.current
                                        ? 'Đổi tham chiếu'
                                        : 'Thêm tham chiếu'}
                                </h3>
                                <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label="Đóng chọn tham chiếu"
                                    onClick={() => setPickerOpen(false)}
                                >
                                    <X />
                                </Button>
                            </div>
                            <fieldset className="m-0 flex shrink-0 items-center gap-1 border-0 px-3 pb-2">
                                <legend className="sr-only">Nguồn tham chiếu</legend>
                                {(['page', 'library'] as const).map((source) => (
                                    <Button
                                        key={source}
                                        variant={pickerSource === source ? 'secondary' : 'ghost'}
                                        size="sm"
                                        aria-pressed={pickerSource === source}
                                        onClick={() => {
                                            setPickerSource(source);
                                            setActiveChoice(0);
                                            pickerSearch.current?.focus();
                                        }}
                                    >
                                        {source === 'page' ? 'Trên trang' : 'Thư viện'}
                                    </Button>
                                ))}
                                {pickerSource === 'library' && (
                                    <div className="ml-auto flex items-center gap-1">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="gap-1.5"
                                            onClick={() => {
                                                setPickerOpen(false);
                                                onOpenSketchfab(pickerQuery);
                                            }}
                                        >
                                            <Box className="size-3.5" aria-hidden="true" />
                                            Sketchfab
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="gap-1.5"
                                            onClick={() => {
                                                setPickerOpen(false);
                                                onOpenNarration();
                                            }}
                                        >
                                            <AudioLines className="size-3.5" aria-hidden="true" />
                                            Tạo lời đọc
                                        </Button>
                                    </div>
                                )}
                            </fieldset>
                            <div className="shrink-0 px-3 pb-2">
                                <InputGroup>
                                    <InputGroupAddon>
                                        <Search aria-hidden="true" />
                                    </InputGroupAddon>
                                    <InputGroupInput
                                        ref={pickerSearch}
                                        role="combobox"
                                        aria-expanded={pickerOpen}
                                        aria-autocomplete="list"
                                        aria-controls={pickerListId}
                                        aria-activedescendant={
                                            highlightedChoice
                                                ? `${pickerListId}-${highlightedChoice.key}`
                                                : undefined
                                        }
                                        aria-label={
                                            pickerSource === 'page'
                                                ? 'Tìm đối tượng hoặc âm thanh'
                                                : 'Tìm tài nguyên thư viện'
                                        }
                                        placeholder={
                                            pickerSource === 'page'
                                                ? 'Tìm đối tượng, âm thanh…'
                                                : 'Tìm mô hình, ảnh, video, âm thanh…'
                                        }
                                        value={pickerQuery}
                                        onChange={(event) => {
                                            setPickerQuery(event.target.value);
                                            setActiveChoice(0);
                                        }}
                                        onKeyDown={(event) => {
                                            if (
                                                event.nativeEvent.isComposing ||
                                                event.keyCode === 229
                                            )
                                                return;
                                            if (event.key === 'Enter') {
                                                event.preventDefault();
                                                if (highlightedChoice)
                                                    selectReference(highlightedChoice.key);
                                            }
                                            if (
                                                ['ArrowDown', 'ArrowUp'].includes(event.key) &&
                                                filteredChoices.length
                                            ) {
                                                event.preventDefault();
                                                const offset = event.key === 'ArrowDown' ? 1 : -1;
                                                setActiveChoice(
                                                    (activeChoice +
                                                        offset +
                                                        filteredChoices.length) %
                                                        filteredChoices.length,
                                                );
                                                requestAnimationFrame(() =>
                                                    pickerList.current
                                                        ?.querySelector('[aria-selected="true"]')
                                                        ?.scrollIntoView({
                                                            block: 'nearest',
                                                        }),
                                                );
                                            }
                                        }}
                                    />
                                    {pickerQuery && (
                                        <InputGroupAddon align="inline-end">
                                            <InputGroupButton
                                                aria-label="Xóa tìm kiếm"
                                                size="icon-xs"
                                                onClick={() => {
                                                    setPickerQuery('');
                                                    setActiveChoice(0);
                                                    pickerSearch.current?.focus();
                                                }}
                                            >
                                                <X />
                                            </InputGroupButton>
                                        </InputGroupAddon>
                                    )}
                                </InputGroup>
                            </div>
                            <div
                                ref={pickerList}
                                id={pickerListId}
                                role="listbox"
                                aria-label={
                                    pickerSource === 'page'
                                        ? 'Đối tượng và âm thanh'
                                        : 'Tài nguyên thư viện'
                                }
                                className="no-scrollbar min-h-0 overflow-y-auto overscroll-contain px-2 pb-2"
                            >
                                {filteredChoices.map((choice, index) => {
                                    const Icon = choice.icon;
                                    const current = replacingReference.current?.key === choice.key;
                                    return (
                                        <Button
                                            key={choice.key}
                                            id={`${pickerListId}-${choice.key}`}
                                            role="option"
                                            tabIndex={-1}
                                            aria-selected={highlightedChoice?.key === choice.key}
                                            variant={
                                                highlightedChoice?.key === choice.key
                                                    ? 'secondary'
                                                    : 'ghost'
                                            }
                                            className="h-auto min-h-14 w-full justify-start gap-3 text-left"
                                            onPointerMove={() => setActiveChoice(index)}
                                            onMouseDown={(event) => event.preventDefault()}
                                            onClick={() => selectReference(choice.key)}
                                        >
                                            <span
                                                aria-hidden="true"
                                                className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface ring-1 ring-border"
                                            >
                                                {choice.thumbnail ? (
                                                    <img
                                                        src={choice.thumbnail}
                                                        alt=""
                                                        className="size-full object-contain p-1"
                                                    />
                                                ) : (
                                                    <Icon className="text-muted-foreground" />
                                                )}
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate">
                                                    {choice.label}
                                                </span>
                                                <span className="block truncate font-normal text-muted-foreground text-xs">
                                                    {choice.description}
                                                </span>
                                            </span>
                                            {current && (
                                                <span className="flex shrink-0 items-center gap-1 text-muted-foreground text-xs">
                                                    <Check />
                                                    Đang chọn
                                                </span>
                                            )}
                                        </Button>
                                    );
                                })}
                            </div>
                            {!filteredChoices.length && (
                                <Empty className="shrink-0 gap-2 px-5 py-6">
                                    <EmptyHeader className="gap-1">
                                        <EmptyTitle className="text-sm">
                                            <p role="status">
                                                {pickerSource === 'library'
                                                    ? library.isError
                                                        ? 'Chưa tải được thư viện'
                                                        : library.isFetching
                                                          ? 'Đang tìm tài nguyên…'
                                                          : 'Không tìm thấy tài nguyên'
                                                    : pageChoices.some(
                                                            ({ kind }) => kind !== 'asset',
                                                        )
                                                      ? 'Không tìm thấy kết quả'
                                                      : 'Trang chưa có đối tượng hoặc âm thanh'}
                                            </p>
                                        </EmptyTitle>
                                        <EmptyDescription className="text-xs">
                                            {pickerSource === 'library'
                                                ? library.isError && (
                                                      <Button
                                                          size="sm"
                                                          variant="outline"
                                                          onClick={() => void library.refetch()}
                                                      >
                                                          Thử lại
                                                      </Button>
                                                  )
                                                : pageChoices.some(({ kind }) => kind !== 'asset')
                                                  ? 'Thử tên khác hoặc tìm theo loại đối tượng.'
                                                  : 'Thêm nội dung vào trang để chọn tham chiếu.'}
                                        </EmptyDescription>
                                    </EmptyHeader>
                                </Empty>
                            )}
                            {highlightedChoice?.url && (
                                <div className="shrink-0 px-3 pb-2">
                                    {/* biome-ignore lint/a11y/useMediaCaption: Author-provided audio has no transcript in the asset metadata. */}
                                    <audio
                                        key={highlightedChoice.url}
                                        controls
                                        preload="none"
                                        src={highlightedChoice.url}
                                        className="h-8 w-full"
                                        aria-label={`Nghe ${highlightedChoice.label}`}
                                    />
                                </div>
                            )}
                        </PopoverContent>
                    </Popover>
                    {!targetRule && (
                        <Button
                            type="button"
                            variant={visionEnabled ? 'secondary' : 'ghost'}
                            size="xs"
                            className={cn(
                                'shrink-0 gap-1 rounded-md px-2 font-normal hover:text-foreground [&_svg]:size-3.5',
                                visionEnabled ? 'text-foreground' : 'text-muted-foreground',
                            )}
                            aria-pressed={visionEnabled}
                            aria-label="Kèm ảnh trang khi hỏi AI"
                            title={
                                visionEnabled
                                    ? 'Đang gửi kèm ảnh trang & bố cục 3D để AI nhìn và thiết kế chính xác hơn'
                                    : 'Đang tắt gửi ảnh (nhanh hơn). Bật để AI nhìn ảnh trang & bố cục 3D'
                            }
                            disabled={pending}
                            onClick={onToggleVision}
                        >
                            {visionEnabled ? (
                                <Eye aria-hidden="true" />
                            ) : (
                                <EyeOff aria-hidden="true" />
                            )}
                            <span className="max-[420px]:sr-only">Kèm ảnh</span>
                        </Button>
                    )}
                    <Select
                        value={
                            targetRuleId
                                ? `rule:${targetRuleId}`
                                : targetObjectId
                                  ? `object:${targetObjectId}`
                                  : 'page'
                        }
                        disabled={pending}
                        onValueChange={onChangeScope}
                    >
                        <SelectTrigger
                            size="sm"
                            aria-label="Phạm vi trao đổi"
                            className="m-0 h-7 w-auto min-w-0 max-w-[min(42%,10.5rem)] gap-1.5 rounded-md border-transparent bg-muted px-2 py-1 text-xs [--control-height-sm:28px]"
                            title={
                                targetObject
                                    ? objectName(targetObject)
                                    : targetRule?.name || 'Trang hiện tại'
                            }
                        >
                            {targetRule ? (
                                <Workflow aria-hidden="true" />
                            ) : targetObject ? (
                                <Box aria-hidden="true" />
                            ) : (
                                <NotepadText aria-hidden="true" />
                            )}
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent side="top" align="start" sideOffset={8} className="w-72">
                            <SelectGroup>
                                <SelectItem value="page">Trang hiện tại</SelectItem>
                            </SelectGroup>
                            <SelectSeparator />
                            <SelectGroup>
                                <SelectLabel>Chỉnh sửa luồng</SelectLabel>
                                {targetRuleId && !targetRule && (
                                    <SelectItem value={`rule:${targetRuleId}`} disabled>
                                        Luồng đã bị xóa
                                    </SelectItem>
                                )}
                                {rules.length === 0 && !(targetRuleId && !targetRule) ? (
                                    <p className="m-0 px-2 py-1.5 text-muted-foreground/80 text-xs">
                                        Chưa có luồng tương tác nào
                                    </p>
                                ) : (
                                    rules.map((rule, index) => (
                                        <SelectItem key={rule.id} value={`rule:${rule.id}`}>
                                            {rule.name || `Luồng ${index + 1}`}
                                        </SelectItem>
                                    ))
                                )}
                            </SelectGroup>
                            <SelectSeparator />
                            <SelectGroup>
                                <SelectLabel>Chỉnh đối tượng</SelectLabel>
                                {targetObjectId && !targetObject && (
                                    <SelectItem value={`object:${targetObjectId}`} disabled>
                                        Đối tượng đã bị xóa
                                    </SelectItem>
                                )}
                                {objects.length === 0 && !(targetObjectId && !targetObject) ? (
                                    <p className="m-0 px-2 py-1.5 text-muted-foreground/80 text-xs">
                                        Chưa có đối tượng nào trên trang
                                    </p>
                                ) : (
                                    objects.map((object, index) => (
                                        <SelectItem
                                            key={object.id}
                                            value={`object:${object.id}`}
                                            disabled={object.locked}
                                        >
                                            {pageChoices[index]?.label ?? objectName(object)}
                                            {object.locked ? ' (đã khóa)' : ''}
                                        </SelectItem>
                                    ))
                                )}
                            </SelectGroup>
                        </SelectContent>
                    </Select>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon-xs"
                                className="ml-auto text-muted-foreground"
                                aria-label="Hướng dẫn nhập chat"
                            >
                                <CircleHelp />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top" align="end" sideOffset={8}>
                            <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
                                <Kbd>Enter</Kbd>
                                <span>Gửi tin nhắn</span>
                                <Kbd>Shift + Enter</Kbd>
                                <span>Xuống dòng</span>
                                <Kbd>@</Kbd>
                                <span>Chọn từ trang hoặc thư viện</span>
                            </div>
                        </TooltipContent>
                    </Tooltip>
                    <span id="ai-chat-shortcuts" className="sr-only">
                        Enter để gửi, Shift và Enter để xuống dòng. Gõ @ để chọn tham chiếu.
                    </span>
                </div>
            </form>
        </div>
    );
});

function AssistantChat({
    surface,
    scene,
    assets,
    page,
    book,
    variables,
    disabled,
    open,
    sessionKey,
    canInspectAi,
    getObjectBounds,
    captureCanvas,
    onClose,
    onApply,
    onReaction,
}: {
    surface: 'design' | 'interactions';
    scene: Scene;
    assets: Record<string, AssetRef>;
    page: Page;
    book: BookDetail;
    variables: WorkflowVariable[];
    disabled: boolean;
    open: boolean;
    sessionKey: string;
    canInspectAi: boolean;
    getObjectBounds?: () => Record<string, [number, number, number]> | undefined;
    captureCanvas?: () => string | undefined;
    onClose: () => void;
    onApply: (
        scene: Scene,
        rule: InteractionRule | null,
        variables: WorkflowVariable[],
        pagePatch?: {
            settings?: PageSettings;
            title?: string | null;
            assets?: AssistantAssetPatch[];
        },
    ) => void;
    onReaction: (state: LauncherReaction['state']) => void;
}) {
    const queryClient = useQueryClient();
    const [session, setSession] = useState<ChatSession>(() => readChat(sessionKey));
    const latestSession = useRef(session);
    const [initialDraft] = useState<ComposerDraft>(() => ({
        input: session.input,
        references: session.references ?? [],
    }));
    const [hasDraft, setHasDraft] = useState(() =>
        Boolean(session.input || session.references?.length),
    );
    const [libraryCache, setLibraryCache] = useState<Asset[]>([]);
    const [pending, setPending] = useState(false);
    const activity = useRef<AssistantActivityHandle>(null);
    const [freshReply, setFreshReply] = useState<string>();
    const [error, setError] = useState('');
    const [confirmRemoval, setConfirmRemoval] = useState<string>();
    const [narrationOpen, setNarrationOpen] = useState(false);
    const [sketchfabDialog, setSketchfabDialog] = useState<{ open: boolean; query: string }>({
        open: false,
        query: '',
    });
    const openSketchfab = useCallback(
        (query = '') => setSketchfabDialog({ open: true, query: query.trim() }),
        [],
    );
    const [previewAsset, setPreviewAsset] = useState<AiChoiceAsset | null>(null);
    const [preview, setPreview] = useState<{
        scene: Scene;
        page: Page;
        mode: 'layout' | 'page' | 'rule';
        rule?: InteractionRule;
        variables: WorkflowVariable[];
        snapshot: string;
        feedbackError?: string;
    } | null>(null);
    const previewVariables = preview?.variables;
    const previewBook = useMemo(
        () => (previewVariables ? { ...book, workflowVariables: previewVariables } : book),
        [book, previewVariables],
    );
    const request = useRef<AbortController | null>(null);
    const pendingBefore = useRef<ChatSession | null>(null);
    const [expanded, setExpanded] = useState(false);
    const [debugOpen, setDebugOpen] = useState(readInspectorEnabled);
    const showDebug = canInspectAi && debugOpen;
    const [lastErrorTrace, setLastErrorTrace] = useState<ChatMessageTrace>();
    const [selectedDebugTurnId, setSelectedDebugTurnId] = useState<string>();
    const [mobileTab, setMobileTab] = useState<'chat' | 'debug'>('chat');
    const [copiedDebugSession, setCopiedDebugSession] = useState(false);
    const accepting = useRef(false);
    const composerHandle = useRef<AssistantComposerHandle>(null);
    const mobile = useIsMobile();
    const { id: pageId, revision } = page;
    const widthMm = pageWidthMm(book.pageFormat, book.pageWidthMm);
    const pageState = useMemo(
        () => ({ settings: page.settings, title: page.title ?? null }),
        [page.settings, page.title],
    );
    const { targetRuleId, targetObjectId } = session;
    const visionEnabled = isVisionEnabled(targetRuleId, session.visionBySurface, surface);
    const signature = useMemo(
        () =>
            proposalSnapshot({ id: pageId, revision }, scene, assets, {
                variables,
                pages: book.pages,
                pageSettings: pageState.settings,
                pageTitle: pageState.title,
                targetRuleId,
                targetObjectId,
            }),
        [
            pageId,
            revision,
            scene,
            assets,
            variables,
            book.pages,
            pageState,
            targetRuleId,
            targetObjectId,
        ],
    );
    const currentScene = useRef({ scene, signature });
    currentScene.current = { scene, signature };
    const update = useCallback(
        (next: ChatSession) => {
            latestSession.current = next;
            saveChat(sessionKey, next);
            setSession(next);
            const nextHasDraft = Boolean(next.input || next.references?.length);
            setHasDraft((prev) => (prev === nextHasDraft ? prev : nextHasDraft));
        },
        [sessionKey],
    );
    const handleDraftChange = useCallback(
        (next: ComposerDraft, addedAsset?: Asset) => {
            const current = latestSession.current;
            const nextLibraryAssets = addedAsset
                ? [
                      ...(current.libraryAssets ?? []).filter(({ id }) => id !== addedAsset.id),
                      addedAsset,
                  ].slice(-16)
                : current.libraryAssets;
            const updated: ChatSession = {
                ...current,
                input: next.input,
                references: next.references,
                ...(addedAsset ? { libraryAssets: nextLibraryAssets } : {}),
            };
            latestSession.current = updated;
            saveChat(sessionKey, updated, { debounceMs: 350 });
            if (addedAsset) {
                setSession(updated);
            }
            const nextHasDraft = Boolean(next.input || next.references.length);
            setHasDraft((prev) => (prev === nextHasDraft ? prev : nextHasDraft));
        },
        [sessionKey],
    );
    const handleLibraryData = useCallback((loaded: Asset[]) => {
        setLibraryCache((prev) => {
            if (
                prev.length === loaded.length &&
                prev.every((item, index) => item.id === loaded[index]?.id)
            )
                return prev;
            return loaded;
        });
    }, []);
    const cancel = useCallback(() => {
        request.current?.abort();
        if (pendingBefore.current) {
            const restored = pendingBefore.current;
            update(restored);
            composerHandle.current?.syncDraft({
                input: restored.input,
                references: restored.references ?? [],
            });
        }
        pendingBefore.current = null;
        request.current = null;
        setPending(false);
        setFreshReply(undefined);
    }, [update]);
    function close() {
        cancel();
        flushChat(sessionKey);
        setPreview(null);
        setConfirmRemoval(undefined);
        onClose();
    }
    useEffect(
        () => () => {
            request.current?.abort();
            if (pendingBefore.current) saveChat(sessionKey, pendingBefore.current);
            else flushChat(sessionKey);
        },
        [sessionKey],
    );
    useEffect(() => {
        if (open) composerHandle.current?.focus();
        else {
            cancel();
            flushChat(sessionKey);
            setPreview(null);
            setPreviewAsset(null);
            setConfirmRemoval(undefined);
        }
    }, [open, cancel, sessionKey]);
    useEffect(() => {
        if (disabled || preview?.snapshot !== signature) setPreview(null);
    }, [disabled, signature, preview?.snapshot]);
    const last = session.messages.at(-1);
    const proposalState = useMemo(() => {
        const proposalMessage = session.messages.findLast(
            (message) => !!resultPlan(message.result),
        );
        const plan = resultPlan(proposalMessage?.result);
        const canUseProposal =
            !!proposalMessage &&
            session.messages
                .slice(session.messages.indexOf(proposalMessage) + 1)
                .every((message) => message.role === 'user' || message.result?.status === 'answer');
        const hasObjectEdits = !!(
            plan?.objectEdits?.length ||
            plan?.objectAdds?.length ||
            plan?.removeObjectIds?.length
        );
        const hasPageEdits = Boolean(plan?.pageSettings || plan?.pageTitle !== undefined);
        const removalCount =
            (plan?.removeObjectIds?.length ?? 0) + (plan?.removeRuleIds?.length ?? 0);
        const editingProposal = hasObjectEdits || hasPageEdits || !!removalCount;
        const objectCount =
            (plan?.objectEdits?.length ?? 0) +
            (plan?.objectAdds?.length ?? 0) +
            (plan?.removeObjectIds?.length ?? 0);
        const ruleCount = (plan?.rules.length ?? 0) + (plan?.removeRuleIds?.length ?? 0);
        const proposal =
            proposalMessage?.result?.status === 'proposal'
                ? proposalMessage.result.rule
                : undefined;
        const stale = !!proposalMessage && proposalMessage.snapshot !== signature;
        const appliedEdit = proposalMessage?.application;
        const appliedMessage = !!appliedEdit;
        const applicationState: ReturnType<typeof aiPlanState> | undefined = appliedEdit
            ? aiPlanState(scene, variables, appliedEdit, pageState)
            : undefined;
        const lastApplied = session.messages.findLast(
            (message) =>
                message.application &&
                aiPlanState(scene, variables, message.application, pageState) !== 'undone',
        );
        const legacyTarget =
            proposal && lastApplied?.result?.status === 'proposal'
                ? lastApplied.application?.rules[0]?.after.id
                : undefined;
        const beforeRules = appliedEdit && [
            ...appliedEdit.rules.flatMap(({ before }) => (before ? [before] : [])),
            ...(appliedEdit.removedRules?.map(({ item }) => item) ?? []),
        ];
        return {
            proposalMessage,
            plan,
            canUseProposal,
            hasObjectEdits,
            hasPageEdits,
            removalCount,
            editingProposal,
            objectCount,
            ruleCount,
            proposal,
            stale,
            appliedEdit,
            appliedMessage,
            applicationState,
            legacyTarget,
            beforeRules,
        };
    }, [session.messages, signature, scene, variables, pageState]);
    const {
        proposalMessage,
        plan,
        canUseProposal,
        hasObjectEdits,
        hasPageEdits,
        removalCount,
        editingProposal,
        objectCount,
        ruleCount,
        proposal,
        stale,
        appliedEdit,
        appliedMessage,
        applicationState,
        legacyTarget,
        beforeRules,
    } = proposalState;
    const previewModes = preview?.rule
        ? ([
              ['rule', 'Thử riêng luồng'],
              ['page', 'Thử cả trang'],
          ] as const)
        : (hasObjectEdits || hasPageEdits) && plan?.rules.length
          ? ([
                ['layout', 'Bố cục ban đầu'],
                ['page', 'Chạy tương tác'],
            ] as const)
          : hasPageEdits &&
              (plan?.pageSettings?.backgroundAudioAssetId || plan?.pageSettings?.narrationAssetId)
            ? ([
                  ['layout', 'Ánh sáng & bố cục'],
                  ['page', 'Nghe thử trang'],
              ] as const)
            : [];
    useEffect(() => {
        if (applicationState !== 'undone') return;
        const active = latestSession.current;
        if (active.targetRuleId && !scene.interactions.some(({ id }) => id === active.targetRuleId))
            update({ ...active, targetRuleId: undefined });
        else if (
            active.targetObjectId &&
            !scene.objects.some(({ id }) => id === active.targetObjectId)
        )
            update({ ...active, targetObjectId: undefined });
    }, [applicationState, scene, update]);
    const targetRule = scene.interactions.find((rule) => rule.id === session.targetRuleId);
    const targetObject = scene.objects.find((object) => object.id === session.targetObjectId);
    const missingTarget = Boolean(
        (session.targetRuleId && !targetRule) || (session.targetObjectId && !targetObject),
    );
    const notice =
        error ||
        (missingTarget ? 'Nội dung đã chọn không còn trên trang. Hãy chọn lại phạm vi.' : '');
    // UI notices live in the transcript, without becoming AI history or consuming composer space.
    const chatMessages: ChatMessage[] = useMemo(
        () =>
            pending
                ? [...session.messages, { id: 'pending', role: 'assistant', content: '' }]
                : notice
                  ? [
                        ...session.messages,
                        {
                            id: 'notice',
                            role: 'assistant',
                            content: notice,
                            ...(lastErrorTrace ? { trace: lastErrorTrace } : {}),
                        },
                    ]
                  : session.messages,
        [pending, notice, session.messages, lastErrorTrace],
    );
    const sameScope =
        proposalMessage?.targetRuleId === session.targetRuleId &&
        proposalMessage?.targetObjectId === session.targetObjectId;
    const libraryAssets = useMemo(
        () =>
            new Map(
                [...(session.libraryAssets ?? []), ...libraryCache].map((asset) => [
                    asset.id,
                    asset,
                ]),
            ),
        [session.libraryAssets, libraryCache],
    );
    const pageChoices = useMemo<ComposerChoice[]>(() => {
        const names = scene.objects.map(objectName);
        return [
            ...scene.objects.map((object, index) => {
                const name = objectName(object);
                const mention =
                    names.indexOf(name) === names.lastIndexOf(name)
                        ? name
                        : `${name} · ${index + 1}`;
                return {
                    key: `object:${object.id}`,
                    label: mention,
                    mention,
                    id: object.id,
                    kind: 'object' as const,
                    description: sceneObjectLabel(object),
                    icon: referenceIcons[object.type],
                    thumbnail: 'assetId' in object ? assets[object.assetId]?.thumbnailUrl : null,
                    url: undefined,
                };
            }),
            ...Object.entries(assets)
                .filter(([, asset]) => asset.type === 'AUDIO')
                .map(([id, asset], index) => {
                    const label =
                        scene.objects.find((object) => 'assetId' in object && object.assetId === id)
                            ?.name ||
                        (page.settings.narrationAssetId === id
                            ? 'Lời thuyết minh trang'
                            : page.settings.backgroundAudioAssetId === id
                              ? 'Âm thanh nền trang'
                              : `Âm thanh ${index + 1}`);
                    return {
                        key: `audio:${id}`,
                        label,
                        mention: label,
                        id,
                        kind: 'audio' as const,
                        description: 'Tệp âm thanh',
                        icon: Volume2,
                        thumbnail: null,
                        url: asset.url,
                    };
                }),
        ];
    }, [
        scene.objects,
        assets,
        page.settings.narrationAssetId,
        page.settings.backgroundAudioAssetId,
    ]);
    const choices = useMemo<ComposerChoice[]>(
        () => [
            ...pageChoices,
            ...Array.from(libraryAssets.values(), (asset) => ({
                key: `asset:${asset.id}`,
                label: asset.name,
                mention: asset.name,
                id: asset.id,
                kind: 'asset' as const,
                description: `${assetTypeLabels[asset.type]} · ${asset.scope === 'mine' ? 'Của tôi' : 'Thư viện'}`,
                icon: libraryIcons[asset.type],
                thumbnail: asset.thumbnailUrl,
                url: undefined,
            })),
        ],
        [pageChoices, libraryAssets],
    );
    async function send(text = latestSession.current.input, pickedAsset?: AiChoiceAsset) {
        const before = latestSession.current;
        if (request.current || disabled || missingTarget || !text.trim()) return;
        const currentPlan =
            sameScope && (proposal || (!stale && !appliedMessage)) ? plan : undefined;
        const selected = choices.filter(
            (choice) =>
                text === before.input &&
                before.references?.some((reference) => reference.key === choice.key),
        );
        const rememberedChoiceAssets = collectRememberedChoiceAssets(before.messages);
        if (pickedAsset) rememberedChoiceAssets.set(pickedAsset.id, pickedAsset);
        const wireRefs = [
            ...selected.map(({ id, mention, kind }) => ({ id, name: mention, kind })),
            ...(pickedAsset &&
            !selected.some((choice) => choice.kind === 'asset' && choice.id === pickedAsset.id)
                ? [{ id: pickedAsset.id, name: pickedAsset.name, kind: 'asset' as const }]
                : []),
        ];
        const wireContent = wireRefs.length
            ? `${text.trim()}\nTham chiếu tác giả chọn: ${JSON.stringify(wireRefs)}`
            : text.trim();
        if (wireContent.length > 2000) {
            setError('Nội dung quá dài. Hãy rút gọn yêu cầu hoặc chọn ít đối tượng hơn.');
            return;
        }
        const controller = new AbortController();
        const retry = text === before.input ? before : { ...before, input: text, references: [] };
        pendingBefore.current = retry;
        request.current = controller;
        setPending(true);
        setError('');
        setPreview(null);
        setPreviewAsset(null);
        const previous = before.messages.at(-1);
        const resending =
            previous?.role === 'user' &&
            previous.failed &&
            previous.wireContent === wireContent &&
            previous.targetRuleId === before.targetRuleId &&
            previous.targetObjectId === before.targetObjectId;
        const history = resending ? before.messages.slice(0, -1) : before.messages;
        const userMessage: ChatMessage = {
            id: resending ? previous.id : crypto.randomUUID(),
            role: 'user',
            content: text.trim(),
            wireContent,
            targetRuleId: before.targetRuleId,
            targetObjectId: before.targetObjectId,
        };
        update({ ...before, messages: [...history, userMessage] });
        const startedAt = performance.now();
        const sendVision = isVisionEnabled(before.targetRuleId, before.visionBySurface, surface);
        const canvasSnapshot = sendVision ? captureCanvas?.() : undefined;
        let staleHistoryCount = 0;
        const requestHistory = history.slice(-20).map((message) => {
            const raw = message.wireContent ?? message.content;
            const isStaleAssistant = Boolean(
                message.role === 'assistant' && message.snapshot && message.snapshot !== signature,
            );
            if (isStaleAssistant) staleHistoryCount++;
            return {
                role: message.role,
                content: isStaleAssistant
                    ? `[Ngữ cảnh cũ trước khi trang thay đổi]\n${raw}`.slice(0, 2000)
                    : raw.slice(0, 2000),
            };
        });
        const traceBase: Omit<ChatMessageTrace, 'roundTripMs' | 'error'> | undefined = canInspectAi
            ? {
                  scope: before.targetRuleId ? 'rule' : before.targetObjectId ? 'object' : 'page',
                  visionSent: sendVision,
                  ...(canvasSnapshot ? { canvasSnapshotBytes: canvasSnapshot.length } : {}),
                  historyCount: requestHistory.length,
                  staleHistoryCount,
                  objectCount: scene.objects.length,
                  objectNames: scene.objects
                      .slice(0, 20)
                      .map((object) => `${object.name || object.type} (${object.type})`),
                  interactionCount: scene.interactions.length,
                  instruction: wireContent,
              }
            : undefined;
        setLastErrorTrace(undefined);
        try {
            const result = await api.propose(
                page.id,
                {
                    instruction: wireContent,
                    revision: page.revision,
                    scene,
                    audioAssetIds: Object.entries(assets)
                        .filter(([, asset]) => asset.type === 'AUDIO')
                        .map(([id]) => id)
                        .slice(0, 60),
                    history: requestHistory,
                    editor: {
                        variables,
                        currentPlan,
                        selectedRuleId: before.targetRuleId,
                        selectedObjectId: before.targetObjectId,
                        pageSettings: page.settings,
                        pageTitle: page.title ?? null,
                        vision: sendVision ? 'auto' : 'off',
                        ...(canvasSnapshot ? { canvasSnapshot } : {}),
                        ...(() => {
                            const bounds = getObjectBounds?.();
                            return bounds && Object.keys(bounds).length
                                ? { objectBounds: bounds }
                                : {};
                        })(),
                        assetIds: (() => {
                            const referencedIds = Array.from(
                                new Set([
                                    ...(before.libraryAssets ?? [])
                                        .filter(
                                            ({ id }) =>
                                                selected.some(
                                                    (choice) =>
                                                        choice.kind === 'asset' && choice.id === id,
                                                ) ||
                                                before.messages.some((message) =>
                                                    message.wireContent?.includes(id),
                                                ),
                                        )
                                        .map(({ id }) => id),
                                    ...Array.from(rememberedChoiceAssets.values())
                                        .filter(
                                            ({ id }) =>
                                                id === pickedAsset?.id ||
                                                before.messages.some((message) =>
                                                    message.wireContent?.includes(id),
                                                ),
                                        )
                                        .map(({ id }) => id),
                                ]),
                            ).slice(0, 16);
                            return referencedIds.length ? referencedIds : undefined;
                        })(),
                    },
                    ...(proposal && currentPlan
                        ? {
                              currentProposal: {
                                  name: proposal.name || 'Tương tác',
                                  trigger: proposal.trigger,
                                  actions: proposal.actions,
                              },
                          }
                        : {}),
                },
                controller.signal,
            );
            if (controller.signal.aborted) return;
            await activity.current?.finish(controller.signal);
            if (controller.signal.aborted) return;
            const replyId = crypto.randomUUID();
            setFreshReply(replyId);
            setSelectedDebugTurnId(replyId);
            onReaction('success');
            const content =
                result.status === 'proposal' || result.status === 'edit_plan'
                    ? currentPlan
                        ? 'Đã cập nhật đề xuất. Bạn có thể xem thử trước khi áp dụng.'
                        : 'Bạn có thể xem thử đề xuất hoặc nhắn tiếp để chỉnh lại.'
                    : result.message;
            const assistantWire = summarizePlanForHistory(result, scene.objects);
            const trace: ChatMessageTrace | undefined = traceBase
                ? {
                      ...traceBase,
                      roundTripMs: Math.round(performance.now() - startedAt),
                  }
                : undefined;
            const cleared: ChatSession = {
                ...before,
                input: '',
                references: [],
                messages: [
                    ...history,
                    userMessage,
                    {
                        id: replyId,
                        role: 'assistant',
                        content,
                        ...(assistantWire ? { wireContent: assistantWire } : {}),
                        result,
                        ...(trace ? { trace } : {}),
                        snapshot: signature,
                        targetRuleId: before.targetRuleId,
                        targetObjectId: before.targetObjectId,
                    },
                ],
            };
            update(cleared);
            composerHandle.current?.syncDraft({ input: '', references: [] });
        } catch (cause) {
            if (controller.signal.aborted) return;
            try {
                await activity.current?.finish(controller.signal);
            } catch {
                if (controller.signal.aborted) return;
            }
            if (controller.signal.aborted) return;
            const messageText = errorMessage(cause);
            setLastErrorTrace(
                traceBase
                    ? {
                          ...traceBase,
                          roundTripMs: Math.round(performance.now() - startedAt),
                          error: messageText,
                      }
                    : undefined,
            );
            // Keep the sent bubble on failure; resending the unchanged instruction reuses its ID.
            update({ ...retry, messages: [...history, { ...userMessage, failed: true }] });
            setFreshReply('notice');
            setSelectedDebugTurnId('notice');
            setError(messageText);
            onReaction('error');
        } finally {
            if (
                controller.signal.aborted &&
                latestSession.current.messages.at(-1)?.id === userMessage.id
            ) {
                update(retry);
                composerHandle.current?.syncDraft({
                    input: retry.input,
                    references: retry.references ?? [],
                });
            }
            if (request.current === controller) {
                pendingBefore.current = null;
                request.current = null;
                setPending(false);
            }
        }
    }
    function accept(test: boolean, confirmed = false) {
        const active = latestSession.current;
        if (
            !plan ||
            !proposalMessage ||
            disabled ||
            pending ||
            accepting.current ||
            active.messages.find((message) => message.id === proposalMessage.id)?.application ||
            appliedMessage ||
            !canUseProposal
        )
            return;
        try {
            if (proposalMessage.snapshot !== currentScene.current.signature)
                throw new Error('Trang đã thay đổi. Hãy gửi lại yêu cầu trước khi áp dụng.');
            if (!test && removalCount && !confirmed) {
                setConfirmRemoval(proposalMessage.id);
                return;
            }
            const next = stageAiPlan(
                currentScene.current.scene,
                variables,
                proposal && legacyTarget
                    ? { ...plan, rules: [{ rule: proposal, replaceId: legacyTarget }] }
                    : plan,
                pageState,
            );
            const isAssetUsed = (assetId: string) => {
                const usedInScene = next.scene.objects.some(
                    (item) =>
                        ('assetId' in item && item.assetId === assetId) ||
                        ('presentation' in item &&
                            item.presentation?.kind === 'screen' &&
                            item.presentation.imageAssetId === assetId),
                );
                const usedInRules = next.scene.interactions.some((rule) =>
                    rule.actions.some(
                        (action) => 'assetId' in action && action.assetId === assetId,
                    ),
                );
                const usedInSettings =
                    next.settings?.backgroundAudioAssetId === assetId ||
                    next.settings?.narrationAssetId === assetId;
                return usedInScene || usedInRules || usedInSettings;
            };
            const appliedAssets: AssistantAssetPatch[] = [
                ...Array.from(libraryAssets.values()).filter((asset) => isAssetUsed(asset.id)),
                ...Array.from(collectRememberedChoiceAssets(active.messages).values())
                    .filter(
                        (choiceAsset) =>
                            !libraryAssets.has(choiceAsset.id) &&
                            !page.assets[choiceAsset.id] &&
                            Boolean(choiceAsset.url) &&
                            isAssetUsed(choiceAsset.id),
                    )
                    .map(
                        (choiceAsset): AssistantAssetPatch => ({
                            id: choiceAsset.id,
                            type: choiceAsset.type,
                            url: choiceAsset.url as string,
                            thumbnailUrl: choiceAsset.thumbnailUrl ?? null,
                            meta: {},
                        }),
                    ),
            ];
            const rule = plan.rules.length ? (next.edit.rules[0]?.after ?? null) : null;
            const singleRule = !editingProposal && ruleCount === 1 ? rule : null;
            const previewPage: Page = {
                ...page,
                ...(next.settings ? { settings: next.settings } : {}),
                ...(next.title !== undefined ? { title: next.title } : {}),
                assets: {
                    ...page.assets,
                    ...Object.fromEntries(
                        appliedAssets.map((asset) => [
                            asset.id,
                            {
                                type: asset.type,
                                url: asset.url,
                                thumbnailUrl: asset.thumbnailUrl,
                                meta: asset.meta,
                            },
                        ]),
                    ),
                },
            };
            if (test)
                setPreview({
                    scene: next.scene,
                    page: previewPage,
                    mode:
                        hasObjectEdits || (hasPageEdits && !ruleCount)
                            ? 'layout'
                            : singleRule
                              ? 'rule'
                              : 'page',
                    ...(singleRule ? { rule: singleRule } : {}),
                    variables: next.variables,
                    snapshot: signature,
                });
            else {
                accepting.current = true;
                onApply(next.scene, rule, next.variables, {
                    ...(next.settings ? { settings: next.settings } : {}),
                    ...(next.title !== undefined ? { title: next.title } : {}),
                    ...(appliedAssets.length ? { assets: appliedAssets } : {}),
                });
                onReaction('success');
                update({
                    ...active,
                    targetObjectId: plan.removeObjectIds?.includes(active.targetObjectId ?? '')
                        ? undefined
                        : active.targetObjectId,
                    targetRuleId:
                        !proposal && singleRule
                            ? singleRule.id
                            : plan.removeRuleIds?.includes(active.targetRuleId ?? '')
                              ? undefined
                              : active.targetRuleId,
                    messages: active.messages.map((message) =>
                        message.id === proposalMessage.id
                            ? { ...message, application: next.edit }
                            : message,
                    ),
                });
                setPreview(null);
                setError('');
            }
        } catch (cause) {
            setError(errorMessage(cause));
            onReaction('error');
        } finally {
            accepting.current = false;
        }
    }
    function fresh() {
        cancel();
        setPreview(null);
        setPreviewAsset(null);
        setConfirmRemoval(undefined);
        setLastErrorTrace(undefined);
        setError('');
        update({ messages: [], input: '' });
        composerHandle.current?.syncDraft({ input: '', references: [] });
        composerHandle.current?.focus();
    }
    const hasUnlockableObject = useMemo(
        () => scene.objects.some((object) => !object.locked),
        [scene.objects],
    );
    const hasUnlockableModel = useMemo(
        () => scene.objects.some((object) => object.type === 'model' && !object.locked),
        [scene.objects],
    );
    const hasAudioChoice = useMemo(
        () => pageChoices.some((choice) => choice.kind === 'audio'),
        [pageChoices],
    );
    const suggestions = useMemo(() => {
        const list: { label: string; input: string; library?: boolean }[] = targetRule
            ? [
                  {
                      label: 'Thêm bước đợi 2 giây',
                      input: 'Thêm bước đợi 2 giây ở đầu luồng này, giữ nguyên các bước còn lại.',
                  },
              ]
            : targetObject
              ? [
                    {
                        label: 'Thu nhỏ 20%',
                        input: 'Thu nhỏ đối tượng đã chọn 20%, giữ nguyên vị trí.',
                    },
                ]
              : [
                    ...(hasUnlockableObject
                        ? [
                              {
                                  label: 'Chỉnh bố cục',
                                  input: 'Thu nhỏ @ khoảng 20%, giữ nguyên vị trí.',
                              },
                          ]
                        : []),
                    ...(surface === 'design'
                        ? [
                              ...(visionEnabled
                                  ? [
                                        {
                                            label: 'Gợi ý thiết kế trang',
                                            input: 'Nhìn ảnh trang sách và bố cục hiện tại, gợi ý giúp tôi 2–3 phương án thiết kế (vị trí, màu sắc, ánh sáng và tương tác) phù hợp nhất.',
                                        },
                                    ]
                                  : []),
                              {
                                  label: 'Thêm từ thư viện',
                                  input: 'Thêm @ vào giữa trang.',
                                  library: true,
                              },
                              {
                                  label: 'Thêm văn bản',
                                  input: 'Thêm văn bản “Khám phá thế giới AR” vào giữa trang.',
                              },
                              {
                                  label: 'Thiết lập không gian trang',
                                  input: 'Đổi ánh sáng trang sang tông ấm và đặt tiêu đề trang phù hợp.',
                              },
                          ]
                        : []),
                    ...(surface === 'design' && hasUnlockableObject
                        ? [
                              {
                                  label: 'Ẩn đối tượng khi mở trang',
                                  input: 'Đặt @ ở trạng thái ẩn ban đầu trên trang.',
                              },
                          ]
                        : []),
                    ...(surface === 'interactions'
                        ? [
                              {
                                  label: 'Chạm để hiện thông tin',
                                  input: 'Khi chạm vào đối tượng, hiện thẻ thông tin.',
                              },
                              ...(hasUnlockableModel
                                  ? [
                                        {
                                            label: 'Chuyển động lặp vô hạn',
                                            input: 'Khi vào trang, cho @ di chuyển qua lại nhẹ và bật Lặp vô hạn.',
                                        },
                                    ]
                                  : []),
                              {
                                  label: 'Tạo câu hỏi có điểm',
                                  input: 'Khi vào trang, hỏi “Mặt Trời mọc ở hướng nào?” với hai đáp án “Đông” và “Tây”. Đáp án đúng là “Đông”. Nếu trả lời đúng, cộng 1 điểm.',
                              },
                          ]
                        : []),
                ];
        if (surface === 'interactions' && !targetRule && !targetObject && hasAudioChoice) {
            list.push({
                label: 'Phát lời đọc khi vào trang',
                input: 'Khi vào trang, phát lời đọc.',
            });
        }
        list.push(
            targetRule
                ? {
                      label: 'Giải thích luồng này',
                      input: 'Giải thích luồng đang chọn chạy như thế nào. Giữ nguyên trang.',
                  }
                : {
                      label: 'Hướng dẫn sử dụng',
                      input: 'Hướng dẫn tôi cách tạo, xem thử, áp dụng và hoàn tác một đề xuất trong Bookaria.',
                  },
        );
        return list;
    }, [
        targetRule,
        targetObject,
        hasUnlockableObject,
        hasUnlockableModel,
        hasAudioChoice,
        surface,
        visionEnabled,
    ]);
    const rememberedLibraryAssets = useMemo(
        () => session.libraryAssets ?? [],
        [session.libraryAssets],
    );
    const actionsRef = useRef({ send, accept });
    actionsRef.current = { send, accept };
    const handleSendFromComposer = useCallback(() => {
        void actionsRef.current.send();
    }, []);
    const handleSendChoice = useCallback((text: string, pickedAsset?: AiChoiceAsset) => {
        void actionsRef.current.send(text, pickedAsset);
    }, []);
    const handleAcceptProposal = useCallback((test: boolean) => {
        actionsRef.current.accept(test);
    }, []);
    const handleSelectSuggestion = useCallback((input: string, fromLibrary?: boolean) => {
        composerHandle.current?.applyDraft(
            { input, references: [] },
            { focus: true, openLibraryPicker: fromLibrary },
        );
    }, []);
    const handleToggleVision = useCallback(() => {
        const current = latestSession.current;
        const currentVision = isVisionEnabled(
            current.targetRuleId,
            current.visionBySurface,
            surface,
        );
        update({
            ...current,
            visionBySurface: {
                ...current.visionBySurface,
                [surface]: !currentVision,
            },
        });
    }, [surface, update]);
    const handleChangeScope = useCallback(
        (value: string) => {
            const current = latestSession.current;
            update({
                ...current,
                targetRuleId: value.startsWith('rule:') ? value.slice(5) : undefined,
                targetObjectId: value.startsWith('object:') ? value.slice(7) : undefined,
            });
            setPreview(null);
            setError('');
        },
        [update],
    );
    const handleOpenNarration = useCallback(() => setNarrationOpen(true), []);
    const debugSummary = useMemo<DebugSummary | null>(() => {
        if (!showDebug) return null;
        let turns = 0;
        let repairs = 0;
        let invalidOrErrors = 0;
        let totalInputTokens = 0;
        let totalOutputTokens = 0;
        for (const message of session.messages) {
            if (message.role === 'assistant' && message.result) {
                turns++;
                if (message.result.usage.attempts > 1) repairs++;
                if (
                    message.result.status === 'invalid' ||
                    message.result.status === 'unsupported'
                ) {
                    invalidOrErrors++;
                }
                totalInputTokens += message.result.usage.inputTokens ?? 0;
                totalOutputTokens += message.result.usage.outputTokens ?? 0;
            }
            if (message.role === 'user' && message.failed) invalidOrErrors++;
        }
        return { turns, repairs, invalidOrErrors, totalInputTokens, totalOutputTokens };
    }, [showDebug, session.messages]);
    const debugTurns = useMemo(
        () =>
            showDebug
                ? chatMessages.filter(
                      (message) =>
                          message.role === 'assistant' &&
                          Boolean(message.result || message.trace || message.id === 'notice'),
                  )
                : [],
        [showDebug, chatMessages],
    );
    const activeDebugTurnId = useMemo(() => {
        if (!showDebug || !debugTurns.length) return undefined;
        if (selectedDebugTurnId && debugTurns.some((turn) => turn.id === selectedDebugTurnId)) {
            return selectedDebugTurnId;
        }
        return debugTurns.at(-1)?.id;
    }, [showDebug, debugTurns, selectedDebugTurnId]);
    const handleToggleDebug = useCallback(() => {
        setDebugOpen((prev) => {
            const next = !prev;
            writeInspectorEnabled(next);
            if (!next) setMobileTab('chat');
            return next;
        });
    }, []);
    const handleCloseDebug = useCallback(() => {
        setDebugOpen(false);
        writeInspectorEnabled(false);
        setMobileTab('chat');
    }, []);
    const handleInspectTurn = useCallback(
        (id: string) => {
            setSelectedDebugTurnId(id);
            if (mobile) setMobileTab('debug');
        },
        [mobile],
    );
    const handleCopyDebugSession = useCallback(async () => {
        const snapshot = {
            pageId: page.id,
            revision: page.revision,
            surface,
            visionEnabled,
            sceneObjects: scene.objects.map((object) => ({
                id: object.id,
                name: object.name,
                type: object.type,
                visible: object.visible,
            })),
            interactionCount: scene.interactions.length,
            turns: session.messages.map((message) => ({
                id: message.id,
                role: message.role,
                content: message.content,
                failed: message.failed,
                trace: message.trace,
                result: message.result,
            })),
            ...(lastErrorTrace ? { lastErrorTrace } : {}),
        };
        try {
            await navigator.clipboard.writeText(JSON.stringify(snapshot, null, 2));
            setCopiedDebugSession(true);
            window.setTimeout(() => setCopiedDebugSession(false), 1800);
        } catch {
            setCopiedDebugSession(false);
        }
    }, [
        page.id,
        page.revision,
        surface,
        visionEnabled,
        scene.objects,
        scene.interactions.length,
        session.messages,
        lastErrorTrace,
    ]);
    if (!open) return null;
    const emptyTitle = targetRule
        ? 'Cần hỗ trợ gì với luồng này?'
        : targetObject
          ? `Cần hỗ trợ gì với ${objectName(targetObject)}?`
          : surface === 'design'
            ? 'Bạn muốn chỉnh gì trên trang?'
            : 'Bạn muốn tạo tương tác gì?';
    const emptyDescription = targetRule
        ? 'Yêu cầu chỉnh sửa hoặc hỏi cách luồng hoạt động.'
        : targetObject
          ? 'Yêu cầu chỉnh sửa hoặc hỏi về thuộc tính của đối tượng.'
          : surface === 'design'
            ? 'Thêm nội dung, chỉnh trang hoặc hỏi cách sử dụng Studio.'
            : 'Tạo, sửa hoặc hỏi cách một tương tác hoạt động.';
    const body = (
        <>
            <header className="flex min-h-14 shrink-0 items-center gap-2.5 px-4 py-2">
                <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center">
                    <Boki state="idle" size={36} />
                </span>
                <div className="min-w-0 flex-1">
                    <h2 className="m-0 font-semibold text-sm">Trợ lý Boki</h2>
                    <p className="m-0 text-muted-foreground text-xs">
                        {surface === 'design' ? 'Thiết kế trang' : 'Tương tác'}
                    </p>
                </div>
                {canInspectAi && (
                    <Button
                        variant={showDebug ? 'secondary' : 'ghost'}
                        size="icon-xs"
                        title="Kiểm tra hoạt động AI (Debug)"
                        aria-label="Kiểm tra hoạt động AI (Debug)"
                        aria-pressed={showDebug}
                        onClick={handleToggleDebug}
                    >
                        <Bug />
                    </Button>
                )}
                <Button
                    variant="ghost"
                    size="icon-xs"
                    title="Cuộc trao đổi mới"
                    aria-label="Cuộc trao đổi mới"
                    onClick={fresh}
                    disabled={!session.messages.length && !hasDraft}
                >
                    <Plus />
                </Button>
                {!mobile && (
                    <Button
                        variant="ghost"
                        size="icon-xs"
                        title={expanded ? 'Thu nhỏ chat' : 'Mở rộng chat'}
                        aria-label={expanded ? 'Thu nhỏ chat' : 'Mở rộng chat'}
                        aria-expanded={expanded}
                        onClick={() => setExpanded(!expanded)}
                    >
                        {expanded ? <Minimize2 /> : <Maximize2 />}
                    </Button>
                )}
                <Button
                    variant="ghost"
                    size="icon-xs"
                    title="Thu gọn chat"
                    aria-label="Thu gọn chat"
                    onClick={close}
                >
                    <Minus />
                </Button>
            </header>
            <Separator />
            {mobile && showDebug && (
                <div
                    role="tablist"
                    aria-label="Chế độ xem Trợ lý"
                    className="grid shrink-0 grid-cols-2 border-border border-b bg-muted/30 p-1"
                >
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mobileTab === 'chat'}
                        onClick={() => setMobileTab('chat')}
                        className={cn(
                            'rounded-md py-1.5 font-medium text-xs transition-colors',
                            mobileTab === 'chat'
                                ? 'bg-surface text-foreground shadow-xs'
                                : 'text-muted-foreground',
                        )}
                    >
                        Trò chuyện
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mobileTab === 'debug'}
                        onClick={() => setMobileTab('debug')}
                        className={cn(
                            'flex items-center justify-center gap-1.5 rounded-md py-1.5 font-medium text-xs transition-colors',
                            mobileTab === 'debug'
                                ? 'bg-surface text-foreground shadow-xs'
                                : 'text-muted-foreground',
                        )}
                    >
                        <Bug className="size-3.5" aria-hidden="true" />
                        AI Debug
                        {debugTurns.length > 0 && (
                            <span className="rounded-full bg-muted px-1.5 text-[10px] text-muted-foreground tabular-nums">
                                {debugTurns.length}
                            </span>
                        )}
                    </button>
                </div>
            )}
            {mobile && showDebug && mobileTab === 'debug' && debugSummary ? (
                <AssistantDebugPanel
                    turns={debugTurns}
                    selectedTurnId={activeDebugTurnId}
                    summary={debugSummary}
                    sceneObjectCount={scene.objects.length}
                    interactionCount={scene.interactions.length}
                    visionEnabled={visionEnabled}
                    surface={surface}
                    copiedSession={copiedDebugSession}
                    hideHeader
                    onSelectTurn={setSelectedDebugTurnId}
                    onCopySession={() => void handleCopyDebugSession()}
                    onClose={handleCloseDebug}
                />
            ) : (
                <>
                    <AssistantTranscript
                        chatMessages={chatMessages}
                        showWelcome={!session.messages.length && !notice}
                        emptyTitle={emptyTitle}
                        emptyDescription={emptyDescription}
                        suggestions={suggestions}
                        pending={pending}
                        disabled={disabled}
                        pausedActivity={Boolean(preview)}
                        activityRef={activity}
                        freshReply={freshReply}
                        scene={scene}
                        variables={variables}
                        libraryAssets={libraryAssets}
                        assets={assets}
                        page={page}
                        widthMm={widthMm}
                        pageState={pageState}
                        proposalMessageId={proposalMessage?.id}
                        plan={plan}
                        editingProposal={editingProposal}
                        hasObjectEdits={hasObjectEdits}
                        hasPageEdits={hasPageEdits}
                        objectCount={objectCount}
                        ruleCount={ruleCount}
                        appliedMessage={appliedMessage}
                        appliedEdit={appliedEdit}
                        beforeRules={beforeRules}
                        stale={stale}
                        sameScope={sameScope}
                        applicationState={applicationState}
                        canUseProposal={canUseProposal}
                        legacyTarget={legacyTarget}
                        lastMessageId={last?.id}
                        debugOpen={showDebug}
                        selectedDebugTurnId={activeDebugTurnId}
                        onInspectTurn={handleInspectTurn}
                        onSelectSuggestion={handleSelectSuggestion}
                        onAcceptProposal={handleAcceptProposal}
                        onPreviewAsset={setPreviewAsset}
                        onSendChoice={handleSendChoice}
                        onOpenSketchfab={openSketchfab}
                    />
                    <AssistantComposer
                        ref={composerHandle}
                        open={open}
                        sessionKey={sessionKey}
                        surface={surface}
                        initialInput={initialDraft.input}
                        initialReferences={initialDraft.references}
                        hasMessages={session.messages.length > 0}
                        disabled={disabled}
                        pending={pending}
                        missingTarget={missingTarget}
                        visionEnabled={visionEnabled}
                        expanded={expanded}
                        targetRule={targetRule}
                        targetObject={targetObject}
                        targetRuleId={session.targetRuleId}
                        targetObjectId={session.targetObjectId}
                        objects={scene.objects}
                        rules={scene.interactions}
                        pageChoices={pageChoices}
                        rememberedLibraryAssets={rememberedLibraryAssets}
                        onDraftChange={handleDraftChange}
                        onLibraryData={handleLibraryData}
                        onSend={handleSendFromComposer}
                        onCancel={cancel}
                        onToggleVision={handleToggleVision}
                        onChangeScope={handleChangeScope}
                        onOpenSketchfab={openSketchfab}
                        onOpenNarration={handleOpenNarration}
                        onError={setError}
                    />
                </>
            )}
        </>
    );
    return (
        <>
            {mobile ? (
                <Dialog
                    open
                    onOpenChange={(value) => {
                        if (!value) close();
                    }}
                >
                    <DialogContent
                        showCloseButton={false}
                        onOpenAutoFocus={(event) => {
                            event.preventDefault();
                            composerHandle.current?.focus();
                        }}
                        className="flex h-dvh max-h-dvh w-screen max-w-none flex-col overflow-hidden rounded-none p-0"
                    >
                        <DialogTitle className="sr-only">Trợ lý Boki</DialogTitle>
                        <DialogDescription className="sr-only">
                            Chỉnh bố cục và tương tác cho trang sách.
                        </DialogDescription>
                        {body}
                    </DialogContent>
                </Dialog>
            ) : (
                <aside
                    aria-label="Trợ lý Boki"
                    className={cn(
                        'pointer-events-auto absolute right-(--assistant-edge) bottom-(--assistant-panel-bottom) flex min-h-0 overflow-hidden rounded-xl border border-border bg-surface shadow-xl [--assistant-height:calc(100%_-_var(--assistant-panel-bottom)_-_1rem)]',
                        showDebug ? 'flex-row' : 'flex-col',
                        expanded
                            ? showDebug
                                ? 'h-(--assistant-height) w-[min(1140px,calc(100%-2rem))]'
                                : 'h-(--assistant-height) w-[min(680px,calc(100%-2rem))]'
                            : showDebug
                              ? 'h-(--assistant-height) w-[min(920px,calc(100%-2rem))]'
                              : 'h-[min(620px,var(--assistant-height))] w-[min(400px,calc(100%-2rem))]',
                        expanded &&
                            surface === 'design' &&
                            '[--assistant-panel-bottom:var(--scene-assistant-wide-panel-bottom,12rem)]',
                    )}
                    onKeyDown={(event) => {
                        if (
                            event.key === 'Escape' &&
                            !document.querySelector('[role=dialog],[role=listbox]')
                        ) {
                            event.stopPropagation();
                            close();
                        }
                    }}
                >
                    {showDebug && debugSummary && (
                        <div className="flex min-h-0 w-[min(540px,56%)] shrink-0 flex-col border-border border-r">
                            <AssistantDebugPanel
                                turns={debugTurns}
                                selectedTurnId={activeDebugTurnId}
                                summary={debugSummary}
                                sceneObjectCount={scene.objects.length}
                                interactionCount={scene.interactions.length}
                                visionEnabled={visionEnabled}
                                surface={surface}
                                copiedSession={copiedDebugSession}
                                onSelectTurn={setSelectedDebugTurnId}
                                onCopySession={() => void handleCopyDebugSession()}
                                onClose={handleCloseDebug}
                            />
                        </div>
                    )}
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col">{body}</div>
                </aside>
            )}
            <AlertDialog
                open={!!confirmRemoval && confirmRemoval === proposalMessage?.id && !stale}
                onOpenChange={(value) => {
                    if (!value) setConfirmRemoval(undefined);
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Xác nhận xóa khỏi trang</AlertDialogTitle>
                        <AlertDialogDescription>
                            Các mục dưới đây sẽ bị xóa khi áp dụng đề xuất vào bản nháp. Dùng Undo
                            trên thanh công cụ để hoàn tác thay đổi gần nhất.
                        </AlertDialogDescription>
                        {plan && (
                            <RemovedItems
                                plan={plan}
                                objects={scene.objects}
                                rules={scene.interactions}
                            />
                        )}
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Quay lại</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={disabled || pending}
                            onClick={() => accept(false, true)}
                        >
                            Xóa và áp dụng
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
            {preview && (
                <Dialog
                    open
                    onOpenChange={(value) => {
                        if (!value) setPreview(null);
                    }}
                >
                    <DialogContent
                        className="flex h-[85dvh] w-[1000px] max-w-[calc(100vw-24px)] flex-col overflow-hidden p-0"
                        onEscapeKeyDown={(event) => {
                            const question = document.querySelector(
                                'dialog[data-workflow-question][open]',
                            );
                            if (!question) return;
                            event.preventDefault();
                            question.dispatchEvent(new Event('cancel', { cancelable: true }));
                        }}
                    >
                        <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-border border-b bg-surface py-3 pr-14 pl-4 sm:pl-5">
                            <div className="min-w-0">
                                <DialogTitle className="text-base">
                                    {hasObjectEdits || hasPageEdits
                                        ? 'Xem thử đề xuất'
                                        : 'Chạy thử đề xuất'}
                                </DialogTitle>
                                {preview.mode === 'rule' && preview.rule?.name && (
                                    <p
                                        className="m-0 mt-0.5 truncate text-muted-foreground text-xs"
                                        title={preview.rule.name}
                                    >
                                        {preview.rule.name}
                                    </p>
                                )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                {previewModes.length > 0 && (
                                    <fieldset className="m-0 flex min-w-0 flex-wrap gap-0.5 rounded-lg border-0 bg-muted p-0.5">
                                        <legend className="sr-only">Chế độ xem thử</legend>
                                        {previewModes.map(([mode, label]) => (
                                            <Button
                                                key={mode}
                                                size="sm"
                                                variant={
                                                    preview.mode === mode ? 'outline' : 'ghost'
                                                }
                                                aria-pressed={preview.mode === mode}
                                                onClick={() =>
                                                    setPreview({
                                                        ...preview,
                                                        mode,
                                                        feedbackError: undefined,
                                                    })
                                                }
                                                className="h-8 min-h-8 px-2.5"
                                            >
                                                {label}
                                            </Button>
                                        ))}
                                    </fieldset>
                                )}
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        const currentError = preview.feedbackError;
                                        setPreview(null);
                                        const current = latestSession.current;
                                        const promptPrefix = currentError
                                            ? `Khi chạy thử gặp lỗi: “${currentError}”. Hãy kiểm tra và sửa lại đề xuất cho phù hợp.`
                                            : current.input.trim()
                                              ? current.input
                                              : 'Chỉnh lại đề xuất vừa xem thử: ';
                                        if (promptPrefix !== current.input) {
                                            composerHandle.current?.applyDraft({
                                                input: promptPrefix.slice(0, 1200),
                                                references: [],
                                            });
                                        }
                                        requestAnimationFrame(() =>
                                            composerHandle.current?.focus(),
                                        );
                                    }}
                                >
                                    <RotateCcw data-icon="inline-start" className="size-3.5" />
                                    Chỉnh lại với AI
                                </Button>
                            </div>
                        </header>
                        <DialogDescription className="sr-only">
                            Xem các thay đổi được đề xuất trước khi áp dụng vào bản nháp.
                        </DialogDescription>
                        <InteractionTestPanel
                            embedded
                            scene={preview.scene}
                            page={preview.page}
                            book={previewBook}
                            {...(preview.mode === 'rule' && preview.rule
                                ? { mode: 'rule', rule: preview.rule }
                                : { mode: preview.mode === 'layout' ? 'layout' : 'page' })}
                            onReset={() => {
                                setPreview((current) =>
                                    current ? { ...current, feedbackError: undefined } : current,
                                );
                            }}
                            onStep={(event) => {
                                if (event.state !== 'error') return;
                                const ruleTitle =
                                    preview.scene.interactions.find(
                                        (item) => item.id === event.ruleId,
                                    )?.name || 'Tương tác';
                                setPreview((current) =>
                                    current
                                        ? {
                                              ...current,
                                              feedbackError: `${ruleTitle}, bước ${event.index + 1} gặp lỗi khi chạy thử.`,
                                          }
                                        : current,
                                );
                            }}
                            onRepair={(_repair, failure) => {
                                const message =
                                    failure?.message ||
                                    preview.feedbackError ||
                                    'Thiếu dữ liệu hoặc đối tượng khi chạy thử.';
                                setPreview(null);
                                composerHandle.current?.applyDraft({
                                    input: `Khi chạy thử phát hiện lỗi: “${message}”. Hãy sửa lại đề xuất này cho hợp lệ.`.slice(
                                        0,
                                        1200,
                                    ),
                                    references: [],
                                });
                                requestAnimationFrame(() => composerHandle.current?.focus());
                            }}
                        />
                    </DialogContent>
                </Dialog>
            )}
            {previewAsset && (
                <Dialog
                    open
                    onOpenChange={(next) => {
                        if (!next) setPreviewAsset(null);
                    }}
                >
                    <DialogContent className="flex max-h-[min(88dvh,640px)] max-w-xl flex-col gap-0 overflow-hidden p-0">
                        <header className="shrink-0 border-border border-b bg-surface py-3 pr-14 pl-4 sm:pl-5">
                            <DialogTitle className="truncate text-base" title={previewAsset.name}>
                                {previewAsset.name}
                            </DialogTitle>
                            <DialogDescription className="mt-0.5 text-xs">
                                {assetTypeLabels[previewAsset.type]}
                            </DialogDescription>
                        </header>
                        <div className="relative flex h-72 w-full items-center justify-center overflow-hidden bg-muted/40 sm:h-80">
                            {previewAsset.url || previewAsset.type === 'IMAGE' ? (
                                <AssetMediaPreview
                                    type={previewAsset.type}
                                    url={previewAsset.url ?? previewAsset.thumbnailUrl ?? ''}
                                    audioLabel={previewAsset.name}
                                />
                            ) : (
                                previewAsset.thumbnailUrl && (
                                    <img
                                        src={previewAsset.thumbnailUrl}
                                        alt={previewAsset.name}
                                        className="size-full object-contain"
                                    />
                                )
                            )}
                        </div>
                        <div className="flex shrink-0 items-center justify-end gap-2 border-border border-t bg-surface px-4 py-3">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setPreviewAsset(null)}
                            >
                                Đóng
                            </Button>
                            {last?.result &&
                                'choiceAssets' in last.result &&
                                last.result.choiceAssets?.some(
                                    (item) => item.id === previewAsset.id,
                                ) &&
                                !pending &&
                                !disabled && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        onClick={() => {
                                            const chosen = previewAsset;
                                            setPreviewAsset(null);
                                            void send(chosen.choice ?? chosen.name, chosen);
                                        }}
                                    >
                                        Chọn tài nguyên này
                                    </Button>
                                )}
                        </div>
                    </DialogContent>
                </Dialog>
            )}
            <NarrationGenerator
                open={narrationOpen}
                onOpenChange={setNarrationOpen}
                trigger={null}
                guardNavigation={false}
                onSaved={() => {
                    void queryClient.invalidateQueries({ queryKey: ['assistant-library'] });
                }}
                onCreated={(asset) => {
                    const active = latestSession.current;
                    if (asset?.status === 'READY') {
                        composerHandle.current?.insertAssetReference(asset);
                        return;
                    }
                    if (asset) {
                        update({
                            ...active,
                            libraryAssets: [
                                ...(active.libraryAssets ?? []).filter(({ id }) => id !== asset.id),
                                asset,
                            ].slice(-16),
                        });
                    }
                    setError('Lời đọc đang được xử lý. Mở @ → Thư viện sau ít giây để chọn lại.');
                    requestAnimationFrame(() => composerHandle.current?.focus());
                }}
            />
            <SketchfabImportModal
                isOpen={sketchfabDialog.open}
                mode="personal"
                initialQuery={sketchfabDialog.query}
                onClose={() => {
                    setSketchfabDialog((current) => ({ ...current, open: false }));
                    requestAnimationFrame(() => composerHandle.current?.focus());
                }}
                onImportQueued={() => {
                    void queryClient.invalidateQueries({ queryKey: ['assistant-library'] });
                }}
            />
        </>
    );
}
