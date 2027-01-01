import { Link } from 'react-router-dom';
import { Button } from '@/shared/ui/Button';
import { PageMessage } from '@/shared/ui/PageMessage';

export function NotFoundPage() {
    return (
        <PageMessage
            scene="missing"
            title="Không tìm thấy trang"
            description="Liên kết có thể đã thay đổi hoặc trang đã được gỡ."
            className="py-0 sm:py-0"
        >
            <Button asChild>
                <Link to="/">Về trang chủ</Link>
            </Button>
            <Button variant="secondary" asChild>
                <Link to="/library">Khám phá sách</Link>
            </Button>
        </PageMessage>
    );
}
