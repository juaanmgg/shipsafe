// Small statistics helpers for corpus measurements. No dependencies.

const lnFactCache = [0];
function lnFact(n) {
  for (let i = lnFactCache.length; i <= n; i++) lnFactCache[i] = lnFactCache[i - 1] + Math.log(i);
  return lnFactCache[n];
}

/** P(X <= k) for X ~ Binomial(n, p). */
export function binomCdf(k, n, p) {
  if (k < 0) return 0;
  if (k >= n) return 1;
  if (p <= 0) return 1;
  if (p >= 1) return 0;
  let sum = 0;
  for (let i = 0; i <= k; i++) {
    sum += Math.exp(
      lnFact(n) - lnFact(i) - lnFact(n - i) + i * Math.log(p) + (n - i) * Math.log(1 - p),
    );
  }
  return Math.min(1, sum);
}

/** Finds p in [0, 1] where f(p) crosses `target`, for a monotonic f. */
function bisect(f, target, increasing) {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    const above = f(mid) > target;
    if (above === increasing) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Exact (Clopper-Pearson) confidence interval for a binomial proportion:
 * `successes` out of `trials`, at confidence 1 - alpha (default 95%).
 */
export function clopperPearson(successes, trials, alpha = 0.05) {
  if (!Number.isInteger(successes) || !Number.isInteger(trials) || trials <= 0) {
    throw new Error('clopperPearson needs integer successes and trials > 0');
  }
  if (successes < 0 || successes > trials) throw new Error('successes must be in [0, trials]');
  const x = successes;
  const n = trials;
  // Lower: P(X >= x | p) = alpha/2, which grows with p.
  const lower = x === 0 ? 0 : bisect((p) => 1 - binomCdf(x - 1, n, p), alpha / 2, true);
  // Upper: P(X <= x | p) = alpha/2, which shrinks as p grows.
  const upper = x === n ? 1 : bisect((p) => binomCdf(x, n, p), alpha / 2, false);
  return { lower, upper };
}
