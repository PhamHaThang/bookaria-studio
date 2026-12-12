import { useQuery } from '@tanstack/react-query';
import { Download, Move, Printer, RefreshCw, RotateCcw, ScanLine } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '@/shared/api/client';
import { errorMessage } from '@/shared/api/errors';
import type { PrintPdfBody } from '@/shared/contracts/api/publish.schema';
import { layoutMarkerStickerSheets, MARKER_STICKER_SHEET } from '@/shared/contracts/marker.schema';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { Feedback } from '@/shared/ui/Feedback';
import { FormSelect } from '@/shared/ui/FormSelect';
import { PdfReaderButton } from '@/shared/ui/pdf-reader/PdfReaderButton';
import {
    Empty,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from '@/shared/ui/primitives/empty';
import { Field, FieldGroup, FieldLabel } from '@/shared/ui/primitives/field';
import { Input } from '@/shared/ui/primitives/input';
import { Spinner } from '@/shared/ui/primitives/spinner';
import { Switch } from '@/shared/ui/primitives/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/primitives/tooltip';
import { RetryNotice } from '@/shared/ui/RetryNotice';
import { createPublicationApi } from '../api/publication-api';

const api = createPublicationApi(apiClient);
type Placement = NonNullable<PrintPdfBody['qrPlacements']>[number];
export type PrintLayoutDraft = {
    versionId: string;
    kind: PrintPdfBody['kind'];
    index: number;
    placements: Record<string, Placement>;
    blankCoverBack?: boolean;
    cropMarks?: boolean;
};
type StoredPrintLayout = {
    kind: PrintPdfBody['kind'];
    blankCoverBack: boolean;
    cropMarks: boolean;
    coverQr: Placement | null;
    updatedAt: number;
};

function printStorageKey(bookId: string) {
    return `bookaria.print-layout.${bookId}`;
}

function isValidCoverQr(
    q: Placement | null | undefined,
    widthMm: number,
    heightMm: number,
): q is Placement {
    if (!q || q.pageId !== null) return false;
    if (![q.xMm, q.yMm, q.sizeMm].every(Number.isFinite)) return false;
    if (q.sizeMm < 30 || q.sizeMm > 60) return false;
    return (
        Math.min(q.xMm, q.yMm, widthMm - q.xMm - q.sizeMm, heightMm - q.yMm - q.sizeMm) >= 11.999
    );
}

function readStoredPrintLayout(bookId: string): StoredPrintLayout | null {
    if (typeof window === 'undefined') return null;
    try {
        const raw = window.localStorage.getItem(printStorageKey(bookId));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<StoredPrintLayout>;
        if (parsed.kind !== 'PRINT' && parsed.kind !== 'MARKER_SHEET') return null;
        return {
            kind: parsed.kind,
            blankCoverBack: Boolean(parsed.blankCoverBack),
            cropMarks: Boolean(parsed.cropMarks),
            coverQr: parsed.coverQr ?? null,
            updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
        };
    } catch {
        return null;
    }
}

function writeStoredPrintLayout(bookId: string, value: StoredPrintLayout) {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(printStorageKey(bookId), JSON.stringify(value));
    } catch {
        /* Ignore storage quota or private-mode restrictions. */
    }
}
type Pdf = { url: string; kind: string; versionNo: number | null };

export function PrintLayoutEditor({
    bookId,
    bookSlug,
    draftRef,
    qrUrl,
    disabled,
    pdf,
    onExport,
    onDownload,
    onClose,
}: {
    bookId: string;
    bookSlug?: string;
    draftRef: React.RefObject<PrintLayoutDraft | null>;
    qrUrl?: string;
    disabled: boolean;
    pdf: Pdf | null;
    onExport: (body: PrintPdfBody, versionNo: number) => void;
    onDownload?: (url: string, filename: string) => Promise<void>;
    onClose: () => void;
}) {
    const query = useQuery({
        queryKey: ['print-layout', bookId],
        queryFn: ({ signal }) => api.printLayout(bookId, signal),
        retry: false,
        staleTime: 0,
    });
    if (query.isPending)
        return (
            <div role="status" className="flex min-h-64 items-center justify-center gap-2">
                <Spinner />
                Đang tải bố cục bản xuất bản…
            </div>
        );
    if (query.isError)
        return (
            <RetryNotice
                message={errorMessage(query.error)}
                label="Thử tải lại bố cục"
                busy={query.isFetching}
                onRetry={() => void query.refetch()}
            />
        );
    return (
        <Layout
            key={query.data.versionId}
            data={query.data}
            draftRef={draftRef}
            bookId={bookId}
            bookSlug={bookSlug}
            qrUrl={qrUrl}
            disabled={disabled}
            pdf={pdf}
            onExport={onExport}
            onDownload={onDownload}
            onClose={onClose}
            refreshing={query.isFetching}
            reload={() => void query.refetch()}
        />
    );
}

function Layout({
    bookId,
    bookSlug,
    draftRef,
    data,
    qrUrl,
    disabled,
    pdf,
    onExport,
    onDownload,
    onClose,
    reload,
    refreshing,
}: {
    bookId: string;
    bookSlug?: string;
    draftRef: React.RefObject<PrintLayoutDraft | null>;
    data: Awaited<ReturnType<typeof api.printLayout>>;
    qrUrl?: string;
    disabled: boolean;
    pdf: Pdf | null;
    onExport: (body: PrintPdfBody, versionNo: number) => void;
    onDownload?: (url: string, filename: string) => Promise<void>;
    onClose: () => void;
    reload: () => void;
    refreshing: boolean;
}) {
    const initial = (() => {
        const session = draftRef.current?.versionId === data.versionId ? draftRef.current : null;
        if (session) {
            return {
                kind: session.kind,
                index: session.index,
                blankCoverBack: session.blankCoverBack ?? false,
                cropMarks: session.cropMarks ?? false,
                coverQr: isValidCoverQr(session.placements.cover, data.widthMm, data.heightMm)
                    ? session.placements.cover
                    : null,
            };
        }
        const local = readStoredPrintLayout(bookId);
        const latestExportAt = data.exports.reduce((latest, item) => {
            const ts = item.createdAt ? Date.parse(item.createdAt) : 0;
            return Number.isFinite(ts) ? Math.max(latest, ts) : latest;
        }, 0);
        const useLocal = local !== null && local.updatedAt >= latestExportAt;
        if (useLocal) {
            return {
                kind: local.kind,
                index: local.kind === 'PRINT' ? -1 : 0,
                blankCoverBack: local.blankCoverBack,
                cropMarks: local.cropMarks,
                coverQr: isValidCoverQr(local.coverQr, data.widthMm, data.heightMm)
                    ? local.coverQr
                    : null,
            };
        }
        const server = data.lastSettings;
        if (server) {
            return {
                kind: 'PRINT' as PrintPdfBody['kind'],
                index: -1,
                blankCoverBack: server.blankCoverBack,
                cropMarks: server.cropMarks,
                coverQr: isValidCoverQr(server.coverQr, data.widthMm, data.heightMm)
                    ? server.coverQr
                    : null,
            };
        }
        return {
            kind: 'PRINT' as PrintPdfBody['kind'],
            index: -1,
            blankCoverBack: false,
            cropMarks: false,
            coverQr: null,
        };
    })();
    const [kind, setKind] = useState<PrintPdfBody['kind']>(initial.kind);
    const [index, setIndex] = useState(initial.index);
    const [blankCoverBack, setBlankCoverBack] = useState(initial.blankCoverBack);
    const [cropMarks, setCropMarks] = useState(initial.cropMarks);
    const [placements, setPlacements] = useState<Record<string, Placement>>(
        initial.coverQr ? { cover: initial.coverQr } : {},
    );
    const persistLocal = useRef(false);
    useEffect(() => {
        draftRef.current = {
            versionId: data.versionId,
            kind,
            index,
            placements,
            blankCoverBack,
            cropMarks,
        };
        if (!persistLocal.current) {
            persistLocal.current = true;
            return;
        }
        const timer = window.setTimeout(() => {
            writeStoredPrintLayout(bookId, {
                kind,
                blankCoverBack,
                cropMarks,
                coverQr: placements.cover ?? null,
                updatedAt: Date.now(),
            });
        }, 200);
        return () => window.clearTimeout(timer);
    }, [bookId, draftRef, data.versionId, kind, index, placements, blankCoverBack, cropMarks]);
    const [setupPageId, setSetupPageId] = useState(data.pages[0]?.pageId ?? '');
    const [error, setError] = useState<string | null>(null);
    const [downloading, setDownloading] = useState(false);
    const [failedImages, setFailedImages] = useState<string[]>([]);
    const svg = useRef<SVGSVGElement>(null);
    const drag = useRef<
        | { mode: 'move'; id: number; x: number; y: number; placement: Placement }
        | {
              mode: 'resize';
              corner: 'nw' | 'ne' | 'sw' | 'se';
              id: number;
              x: number;
              y: number;
              placement: Placement;
          }
        | null
    >(null);
    const sticker = kind === 'MARKER_SHEET';
    const pages = data.pages;
    const stickerPages = data.pages.flatMap((p, i) =>
        p.marker
            ? [
                  {
                      pageId: p.pageId,
                      pageNumber: i + 1,
                      markerNumber: p.marker.number,
                      sizeMm: p.marker.sizeMm,
                      imageUrl: p.marker.imageUrl,
                  },
              ]
            : [],
    );
    const stickerError = stickerPages.some(
        (p) => !Number.isFinite(p.sizeMm) || p.sizeMm < 34.97 || p.sizeMm > 150,
    )
        ? 'Tờ tem hỗ trợ marker có cạnh từ 35 đến 150 mm. Chỉnh kích thước trong editor rồi xuất bản lại.'
        : null;
    const sheets = stickerError ? [] : layoutMarkerStickerSheets(stickerPages);
    const sheetIndex = Math.max(0, Math.min(index, sheets.length - 1));
    const sheet = sheets[sheetIndex];
    const sheetStyle = MARKER_STICKER_SHEET;
    const isBlankCoverBack = !sticker && blankCoverBack && index === -2;
    const page = sticker || index < 0 ? undefined : pages[index];
    const width = sticker ? 210 : data.widthMm,
        height = sticker ? 297 : data.heightMm;
    const finiteMargin = sticker ? 0 : cropMarks ? 4 : 0;
    const outputWidth = width + finiteMargin * 2;
    const outputHeight = height + finiteMargin * 2;
    const totalPdfPages = sticker ? sheets.length : pages.length + 1 + (blankCoverBack ? 1 : 0);
    const contentPageOffset = blankCoverBack ? 2 : 1;
    const key = 'cover';
    const hasQr = !sticker && index === -1;
    const qr = hasQr ? (placements.cover ?? data.coverQr) : null;
    const marker = page?.marker;
    useEffect(() => {
        if (sticker && index < 0) setIndex(0);
        else if (!sticker && !blankCoverBack && index === -2) setIndex(-1);
    }, [sticker, blankCoverBack, index]);
    const issue = (q: Placement): string | null => {
        if (![q.xMm, q.yMm, q.sizeMm].every(Number.isFinite))
            return 'Nhập tọa độ và kích thước QR hợp lệ.';
        if (q.sizeMm < 30 || q.sizeMm > 60) return 'Cạnh QR cần từ 30 đến 60 mm.';
        if (
            Math.min(
                q.xMm,
                q.yMm,
                data.widthMm - q.xMm - q.sizeMm,
                data.heightMm - q.yMm - q.sizeMm,
            ) < 11.999
        )
            return 'QR cần cách mép trang ít nhất 12 mm.';
        return null;
    };
    const activePlacements = placements.cover ? [placements.cover] : [];
    const problems = sticker ? [] : activePlacements.map(issue).filter(Boolean);
    const currentIssue = qr ? issue(qr) : null;
    const unavailable = sticker && !stickerPages.length;
    const sheetBlocked = unavailable || (sticker && Boolean(stickerError));
    const invalid = sheetBlocked || problems.length > 0 || Boolean(currentIssue);
    function changeQr(next: Placement) {
        setPlacements((p) => ({ ...p, [key]: next }));
        setError(null);
    }
    function pointer(e: React.PointerEvent) {
        const matrix = svg.current?.getScreenCTM();
        return matrix ? new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse()) : null;
    }
    function start(e: React.PointerEvent<SVGElement>) {
        if (disabled || !qr || e.button !== 0) return;
        const point = pointer(e);
        if (!point) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {
            mode: 'move',
            id: e.pointerId,
            x: point.x,
            y: point.y,
            placement: { ...qr },
        };
    }
    function startResize(e: React.PointerEvent<SVGElement>, corner: 'nw' | 'ne' | 'sw' | 'se') {
        if (disabled || !qr || e.button !== 0) return;
        const point = pointer(e);
        if (!point) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {
            mode: 'resize',
            corner,
            id: e.pointerId,
            x: point.x,
            y: point.y,
            placement: { ...qr },
        };
    }
    const maxQrX = (sizeMm: number) =>
        Math.max(12, Math.floor((data.widthMm - sizeMm - 12) * 10) / 10);
    const maxQrY = (sizeMm: number) =>
        Math.max(12, Math.floor((data.heightMm - sizeMm - 12) * 10) / 10);
    function clampQrPosition(q: Placement, rawX: number, rawY: number): Placement {
        return {
            ...q,
            xMm: Math.max(12, Math.min(maxQrX(q.sizeMm), Math.round(rawX * 10) / 10)),
            yMm: Math.max(12, Math.min(maxQrY(q.sizeMm), Math.round(rawY * 10) / 10)),
        };
    }
    function resizeQrFromCorner(
        q: Placement,
        corner: 'nw' | 'ne' | 'sw' | 'se',
        deltaMm: number,
    ): Placement {
        const left = q.xMm;
        const right = q.xMm + q.sizeMm;
        const bottom = q.yMm;
        const top = q.yMm + q.sizeMm;
        const maxSize =
            corner === 'nw'
                ? Math.min(60, right - 12, data.heightMm - 12 - bottom)
                : corner === 'ne'
                  ? Math.min(60, data.widthMm - 12 - left, data.heightMm - 12 - bottom)
                  : corner === 'sw'
                    ? Math.min(60, right - 12, top - 12)
                    : Math.min(60, data.widthMm - 12 - left, top - 12);
        const safeMax = Math.max(30, Math.floor(maxSize * 10) / 10);
        const nextSize = Math.max(
            30,
            Math.min(safeMax, Math.round((q.sizeMm + deltaMm) * 10) / 10),
        );
        const rawX = corner === 'nw' || corner === 'sw' ? right - nextSize : left;
        const rawY = corner === 'sw' || corner === 'se' ? top - nextSize : bottom;
        return clampQrPosition({ ...q, sizeMm: nextSize }, rawX, rawY);
    }
    function move(e: React.PointerEvent<SVGElement>) {
        const from = drag.current;
        if (!from || from.id !== e.pointerId) return;
        const point = pointer(e);
        if (!point) return;
        const q = from.placement;
        const dx = point.x - from.x;
        const dy = point.y - from.y;
        if (from.mode === 'move') {
            changeQr(clampQrPosition(q, q.xMm + dx, q.yMm - dy));
            return;
        }
        const signX = from.corner === 'nw' || from.corner === 'sw' ? -1 : 1;
        const signY = from.corner === 'nw' || from.corner === 'ne' ? -1 : 1;
        const delta = (signX * dx + signY * dy) / 2;
        changeQr(resizeQrFromCorner(q, from.corner, delta));
    }
    function end(e: React.PointerEvent<SVGElement>) {
        if (drag.current?.id === e.pointerId) drag.current = null;
    }
    function failImage(url: string) {
        setFailedImages((old) => (old.includes(url) ? old : [...old, url]));
    }
    const savedExport = data.exports.find((item) => item.kind === kind) ?? null;
    const sessionPdf =
        pdf && pdf.kind === kind && (pdf.versionNo === null || pdf.versionNo === data.versionNo)
            ? pdf
            : null;
    const activePdf = sessionPdf
        ? {
              url: sessionPdf.url,
              kind: sessionPdf.kind,
              versionNo: sessionPdf.versionNo,
              createdAt: null as string | null,
          }
        : savedExport
          ? {
                url: savedExport.url,
                kind: savedExport.kind,
                versionNo: data.versionNo,
                createdAt: savedExport.createdAt ?? null,
            }
          : null;
    const previewBroken =
        Boolean(
            index === -1 && !sticker && data.coverUrl && failedImages.includes(data.coverUrl),
        ) ||
        Boolean(!sticker && page && failedImages.includes(page.imageUrl)) ||
        Boolean(marker && failedImages.includes(marker.imageUrl)) ||
        Boolean(sticker && sheet?.items.some((item) => failedImages.includes(item.imageUrl)));
    return (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_310px]">
            <div className="flex min-w-0 flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-1">
                        <h3 className="font-semibold">Bố cục in - Phiên bản {data.versionNo}</h3>
                        <span className="text-muted-foreground text-xs">
                            {sticker
                                ? sheet
                                    ? `Tờ ${sheetIndex + 1}/${sheets.length} · ${sheet.items.length} tem · 210 × 297 mm`
                                    : 'Tờ marker A4'
                                : isBlankCoverBack
                                  ? `Mặt sau bìa (Trang 2/${totalPdfPages}) · Trang trắng in 2 mặt`
                                  : index === -1
                                    ? `Bìa (Trang 1/${totalPdfPages}) · ${Number(outputWidth.toFixed(1))} × ${Number(outputHeight.toFixed(1))} mm${cropMarks ? ' (kèm dấu cắt)' : ''}`
                                    : `Trang ${index + 1} (Trang PDF ${contentPageOffset + index + 1}/${totalPdfPages}) · ${Number(outputWidth.toFixed(1))} × ${Number(outputHeight.toFixed(1))} mm${cropMarks ? ' (kèm dấu cắt)' : ''}`}
                        </span>
                    </div>
                    <div className="flex items-center gap-1">
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label="Tải lại bố cục"
                                    disabled={disabled || refreshing}
                                    onClick={() => {
                                        setFailedImages([]);
                                        setError(null);
                                        reload();
                                    }}
                                >
                                    <RefreshCw
                                        data-refreshing={refreshing}
                                        className="data-[refreshing=true]:animate-spin motion-reduce:animate-none"
                                    />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>Tải lại bố cục</TooltipContent>
                        </Tooltip>
                    </div>
                </div>
                <div
                    data-sticker={sticker}
                    className="flex h-72 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface p-3 data-[sticker=true]:h-[min(42dvh,420px)] [@media(min-height:900px)]:h-96"
                >
                    {sheetBlocked && (
                        <Empty className="h-full">
                            <EmptyHeader>
                                <EmptyMedia>
                                    <ScanLine className="size-8" />
                                </EmptyMedia>
                                <EmptyTitle>
                                    {unavailable ? 'Chưa có tem để in' : 'Chưa thể xếp tem'}
                                </EmptyTitle>
                                <EmptyDescription>
                                    {unavailable ? (
                                        <>
                                            Phiên bản {data.versionNo} chưa có trang dùng marker
                                            Bookaria. Trang dùng ảnh nhận diện riêng không tạo tem
                                            rời.
                                        </>
                                    ) : (
                                        stickerError
                                    )}
                                </EmptyDescription>
                            </EmptyHeader>
                        </Empty>
                    )}
                    <svg
                        ref={svg}
                        data-empty={sheetBlocked}
                        aria-hidden={sheetBlocked}
                        viewBox={`${-finiteMargin} ${-finiteMargin} ${width + finiteMargin * 2} ${height + finiteMargin * 2}`}
                        className="size-full select-none data-[empty=true]:hidden"
                        aria-label={
                            sticker
                                ? `Bản xem trước tờ tem ${sheetIndex + 1}`
                                : isBlankCoverBack
                                  ? 'Bản xem trước trang trắng mặt sau bìa'
                                  : `Bản xem trước bố cục ${page ? `trang ${data.pages.findIndex((p) => p.pageId === page.pageId) + 1}` : 'bìa'}`
                        }
                    >
                        <rect
                            x={-finiteMargin}
                            y={-finiteMargin}
                            width={width + finiteMargin * 2}
                            height={height + finiteMargin * 2}
                            fill="white"
                        />
                        {!sticker && cropMarks && (
                            <g stroke="#626262" strokeWidth={0.35} pointerEvents="none">
                                {[0, width].map((x) => (
                                    <g key={`cx-${x}`}>
                                        <line x1={x} y1={-3} x2={x} y2={-1} />
                                        <line x1={x} y1={height + 1} x2={x} y2={height + 3} />
                                    </g>
                                ))}
                                {[0, height].map((y) => (
                                    <g key={`cy-${y}`}>
                                        <line x1={-3} y1={y} x2={-1} y2={y} />
                                        <line x1={width + 1} y1={y} x2={width + 3} y2={y} />
                                    </g>
                                ))}
                            </g>
                        )}
                        <rect
                            width={width}
                            height={height}
                            fill="white"
                            stroke="#858585"
                            strokeWidth={0.4}
                        />
                        {!sticker && !isBlankCoverBack && (
                            <rect
                                x={12}
                                y={12}
                                width={Math.max(0, width - 24)}
                                height={Math.max(0, height - 24)}
                                fill="none"
                                stroke="#94a3b8"
                                strokeDasharray="2 2"
                                strokeWidth={0.35}
                                pointerEvents="none"
                            />
                        )}
                        {isBlankCoverBack && (
                            <g fontFamily="sans-serif" textAnchor="middle" pointerEvents="none">
                                <text
                                    x={width / 2}
                                    y={height / 2 - 4}
                                    fontSize={6}
                                    fill="#60646c"
                                    fontWeight="600"
                                >
                                    Trang trắng (mặt trong bìa)
                                </text>
                                <text x={width / 2} y={height / 2 + 5} fontSize={4} fill="#858993">
                                    Chỉ hiển thị chú thích khi xem trước — in ra giấy trắng hoàn
                                    toàn
                                </text>
                            </g>
                        )}
                        {page && !sticker && !failedImages.includes(page.imageUrl) && (
                            <image
                                href={page.imageUrl}
                                width={width}
                                height={height}
                                preserveAspectRatio="none"
                                onError={() => failImage(page.imageUrl)}
                            />
                        )}
                        {index === -1 &&
                            !sticker &&
                            (data.coverUrl ? (
                                <image
                                    href={data.coverUrl}
                                    width={width}
                                    height={height}
                                    preserveAspectRatio="xMidYMid meet"
                                    onError={() => {
                                        if (data.coverUrl) failImage(data.coverUrl);
                                    }}
                                />
                            ) : (
                                <image
                                    href="/brand/bookaria-symbol.svg"
                                    x={width * 0.3}
                                    y={(height - (width * 0.4 * 256) / 506) / 2}
                                    width={width * 0.4}
                                    height={(width * 0.4 * 256) / 506}
                                />
                            ))}
                        {marker && (
                            <>
                                <image
                                    href={marker.imageUrl}
                                    x={marker.xMm}
                                    y={height - marker.yMm - marker.sizeMm}
                                    width={marker.sizeMm}
                                    height={marker.sizeMm}
                                    onError={() => failImage(marker.imageUrl)}
                                />
                                <rect
                                    x={marker.xMm}
                                    y={height - marker.yMm - marker.sizeMm}
                                    width={marker.sizeMm}
                                    height={marker.sizeMm}
                                    fill="none"
                                    stroke="#252525"
                                    strokeWidth={0.3}
                                />
                            </>
                        )}
                        {sticker && sheet && (
                            <g fontFamily="sans-serif" fill="#14171a">
                                {(() => {
                                    const pt = (size: number) => (size * 25.4) / 72;
                                    const qc = sheetStyle.qrCard;
                                    const qrCenter = qc.xMm + qc.widthMm / 2;
                                    const sb = sheetStyle.scaleBar;
                                    const cutBox = (
                                        x: number,
                                        y: number,
                                        w: number,
                                        h: number,
                                        keyPrefix: string,
                                    ) => {
                                        const t = 2;
                                        return (
                                            <g key={keyPrefix}>
                                                <rect
                                                    x={x}
                                                    y={y}
                                                    width={w}
                                                    height={h}
                                                    fill="white"
                                                    stroke="#7d8590"
                                                    strokeWidth={0.18}
                                                    strokeDasharray="1.4 1"
                                                />
                                                <g stroke="#2c3138" strokeWidth={0.23}>
                                                    <line x1={x} y1={y} x2={x + t} y2={y} />
                                                    <line x1={x} y1={y} x2={x} y2={y + t} />
                                                    <line x1={x + w - t} y1={y} x2={x + w} y2={y} />
                                                    <line x1={x + w} y1={y} x2={x + w} y2={y + t} />
                                                    <line x1={x} y1={y + h} x2={x + t} y2={y + h} />
                                                    <line x1={x} y1={y + h - t} x2={x} y2={y + h} />
                                                    <line
                                                        x1={x + w - t}
                                                        y1={y + h}
                                                        x2={x + w}
                                                        y2={y + h}
                                                    />
                                                    <line
                                                        x1={x + w}
                                                        y1={y + h - t}
                                                        x2={x + w}
                                                        y2={y + h}
                                                    />
                                                </g>
                                            </g>
                                        );
                                    };
                                    const step = (
                                        num: string,
                                        cx: number,
                                        cy: number,
                                        label: string,
                                    ) => (
                                        <g key={`step-${num}`}>
                                            <circle cx={cx} cy={cy} r={2.1} fill="#1c2026" />
                                            <text
                                                x={cx}
                                                y={cy + 0.82}
                                                fontSize={pt(6.5)}
                                                fill="white"
                                                textAnchor="middle"
                                            >
                                                {num}
                                            </text>
                                            <text
                                                x={cx + 3.6}
                                                y={cy + 0.95}
                                                fontSize={pt(8)}
                                                fill="#14171a"
                                            >
                                                {label}
                                            </text>
                                        </g>
                                    );
                                    return (
                                        <>
                                            <image
                                                href="/brand/bookaria-symbol.svg"
                                                x={14}
                                                y={13.2}
                                                width={14.1}
                                                height={6.6}
                                            />
                                            <text x={30.5} y={18.8} fontSize={pt(13)}>
                                                Bookaria
                                            </text>
                                            <line
                                                x1={55.5}
                                                y1={13.5}
                                                x2={55.5}
                                                y2={19.5}
                                                stroke="#dce0e6"
                                                strokeWidth={0.18}
                                            />
                                            <rect
                                                x={59}
                                                y={13.6}
                                                width={30.5}
                                                height={5.6}
                                                rx={0.8}
                                                fill="#f3f4f6"
                                                stroke="#dde1e7"
                                                strokeWidth={0.16}
                                            />
                                            <text
                                                x={74.25}
                                                y={17.3}
                                                fontSize={pt(6.8)}
                                                fill="#575e68"
                                                textAnchor="middle"
                                            >
                                                TỜ TEM MARKER AR
                                            </text>
                                            <foreignObject x={14} y={24.5} width={132} height={15}>
                                                <div
                                                    className="line-clamp-2 break-words text-left text-[#14171a]"
                                                    style={{
                                                        fontSize: `${pt(13)}px`,
                                                        lineHeight: 1.28,
                                                    }}
                                                    title={data.title}
                                                >
                                                    {data.title}
                                                </div>
                                            </foreignObject>
                                            {step('1', 16.1, 47.2, 'Cắt theo nét đứt')}
                                            {step('2', 64.1, 47.2, 'Dán QR lên bìa sách')}
                                            {step(
                                                '3',
                                                16.1,
                                                54,
                                                'Dán từng tem marker vào đúng số trang tương ứng',
                                            )}

                                            <rect
                                                x={qc.xMm}
                                                y={qc.yMm}
                                                width={qc.widthMm}
                                                height={qc.heightMm}
                                                fill="#f6f7f9"
                                                stroke="#dde1e7"
                                                strokeWidth={0.16}
                                            />
                                            {cutBox(
                                                sheetStyle.qrFrame.xMm,
                                                sheetStyle.qrFrame.yMm,
                                                sheetStyle.qrFrame.widthMm,
                                                sheetStyle.qrFrame.heightMm,
                                                'qr-cut',
                                            )}
                                            {qrUrl && !failedImages.includes(qrUrl) ? (
                                                <image
                                                    href={qrUrl}
                                                    x={sheetStyle.qr.xMm}
                                                    y={sheetStyle.qr.yMm}
                                                    width={sheetStyle.qr.sizeMm}
                                                    height={sheetStyle.qr.sizeMm}
                                                    onError={() => failImage(qrUrl)}
                                                />
                                            ) : (
                                                <text
                                                    x={qrCenter}
                                                    y={33}
                                                    fontSize={pt(7.5)}
                                                    fill="#575e68"
                                                    textAnchor="middle"
                                                >
                                                    QR sách trong PDF
                                                </text>
                                            )}
                                            <text
                                                x={qrCenter}
                                                y={53.7}
                                                fontSize={pt(7.5)}
                                                textAnchor="middle"
                                            >
                                                QR mở sách
                                            </text>
                                            <text
                                                x={qrCenter}
                                                y={57.3}
                                                fontSize={pt(6.5)}
                                                fill="#575e68"
                                                textAnchor="middle"
                                            >
                                                Cắt &amp; dán lên bìa
                                            </text>

                                            <line
                                                x1={sheetStyle.marginMm}
                                                y1={sheetStyle.headerDividerYMm}
                                                x2={sheetStyle.widthMm - sheetStyle.marginMm}
                                                y2={sheetStyle.headerDividerYMm}
                                                stroke="#dce0e6"
                                                strokeWidth={0.16}
                                            />

                                            {sheet.items.map((item) => {
                                                const stripTop =
                                                    item.imageYMm +
                                                    item.sizeMm +
                                                    sheetStyle.cutMarginMm;
                                                const stripCenterY =
                                                    stripTop +
                                                    (item.yMm + item.heightMm - stripTop) / 2;
                                                const pageLabel = `Trang ${item.pageNumber}`;
                                                const badgeWidth = Math.max(
                                                    15,
                                                    pageLabel.length * 1.4 + 4.4,
                                                );
                                                return (
                                                    <g key={item.pageId}>
                                                        <rect
                                                            x={item.xMm}
                                                            y={item.yMm}
                                                            width={item.widthMm}
                                                            height={item.heightMm}
                                                            fill="#f6f7f9"
                                                            stroke="#dde1e7"
                                                            strokeWidth={0.16}
                                                        />
                                                        {cutBox(
                                                            item.imageXMm - sheetStyle.cutMarginMm,
                                                            item.imageYMm - sheetStyle.cutMarginMm,
                                                            item.sizeMm +
                                                                2 * sheetStyle.cutMarginMm,
                                                            item.sizeMm +
                                                                2 * sheetStyle.cutMarginMm,
                                                            `cut-${item.pageId}`,
                                                        )}
                                                        <image
                                                            href={item.imageUrl}
                                                            x={item.imageXMm}
                                                            y={item.imageYMm}
                                                            width={item.sizeMm}
                                                            height={item.sizeMm}
                                                            onError={() => failImage(item.imageUrl)}
                                                        />
                                                        <rect
                                                            x={item.xMm + 4}
                                                            y={stripCenterY - 2.7}
                                                            width={badgeWidth}
                                                            height={5.4}
                                                            fill="#1c2026"
                                                        />
                                                        <text
                                                            x={item.xMm + 4 + badgeWidth / 2}
                                                            y={stripCenterY + 0.95}
                                                            textAnchor="middle"
                                                            fontSize={pt(7.5)}
                                                            fill="white"
                                                        >
                                                            {pageLabel}
                                                        </text>
                                                        <text
                                                            x={item.xMm + item.widthMm - 4}
                                                            y={stripCenterY + 0.9}
                                                            textAnchor="end"
                                                            fontSize={pt(7.2)}
                                                            fill="#575e68"
                                                        >
                                                            #{item.markerNumber} ·{' '}
                                                            {Number(item.sizeMm.toFixed(1))} mm
                                                        </text>
                                                    </g>
                                                );
                                            })}

                                            <line
                                                x1={sheetStyle.marginMm}
                                                y1={sheetStyle.footerDividerYMm}
                                                x2={sheetStyle.widthMm - sheetStyle.marginMm}
                                                y2={sheetStyle.footerDividerYMm}
                                                stroke="#dce0e6"
                                                strokeWidth={0.16}
                                            />
                                            <text
                                                x={sb.xMm}
                                                y={284.2}
                                                fontSize={pt(6.8)}
                                                fill="#575e68"
                                            >
                                                Thước kiểm tra 50 mm (in 100%)
                                            </text>
                                            <line
                                                x1={sb.xMm}
                                                y1={sb.yMm}
                                                x2={sb.xMm + sb.widthMm}
                                                y2={sb.yMm}
                                                stroke="#1c2026"
                                                strokeWidth={0.2}
                                            />
                                            {[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map(
                                                (offset) => {
                                                    const tickH =
                                                        offset === 0 || offset === sb.widthMm
                                                            ? 2.6
                                                            : offset % 10 === 0
                                                              ? 2
                                                              : 1.2;
                                                    return (
                                                        <line
                                                            key={`tick-${offset}`}
                                                            x1={sb.xMm + offset}
                                                            y1={sb.yMm - tickH}
                                                            x2={sb.xMm + offset}
                                                            y2={sb.yMm}
                                                            stroke="#1c2026"
                                                            strokeWidth={0.16}
                                                        />
                                                    );
                                                },
                                            )}
                                            <text
                                                x={sb.xMm}
                                                y={291.6}
                                                fontSize={pt(6)}
                                                fill="#575e68"
                                            >
                                                0
                                            </text>
                                            <text
                                                x={sb.xMm + sb.widthMm / 2}
                                                y={291.6}
                                                fontSize={pt(6)}
                                                fill="#575e68"
                                                textAnchor="middle"
                                            >
                                                25
                                            </text>
                                            <text
                                                x={sb.xMm + sb.widthMm}
                                                y={291.6}
                                                fontSize={pt(6)}
                                                fill="#575e68"
                                                textAnchor="end"
                                            >
                                                50 mm
                                            </text>
                                            <text
                                                x={sheetStyle.widthMm - sheetStyle.marginMm}
                                                y={285}
                                                fontSize={pt(7.5)}
                                                textAnchor="end"
                                            >
                                                In 100% / Actual size · Không chọn Fit to page
                                            </text>
                                            <text
                                                x={sheetStyle.widthMm - sheetStyle.marginMm}
                                                y={290.2}
                                                fontSize={pt(7.5)}
                                                fill="#575e68"
                                                textAnchor="end"
                                            >
                                                Phiên bản {data.versionNo} · Tờ {sheetIndex + 1}/
                                                {sheets.length} · {sheet.items.length} tem
                                            </text>
                                        </>
                                    );
                                })()}
                            </g>
                        )}
                        {qr &&
                            [qr.xMm, qr.yMm, qr.sizeMm].every(Number.isFinite) &&
                            qr.sizeMm > 0 && (
                                <g>
                                    <rect
                                        x={qr.xMm}
                                        y={height - qr.yMm - qr.sizeMm}
                                        width={qr.sizeMm}
                                        height={qr.sizeMm}
                                        fill="white"
                                    />
                                    {qrUrl && !failedImages.includes(qrUrl) ? (
                                        <image
                                            href={qrUrl}
                                            x={qr.xMm}
                                            y={height - qr.yMm - qr.sizeMm}
                                            width={qr.sizeMm}
                                            height={qr.sizeMm}
                                            onError={() => failImage(qrUrl)}
                                        />
                                    ) : (
                                        <text
                                            x={qr.xMm + qr.sizeMm / 2}
                                            y={height - qr.yMm - qr.sizeMm / 2}
                                            textAnchor="middle"
                                            fontSize={5}
                                        >
                                            QR
                                        </text>
                                    )}
                                    {/* biome-ignore lint/a11y/useSemanticElements: SVG drag handle must remain in page coordinates; keyboard arrows and numeric inputs provide equivalent controls. */}
                                    <rect
                                        role="button"
                                        tabIndex={disabled ? -1 : 0}
                                        aria-label="Di chuyển QR trên bản in"
                                        aria-describedby="print-qr-help"
                                        x={qr.xMm}
                                        y={height - qr.yMm - qr.sizeMm}
                                        width={qr.sizeMm}
                                        height={qr.sizeMm}
                                        fill="transparent"
                                        stroke={currentIssue ? '#a42b22' : '#252525'}
                                        strokeWidth={0.8}
                                        strokeDasharray="2 1"
                                        className="cursor-move touch-none focus:outline-none focus-visible:stroke-[1.8] focus-visible:stroke-[var(--focus-color)]"
                                        onPointerDown={start}
                                        onPointerMove={move}
                                        onPointerUp={end}
                                        onPointerCancel={end}
                                        onLostPointerCapture={end}
                                        onKeyDown={(e) => {
                                            if (
                                                !disabled &&
                                                [
                                                    'ArrowLeft',
                                                    'ArrowRight',
                                                    'ArrowUp',
                                                    'ArrowDown',
                                                ].includes(e.key)
                                            ) {
                                                e.preventDefault();
                                                const step = e.shiftKey ? 5 : 1;
                                                changeQr(
                                                    clampQrPosition(
                                                        qr,
                                                        qr.xMm +
                                                            (e.key === 'ArrowLeft'
                                                                ? -step
                                                                : e.key === 'ArrowRight'
                                                                  ? step
                                                                  : 0),
                                                        qr.yMm +
                                                            (e.key === 'ArrowDown'
                                                                ? -step
                                                                : e.key === 'ArrowUp'
                                                                  ? step
                                                                  : 0),
                                                    ),
                                                );
                                            }
                                        }}
                                    />
                                    {!disabled &&
                                        (
                                            [
                                                {
                                                    corner: 'nw',
                                                    cx: qr.xMm,
                                                    cy: height - qr.yMm - qr.sizeMm,
                                                    cursor: 'cursor-nwse-resize',
                                                    label: 'Đổi kích thước QR từ góc trên trái',
                                                },
                                                {
                                                    corner: 'ne',
                                                    cx: qr.xMm + qr.sizeMm,
                                                    cy: height - qr.yMm - qr.sizeMm,
                                                    cursor: 'cursor-nesw-resize',
                                                    label: 'Đổi kích thước QR từ góc trên phải',
                                                },
                                                {
                                                    corner: 'sw',
                                                    cx: qr.xMm,
                                                    cy: height - qr.yMm,
                                                    cursor: 'cursor-nesw-resize',
                                                    label: 'Đổi kích thước QR từ góc dưới trái',
                                                },
                                                {
                                                    corner: 'se',
                                                    cx: qr.xMm + qr.sizeMm,
                                                    cy: height - qr.yMm,
                                                    cursor: 'cursor-nwse-resize',
                                                    label: 'Đổi kích thước QR từ góc dưới phải',
                                                },
                                            ] as const
                                        ).map(({ corner, cx, cy, cursor, label }) => {
                                            const handle = Math.max(3.6, width * 0.02);
                                            const hit = handle * 2.4;
                                            return (
                                                /* biome-ignore lint/a11y/useSemanticElements: SVG corner resize handles must stay in page mm coordinates with pointer capture and keyboard resize. */
                                                <g
                                                    key={corner}
                                                    role="button"
                                                    tabIndex={0}
                                                    aria-label={label}
                                                    aria-describedby="print-qr-help"
                                                    className={`${cursor} touch-none outline-none focus-visible:[&>.qr-handle]:stroke-[1.6] focus-visible:[&>.qr-handle]:stroke-[var(--focus-color)]`}
                                                    onPointerDown={(e) => startResize(e, corner)}
                                                    onPointerMove={move}
                                                    onPointerUp={end}
                                                    onPointerCancel={end}
                                                    onLostPointerCapture={end}
                                                    onKeyDown={(e) => {
                                                        if (
                                                            [
                                                                'ArrowLeft',
                                                                'ArrowRight',
                                                                'ArrowUp',
                                                                'ArrowDown',
                                                            ].includes(e.key)
                                                        ) {
                                                            e.preventDefault();
                                                            e.stopPropagation();
                                                            const step = e.shiftKey ? 5 : 1;
                                                            const delta =
                                                                e.key === 'ArrowRight' ||
                                                                e.key === 'ArrowDown'
                                                                    ? step
                                                                    : -step;
                                                            changeQr(
                                                                resizeQrFromCorner(
                                                                    qr,
                                                                    corner,
                                                                    delta,
                                                                ),
                                                            );
                                                        }
                                                    }}
                                                >
                                                    <rect
                                                        x={cx - hit / 2}
                                                        y={cy - hit / 2}
                                                        width={hit}
                                                        height={hit}
                                                        fill="transparent"
                                                    />
                                                    <rect
                                                        className="qr-handle"
                                                        x={cx - handle / 2}
                                                        y={cy - handle / 2}
                                                        width={handle}
                                                        height={handle}
                                                        rx={0.8}
                                                        fill="white"
                                                        stroke={
                                                            currentIssue ? '#a42b22' : '#252525'
                                                        }
                                                        strokeWidth={0.75}
                                                    />
                                                </g>
                                            );
                                        })}
                                </g>
                            )}
                    </svg>
                </div>
                <nav
                    data-empty={sheetBlocked}
                    className="flex gap-2 overflow-x-auto pb-1 data-[empty=true]:hidden"
                    aria-label="Chọn trang in"
                >
                    {!sticker && (
                        <>
                            <Button
                                size="xs"
                                variant={index === -1 ? 'default' : 'outline'}
                                onClick={() => setIndex(-1)}
                            >
                                Bìa
                            </Button>
                            {blankCoverBack && (
                                <Button
                                    size="xs"
                                    variant={index === -2 ? 'default' : 'outline'}
                                    onClick={() => setIndex(-2)}
                                >
                                    Mặt sau bìa
                                </Button>
                            )}
                        </>
                    )}
                    {sticker
                        ? sheets.map((item, i) => (
                              <Button
                                  key={item.items[0]?.pageId || i}
                                  size="xs"
                                  variant={sheetIndex === i ? 'default' : 'outline'}
                                  aria-label={`Xem tờ tem ${i + 1}`}
                                  onClick={() => setIndex(i)}
                              >
                                  Tờ {i + 1} ({item.items.length} tem)
                              </Button>
                          ))
                        : pages.map((p, i) => (
                              <Button
                                  key={p.pageId}
                                  size="xs"
                                  variant={index === i ? 'default' : 'outline'}
                                  aria-label={`Xem trang in ${data.pages.findIndex((x) => x.pageId === p.pageId) + 1}`}
                                  onClick={() => setIndex(i)}
                              >
                                  {data.pages.findIndex((x) => x.pageId === p.pageId) + 1}
                              </Button>
                          ))}
                </nav>
                {!sticker ? (
                    <p className="text-muted-foreground text-xs">
                        {blankCoverBack
                            ? `PDF gồm ${totalPdfPages} trang: Bìa, 1 trang trắng mặt sau bìa (in 2 mặt) và ${pages.length} trang nội dung.`
                            : `PDF gồm ${totalPdfPages} trang liền mạch: Bìa và ${pages.length} trang nội dung (không chèn trang trắng).`}
                    </p>
                ) : (
                    !sheetBlocked && (
                        <p className="text-muted-foreground text-xs">
                            Khổ A4 (210 × 297 mm) · Giữ đúng kích thước thật từng tem, kèm QR mở
                            sách và thước kiểm tra tỉ lệ 50 mm.
                        </p>
                    )
                )}
                {activePdf && (
                    <div className="mt-auto flex items-center justify-between gap-4 rounded-lg border border-border bg-surface px-4 py-3">
                        <div className="min-w-0">
                            <p className="m-0 truncate font-medium text-foreground text-sm">
                                {activePdf.kind === 'PRINT'
                                    ? 'Sách PDF đã tạo'
                                    : 'Tờ marker đã tạo'}
                            </p>
                            <p className="m-0 truncate text-muted-foreground text-xs">
                                {activePdf.versionNo
                                    ? `Phiên bản ${activePdf.versionNo}`
                                    : 'Bản mới nhất'}
                                {activePdf.createdAt
                                    ? ` · ${new Date(activePdf.createdAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}`
                                    : ''}
                            </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                            {onDownload && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    aria-label="Tải tệp PDF"
                                    title="Tải tệp PDF"
                                    disabled={downloading}
                                    aria-busy={downloading}
                                    onClick={async () => {
                                        setDownloading(true);
                                        try {
                                            const base = bookSlug || 'bookaria';
                                            const suffix =
                                                activePdf.kind === 'PRINT' ? 'sach' : 'marker';
                                            const ver = activePdf.versionNo
                                                ? `-v${activePdf.versionNo}`
                                                : '';
                                            await onDownload(
                                                activePdf.url,
                                                `${base}-${suffix}${ver}.pdf`,
                                            );
                                        } finally {
                                            setDownloading(false);
                                        }
                                    }}
                                >
                                    {downloading ? <Spinner /> : <Download />}
                                </Button>
                            )}
                            <PdfReaderButton
                                url={activePdf.url}
                                title={activePdf.kind === 'PRINT' ? 'Sách PDF' : 'Tờ marker'}
                            />
                        </div>
                    </div>
                )}
            </div>
            <div className="flex min-w-0 flex-col gap-4 border-border border-t pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5">
                <div className="flex flex-col gap-2">
                    <Button
                        disabled={disabled || invalid || previewBroken}
                        onClick={() => {
                            setError(null);
                            onExport(
                                {
                                    kind,
                                    qrMode: 'COVER_ONLY',
                                    bleedMm: 0,
                                    blankCoverBack: sticker ? false : blankCoverBack,
                                    cropMarks: sticker ? false : cropMarks,
                                    versionId: data.versionId,
                                    qrPlacements: sticker ? [] : activePlacements,
                                },
                                data.versionNo,
                            );
                        }}
                    >
                        <Printer data-icon="inline-start" />
                        Tạo PDF
                    </Button>
                    {!sheetBlocked && (
                        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-muted-foreground text-xs leading-relaxed">
                            {sticker ? (
                                <>
                                    <span className="font-medium text-foreground">
                                        {sheets.length} tờ A4
                                    </span>{' '}
                                    · {stickerPages.length} tem + QR bìa
                                </>
                            ) : (
                                <>
                                    <span className="font-medium text-foreground">
                                        {totalPdfPages} trang PDF
                                    </span>{' '}
                                    · {Number(outputWidth.toFixed(1))} ×{' '}
                                    {Number(outputHeight.toFixed(1))} mm
                                    {cropMarks ? ' · Có dấu cắt' : ' · Đúng khổ sách'}
                                </>
                            )}
                        </div>
                    )}
                </div>
                <FieldGroup className="grid grid-cols-1 gap-3">
                    <Field>
                        <FieldLabel htmlFor="visual-print-kind">Tài liệu</FieldLabel>
                        <FormSelect
                            id="visual-print-kind"
                            value={kind}
                            disabled={disabled}
                            onValueChange={(v) => {
                                setKind(v as typeof kind);
                                setIndex(v === 'PRINT' ? -1 : 0);
                                setError(null);
                            }}
                            options={[
                                { value: 'PRINT', label: 'Sách PDF có marker' },
                                { value: 'MARKER_SHEET', label: 'Tờ marker để dán' },
                            ]}
                        />
                    </Field>
                </FieldGroup>
                {!sticker && (
                    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3">
                        <div className="flex items-start justify-between gap-3">
                            <label
                                htmlFor="print-duplex-blank"
                                className="m-0 flex min-w-0 cursor-pointer flex-col gap-0.5"
                            >
                                <span className="font-medium text-foreground text-xs">
                                    In 2 mặt (trang trắng sau bìa)
                                </span>
                                <span className="font-normal text-[11px] text-muted-foreground leading-snug">
                                    Chèn 1 trang trắng mặt trong bìa để trang 1 bắt đầu ở mặt phải.
                                </span>
                            </label>
                            <Switch
                                id="print-duplex-blank"
                                size="sm"
                                checked={blankCoverBack}
                                disabled={disabled}
                                onCheckedChange={(checked) => {
                                    setBlankCoverBack(checked);
                                    if (!checked && index === -2) setIndex(-1);
                                }}
                            />
                        </div>
                        <div className="flex items-start justify-between gap-3 border-border border-t pt-3">
                            <label
                                htmlFor="print-crop-marks"
                                className="m-0 flex min-w-0 cursor-pointer flex-col gap-0.5"
                            >
                                <span className="font-medium text-foreground text-xs">
                                    Dấu cắt nhà in
                                </span>
                                <span className="font-normal text-[11px] text-muted-foreground leading-snug">
                                    Thêm lề 4 mm và dấu cắt 4 góc. Tắt khi tự in đúng khổ A4/A5.
                                </span>
                            </label>
                            <Switch
                                id="print-crop-marks"
                                size="sm"
                                checked={cropMarks}
                                disabled={disabled}
                                onCheckedChange={setCropMarks}
                            />
                        </div>
                    </div>
                )}
                {qr && (
                    <div className="flex flex-col gap-3 border-border border-t pt-4">
                        <div className="flex items-center justify-between">
                            <span className="flex items-center gap-2 font-medium text-sm">
                                <Move size={16} />
                                Vị trí QR
                            </span>
                            <Button
                                variant="ghost"
                                size="icon-xs"
                                aria-label="Đặt lại vị trí QR"
                                disabled={disabled || !placements[key]}
                                onClick={() =>
                                    setPlacements((old) => {
                                        const next = { ...old };
                                        delete next[key];
                                        return next;
                                    })
                                }
                            >
                                <RotateCcw />
                            </Button>
                        </div>
                        <p id="print-qr-help" className="text-muted-foreground text-xs">
                            Kéo QR để di chuyển, kéo 4 góc để đổi cỡ (30–60 mm), hoặc dùng phím mũi
                            tên. Số đo từ mép trái và mép dưới trang.
                        </p>
                        <FieldGroup className="grid grid-cols-3 gap-2">
                            {(['xMm', 'yMm', 'sizeMm'] as const).map((field, i) => (
                                <Field key={field}>
                                    <FieldLabel htmlFor={`print-${field}`}>
                                        {['Trái (mm)', 'Dưới (mm)', 'Cạnh (mm)'][i]}
                                    </FieldLabel>
                                    <Input
                                        id={`print-${field}`}
                                        aria-label={['Trái (mm)', 'Dưới (mm)', 'Cạnh QR (mm)'][i]}
                                        type="number"
                                        min={field === 'sizeMm' ? 30 : 12}
                                        max={
                                            field === 'sizeMm'
                                                ? 60
                                                : field === 'xMm'
                                                  ? maxQrX(qr.sizeMm)
                                                  : maxQrY(qr.sizeMm)
                                        }
                                        step={0.1}
                                        disabled={disabled}
                                        value={Number.isFinite(qr[field]) ? qr[field] : ''}
                                        onChange={(e) => {
                                            const parsed =
                                                e.target.value === ''
                                                    ? Number.NaN
                                                    : Number(e.target.value);
                                            if (
                                                field === 'sizeMm' &&
                                                Number.isFinite(parsed) &&
                                                parsed >= 30 &&
                                                parsed <= 60
                                            ) {
                                                changeQr({
                                                    ...qr,
                                                    sizeMm: parsed,
                                                    xMm: Number.isFinite(qr.xMm)
                                                        ? Math.min(qr.xMm, maxQrX(parsed))
                                                        : qr.xMm,
                                                    yMm: Number.isFinite(qr.yMm)
                                                        ? Math.min(qr.yMm, maxQrY(parsed))
                                                        : qr.yMm,
                                                });
                                                return;
                                            }
                                            changeQr({
                                                ...qr,
                                                [field]: parsed,
                                            });
                                        }}
                                    />
                                </Field>
                            ))}
                        </FieldGroup>
                    </div>
                )}
                {marker && !sticker && (
                    <p className="text-muted-foreground text-xs leading-relaxed">
                        Marker #{marker.number} giữ nguyên vị trí AR.{' '}
                        <Link
                            to={`/books/${bookId}/pages/${page.pageId}`}
                            onClick={onClose}
                            className="underline underline-offset-4"
                        >
                            Chỉnh marker trong editor
                        </Link>
                        , rồi xuất bản lại.
                    </p>
                )}
                {!hasQr && !sticker && (
                    <p className="text-muted-foreground text-xs leading-relaxed">
                        {isBlankCoverBack
                            ? 'Trang trắng mặt sau bìa dùng để trang 1 bắt đầu ở mặt phải khi in 2 mặt. Chọn Bìa để chỉnh vị trí QR.'
                            : page?.markerMode === 'CUSTOM_MARKER'
                              ? 'Ảnh này dùng để nhận diện AR; không chèn QR lên ảnh.'
                              : 'Chọn bìa để điều chỉnh vị trí QR.'}
                    </p>
                )}
                {unavailable && (
                    <FieldGroup>
                        <Field>
                            <FieldLabel htmlFor="print-marker-setup-page">
                                Trang cần gắn marker
                            </FieldLabel>
                            <FormSelect
                                id="print-marker-setup-page"
                                value={setupPageId}
                                onValueChange={setSetupPageId}
                                disabled={disabled}
                                options={data.pages.map((p, i) => ({
                                    value: p.pageId,
                                    label: p.title
                                        ? `Trang ${i + 1} - ${p.title}`
                                        : `Trang ${i + 1}`,
                                }))}
                            />
                        </Field>
                        <Button asChild variant="outline" disabled={disabled || !setupPageId}>
                            <Link
                                to={`/books/${bookId}/pages/${setupPageId}`}
                                aria-disabled={disabled || !setupPageId}
                                tabIndex={disabled || !setupPageId ? -1 : undefined}
                                onClick={(event) => {
                                    if (disabled || !setupPageId) event.preventDefault();
                                    else onClose();
                                }}
                            >
                                <ScanLine data-icon="inline-start" />
                                Mở trang để gắn marker
                            </Link>
                        </Button>
                        <p className="text-muted-foreground text-xs leading-relaxed">
                            Trong editor, mở AR Marker và chọn Marker Bookaria. Lưu rồi xuất bản lại
                            sách để tạo tem. Thêm marker vào kho không tự gắn vào các trang cũ.
                        </p>
                    </FieldGroup>
                )}
                <Feedback error={error} errorMode="toast" />
                {(currentIssue || problems[0]) && (
                    <Alert tone="danger">{currentIssue || problems[0]}</Alert>
                )}
                {previewBroken && (
                    <Alert tone="warning">
                        Chưa tải được ảnh xem trước. Kiểm tra kết nối và tải lại bố cục.
                    </Alert>
                )}
                {sticker && !sheetBlocked && sheet && (
                    <div className="flex flex-col gap-3">
                        <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3">
                            <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-foreground text-xs">
                                    Tem trên tờ {sheetIndex + 1}
                                </span>
                                <span className="text-[11px] text-muted-foreground tabular-nums">
                                    {sheet.items.length} tem + QR bìa
                                </span>
                            </div>
                            <ul className="m-0 flex max-h-36 list-none flex-col gap-1.5 overflow-y-auto p-0">
                                {sheet.items.map((item) => (
                                    <li
                                        key={item.pageId}
                                        className="flex items-center justify-between gap-2 text-xs"
                                    >
                                        <span className="inline-flex items-center rounded bg-foreground px-1.5 py-0.5 font-medium text-[11px] text-background tabular-nums">
                                            Trang {item.pageNumber}
                                        </span>
                                        <span className="text-muted-foreground tabular-nums">
                                            #{item.markerNumber} · {Number(item.sizeMm.toFixed(1))}{' '}
                                            mm
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface p-3 text-muted-foreground text-xs leading-relaxed">
                            <span className="font-medium text-foreground">
                                Mẹo in &amp; dán chuẩn AR
                            </span>
                            <ul className="m-0 list-disc space-y-1 pl-4 text-[11px]">
                                <li>In 100% / Actual size (không chọn Fit to page).</li>
                                <li>Đối chiếu thước 50 mm ở góc trái dưới trước khi cắt.</li>
                                <li>
                                    Cắt theo khung nét đứt; nội dung AR tự theo vị trí dán tem trên
                                    trang.
                                </li>
                            </ul>
                        </div>
                    </div>
                )}
                {!sticker && !sheetBlocked && (
                    <p className="text-muted-foreground text-xs">
                        Thay đổi chỉ áp dụng cho tệp PDF này. In 100% / Actual size, không Fit to
                        page.
                    </p>
                )}
            </div>
        </div>
    );
}
