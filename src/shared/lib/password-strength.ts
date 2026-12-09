import { LIMITS } from '../contracts/common.schema';

export type PasswordStrengthLevel = 'empty' | 'weak' | 'fair' | 'good' | 'strong';

export type PasswordStrengthCheck = {
    id: 'length' | 'case' | 'number' | 'symbol';
    label: string;
    met: boolean;
};

export type PasswordStrengthResult = {
    score: 0 | 1 | 2 | 3 | 4;
    level: PasswordStrengthLevel;
    label: string;
    hint: string;
    tooLong: boolean;
    checks: readonly PasswordStrengthCheck[];
};

const utf8 = new TextEncoder();

const COMMON_FRAGMENTS = [
    'password',
    'matkhau',
    'bookaria',
    'qwerty',
    'asdfgh',
    'zxcvbn',
    'admin',
    '123456',
    '654321',
    '000000',
    '111111',
];

function isSequentialOrRepeated(value: string): boolean {
    if (value.length < 4) return false;
    // Toàn bộ cùng 1-2 ký tự lặp lại (vd: "aaaaaaaa", "abababab").
    if (/^(.)\1+$/.test(value) || /^(.{2})\1+$/.test(value)) return true;

    const lower = value.toLowerCase();
    for (const fragment of COMMON_FRAGMENTS) {
        if (lower.includes(fragment) && value.length <= fragment.length + 3) return true;
    }

    // Chuỗi tăng/giảm đều liên tiếp (vd: "12345678", "abcdefgh").
    let ascending = true;
    let descending = true;
    for (let i = 1; i < lower.length; i += 1) {
        const diff = lower.charCodeAt(i) - lower.charCodeAt(i - 1);
        if (diff !== 1) ascending = false;
        if (diff !== -1) descending = false;
    }
    return ascending || descending;
}

/**
 * Đánh giá độ mạnh mật khẩu theo thang 0–4, đồng bộ giới hạn tối thiểu 8 ký tự
 * và tối đa 72 byte UTF-8 (bcrypt) của NewPasswordSchema.
 */
export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
    const hasMinLength = password.length >= LIMITS.passwordMinLength;
    const hasLower = /\p{Ll}/u.test(password);
    const hasUpper = /\p{Lu}/u.test(password);
    const hasNumber = /\d/.test(password);
    const hasSymbol = /[^\p{L}\d\s]/u.test(password);
    const byteLength = utf8.encode(password).length;
    const tooLong = byteLength > LIMITS.passwordMaxLength;

    const checks: readonly PasswordStrengthCheck[] = [
        {
            id: 'length',
            label: `Ít nhất ${LIMITS.passwordMinLength} ký tự`,
            met: hasMinLength && !tooLong,
        },
        {
            id: 'case',
            label: 'Chữ hoa & chữ thường',
            met: hasLower && hasUpper,
        },
        {
            id: 'number',
            label: 'Có chữ số',
            met: hasNumber,
        },
        {
            id: 'symbol',
            label: 'Ký tự đặc biệt (!@#…)',
            met: hasSymbol,
        },
    ];

    if (password.length === 0) {
        return {
            score: 0,
            level: 'empty',
            label: 'Chưa nhập',
            hint: `Mật khẩu tối thiểu ${LIMITS.passwordMinLength} ký tự.`,
            tooLong: false,
            checks,
        };
    }

    if (tooLong) {
        return {
            score: 1,
            level: 'weak',
            label: 'Quá dài',
            hint: `Mật khẩu vượt quá ${LIMITS.passwordMaxLength} byte UTF-8. Hãy rút ngắn lại.`,
            tooLong: true,
            checks,
        };
    }

    const classes =
        (hasLower ? 1 : 0) + (hasUpper ? 1 : 0) + (hasNumber ? 1 : 0) + (hasSymbol ? 1 : 0);
    const trivial = isSequentialOrRepeated(password);

    if (!hasMinLength) {
        const missing = LIMITS.passwordMinLength - password.length;
        return {
            score: 1,
            level: 'weak',
            label: 'Yếu',
            hint: `Cần thêm ít nhất ${missing} ký tự nữa.`,
            tooLong: false,
            checks,
        };
    }

    if (trivial || (classes <= 1 && password.length < 12)) {
        return {
            score: 1,
            level: 'weak',
            label: 'Yếu',
            hint: trivial
                ? 'Tránh chuỗi dễ đoán hoặc ký tự lặp lại.'
                : 'Kết hợp thêm chữ hoa, chữ số hoặc ký tự đặc biệt.',
            tooLong: false,
            checks,
        };
    }

    const isStrong =
        (password.length >= 10 && classes === 4) ||
        (password.length >= 12 && classes >= 3) ||
        (password.length >= 16 && classes >= 2);
    if (isStrong) {
        return {
            score: 4,
            level: 'strong',
            label: 'Mạnh',
            hint: 'Mật khẩu có độ bảo mật cao.',
            tooLong: false,
            checks,
        };
    }

    const isGood =
        (password.length >= 8 && classes >= 3) || (password.length >= 12 && classes >= 2);
    if (isGood) {
        return {
            score: 3,
            level: 'good',
            label: 'Khá mạnh',
            hint: !hasSymbol
                ? 'Thêm ký tự đặc biệt hoặc kéo dài lên 12+ ký tự để mạnh hơn.'
                : 'Kéo dài thêm một chút để đạt mức bảo mật tối đa.',
            tooLong: false,
            checks,
        };
    }

    return {
        score: 2,
        level: 'fair',
        label: 'Trung bình',
        hint: !hasUpper
            ? 'Thêm chữ in hoa hoặc ký tự đặc biệt để tăng độ mạnh.'
            : !hasNumber
              ? 'Thêm chữ số hoặc ký tự đặc biệt để tăng độ mạnh.'
              : 'Thêm ký tự đặc biệt hoặc kéo dài lên 12+ ký tự.',
        tooLong: false,
        checks,
    };
}
