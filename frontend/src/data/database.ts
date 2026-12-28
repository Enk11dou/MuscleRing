import { StorageError } from './errors.ts';

export const DATABASE_VERSION = 2;
export const STORE_NAMES = ['sessions', 'sessionExercises', 'sets', 'drafts', 'metadata', 'settings', 'formDrafts'] as const;
export type StoreName = typeof STORE_NAMES[number];

export function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 请求失败'));
  });
}

export interface OpenDatabaseOptions {
  readonly name?: string;
  readonly factory?: IDBFactory;
}

/** Initialize v2 or atomically upgrade a verified v1; never clear an unknown database. */
export function openWorkoutDatabase(options: OpenDatabaseOptions = {}): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    let settled = false;
    const fail = (error: Error): void => {
      if (!settled) { settled = true; reject(error); }
    };
    try {
      const factory = options.factory ?? globalThis.indexedDB;
      if (!factory) throw new Error('IndexedDB 不可用');
      request = factory.open(options.name ?? 'musclering', DATABASE_VERSION);
    } catch (error) {
      fail(new StorageError('unavailable', '无法使用本地数据库，请保留当前输入', error)); return;
    }
    request.onblocked = () => fail(new StorageError('blocked', '数据库被其他页面占用，请关闭旧页面后重试'));
    request.onerror = () => fail(new StorageError(
      request.error?.name === 'VersionError' ? 'unsupported_version' : 'open_failed',
      '无法打开本地数据库；未清空或重建已有数据', request.error));
    request.onupgradeneeded = event => {
      if (settled) { request.transaction?.abort(); return; }
      const db = request.result;
      const tx = request.transaction!;
      try {
        if (event.oldVersion === 0) {
          db.createObjectStore('sessions', { keyPath: 'id' }).createIndex('localDate', 'localDate');
          db.createObjectStore('sessionExercises', { keyPath: 'id' }).createIndex('sessionId', 'sessionId');
          db.createObjectStore('sets', { keyPath: 'record.id' }).createIndex('sessionId', 'sessionId');
          db.createObjectStore('drafts', { keyPath: 'id' });
          db.createObjectStore('metadata', { keyPath: 'key' });
        } else if (event.oldVersion === 1) {
          if (!['sessions', 'sessionExercises', 'sets', 'drafts', 'metadata'].every(n => db.objectStoreNames.contains(n))) throw new Error('旧库缺少store');
          for (const [name, path] of Object.entries({ sessions: 'id', sessionExercises: 'id', sets: 'record.id', drafts: 'id', metadata: 'key' })) {
            const store = tx.objectStore(name);
            if (store.keyPath !== path || store.autoIncrement) throw new Error('旧库主键不兼容');
            if (name === 'sessions' || name === 'sets' || name === 'sessionExercises') {
              const index = store.index(name === 'sessions' ? 'localDate' : 'sessionId');
              if (index.unique || index.keyPath !== (name === 'sessions' ? 'localDate' : 'sessionId')) throw new Error('旧库索引不兼容');
            }
          }
          const schema = tx.objectStore('metadata').get('schema');
          schema.onsuccess = () => {
            if (schema.result?.version !== 1) {
              fail(new StorageError('schema_mismatch', '旧库版本标记不兼容，升级已回滚')); tx.abort();
            }
          };
        } else throw new Error('不支持的升级');
        db.createObjectStore('settings', { keyPath: 'key' });
        db.createObjectStore('formDrafts', { keyPath: 'id' });
        tx.objectStore('metadata').put({ key: 'schema', version: 2 });
      } catch (error) {
        fail(new StorageError('schema_mismatch', '升级失败，已保留原数据', error)); tx.abort();
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      if (settled) { db.close(); return; }
      try {
        if (!STORE_NAMES.every(name => db.objectStoreNames.contains(name))) throw new Error('缺少 store');
        const tx = db.transaction([...STORE_NAMES], 'readonly');
        const expected: Record<StoreName, string> = {
          sessions: 'id', sessionExercises: 'id', sets: 'record.id', drafts: 'id', metadata: 'key', settings: 'key', formDrafts: 'id',
        };
        for (const name of STORE_NAMES) {
          const store = tx.objectStore(name);
          if (store.keyPath !== expected[name] || store.autoIncrement) throw new Error('主键不兼容');
          if (name === 'sessionExercises' || name === 'sets') {
            const index = store.index('sessionId');
            if (index.keyPath !== 'sessionId' || index.unique) throw new Error('关联索引不兼容');
          }
          if (name === 'sessions' && (store.index('localDate').keyPath !== 'localDate'
            || store.index('localDate').unique)) throw new Error('日期索引不兼容');
        }
        const schema = tx.objectStore('metadata').get('schema');
        let schemaValid = false;
        schema.onsuccess = () => { schemaValid = schema.result?.version === 2; };
        tx.onabort = tx.onerror = () => {
          db.close(); fail(new StorageError('schema_mismatch', '数据库结构无法验证，已保留原数据', tx.error));
        };
        tx.oncomplete = () => {
          if (!schemaValid) {
            db.close(); fail(new StorageError('schema_mismatch', '数据库版本标记不兼容，已保留原数据')); return;
          }
          settled = true; resolve(db);
        };
      } catch (error) {
        db.close(); fail(new StorageError('schema_mismatch', '数据库结构不兼容，已保留原数据', error));
      }
    };
  });
}
