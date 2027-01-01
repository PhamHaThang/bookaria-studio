import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { BokiIllustration, type BokiScene } from './BokiIllustration';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from './primitives/empty';

export function PageMessage({
    scene,
    title,
    description,
    children,
    className,
}: {
    scene: BokiScene;
    title: string;
    description?: ReactNode;
    children: ReactNode;
    className?: string;
}) {
    return (
        <Empty className={cn('mx-auto max-w-xl gap-6 px-0 py-8 sm:py-12', className)}>
            <EmptyHeader className="max-w-full gap-3">
                <BokiIllustration
                    scene={scene}
                    className={
                        scene === 'missing'
                            ? 'w-[clamp(220px,42dvh,380px)] sm:w-[clamp(260px,45dvh,400px)]'
                            : 'w-48 sm:w-60'
                    }
                />
                <EmptyTitle>
                    <h1 className="m-0 text-2xl tracking-tight sm:text-3xl">{title}</h1>
                </EmptyTitle>
                {description && (
                    <EmptyDescription className="wrap-anywhere max-w-[48ch] text-sm sm:text-base">
                        {description}
                    </EmptyDescription>
                )}
            </EmptyHeader>
            <EmptyContent className="max-w-none flex-row flex-wrap justify-center gap-3">
                {children}
            </EmptyContent>
        </Empty>
    );
}
