const lockState = globalThis as typeof globalThis & {
  faiStandardWriteChain?: Promise<void>;
};

/**
 * 序列化同一 Node 程序內對圖面標準資料庫的全庫寫入與單版次更新，
 * 避免 /api/db 與 /api/revisions 各自排隊造成同行程交易競爭。
 */
export function enqueueStandardWrite<T>(task: () => Promise<T>): Promise<T> {
  const previous = lockState.faiStandardWriteChain ?? Promise.resolve();
  const next = previous.then(task, task);
  lockState.faiStandardWriteChain = next.then(() => undefined, () => undefined);
  return next;
}
