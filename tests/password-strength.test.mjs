import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluatePasswordStrength } from '../src/shared/lib/password-strength.ts';

test('empty password returns score 0 and empty level with default hint', () => {
    const result = evaluatePasswordStrength('');
    assert.equal(result.score, 0);
    assert.equal(result.level, 'empty');
    assert.equal(result.tooLong, false);
    assert.equal(result.checks.length, 4);
    assert.ok(result.checks.every((item) => !item.met));
});

test('short, repeated, sequential, and common passwords are rated weak', () => {
    for (const sample of ['abc12', 'aaaaaaaa', '12345678', '87654321', 'password1', 'bookaria1']) {
        const result = evaluatePasswordStrength(sample);
        assert.equal(result.score, 1, `expected weak for ${sample}`);
        assert.equal(result.level, 'weak');
    }
});

test('fair, good, and strong passwords progress accurately across strength levels', () => {
    const fair = evaluatePasswordStrength('thang2026');
    assert.equal(fair.score, 2);
    assert.equal(fair.level, 'fair');

    const good = evaluatePasswordStrength('Thang2026');
    assert.equal(good.score, 3);
    assert.equal(good.level, 'good');

    const strongComplex = evaluatePasswordStrength('Thang@2026!');
    assert.equal(strongComplex.score, 4);
    assert.equal(strongComplex.level, 'strong');
    assert.ok(strongComplex.checks.every((item) => item.met));

    const strongPassphrase = evaluatePasswordStrength('sach3d-tuongtac-2026');
    assert.equal(strongPassphrase.score, 4);
    assert.equal(strongPassphrase.level, 'strong');
});

test('passwords exceeding 72 UTF-8 bytes are flagged as tooLong', () => {
    const vietnameseLong = 'MậtKhẩuRấtDài'.repeat(6);
    const result = evaluatePasswordStrength(vietnameseLong);
    assert.equal(result.tooLong, true);
    assert.equal(result.score, 1);
    assert.equal(result.checks.find((item) => item.id === 'length')?.met, false);
});
