import { isAxiosError } from 'axios';
import {
    AlertTriangle,
    Box,
    CheckCircle2,
    Download,
    FileImage,
    FileJson,
    Film,
    Layers,
    Music2,
    RefreshCw,
    Sparkles,
} from 'lucide-react';
import { type DragEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { errorMessage } from '@/shared/api/errors';
import type { Asset } from '@/shared/contracts/dto.schema';
import type { AssetType } from '@/shared/contracts/enums.schema';
import { cn } from '@/shared/lib/cn';
import { formatBytes } from '@/shared/lib/format';
import { flushPendingTextEdits } from '@/shared/lib/pending-text-edits';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { FormSelect } from '@/shared/ui/FormSelect';
import { Badge } from '@/shared/ui/primitives/badge';
import { Checkbox } from '@/shared/ui/primitives/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/shared/ui/primitives/dialog';
import { Input } from '@/shared/ui/primitives/input';
import { Spinner } from '@/shared/ui/primitives/spinner';
import { AssetThumbnail, assetStatusLabels, assetsApi, assetTypeLabels } from '../../assets';
import { AssetPicker } from '../../scene/ui/AssetPicker';
import {
    type AssetDiagnostic,
    type Blueprint,
    type BlueprintAsset,
    diagnoseAssets,
    exportBlueprint,
    findMissingModelClips,
    findMissingNavigationTargets,
    mergeVariables,
    pageAssetKeys,
    pageSceneAssetKeys,
    parseBlueprint,
} from '../model/book-blueprint';
import { useBookDraft } from './book-draft-context';

const maxFileBytes = 32 * 1024 * 1024;
const assetIcons: Record<AssetType, typeof Box> = {
    MODEL: Box,
    IMAGE: FileImage,
    AUDIO: Music2,
    VIDEO: Film,
};
const CLEAR_CLIP = '__clear__';

function safeExportName(raw: string, fallback: string) {
    const clean = raw
        .trim()
        .replace(/\.bookaria\.json$/i, '')
        .replace(/\.json$/i, '')
        .replace(/[\\/:*?"<>|]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return `${clean || fallback}.bookaria.json`;
}

async function findMatches(
    file: Blueprint,
    signal: AbortSignal,
): Promise<{
    diagnostics: Record<string, AssetDiagnostic>;
    matched: Record<string, Asset>;
}> {
    if (!file.assets.length) return { diagnostics: {}, matched: {} };
    const mineCatalog: Asset[] = [];
    let page = 1;
    while (true) {
        const result = await assetsApi.list({ scope: 'mine', page, limit: 100 }, signal);
        mineCatalog.push(...result.data);
        if (!result.data.length || page >= result.meta.totalPages) break;
        page++;
    }
    const initial = diagnoseAssets(file.assets, mineCatalog);
    const backgrounds = new Set(file.pages.map((p) => p.imageAssetId));
    const directMatches: Record<string, Asset> = {};
    const libraryCatalog: Asset[] = [];
    const seenLibraryQueries = new Set<string>();

    for (const ref of file.assets) {
        const current = initial[ref.key];
        if (current?.status === 'matched-id' || current?.status === 'matched-name') continue;

        // Page images (hidden from scope=mine) and explicit library IDs may still resolve directly by ID.
        if (
            (backgrounds.has(ref.key) || ref.scope === 'library') &&
            current?.status !== 'duplicate'
        ) {
            try {
                const asset = await assetsApi.detail(ref.key, signal);
                if (
                    asset.name === ref.name &&
                    asset.type === ref.type &&
                    asset.status === 'READY'
                ) {
                    directMatches[ref.key] = asset;
                    continue;
                }
            } catch (cause) {
                if (!isAxiosError(cause) || ![403, 404].includes(cause.response?.status ?? 0))
                    throw cause;
            }
        }

        // Fall back to shared library name lookup when the file uses shared assets with different UUIDs.
        if (ref.scope !== 'mine' && current?.status === 'missing') {
            const queryKey = `${ref.type}:${ref.name}`;
            if (!seenLibraryQueries.has(queryKey)) {
                seenLibraryQueries.add(queryKey);
                const libResult = await assetsApi.list(
                    {
                        scope: 'library',
                        type: ref.type,
                        q: ref.name,
                        limit: 100,
                    },
                    signal,
                );
                libraryCatalog.push(...libResult.data);
            }
        }
    }

    const diagnostics = diagnoseAssets(file.assets, mineCatalog, libraryCatalog, directMatches);
    const matched: Record<string, Asset> = {};
    for (const ref of file.assets) {
        const found = diagnostics[ref.key]?.asset;
        if (found) matched[ref.key] = found;
    }
    return { diagnostics, matched };
}

export function BookBlueprintDialog({
    mode,
    currentPageId,
    onClose,
    onImported,
}: {
    mode: 'import' | 'export';
    currentPageId?: string;
    onClose: () => void;
    onImported: (id: string) => void;
}) {
    const { store, state } = useBookDraft();
    const inputId = useId();
    const exportNameId = useId();
    const overwriteId = useId();
    const keepBgId = useId();
    const onlyPendingId = useId();
    const stripClipsId = useId();
    const fileInput = useRef<HTMLInputElement>(null);

    const [exportName, setExportName] = useState(() => `ban-thiet-ke-${store.bookId}`);
    const [file, setFile] = useState<Blueprint | null>(null);
    const [fileName, setFileName] = useState('');
    const [dragging, setDragging] = useState(false);
    const [pageSearch, setPageSearch] = useState('');
    const [onlyUnresolved, setOnlyUnresolved] = useState(false);
    const [selected, setSelected] = useState<string[]>(() =>
        mode === 'export' ? (state.working?.pages.map((p) => p.id) ?? []) : [],
    );
    const [diagnostics, setDiagnostics] = useState<Record<string, AssetDiagnostic>>({});
    const [matches, setMatches] = useState<Record<string, Asset>>({});
    const [manualKeys, setManualKeys] = useState<string[]>([]);
    const [replacement, setReplacement] = useState<BlueprintAsset | null>(null);
    const [overwrite, setOverwrite] = useState(false);
    const [keepBackground, setKeepBackground] = useState(false);
    const [clipReplacements, setClipReplacements] = useState<
        Record<string, Record<string, string | null>>
    >({});
    const [stripMissingOptionalClips, setStripMissingOptionalClips] = useState(false);
    const [task, setTask] = useState<'read' | 'export' | 'apply' | null>(null);
    const [error, setError] = useState('');
    const [expected, setExpected] = useState({
        revision: state.base?.revision ?? '',
        editVersion: state.editVersion,
    });
    const request = useRef<AbortController | null>(null);
    useEffect(() => () => request.current?.abort(), []);

    const busy = task !== null;
    const applying = task === 'apply';
    const importing = mode === 'import';
    const currentSummary = state.working?.pages.find((p) => p.id === currentPageId);
    const currentIsCustomMarker = currentSummary?.markerMode === 'CUSTOM_MARKER';
    const manualSet = useMemo(() => new Set(manualKeys), [manualKeys]);

    const pages = importing
        ? (file?.pages.map((p) => ({
              id: p.key,
              title: p.title,
              thumbnailUrl: null as string | null,
              objectCount: p.scene.objects.length,
              ruleCount: p.scene.interactions.length,
              hasBackground: Boolean(p.imageAssetId),
          })) ?? [])
        : (state.working?.pages.map((p) => ({
              id: p.id,
              title: p.title,
              thumbnailUrl: p.thumbnailUrl,
              objectCount: p.objectCount,
              ruleCount: null as number | null,
              hasBackground: true,
          })) ?? []);

    const filteredPages = useMemo(() => {
        const q = pageSearch.trim().toLocaleLowerCase('vi');
        return pages
            .map((p, index) => ({ ...p, index }))
            .filter(
                (p) =>
                    !q || (p.title || `Trang ${p.index + 1}`).toLocaleLowerCase('vi').includes(q),
            );
    }, [pages, pageSearch]);

    const selectedSet = useMemo(() => new Set(selected), [selected]);
    const exportSelectedObjects = useMemo(
        () => pages.filter((p) => selectedSet.has(p.id)).reduce((sum, p) => sum + p.objectCount, 0),
        [pages, selectedSet],
    );

    const chosen = useMemo(
        () => file?.pages.filter((p) => selectedSet.has(p.key)) ?? [],
        [file, selectedSet],
    );
    const importSelectedObjects = useMemo(
        () => chosen.reduce((sum, p) => sum + p.scene.objects.length, 0),
        [chosen],
    );
    const importSelectedRules = useMemo(
        () => chosen.reduce((sum, p) => sum + p.scene.interactions.length, 0),
        [chosen],
    );

    const keepBgEffective = overwrite && keepBackground;
    const singleOverwritePage = overwrite && chosen.length === 1 ? chosen[0] : null;
    const activeSceneKeys = useMemo(
        () =>
            new Set(
                chosen.flatMap((p) =>
                    singleOverwritePage?.key === p.key && keepBgEffective
                        ? pageSceneAssetKeys(p)
                        : pageAssetKeys(p),
                ),
            ),
        [chosen, singleOverwritePage, keepBgEffective],
    );
    const displayedKeys = useMemo(() => new Set(chosen.flatMap(pageAssetKeys)), [chosen]);
    const refs = useMemo(
        () => file?.assets.filter((a) => displayedKeys.has(a.key)) ?? [],
        [file, displayedKeys],
    );

    const refStats = useMemo(() => {
        let ready = 0;
        let duplicate = 0;
        let missing = 0;
        for (const ref of refs) {
            if (!activeSceneKeys.has(ref.key)) continue;
            const resolved = matches[ref.key];
            if (resolved) ready++;
            else if (diagnostics[ref.key]?.status === 'duplicate') duplicate++;
            else missing++;
        }
        return { ready, duplicate, missing, unresolved: duplicate + missing };
    }, [refs, activeSceneKeys, matches, diagnostics]);

    const resolvedSceneMap = useMemo(() => {
        const result: Record<string, Asset | undefined> = {};
        for (const ref of refs) {
            if (activeSceneKeys.has(ref.key)) result[ref.key] = matches[ref.key];
        }
        return result;
    }, [refs, activeSceneKeys, matches]);

    const rawClipIssues = useMemo(
        () => findMissingModelClips(chosen, resolvedSceneMap),
        [chosen, resolvedSceneMap],
    );
    const unresolvedClipIssues = useMemo(
        () =>
            findMissingModelClips(chosen, resolvedSceneMap, {
                clipReplacements,
                stripMissingOptionalClips,
            }),
        [chosen, resolvedSceneMap, clipReplacements, stripMissingOptionalClips],
    );
    const clipIssuesByAsset = useMemo(() => {
        const grouped = new Map<string, typeof rawClipIssues>();
        for (const issue of rawClipIssues) {
            grouped.set(issue.assetKey, [...(grouped.get(issue.assetKey) ?? []), issue]);
        }
        return grouped;
    }, [rawClipIssues]);

    const missingNavs = useMemo(() => {
        if (!file) return [];
        const existingIds = new Set(state.working?.pages.map((p) => p.id) ?? []);
        return findMissingNavigationTargets(file.pages, selectedSet, existingIds);
    }, [file, selectedSet, state.working?.pages]);

    const variableConflict = useMemo(() => {
        if (!file) return '';
        try {
            mergeVariables(state.working?.workflowVariables ?? [], file.workflowVariables);
            return '';
        } catch (cause) {
            return errorMessage(cause);
        }
    }, [file, state.working?.workflowVariables]);

    const pageSizeIssue = useMemo(() => {
        if (!file || !chosen.length) return '';
        if (!overwrite && (state.working?.pages.length ?? 0) + chosen.length > 1000)
            return 'Sách vượt quá giới hạn tối đa 1000 trang.';
        const heavy = chosen.find((p) => new Blob([JSON.stringify(p.scene)]).size > 512 * 1024);
        if (heavy) return `Trang “${heavy.title || heavy.key}” vượt quá giới hạn 512 KB/trang.`;
        return '';
    }, [file, chosen, overwrite, state.working?.pages.length]);

    const customMarkerWarning = useMemo(() => {
        if (!singleOverwritePage || !currentIsCustomMarker || keepBackground) return '';
        const currentPage = currentPageId ? store.getPage(currentPageId) : undefined;
        const nextAssetId = singleOverwritePage.imageAssetId
            ? matches[singleOverwritePage.imageAssetId]?.id
            : undefined;
        if (currentPage && nextAssetId && nextAssetId === currentPage.image.assetId) return '';
        return 'Trang đang mở dùng marker AR riêng. Hãy giữ nguyên ảnh nền hiện tại hoặc bỏ chọn ghi đè để thêm thành trang mới.';
    }, [singleOverwritePage, currentIsCustomMarker, keepBackground, currentPageId, store, matches]);

    const draftStale = Boolean(
        file &&
            state.base &&
            (expected.revision !== state.base.revision ||
                expected.editVersion !== state.editVersion),
    );

    const visibleRefs = useMemo(() => {
        if (!onlyUnresolved) return refs;
        return refs.filter((ref) => {
            if (!activeSceneKeys.has(ref.key)) return false;
            return !matches[ref.key] || clipIssuesByAsset.has(ref.key);
        });
    }, [refs, onlyUnresolved, activeSceneKeys, matches, clipIssuesByAsset]);

    const hasOptionalClipsOnlyOnStaticModel = useMemo(
        () =>
            rawClipIssues.some(
                (issue) =>
                    !issue.required && !(matches[issue.assetKey]?.meta.animations?.length ?? 0),
            ),
        [rawClipIssues, matches],
    );

    function applyOverwriteChoice(nextOverwrite: boolean, nextSelected = selected) {
        setOverwrite(nextOverwrite);
        if (nextOverwrite && file) {
            const target = file.pages.find((p) => p.key === nextSelected[0]);
            setKeepBackground(Boolean(target && (!target.imageAssetId || currentIsCustomMarker)));
        } else {
            setKeepBackground(false);
        }
    }

    async function read(input: File) {
        request.current?.abort();
        setTask('read');
        setError('');
        setFile(null);
        setFileName(input.name);
        setSelected([]);
        setDiagnostics({});
        setMatches({});
        setManualKeys([]);
        setClipReplacements({});
        setStripMissingOptionalClips(false);
        setOnlyUnresolved(false);
        setPageSearch('');
        setOverwrite(false);
        setKeepBackground(false);
        const controller = new AbortController();
        request.current = controller;
        try {
            if (input.size > maxFileBytes) throw new Error('Chọn tệp JSON nhỏ hơn 32 MiB.');
            let raw: unknown;
            try {
                raw = JSON.parse(await input.text());
            } catch {
                throw new Error('Tệp không chứa JSON hợp lệ.');
            }
            const parsed = parseBlueprint(raw);
            const { diagnostics: diag, matched } = await findMatches(parsed, controller.signal);
            controller.signal.throwIfAborted();
            const snapshot = store.getSnapshot();
            setExpected({
                revision: snapshot.base?.revision ?? '',
                editVersion: snapshot.editVersion,
            });
            setDiagnostics(diag);
            setMatches(matched);
            setFile(parsed);
            setSelected(parsed.pages.map((p) => p.key));
        } catch (cause) {
            if (!controller.signal.aborted) setError(errorMessage(cause));
        } finally {
            if (!controller.signal.aborted) setTask(null);
        }
    }

    async function submit() {
        if (busy || !selected.length || !state.base) return;
        setTask(importing ? 'apply' : 'export');
        setError('');
        try {
            flushPendingTextEdits();
            if (importing && file) {
                const id = await store.importBlueprint(
                    file,
                    selected,
                    matches,
                    overwrite ? (currentPageId ?? null) : null,
                    expected,
                    {
                        keepCurrentBackground: keepBgEffective,
                        clipReplacements,
                        stripMissingOptionalClips,
                    },
                );
                toast.success(
                    overwrite
                        ? 'Đã cập nhật nội dung trang từ bản thiết kế.'
                        : `Đã nhập ${selected.length} trang vào bản nháp.`,
                );
                onClose();
                onImported(id);
            } else if (!importing) {
                const snapshot = store.getSnapshot();
                const controller = new AbortController();
                request.current = controller;
                const data = await exportBlueprint({
                    geometry: state.base.geometry,
                    workflowVariables: snapshot.working?.workflowVariables ?? [],
                    pageIds: pages.filter((p) => selectedSet.has(p.id)).map((p) => p.id),
                    loadPage: (id) => store.loadPage(id),
                    loadAsset: (id) => assetsApi.detail(id, controller.signal),
                });
                controller.signal.throwIfAborted();
                if (
                    snapshot.editVersion !== store.getSnapshot().editVersion ||
                    store.getSnapshot().conflict
                )
                    throw new Error('Trang đã thay đổi. Hãy xuất lại.');
                const blob = new Blob([JSON.stringify(data, null, 2)], {
                    type: 'application/json',
                });
                if (blob.size > maxFileBytes)
                    throw new Error('Tệp vượt quá 32 MiB. Hãy xuất thành từng nhóm trang.');
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = safeExportName(exportName, `ban-thiet-ke-${store.bookId}`);
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                toast.success(`Đã xuất ${selected.length} trang ra tệp .bookaria.json.`);
                onClose();
            }
        } catch (cause) {
            setError(errorMessage(cause));
        } finally {
            setTask(null);
        }
    }

    function handleDrop(event: DragEvent<HTMLElement>) {
        event.preventDefault();
        setDragging(false);
        if (busy) return;
        const dropped = event.dataTransfer.files?.[0];
        if (dropped) void read(dropped);
    }

    function pickAsset(key: string, asset: Asset) {
        setMatches((previous) => ({ ...previous, [key]: asset }));
        setManualKeys((previous) => (previous.includes(key) ? previous : [...previous, key]));
        setClipReplacements((previous) => {
            if (!previous[key]) return previous;
            const next = { ...previous };
            delete next[key];
            return next;
        });
        setError('');
    }

    const importBlocker = importing
        ? draftStale
            ? 'Bản nháp sách vừa thay đổi.'
            : !selected.length
              ? 'Chọn ít nhất một trang để nhập.'
              : refStats.unresolved > 0
                ? `Còn ${refStats.unresolved} tài nguyên cần chọn.`
                : unresolvedClipIssues.length > 0
                  ? 'Còn hoạt ảnh 3D chưa khớp với mô hình.'
                  : missingNavs.length > 0
                    ? 'Có nút chuyển trang trỏ tới trang chưa chọn.'
                    : variableConflict || pageSizeIssue || customMarkerWarning || ''
        : '';

    const geometry = file?.geometry;
    const replacementDiag = replacement ? diagnostics[replacement.key] : undefined;
    const dialogSizeClass = importing
        ? file
            ? 'w-[min(940px,calc(100vw-24px))]'
            : 'w-[min(600px,calc(100vw-24px))]'
        : 'w-[min(600px,calc(100vw-24px))]';

    return (
        <>
            <Dialog
                open
                onOpenChange={(open) => {
                    if (!open && !applying) onClose();
                }}
            >
                <DialogContent
                    className={cn(
                        'flex max-h-[min(860px,calc(100dvh-28px))] max-w-none flex-col gap-0 overflow-hidden p-0 transition-[width] duration-150',
                        dialogSizeClass,
                    )}
                    showCloseButton={!applying}
                >
                    <DialogHeader className="gap-1 border-border border-b bg-surface px-6 py-4 pr-14 text-left">
                        <DialogTitle>
                            {importing ? 'Nhập bản thiết kế' : 'Xuất bản thiết kế'}
                        </DialogTitle>
                        <DialogDescription>
                            {importing
                                ? 'Khôi phục nhanh trang, tài nguyên và node tương tác từ tệp .bookaria.json.'
                                : 'Đóng gói bố cục đối tượng, biến ghi nhớ và node tương tác thành tệp JSON di động.'}
                        </DialogDescription>
                    </DialogHeader>

                    {importing && (
                        <input
                            ref={fileInput}
                            id={inputId}
                            type="file"
                            accept=".json,application/json"
                            aria-label="Tệp bản thiết kế"
                            className="sr-only"
                            disabled={busy}
                            onChange={(e) => {
                                const input = e.target.files?.[0];
                                e.target.value = '';
                                if (input) void read(input);
                            }}
                        />
                    )}

                    {/* EXPORT MODAL BODY */}
                    {!importing && (
                        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto px-6 py-5">
                            <div className="grid grid-cols-3 gap-2.5">
                                <div className="rounded-xl border border-border bg-muted/35 px-3.5 py-2.5">
                                    <p className="m-0 text-muted-foreground text-xs">
                                        Trang đã chọn
                                    </p>
                                    <p className="mt-0.5 font-semibold text-base tabular-nums">
                                        {selected.length}/{pages.length}
                                    </p>
                                </div>
                                <div className="rounded-xl border border-border bg-muted/35 px-3.5 py-2.5">
                                    <p className="m-0 text-muted-foreground text-xs">
                                        Tổng đối tượng
                                    </p>
                                    <p className="mt-0.5 font-semibold text-base tabular-nums">
                                        {exportSelectedObjects}
                                    </p>
                                </div>
                                <div className="rounded-xl border border-border bg-muted/35 px-3.5 py-2.5">
                                    <p className="m-0 text-muted-foreground text-xs">
                                        Biến ghi nhớ
                                    </p>
                                    <p className="mt-0.5 font-semibold text-base tabular-nums">
                                        {state.working?.workflowVariables?.length ?? 0}
                                    </p>
                                </div>
                            </div>

                            <fieldset className="m-0 grid gap-0 overflow-hidden rounded-xl border border-border bg-surface p-0">
                                <div className="flex flex-wrap items-center justify-between gap-2 border-border border-b bg-muted/30 px-4 py-2.5">
                                    <legend className="font-medium text-sm">
                                        Danh sách trang cần xuất
                                    </legend>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <Button
                                            size="xs"
                                            variant="outline"
                                            disabled={busy || selected.length === pages.length}
                                            onClick={() => setSelected(pages.map((p) => p.id))}
                                        >
                                            Chọn tất cả
                                        </Button>
                                        {currentPageId && (
                                            <Button
                                                size="xs"
                                                variant="outline"
                                                disabled={busy}
                                                onClick={() => setSelected([currentPageId])}
                                            >
                                                Trang đang mở
                                            </Button>
                                        )}
                                        <Button
                                            size="xs"
                                            variant="ghost"
                                            disabled={busy || selected.length === 0}
                                            onClick={() => setSelected([])}
                                        >
                                            Bỏ chọn
                                        </Button>
                                    </div>
                                </div>

                                {pages.length > 6 && (
                                    <div className="border-border border-b px-3 py-2">
                                        <Input
                                            type="search"
                                            value={pageSearch}
                                            disabled={busy}
                                            placeholder="Lọc nhanh tên trang…"
                                            aria-label="Lọc danh sách trang"
                                            className="h-9 text-sm"
                                            onChange={(e) => setPageSearch(e.target.value)}
                                        />
                                    </div>
                                )}

                                <div className="grid max-h-60 divide-y divide-border/60 overflow-y-auto">
                                    {filteredPages.map((p) => {
                                        const checked = selectedSet.has(p.id);
                                        const checkboxId = `${inputId}-export-${p.id}`;
                                        return (
                                            <label
                                                key={p.id}
                                                htmlFor={checkboxId}
                                                className={cn(
                                                    'mb-0 flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-hover',
                                                    checked && 'bg-selected/35',
                                                )}
                                            >
                                                <span className="flex min-w-0 items-center gap-3">
                                                    <Checkbox
                                                        id={checkboxId}
                                                        disabled={busy}
                                                        checked={checked}
                                                        onCheckedChange={(stateChecked) =>
                                                            setSelected(
                                                                stateChecked === true
                                                                    ? [...selected, p.id]
                                                                    : selected.filter(
                                                                          (id) => id !== p.id,
                                                                      ),
                                                            )
                                                        }
                                                    />
                                                    {p.thumbnailUrl && (
                                                        <img
                                                            src={p.thumbnailUrl}
                                                            alt=""
                                                            aria-hidden="true"
                                                            className="h-9 w-6.5 shrink-0 rounded-[4px] border border-input/50 bg-surface object-cover shadow-xs"
                                                        />
                                                    )}
                                                    <span className="truncate font-medium">
                                                        {p.index + 1}.{' '}
                                                        {p.title || 'Trang chưa đặt tên'}
                                                    </span>
                                                </span>
                                                <span className="flex shrink-0 items-center gap-2 text-muted-foreground text-xs">
                                                    {p.id === currentPageId && (
                                                        <Badge variant="neutral">Đang mở</Badge>
                                                    )}
                                                    <span className="tabular-nums">
                                                        {p.objectCount} đối tượng
                                                    </span>
                                                </span>
                                            </label>
                                        );
                                    })}
                                    {!filteredPages.length && (
                                        <p className="py-5 text-center text-muted-foreground text-xs">
                                            Không tìm thấy trang phù hợp.
                                        </p>
                                    )}
                                </div>
                            </fieldset>

                            <div className="grid gap-1.5">
                                <label htmlFor={exportNameId} className="mb-0 font-medium text-sm">
                                    Tên tệp tải xuống
                                </label>
                                <div className="flex items-stretch overflow-hidden rounded-[var(--radius-control)] border border-input bg-surface focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40">
                                    <Input
                                        id={exportNameId}
                                        value={exportName}
                                        disabled={busy}
                                        maxLength={120}
                                        className="h-10 flex-1 rounded-none border-0 bg-transparent font-mono text-xs shadow-none focus-visible:ring-0"
                                        onChange={(e) => setExportName(e.target.value)}
                                    />
                                    <span className="flex shrink-0 items-center border-input border-l bg-muted/50 px-3 font-mono text-muted-foreground text-xs">
                                        .bookaria.json
                                    </span>
                                </div>
                            </div>

                            {error && <Alert tone="danger">{error}</Alert>}
                        </div>
                    )}

                    {/* IMPORT MODAL: STEP 1 (FILE PICKER) */}
                    {importing && !file && (
                        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto px-6 py-5">
                            <label
                                htmlFor={inputId}
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    if (!busy) setDragging(true);
                                }}
                                onDragLeave={() => setDragging(false)}
                                onDrop={handleDrop}
                                className={cn(
                                    'mb-0 flex cursor-pointer flex-col items-center justify-center gap-3.5 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors',
                                    dragging
                                        ? 'border-primary bg-selected/45'
                                        : 'border-input/65 bg-muted/25 hover:border-primary/70 hover:bg-muted/40',
                                    busy && 'pointer-events-none opacity-65',
                                )}
                            >
                                <div className="grid size-12 place-items-center rounded-xl border border-border bg-surface text-foreground shadow-xs">
                                    {task === 'read' ? (
                                        <Spinner className="size-5" />
                                    ) : (
                                        <FileJson className="size-5.5" aria-hidden="true" />
                                    )}
                                </div>
                                <div className="grid gap-1">
                                    <span className="font-semibold text-sm">
                                        {task === 'read'
                                            ? 'Đang đọc tệp và đối chiếu kho tài nguyên…'
                                            : 'Chọn hoặc kéo-thả tệp bản thiết kế vào đây'}
                                    </span>
                                    <span className="text-muted-foreground text-xs">
                                        Định dạng{' '}
                                        <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                                            .bookaria.json
                                        </code>{' '}
                                        hoặc{' '}
                                        <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                                            .json
                                        </code>{' '}
                                        · tối đa 32 MiB
                                    </span>
                                </div>
                                {task !== 'read' && (
                                    <span className="inline-flex h-8 items-center rounded-[var(--radius-control)] border border-border bg-surface px-3 font-medium text-xs shadow-xs">
                                        Chọn tệp từ máy
                                    </span>
                                )}
                            </label>

                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs">
                                <span className="flex items-center gap-2 text-muted-foreground">
                                    <Sparkles
                                        className="size-3.5 shrink-0 text-highlight"
                                        aria-hidden="true"
                                    />
                                    Muốn thử nhanh hoặc viết file JSON thủ công?
                                </span>
                                <a
                                    download
                                    href={`${import.meta.env.BASE_URL}mau-ban-thiet-ke.bookaria.json`}
                                    className="inline-flex shrink-0 items-center gap-1.5 font-medium text-foreground underline underline-offset-4 hover:text-highlight"
                                >
                                    <Download className="size-3.5" aria-hidden="true" />
                                    Tải tệp JSON mẫu
                                </a>
                            </div>

                            {error && <Alert tone="danger">{error}</Alert>}
                        </div>
                    )}

                    {/* IMPORT MODAL: STEP 2 (2-COLUMN WORKSPACE) */}
                    {importing && file && (
                        <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[336px_minmax(0,1fr)]">
                            {/* LEFT PANE: FILE INFO, OPTIONS & PAGE LIST */}
                            <aside className="flex max-h-[36dvh] min-h-0 flex-col border-border border-b bg-muted/20 lg:max-h-none lg:border-r lg:border-b-0">
                                <div className="grid gap-2.5 border-border border-b bg-surface/70 p-4">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex min-w-0 items-center gap-2">
                                            <FileJson
                                                className="size-4 shrink-0 text-muted-foreground"
                                                aria-hidden="true"
                                            />
                                            <span
                                                className="truncate font-medium font-mono text-xs"
                                                title={fileName}
                                            >
                                                {fileName || 'ban-thiet-ke.bookaria.json'}
                                            </span>
                                        </div>
                                        <Button
                                            variant="outline"
                                            size="xs"
                                            disabled={busy}
                                            className="shrink-0"
                                            onClick={() => fileInput.current?.click()}
                                        >
                                            Đổi tệp
                                        </Button>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5 text-xs">
                                        <Badge variant="neutral">
                                            {selected.length}/{file.pages.length} trang
                                        </Badge>
                                        <Badge variant="neutral">
                                            {importSelectedObjects} đối tượng
                                        </Badge>
                                        <Badge variant="neutral">{importSelectedRules} luồng</Badge>
                                        {file.workflowVariables.length > 0 && (
                                            <Badge variant="neutral">
                                                {file.workflowVariables.length} biến
                                            </Badge>
                                        )}
                                    </div>
                                </div>

                                <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-4">
                                    {currentPageId && selected.length === 1 && (
                                        <div className="grid gap-2.5 rounded-xl border border-border bg-surface p-3">
                                            <label
                                                htmlFor={overwriteId}
                                                className="mb-0 flex cursor-pointer items-start gap-2.5 text-sm"
                                            >
                                                <Checkbox
                                                    id={overwriteId}
                                                    checked={overwrite}
                                                    disabled={busy}
                                                    className="mt-0.5"
                                                    onCheckedChange={(v) =>
                                                        applyOverwriteChoice(v === true)
                                                    }
                                                />
                                                <span className="grid gap-0.5">
                                                    <span className="font-medium text-sm">
                                                        Thay nội dung trang đang mở
                                                    </span>
                                                    <span className="text-muted-foreground text-xs">
                                                        {overwrite
                                                            ? keepBackground
                                                                ? 'Giữ ảnh nền & marker hiện tại.'
                                                                : 'Ghi đè cả ảnh nền và nội dung.'
                                                            : 'Bỏ chọn để thêm thành trang mới.'}
                                                    </span>
                                                </span>
                                            </label>
                                            {overwrite && (
                                                <label
                                                    htmlFor={keepBgId}
                                                    className="mb-0 ml-6 flex cursor-pointer items-start gap-2 border-border border-t pt-2.5 text-xs"
                                                >
                                                    <Checkbox
                                                        id={keepBgId}
                                                        checked={keepBackground}
                                                        disabled={busy}
                                                        className="mt-0.5"
                                                        onCheckedChange={(v) =>
                                                            setKeepBackground(v === true)
                                                        }
                                                    />
                                                    <span className="grid gap-0.5">
                                                        <span className="font-medium text-foreground">
                                                            Giữ nguyên ảnh nền & marker AR
                                                        </span>
                                                        <span className="text-muted-foreground">
                                                            {currentIsCustomMarker
                                                                ? 'Tránh phải biên dịch lại .mind.'
                                                                : 'Chỉ chép đối tượng, audio & luồng.'}
                                                        </span>
                                                    </span>
                                                </label>
                                            )}
                                        </div>
                                    )}

                                    <fieldset className="m-0 grid gap-2 border-0 p-0">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <legend className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                                                Trang trong tệp ({selected.length}/{pages.length})
                                            </legend>
                                            <div className="flex items-center gap-1">
                                                <Button
                                                    size="xs"
                                                    variant="ghost"
                                                    disabled={
                                                        busy || selected.length === pages.length
                                                    }
                                                    onClick={() => {
                                                        const all = pages.map((p) => p.id);
                                                        setSelected(all);
                                                        applyOverwriteChoice(false, all);
                                                    }}
                                                >
                                                    Tất cả
                                                </Button>
                                                <Button
                                                    size="xs"
                                                    variant="ghost"
                                                    disabled={busy || selected.length === 0}
                                                    onClick={() => {
                                                        setSelected([]);
                                                        applyOverwriteChoice(false, []);
                                                    }}
                                                >
                                                    Bỏ chọn
                                                </Button>
                                            </div>
                                        </div>

                                        {pages.length > 6 && (
                                            <Input
                                                type="search"
                                                value={pageSearch}
                                                disabled={busy}
                                                placeholder="Lọc tên trang…"
                                                aria-label="Lọc danh sách trang"
                                                className="h-8 bg-surface text-xs"
                                                onChange={(e) => setPageSearch(e.target.value)}
                                            />
                                        )}

                                        <div className="grid divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-surface">
                                            {filteredPages.map((p) => {
                                                const checked = selectedSet.has(p.id);
                                                const checkboxId = `${inputId}-import-${p.id}`;
                                                return (
                                                    <label
                                                        key={p.id}
                                                        htmlFor={checkboxId}
                                                        className={cn(
                                                            'mb-0 flex cursor-pointer items-start gap-2.5 px-3 py-2.5 text-sm transition-colors hover:bg-hover',
                                                            checked && 'bg-selected/35',
                                                        )}
                                                    >
                                                        <Checkbox
                                                            id={checkboxId}
                                                            disabled={busy}
                                                            checked={checked}
                                                            className="mt-0.5"
                                                            onCheckedChange={(stateChecked) => {
                                                                const nextSelected =
                                                                    stateChecked === true
                                                                        ? [...selected, p.id]
                                                                        : selected.filter(
                                                                              (id) => id !== p.id,
                                                                          );
                                                                setSelected(nextSelected);
                                                                applyOverwriteChoice(
                                                                    false,
                                                                    nextSelected,
                                                                );
                                                            }}
                                                        />
                                                        <div className="min-w-0 flex-1">
                                                            <p className="m-0 truncate font-medium text-xs leading-5">
                                                                {p.index + 1}.{' '}
                                                                {p.title || 'Trang chưa đặt tên'}
                                                            </p>
                                                            <p className="m-0 text-[11px] text-muted-foreground leading-4">
                                                                {p.objectCount} đối tượng ·{' '}
                                                                {p.ruleCount} luồng ·{' '}
                                                                {p.hasBackground
                                                                    ? 'Có ảnh nền'
                                                                    : 'Trang trắng'}
                                                            </p>
                                                        </div>
                                                    </label>
                                                );
                                            })}
                                            {!filteredPages.length && (
                                                <p className="py-4 text-center text-muted-foreground text-xs">
                                                    Không có trang khớp từ khóa.
                                                </p>
                                            )}
                                        </div>
                                    </fieldset>
                                </div>
                            </aside>

                            {/* RIGHT PANE: ASSET MATCHING & PREFLIGHT VALIDATION */}
                            <section className="flex min-h-0 flex-col bg-surface">
                                <div className="flex flex-wrap items-center justify-between gap-2 border-border border-b px-5 py-3">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h3 className="m-0 flex items-center gap-1.5 font-semibold text-sm">
                                            <Layers
                                                className="size-4 text-muted-foreground"
                                                aria-hidden="true"
                                            />
                                            Đối chiếu tài nguyên
                                        </h3>
                                        {refStats.ready > 0 && (
                                            <Badge variant="success">
                                                {refStats.ready} khớp sẵn
                                            </Badge>
                                        )}
                                        {refStats.duplicate > 0 && (
                                            <Badge variant="warning">
                                                {refStats.duplicate} trùng tên
                                            </Badge>
                                        )}
                                        {refStats.missing > 0 && (
                                            <Badge variant="danger">
                                                {refStats.missing} cần thay thế
                                            </Badge>
                                        )}
                                    </div>
                                    {refs.length > 3 && refStats.unresolved > 0 && (
                                        <label
                                            htmlFor={onlyPendingId}
                                            className="mb-0 flex cursor-pointer items-center gap-1.5 text-muted-foreground text-xs hover:text-foreground"
                                        >
                                            <Checkbox
                                                id={onlyPendingId}
                                                checked={onlyUnresolved}
                                                onCheckedChange={(v) =>
                                                    setOnlyUnresolved(v === true)
                                                }
                                            />
                                            Chỉ xem mục cần xử lý
                                        </label>
                                    )}
                                </div>

                                <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto p-5">
                                    {draftStale && state.base && (
                                        <Alert
                                            tone="warning"
                                            className="flex flex-wrap items-center justify-between gap-3"
                                        >
                                            <span>
                                                Bản nháp sách vừa thay đổi. Cập nhật trạng thái mới
                                                nhất mà vẫn giữ các tài nguyên bạn đã chọn.
                                            </span>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                className="shrink-0"
                                                disabled={busy}
                                                onClick={() =>
                                                    setExpected({
                                                        revision: state.base?.revision ?? '',
                                                        editVersion: state.editVersion,
                                                    })
                                                }
                                            >
                                                <RefreshCw
                                                    className="size-3.5"
                                                    aria-hidden="true"
                                                />
                                                Đồng bộ lại
                                            </Button>
                                        </Alert>
                                    )}

                                    {geometry &&
                                        state.base &&
                                        (geometry.pageAspect !== state.base.geometry.pageAspect ||
                                            geometry.pageWidthMm !==
                                                state.base.geometry.pageWidthMm) && (
                                            <Alert tone="info">
                                                Khổ trang nguồn khác sách hiện tại. Trang nhập sẽ tự
                                                cân theo khổ của sách này.
                                            </Alert>
                                        )}

                                    {customMarkerWarning && (
                                        <Alert tone="warning">{customMarkerWarning}</Alert>
                                    )}

                                    {missingNavs.length > 0 && (
                                        <Alert tone="warning">
                                            {missingNavs.length} liên kết chuyển trang đang trỏ tới
                                            trang chưa chọn ({missingNavs[0].pageTitle} →{' '}
                                            {missingNavs[0].ruleName}). Hãy chọn thêm trang đích để
                                            giữ luồng hoạt động.
                                        </Alert>
                                    )}

                                    {(variableConflict || pageSizeIssue) && (
                                        <Alert tone="danger">
                                            {variableConflict || pageSizeIssue}
                                        </Alert>
                                    )}

                                    {error && <Alert tone="danger">{error}</Alert>}

                                    {hasOptionalClipsOnlyOnStaticModel && (
                                        <label
                                            htmlFor={stripClipsId}
                                            className="mb-0 flex cursor-pointer items-center gap-2.5 rounded-xl border border-warning-foreground/25 bg-warning px-3.5 py-2.5 text-warning-foreground text-xs"
                                        >
                                            <Checkbox
                                                id={stripClipsId}
                                                checked={stripMissingOptionalClips}
                                                onCheckedChange={(v) =>
                                                    setStripMissingOptionalClips(v === true)
                                                }
                                            />
                                            <span>
                                                Tự bỏ cấu hình hoạt ảnh không có trên mô hình thay
                                                thế (khi không dùng lệnh Chạy hoạt ảnh bắt buộc)
                                            </span>
                                        </label>
                                    )}

                                    {!refs.length ? (
                                        <div className="flex items-start gap-3 rounded-xl border border-border bg-success/45 px-4 py-4">
                                            <CheckCircle2
                                                className="mt-0.5 size-5 shrink-0 text-success-foreground"
                                                aria-hidden="true"
                                            />
                                            <div className="grid gap-0.5">
                                                <p className="m-0 font-medium text-sm text-success-foreground">
                                                    Không có tài nguyên media ngoài cần đối chiếu
                                                </p>
                                                <p className="m-0 text-muted-foreground text-xs">
                                                    Các trang đã chọn chỉ dùng văn bản, vùng chạm
                                                    hoặc node tương tác — có thể nhập ngay.
                                                </p>
                                            </div>
                                        </div>
                                    ) : !visibleRefs.length ? (
                                        <div className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/30 px-4 py-4 text-muted-foreground text-sm">
                                            <CheckCircle2
                                                className="size-4.5 shrink-0 text-success-foreground"
                                                aria-hidden="true"
                                            />
                                            Tất cả tài nguyên còn lại đã khớp sẵn sàng.
                                        </div>
                                    ) : (
                                        <div className="grid gap-2.5">
                                            {visibleRefs.map((ref) => {
                                                const isBgSkipped = !activeSceneKeys.has(ref.key);
                                                const resolved = isBgSkipped
                                                    ? undefined
                                                    : matches[ref.key];
                                                const diag = diagnostics[ref.key];
                                                const clipIssues = isBgSkipped
                                                    ? []
                                                    : (clipIssuesByAsset.get(ref.key) ?? []);
                                                const availableClips =
                                                    resolved?.meta.animations ?? [];
                                                const FallbackIcon = assetIcons[ref.type];
                                                const isDuplicate =
                                                    !isBgSkipped &&
                                                    !resolved &&
                                                    diag?.status === 'duplicate';
                                                const isManual = manualSet.has(ref.key);

                                                return (
                                                    <div
                                                        key={ref.key}
                                                        className={cn(
                                                            'grid gap-2.5 rounded-xl border p-3.5 text-sm transition-colors',
                                                            isBgSkipped &&
                                                                'border-border bg-muted/25 opacity-75',
                                                            !isBgSkipped &&
                                                                resolved &&
                                                                'border-border bg-surface',
                                                            !isBgSkipped &&
                                                                !resolved &&
                                                                (isDuplicate
                                                                    ? 'border-warning-foreground/35 bg-warning/50'
                                                                    : 'border-danger-foreground/35 bg-danger/50'),
                                                        )}
                                                    >
                                                        <div className="flex items-center justify-between gap-3">
                                                            <div className="flex min-w-0 items-center gap-3">
                                                                {resolved ? (
                                                                    <AssetThumbnail
                                                                        asset={resolved}
                                                                        className="size-11 shrink-0 rounded-lg border border-border"
                                                                    />
                                                                ) : (
                                                                    <span
                                                                        aria-hidden="true"
                                                                        className="grid size-11 shrink-0 place-items-center rounded-lg border border-border border-dashed bg-surface text-muted-foreground"
                                                                    >
                                                                        <FallbackIcon className="size-4.5" />
                                                                    </span>
                                                                )}
                                                                <div className="min-w-0">
                                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                                        <span className="break-words font-medium text-foreground">
                                                                            {ref.name}
                                                                        </span>
                                                                        <Badge variant="outline">
                                                                            {
                                                                                assetTypeLabels[
                                                                                    ref.type
                                                                                ]
                                                                            }
                                                                        </Badge>
                                                                    </div>
                                                                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                                                                        {isBgSkipped ? (
                                                                            <span className="text-muted-foreground">
                                                                                Ảnh nền gốc — bỏ qua
                                                                                vì đang giữ ảnh nền
                                                                                trang
                                                                            </span>
                                                                        ) : resolved ? (
                                                                            <>
                                                                                <CheckCircle2
                                                                                    className="size-3.5 shrink-0 text-success-foreground"
                                                                                    aria-hidden="true"
                                                                                />
                                                                                <span className="text-success-foreground">
                                                                                    {isManual
                                                                                        ? `Thay bằng: ${resolved.name}`
                                                                                        : diag?.status ===
                                                                                            'matched-library'
                                                                                          ? 'Khớp sẵn từ thư viện chung'
                                                                                          : diag?.status ===
                                                                                                  'matched-id' &&
                                                                                              diag
                                                                                                  .candidates
                                                                                                  .length >
                                                                                                  1
                                                                                            ? `Khớp đúng ID gốc (${diag.candidates.length} bản trùng tên)`
                                                                                            : 'Khớp tự động trong kho'}
                                                                                </span>
                                                                            </>
                                                                        ) : (
                                                                            <>
                                                                                <AlertTriangle
                                                                                    className={cn(
                                                                                        'size-3.5 shrink-0',
                                                                                        isDuplicate
                                                                                            ? 'text-warning-foreground'
                                                                                            : 'text-danger-foreground',
                                                                                    )}
                                                                                    aria-hidden="true"
                                                                                />
                                                                                <span
                                                                                    className={cn(
                                                                                        isDuplicate
                                                                                            ? 'text-warning-foreground'
                                                                                            : 'text-danger-foreground',
                                                                                    )}
                                                                                >
                                                                                    {isDuplicate
                                                                                        ? `Có ${diag.candidates.length} bản trùng tên — chọn 1 bản hoặc đổi tài nguyên`
                                                                                        : diag?.status ===
                                                                                                'unavailable' &&
                                                                                            diag.unavailableStatus
                                                                                          ? `Tài nguyên trùng tên đang ${assetStatusLabels[diag.unavailableStatus]}`
                                                                                          : 'Không tìm thấy tài nguyên trùng tên'}
                                                                                </span>
                                                                            </>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            {!isBgSkipped && (
                                                                <Button
                                                                    variant={
                                                                        resolved
                                                                            ? 'outline'
                                                                            : 'default'
                                                                    }
                                                                    size="sm"
                                                                    disabled={busy}
                                                                    className="shrink-0"
                                                                    onClick={() =>
                                                                        setReplacement(ref)
                                                                    }
                                                                >
                                                                    {resolved
                                                                        ? 'Đổi'
                                                                        : 'Chọn thay thế'}
                                                                </Button>
                                                            )}
                                                        </div>

                                                        {!isBgSkipped &&
                                                            diag?.status === 'duplicate' &&
                                                            diag.candidates.length > 1 && (
                                                                <div className="pl-14">
                                                                    <FormSelect
                                                                        size="sm"
                                                                        className="mt-0"
                                                                        aria-label={`Chọn bản trùng tên cho ${ref.name}`}
                                                                        placeholder="Chọn nhanh một trong các bản trùng tên…"
                                                                        disabled={busy}
                                                                        value={
                                                                            diag.candidates.some(
                                                                                (item) =>
                                                                                    item.id ===
                                                                                    resolved?.id,
                                                                            )
                                                                                ? (resolved?.id ??
                                                                                  '')
                                                                                : ''
                                                                        }
                                                                        onValueChange={(id) => {
                                                                            const candidate =
                                                                                diag.candidates.find(
                                                                                    (item) =>
                                                                                        item.id ===
                                                                                        id,
                                                                                );
                                                                            if (candidate)
                                                                                pickAsset(
                                                                                    ref.key,
                                                                                    candidate,
                                                                                );
                                                                        }}
                                                                        options={diag.candidates.map(
                                                                            (item, idx) => ({
                                                                                value: item.id,
                                                                                label: `${item.name} (#${idx + 1} · ${formatBytes(item.sizeBytes)})`,
                                                                            }),
                                                                        )}
                                                                    />
                                                                </div>
                                                            )}

                                                        {clipIssues.length > 0 && resolved && (
                                                            <div className="grid gap-2 rounded-lg border border-warning-foreground/25 bg-warning p-3 text-warning-foreground text-xs">
                                                                {clipIssues.map((issue) => {
                                                                    const selectedClip =
                                                                        clipReplacements[ref.key]?.[
                                                                            issue.clip
                                                                        ];
                                                                    const canClear =
                                                                        !issue.required;
                                                                    const staticBlocker =
                                                                        issue.required &&
                                                                        !availableClips.length;
                                                                    return (
                                                                        <div
                                                                            key={issue.clip}
                                                                            className="flex flex-wrap items-center justify-between gap-2"
                                                                        >
                                                                            <div className="min-w-0">
                                                                                <span className="font-semibold">
                                                                                    Thiếu hoạt ảnh “
                                                                                    {issue.clip}”
                                                                                </span>{' '}
                                                                                <span className="opacity-85">
                                                                                    (dùng ở{' '}
                                                                                    {issue.contexts.join(
                                                                                        ', ',
                                                                                    )}
                                                                                    )
                                                                                </span>
                                                                                {staticBlocker && (
                                                                                    <p className="m-0 mt-1 text-danger-foreground">
                                                                                        Mô hình thay
                                                                                        thế không có
                                                                                        animation
                                                                                        nào để chạy
                                                                                        bước này.
                                                                                    </p>
                                                                                )}
                                                                            </div>
                                                                            {(availableClips.length >
                                                                                0 ||
                                                                                canClear) && (
                                                                                <div className="w-56 max-w-full shrink-0">
                                                                                    <FormSelect
                                                                                        size="sm"
                                                                                        className="mt-0"
                                                                                        aria-label={`Đổi hoạt ảnh cho ${issue.clip}`}
                                                                                        placeholder="Chọn hoạt ảnh thay thế…"
                                                                                        disabled={
                                                                                            busy
                                                                                        }
                                                                                        value={
                                                                                            selectedClip ===
                                                                                            null
                                                                                                ? CLEAR_CLIP
                                                                                                : (selectedClip ??
                                                                                                  '')
                                                                                        }
                                                                                        onValueChange={(
                                                                                            val,
                                                                                        ) => {
                                                                                            setClipReplacements(
                                                                                                (
                                                                                                    prev,
                                                                                                ) => ({
                                                                                                    ...prev,
                                                                                                    [ref.key]:
                                                                                                        {
                                                                                                            ...prev[
                                                                                                                ref
                                                                                                                    .key
                                                                                                            ],
                                                                                                            [issue.clip]:
                                                                                                                val ===
                                                                                                                CLEAR_CLIP
                                                                                                                    ? null
                                                                                                                    : val,
                                                                                                        },
                                                                                                }),
                                                                                            );
                                                                                        }}
                                                                                        options={[
                                                                                            ...availableClips.map(
                                                                                                (
                                                                                                    clip,
                                                                                                ) => ({
                                                                                                    value: clip,
                                                                                                    label: `Dùng clip: ${clip}`,
                                                                                                }),
                                                                                            ),
                                                                                            ...(canClear
                                                                                                ? [
                                                                                                      {
                                                                                                          value: CLEAR_CLIP,
                                                                                                          label: 'Bỏ cấu hình hoạt ảnh này',
                                                                                                      },
                                                                                                  ]
                                                                                                : []),
                                                                                        ]}
                                                                                    />
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </section>
                        </div>
                    )}

                    <DialogFooter className="mt-0 flex-col-reverse items-stretch gap-3 border-border border-t bg-muted/25 px-6 py-4 sm:flex-row sm:flex-nowrap sm:items-center sm:justify-between">
                        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
                            {importing ? (
                                !file ? (
                                    <span className="truncate text-muted-foreground">
                                        AR Marker sẽ được thiết lập trên trang đích.
                                    </span>
                                ) : importBlocker ? (
                                    <>
                                        <AlertTriangle
                                            className="size-3.5 shrink-0 text-danger-foreground"
                                            aria-hidden="true"
                                        />
                                        <span
                                            className="truncate text-danger-foreground"
                                            title={importBlocker}
                                        >
                                            {importBlocker}
                                        </span>
                                    </>
                                ) : (
                                    <>
                                        <CheckCircle2
                                            className="size-3.5 shrink-0 text-success-foreground"
                                            aria-hidden="true"
                                        />
                                        <span className="truncate text-success-foreground">
                                            Sẵn sàng nhập · Hỗ trợ Ctrl Z hoàn tác
                                        </span>
                                    </>
                                )
                            ) : (
                                <span className="truncate text-muted-foreground">
                                    Chỉ lưu tham chiếu tên · Không nhúng media nặng
                                </span>
                            )}
                        </div>
                        <div className="flex shrink-0 items-center justify-end gap-2">
                            <Button variant="outline" onClick={onClose} disabled={applying}>
                                Hủy
                            </Button>
                            <Button
                                disabled={busy || !selected.length || Boolean(importBlocker)}
                                onClick={() => void submit()}
                            >
                                {busy ? (
                                    <>
                                        <Spinner className="size-4" />
                                        Đang xử lý…
                                    </>
                                ) : importing ? (
                                    overwrite ? (
                                        'Thay nội dung trang'
                                    ) : selected.length > 0 ? (
                                        `Thêm ${selected.length} trang`
                                    ) : (
                                        'Thêm vào sách'
                                    )
                                ) : (
                                    'Xuất JSON'
                                )}
                            </Button>
                        </div>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {replacement && (
                <AssetPicker
                    type={replacement.type}
                    initialScope={
                        replacementDiag?.status === 'matched-library' ||
                        replacement.scope === 'library'
                            ? 'library'
                            : 'mine'
                    }
                    initialQuery={replacementDiag?.status === 'duplicate' ? replacement.name : ''}
                    selectedAsset={matches[replacement.key]}
                    chooseLabel="Dùng tài nguyên này"
                    onClose={() => setReplacement(null)}
                    onChoose={(asset) => {
                        pickAsset(replacement.key, asset);
                        setReplacement(null);
                    }}
                />
            )}
        </>
    );
}
