import { cn } from '@/shared/lib/cn';
import { EmptyMedia } from './primitives/empty';

export type BokiScene = 'missing' | 'search' | 'books' | 'assets' | 'offline' | 'trash' | 'access';

export function BokiIllustration({ scene, className }: { scene: BokiScene; className?: string }) {
    return (
        <EmptyMedia className="mb-0 max-w-full">
            <img
                src={`/images/states/${scene}.webp`}
                alt=""
                width={scene === 'missing' ? 960 : 600}
                height={scene === 'missing' ? 640 : 400}
                className={cn('h-auto w-40 max-w-full object-contain sm:w-48', className)}
            />
        </EmptyMedia>
    );
}
