import { cn } from '@/shared/lib/cn';
import { useTheme } from '@/shared/theme/ThemeProvider';
import { Spin } from './primitives/spin';

export function ThemeSwitcher({
    placement = 'toolbar',
    className,
}: {
    placement?: 'toolbar' | 'header';
    className?: string;
}) {
    const { theme, setPreference } = useTheme();
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    const label = nextTheme === 'dark' ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng';
    const inHeader = placement === 'header';
    return (
        <Spin
            variant="ghost"
            size={inHeader ? 'icon' : 'icon-sm'}
            className={cn(
                'rounded-full',
                inHeader &&
                    'text-foreground/80 hover:text-foreground focus-visible:text-foreground [&_svg]:size-5',
                className,
            )}
            aria-label={label}
            title={label}
            toggled={theme === 'dark'}
            onClick={() => setPreference(nextTheme)}
        />
    );
}
