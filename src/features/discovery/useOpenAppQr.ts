import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { viewerAppUrl } from './api';

export function useOpenAppQr(enabled = true) {
    const [copied, setCopied] = useState(false);
    const url = viewerAppUrl();

    const qr = useQuery({
        queryKey: ['discovery', 'open-app-qr', url],
        queryFn: async () => {
            const { toDataURL } = await import('qrcode');
            return toDataURL(url, {
                width: 384,
                margin: 3,
                errorCorrectionLevel: 'M',
                color: { dark: '#111111', light: '#ffffff' },
            });
        },
        enabled,
        staleTime: Number.POSITIVE_INFINITY,
        networkMode: 'always',
        retry: false,
    });

    useEffect(() => {
        if (!copied) return;
        const timer = setTimeout(() => setCopied(false), 2000);
        return () => clearTimeout(timer);
    }, [copied]);

    async function copyLink() {
        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            toast.success('Đã sao chép liên kết ứng dụng.');
        } catch {
            toast.error('Không sao chép được liên kết.');
        }
    }

    return { url, qr, copied, copyLink };
}
