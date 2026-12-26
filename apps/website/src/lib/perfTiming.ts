type Query = <T>(name: string, run: () => Promise<T>) => Promise<T>;

export function createPerfTiming(route: string) {
  const enabled = process.env.LOG_PERF_TIMING === "true";
  const startedAt = performance.now();
  let slowestDbQuery = "none";
  let slowestDbQueryMs = 0;

  const db: Query = async (name, run) => {
    if (!enabled) return run();
    const queryStartedAt = performance.now();
    try {
      return await run();
    } finally {
      const elapsedMs = performance.now() - queryStartedAt;
      if (elapsedMs > slowestDbQueryMs) {
        slowestDbQuery = name;
        slowestDbQueryMs = elapsedMs;
      }
    }
  };

  function finish() {
    if (!enabled) return;
    console.info(`[perf-timing] route=${route} elapsedMs=${(performance.now() - startedAt).toFixed(1)} slowestDbQuery=${slowestDbQuery} slowestDbQueryMs=${slowestDbQueryMs.toFixed(1)}`);
  }

  return { db, finish };
}
