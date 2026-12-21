import { Check } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import {
    evaluatePasswordStrength,
    type PasswordStrengthLevel,
} from '@/shared/lib/password-strength';

const BAR_COLORS: Record<PasswordStrengthLevel, string> = {
    empty: 'bg-border',
    weak: 'bg-destructive',
    fair: 'bg-warning-foreground',
    good: 'bg-success-foreground/75',
    strong: 'bg-success-foreground',
};

const LABEL_COLORS: Record<PasswordStrengthLevel, string> = {
    empty: 'text-muted-foreground',
    weak: 'text-danger-foreground',
    fair: 'text-warning-foreground',
    good: 'text-success-foreground',
    strong: 'text-success-foreground',
};

export function PasswordStrengthMeter({
    password,
    id,
    className,
}: {
    password: string;
    id?: string;
    className?: string;
}) {
    const strength = evaluatePasswordStrength(password);
    const barColor = BAR_COLORS[strength.level];
    const labelColor = LABEL_COLORS[strength.level];

    return (
        <div id={id} className={cn('space-y-1 pt-0.5 sm:space-y-2 sm:pt-1', className)}>
            {/* 4-segment strength bar */}
            <meter
                className="sr-only"
                min={0}
                max={4}
                value={strength.score}
                aria-label="Độ mạnh mật khẩu"
                aria-valuetext={strength.label}
            />
            <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
                {[1, 2, 3, 4].map((segment) => (
                    <span
                        key={segment}
                        className={cn(
                            'h-1.5 rounded-full transition-colors duration-200',
                            segment <= strength.score ? barColor : 'bg-border',
                        )}
                    />
                ))}
            </div>

            {/* Status + dynamic suggestion */}
            <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="min-w-0 text-muted-foreground leading-snug">{strength.hint}</span>
                <span
                    aria-live="polite"
                    className={cn('shrink-0 font-medium leading-snug', labelColor)}
                >
                    {strength.label}
                </span>
            </div>

            {/* Compact 2x2 requirement checks */}
            <ul className="m-0 grid list-none grid-cols-1 gap-x-4 gap-y-0.5 p-0 pb-0.5 text-xs leading-snug sm:grid-cols-[auto_auto] sm:justify-between sm:gap-y-1.5">
                {strength.checks.map((item) => (
                    <li
                        key={item.id}
                        className={cn(
                            'flex items-center gap-2 transition-colors duration-150',
                            item.met ? 'text-foreground' : 'text-muted-foreground',
                        )}
                    >
                        <span
                            className={cn(
                                'flex size-4 shrink-0 items-center justify-center rounded-full transition-colors',
                                item.met
                                    ? 'bg-success text-success-foreground'
                                    : 'border border-border bg-surface',
                            )}
                            aria-hidden="true"
                        >
                            {item.met && <Check className="size-3" strokeWidth={2.5} />}
                        </span>
                        <span>{item.label}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}
