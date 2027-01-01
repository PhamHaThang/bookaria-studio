import { Upload } from 'lucide-react';
import type { AiServiceFlags } from '@/shared/lib/ai-services';
import { cn } from '@/shared/lib/cn';
import { Badge } from '@/shared/ui/primitives/badge';
import { Button } from '@/shared/ui/primitives/button';
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from '@/shared/ui/primitives/empty';

const notices = {
    narration: {
        title: 'Tạo giọng đọc đang bảo trì',
        description: 'Bạn vẫn có thể dùng âm thanh đã lưu hoặc tải lên tệp MP3, WAV từ máy.',
        uploadLabel: 'Tải tệp âm thanh',
    },
    model3d: {
        title: 'Tạo 3D từ ảnh đang bảo trì',
        description: 'Bạn vẫn có thể dùng mô hình đã lưu hoặc tải lên tệp GLB, GLTF từ máy.',
        uploadLabel: 'Tải tệp 3D',
    },
    assistant: {
        title: 'Trợ lý Boki đang bảo trì',
        description:
            'Bạn vẫn có thể chỉnh sửa trang và tạo tương tác bằng các công cụ trong Studio.',
        uploadLabel: null,
    },
} satisfies Record<
    keyof AiServiceFlags,
    { title: string; description: string; uploadLabel: string | null }
>;

export function MaintenanceBadge({ className }: { className?: string }) {
    return (
        <Badge variant="warning" className={cn('px-2 py-0.5 font-medium text-xs', className)}>
            Bảo trì
        </Badge>
    );
}

export function ServiceMaintenanceNotice({
    service,
    onUpload,
    onClose,
    variant = 'panel',
}: {
    service: keyof AiServiceFlags;
    onUpload?: () => void;
    onClose?: () => void;
    variant?: 'panel' | 'inline';
}) {
    const { title, description, uploadLabel } = notices[service];
    const image = `/images/maintenance/${service}.webp`;
    if (variant === 'inline') {
        return (
            <div
                role="status"
                className="flex shrink-0 items-center gap-3 border-border border-t px-4 py-3"
            >
                <img src={image} alt="" width={60} height={40} className="shrink-0" />
                <p className="m-0 text-muted-foreground text-xs leading-relaxed">
                    Boki đang bảo trì. Bạn có thể xem lại cuộc trò chuyện và chỉnh sửa trực tiếp
                    trên trang.
                </p>
            </div>
        );
    }

    return (
        <Empty className="min-h-0 justify-start gap-5 overflow-y-auto px-5 py-6 sm:px-8 sm:py-8">
            <EmptyHeader className="my-auto max-w-[38ch] gap-2">
                <EmptyMedia className="mb-2">
                    <img
                        src={image}
                        alt=""
                        width={600}
                        height={400}
                        className="h-auto w-[clamp(144px,29dvh,224px)] object-contain"
                    />
                </EmptyMedia>
                <EmptyTitle className="text-lg leading-snug">
                    <h3 className="m-0">{title}</h3>
                </EmptyTitle>
                <EmptyDescription className="text-sm leading-relaxed">
                    {description}
                </EmptyDescription>
                <EmptyContent className="mt-3 flex-row flex-wrap justify-center gap-2">
                    {uploadLabel && onUpload && (
                        <Button onClick={onUpload}>
                            <Upload data-icon="inline-start" aria-hidden="true" />
                            {uploadLabel}
                        </Button>
                    )}
                    {onClose && (
                        <Button variant={onUpload ? 'ghost' : 'outline'} onClick={onClose}>
                            {service === 'assistant' ? 'Về trình biên tập' : 'Đóng'}
                        </Button>
                    )}
                </EmptyContent>
            </EmptyHeader>
        </Empty>
    );
}
