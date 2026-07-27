import { calculateBackoff } from './backoff.util';

describe('calculateBackoff', () => {
  const baseDelayMs = 1000;
  const maxDelayMs = 10000;

  it('should calculate fixed delay without jitter', () => {
    const delay = calculateBackoff(1, baseDelayMs, maxDelayMs, 'fixed', false);
    expect(delay).toBe(1000);

    const delayAttempt5 = calculateBackoff(
      5,
      baseDelayMs,
      maxDelayMs,
      'fixed',
      false,
    );
    expect(delayAttempt5).toBe(1000);
  });

  it('should calculate linear delay without jitter', () => {
    const delayAttempt1 = calculateBackoff(
      1,
      baseDelayMs,
      maxDelayMs,
      'linear',
      false,
    );
    expect(delayAttempt1).toBe(1000);

    const delayAttempt3 = calculateBackoff(
      3,
      baseDelayMs,
      maxDelayMs,
      'linear',
      false,
    );
    expect(delayAttempt3).toBe(3000);
  });

  it('should calculate exponential delay without jitter', () => {
    const delayAttempt1 = calculateBackoff(
      1,
      baseDelayMs,
      maxDelayMs,
      'exponential',
      false,
    );
    expect(delayAttempt1).toBe(1000); // 1000 * 2^0

    const delayAttempt2 = calculateBackoff(
      2,
      baseDelayMs,
      maxDelayMs,
      'exponential',
      false,
    );
    expect(delayAttempt2).toBe(2000); // 1000 * 2^1

    const delayAttempt3 = calculateBackoff(
      3,
      baseDelayMs,
      maxDelayMs,
      'exponential',
      false,
    );
    expect(delayAttempt3).toBe(4000); // 1000 * 2^2
  });

  it('should cap delay at maxDelayMs', () => {
    const delay = calculateBackoff(
      10,
      baseDelayMs,
      maxDelayMs,
      'exponential',
      false,
    );
    expect(delay).toBe(maxDelayMs);
  });

  it('should apply jitter when enabled', () => {
    // Generate multiple delay calculations and ensure they are all <= calculated delay
    for (let i = 0; i < 100; i++) {
      const delay = calculateBackoff(
        3,
        baseDelayMs,
        maxDelayMs,
        'exponential',
        true,
      );
      expect(delay).toBeLessThanOrEqual(4000);
      expect(delay).toBeGreaterThanOrEqual(0);
    }
  });
});
