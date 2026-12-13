// Waits for a promise at most ms. When the time runs out it resolves to the fallback and calls onTimeout (the promise
// itself keeps running; its result is dropped), so one slow answer is logged instead of freezing whoever waits for it.
export function withTimeout(promise, ms, fallback, onTimeout) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      onTimeout?.();
      resolve(fallback);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
