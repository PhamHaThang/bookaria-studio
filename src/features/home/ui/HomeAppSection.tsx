import { OpenAppCard } from '@/features/discovery/OpenAppCard';
import { HomeScrollReveal } from './HomeScrollReveal';

export function HomeAppSection() {
    return (
        <section
            id="app"
            aria-labelledby="app-heading"
            className="scroll-mt-24 bg-background text-foreground"
        >
            <div className="mx-auto w-full max-w-[960px] px-6 pb-16 sm:px-8 sm:pb-20">
                <HomeScrollReveal>
                    <OpenAppCard headingId="app-heading" />
                </HomeScrollReveal>
            </div>
        </section>
    );
}
