export type StorageErrorCode =
  | 'unavailable' | 'open_failed' | 'blocked' | 'unsupported_version'
  | 'schema_mismatch' | 'transaction_failed' | 'quota_exceeded'
  | 'identity_collision' | 'data_integrity' | 'not_found' | 'closed';

export class StorageError extends Error {
  readonly code: StorageErrorCode;
  constructor(code: StorageErrorCode, message: string, cause?: unknown) {
    super(message, { cause }); this.name = 'StorageError'; this.code = code;
  }
}

export class DraftConflictError extends Error {
  constructor() { super('草稿已变化，请重新读取'); this.name = 'DraftConflictError'; }
}

export function storageFailure(error: unknown): Error {
  if (error instanceof StorageError || error instanceof DraftConflictError) return error;
  if (error instanceof DOMException) {
    if (error.name === 'QuotaExceededError') return new StorageError('quota_exceeded', '本地存储空间不足，输入尚未保存', error);
    if (error.name === 'ConstraintError') return new StorageError('identity_collision', '记录 ID 已被其他训练使用，整次写入已回滚', error);
  }
  return new StorageError('transaction_failed', '本地操作失败，输入尚未保存', error);
}
