import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { AuthDialogLink } from '@/features/auth/ui/AuthDialogLink';
import { BookariaLogo, bookariaLogoLinkStyles } from '@/shared/ui/BookariaLogo';

interface SocialLink {
    label: string;
    href: string;
    paths: ReactNode;
}

const socialLinks: readonly SocialLink[] = [
    {
        label: 'Facebook',
        href: 'https://www.facebook.com',
        paths: <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />,
    },
    {
        label: 'YouTube',
        href: 'https://www.youtube.com',
        paths: (
            <>
                <path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17" />
                <path d="m10 15 5-3-5-3z" />
            </>
        ),
    },
    {
        label: 'Instagram',
        href: 'https://www.instagram.com',
        paths: (
            <>
                <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
            </>
        ),
    },
];

export function SiteFooter() {
    const { user } = useAuth();
    return (
        <footer className="bg-[var(--bg-footer)] text-on-dark [--logo-filter:invert(1)]">
            <div
                aria-hidden="true"
                className="h-8 rounded-b-2xl bg-background sm:h-12 sm:rounded-b-3xl"
            />
            <div className="mx-auto max-w-[1328px] px-6 sm:px-8">
                <div className="grid grid-cols-2 gap-8 py-12 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] sm:gap-16 sm:py-14">
                    <div className="col-span-2 max-w-85 sm:col-span-1">
                        <Link
                            to="/"
                            aria-label="Bookaria - Trang chủ"
                            className={bookariaLogoLinkStyles('inline-flex')}
                        >
                            <BookariaLogo className="w-44" />
                        </Link>
                        <p className="mt-5 mb-0 text-on-dark-soft text-sm leading-relaxed">
                            Khám phá và sáng tạo sách tương tác AR. Mở một cuốn sách, bắt đầu một
                            trải nghiệm mới.
                        </p>
                    </div>
                    <nav
                        aria-label="Khám phá Bookaria"
                        className="flex flex-col items-start gap-3 text-sm"
                    >
                        <h3 className="m-0 mb-2 font-semibold text-base">Khám phá</h3>
                        <Link
                            to="/"
                            className="text-on-dark-soft underline-offset-4 hover:text-on-dark hover:underline"
                        >
                            Trang chủ
                        </Link>
                        <Link
                            to="/library"
                            className="text-on-dark-soft underline-offset-4 hover:text-on-dark hover:underline"
                        >
                            Khám phá sách
                        </Link>
                        <Link
                            to="/resources"
                            className="text-on-dark-soft underline-offset-4 hover:text-on-dark hover:underline"
                        >
                            Thư viện tài nguyên
                        </Link>
                        <Link
                            to="/help"
                            className="text-on-dark-soft underline-offset-4 hover:text-on-dark hover:underline"
                        >
                            Hướng dẫn
                        </Link>
                    </nav>
                    <nav
                        aria-label="Tài khoản Bookaria"
                        className="flex flex-col items-start gap-3 text-sm"
                    >
                        <h3 className="m-0 mb-2 font-semibold text-base">
                            {user ? 'Không gian của bạn' : 'Tham gia Bookaria'}
                        </h3>
                        {user ? (
                            <>
                                <Link
                                    to="/books"
                                    className="text-on-dark-soft underline-offset-4 hover:text-on-dark hover:underline"
                                >
                                    Sách của tôi
                                </Link>
                                <Link
                                    to="/profile"
                                    className="text-on-dark-soft underline-offset-4 hover:text-on-dark hover:underline"
                                >
                                    Hồ sơ cá nhân
                                </Link>
                            </>
                        ) : (
                            <>
                                <AuthDialogLink
                                    mode="register"
                                    className="text-on-dark-soft underline-offset-4 hover:text-on-dark hover:underline"
                                >
                                    Tạo tài khoản
                                </AuthDialogLink>
                                <AuthDialogLink
                                    mode="login"
                                    className="text-on-dark-soft underline-offset-4 hover:text-on-dark hover:underline"
                                >
                                    Đăng nhập
                                </AuthDialogLink>
                            </>
                        )}
                    </nav>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4 border-on-dark/15 border-t py-5 pr-14 text-on-dark-soft text-sm min-[1472px]:pr-0">
                    <p className="m-0">
                        © {new Date().getFullYear()} Bookaria. All rights reserved.
                    </p>
                    <nav aria-label="Mạng xã hội Bookaria" className="flex items-center gap-2">
                        {socialLinks.map(({ label, href, paths }) => (
                            <a
                                key={label}
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={label}
                                className="inline-flex size-10 items-center justify-center rounded-full border border-on-dark/15 text-on-dark-soft transition-colors hover:border-on-dark/35 hover:bg-on-dark/10 hover:text-on-dark focus-visible:outline-2 focus-visible:outline-on-dark focus-visible:outline-offset-2 motion-reduce:transition-none"
                            >
                                <svg
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth={1.8}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    className="size-[18px]"
                                    aria-hidden="true"
                                >
                                    {paths}
                                </svg>
                                <span className="sr-only">{label}</span>
                            </a>
                        ))}
                    </nav>
                </div>
            </div>
        </footer>
    );
}
