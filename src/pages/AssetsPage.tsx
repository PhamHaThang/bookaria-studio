import { Box, Download, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { SketchfabImportModal } from '@/features/admin/components/SketchfabImportModal';
import { libraryAssetLocation } from '@/features/assets/model/search';
import { AssetCatalog } from '@/features/assets/ui/AssetCatalog';
import { NarrationGenerator } from '@/features/assets/ui/NarrationGenerator';
import { useAuth } from '@/features/auth';
import { aiServices } from '@/shared/lib/ai-services';
import { Button } from '@/shared/ui/Button';
import { MaintenanceBadge } from '@/shared/ui/ServiceMaintenanceNotice';
import { StudioPageHeader } from '@/shared/ui/StudioPageHeader';

export function AssetsPage() {
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const { user } = useAuth();
    const [sketchfabOpen, setSketchfabOpen] = useState(false);
    if (params.get('scope') === 'library')
        return <Navigate to={libraryAssetLocation(params)} replace />;
    return (
        <>
            <StudioPageHeader
                title="Tài nguyên của tôi"
                description="Quản lý hình ảnh, âm thanh, video và mô hình 3D dùng trong sách."
                actions={
                    <>
                        <NarrationGenerator
                            key={user?.id}
                            onSaved={() => setParams({ type: 'AUDIO' }, { replace: true })}
                            onUploadFallback={() =>
                                navigate({ pathname: '/assets/upload', search: 'type=AUDIO' })
                            }
                        />
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setSketchfabOpen(true)}
                            aria-haspopup="dialog"
                        >
                            <Download data-icon="inline-start" aria-hidden="true" />
                            Nhập từ Sketchfab
                        </Button>
                        <Button variant="outline" asChild>
                            <Link
                                to={{ pathname: '/assets/generate-3d', search: params.toString() }}
                                aria-haspopup="dialog"
                                aria-label={
                                    aiServices.model3d
                                        ? 'Tạo 3D từ ảnh'
                                        : 'Tạo 3D từ ảnh (Đang bảo trì)'
                                }
                            >
                                <Box data-icon="inline-start" aria-hidden="true" />
                                Tạo 3D từ ảnh
                                {!aiServices.model3d && <MaintenanceBadge className="ml-1" />}
                            </Link>
                        </Button>
                        <Button asChild>
                            <Link
                                to={{ pathname: '/assets/upload', search: params.toString() }}
                                aria-haspopup="dialog"
                            >
                                <Plus data-icon="inline-start" aria-hidden="true" />
                                Tải tài nguyên
                            </Link>
                        </Button>
                    </>
                }
            />
            <AssetCatalog scope="mine" />
            {sketchfabOpen && (
                <SketchfabImportModal
                    isOpen
                    mode="personal"
                    onClose={() => setSketchfabOpen(false)}
                    onImportQueued={() => setParams({ type: 'MODEL' }, { replace: true })}
                />
            )}
        </>
    );
}
