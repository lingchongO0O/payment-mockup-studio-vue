/** Dexie 可能用 inner 包装原生 IndexedDB 错误。 */
export function storageMessage(error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  let cause = error;
  for (let i = 0; i < 5 && cause && typeof cause === "object"; i++) {
    const {
      name,
      inner,
      cause: next,
    } = cause as { name?: string; inner?: unknown; cause?: unknown };
    if (name === "QuotaExceededError")
      return "本地存储配额不足，请释放浏览器空间后重试保存。";
    if (
      [
        "MissingAPIError",
        "SecurityError",
        "OpenFailedError",
        "DatabaseClosedError",
        "InvalidStateError",
        "VersionError",
        "NotAllowedError",
      ].includes(name ?? "") &&
      !inner &&
      !next
    )
      return "IndexedDB 不可用，请检查浏览器存储权限和数据库版本。";
    cause = inner ?? next;
  }
  return detail;
}
