import { Box, FileImage, Film, Music2, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Spinner } from '@/shared/ui/primitives/spinner';
import type { Asset } from '../../../shared/contracts/dto.schema';
import { cn } from '../../../shared/lib/cn';

const icons = { MODEL: Box, IMAGE: FileImage, AUDIO: Music2, VIDEO: Film };
export function AssetThumbnail({
    asset,
    variant = 'compact',
    className,
}: {
    asset: Asset;
    variant?: 'compact' | 'card';
    className?: string;
}) {
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    const Icon = icons[asset.type];
    const originalImage = asset.type === 'IMAGE' && asset.status === 'READY' ? asset.url : null;
    // Legacy square variants omit part of the image. New uploads have an asset-preview variant.
    const legacySquare =
        variant === 'card' &&
        originalImage &&
        asset.thumbnailUrl &&
        /\/derived\/v\d+\/[a-f0-9]{64}\/thumbnail\.jpg(?:[?#]|$)/i.test(asset.thumbnailUrl);
    const url = legacySquare ? originalImage : asset.thumbnailUrl || originalImage;
    const isFullBleedModel =
        asset.type === 'MODEL' &&
        (Boolean(asset.meta?.sketchfabUid) ||
            Boolean(
                asset.sourceUrl &&
                    /(?:^|\/\/)(?:[^/]+\.)?sketchfab\.com(?:\/|$)/i.test(asset.sourceUrl),
            ));
    const fillCardFrame = asset.type === 'IMAGE' || asset.type === 'VIDEO' || isFullBleedModel;
    const cardSurface =
        asset.status === 'FAILED' || !url || url === failedUrl ? 'bg-muted/40' : 'bg-surface';
    return (
        <span
            className={cn(
                'asset-thumbnail relative grid place-items-center overflow-hidden',
                variant === 'card'
                    ? `h-full w-full ${cardSurface} text-muted-foreground`
                    : 'size-16 rounded-[var(--radius-md)] bg-[var(--bg-cover)] text-[var(--text-cover)] max-[540px]:row-span-2 max-[540px]:size-12',
                className,
            )}
            aria-hidden="true"
        >
            {asset.status === 'FAILED' ? (
                <TriangleAlert
                    size={variant === 'card' ? 32 : 28}
                    className="text-danger-foreground"
                    aria-hidden="true"
                />
            ) : url && url !== failedUrl ? (
                <>
                    <img
                        src={url}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className={cn(
                            'size-full min-h-0 min-w-0',
                            variant === 'card'
                                ? fillCardFrame
                                    ? 'object-cover'
                                    : 'object-contain p-2'
                                : 'object-cover',
                            asset.status === 'PROCESSING' && 'opacity-75',
                        )}
                        onError={() => setFailedUrl(url)}
                    />
                    {asset.status === 'PROCESSING' && (
                        <span
                            className={cn(
                                'grid place-items-center',
                                variant === 'card'
                                    ? 'absolute right-2 bottom-2 rounded-full bg-surface/90 p-1.5 shadow-sm ring-1 ring-border'
                                    : 'absolute inset-0 bg-background/45',
                            )}
                        >
                            <Spinner
                                className={variant === 'card' ? 'size-4' : 'size-5'}
                                aria-hidden="true"
                            />
                        </span>
                    )}
                </>
            ) : asset.status === 'PROCESSING' ? (
                <Spinner className={variant === 'card' ? 'size-8' : 'size-6'} aria-hidden="true" />
            ) : (
                <Icon size={variant === 'card' ? 32 : 28} />
            )}
        </span>
    );
}
