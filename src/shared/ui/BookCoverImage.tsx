import { useState } from 'react';
import { cn } from '@/shared/lib/cn';

/** Missing or unreachable book covers share the same white Bookaria cover. */
export function BookCoverImage({
    url,
    alt = '',
    loading = 'lazy',
    className,
}: {
    url?: string | null;
    alt?: string;
    loading?: 'lazy' | 'eager';
    className?: string;
}) {
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    const fallback = !url || failedUrl === url;
    return (
        <img
            src={fallback ? '/brand/bookaria-cover.svg' : url}
            alt={alt}
            width={fallback ? 600 : undefined}
            height={fallback ? 800 : undefined}
            loading={loading}
            decoding="async"
            referrerPolicy="no-referrer"
            className={cn('size-full min-h-0 min-w-0 bg-transparent object-contain', className)}
            onError={() => {
                if (url) setFailedUrl(url);
            }}
        />
    );
}
