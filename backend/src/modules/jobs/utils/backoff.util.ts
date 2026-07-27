export function calculateBackoff(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  backoffType: 'fixed' | 'linear' | 'exponential',
  jitter: boolean = true,
): number {
  let delay: number;

  switch (backoffType) {
    case 'fixed':
      delay = baseDelayMs;
      break;
    case 'linear':
      delay = baseDelayMs * attempt;
      break;
    case 'exponential':
    default:
      // Note: attempt starts at 1, so attempt - 1 is 0.
      // Base calculation: baseDelayMs * 2^(attempt - 1)
      delay = baseDelayMs * Math.pow(2, attempt - 1);
      break;
  }

  // Cap the delay before applying jitter
  delay = Math.min(delay, maxDelayMs);

  if (jitter) {
    // Full jitter: randomize between 0 and calculated delay
    return Math.floor(Math.random() * delay);
  }

  return delay;
}
