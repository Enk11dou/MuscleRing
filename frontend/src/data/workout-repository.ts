import {feedbackKey,feedbackPrefix,parseFeedback,goalPrefix,parseGoal} from '../domain/muscle-feedback.ts';
import type {Feeling,BodyPreferences} from '../domain/muscle-feedback.ts';
import type {RegionId} from '../domain/regions.ts';
import {parsePersonal} from '../domain/personal-exercises.ts';
import type {PersonalExercises} from '../domain/personal-exercises.ts';
import { parsePlanning } from '../domain/planning.ts';
import type { Planning } from '../domain/planning.ts';
import { parseAccepted, evidenceKey, recommendation } from '../domain/recommendation.ts';
import type { AcceptedSuggestion } from '../domain/recommendation.ts';
import { defaultPreferences, localDate } from '../app/model.ts';
import type { ExerciseEntry, Session, SetRecord, WorkoutRecord } from '../domain/index.ts';
import { parseWorkout, RevisionConflictError, WorkoutValidationError } from '../domain/index.ts';
import { openWorkoutDatabase, requestValue } from './database.ts';
import type { OpenDatabaseOptions, StoreName } from './database.ts';
import { DraftConflictError, StorageError, storageFailure } from './errors.ts';
import { parseForm, parsePreferences } from '../app/model.ts';
import type { WorkoutForm, Preferences } from '../app/model.ts';

interface StoredSet { readonly sessionId: string; readonly record: SetRecord }
export interface StoredDraft {
  readonly id: string;
  readonly token: string;
  readonly expectedRevision: number | null;
  readonly record: WorkoutRecord;
}
export interface DraftReference { readonly id: string; readonly token: string }
export interface SaveResult { readonly record: WorkoutRecord; readonly draftCleared: boolean }
function pendingText(value:unknown) {
  if(value===undefined)return {};
  if(typeof value!=='string'||value.length>8000)throw new TypeError('待处理输入无效');
  return {pendingText:value};
}
export interface FormDraft { readonly pendingText?:string; readonly id: string; readonly token: string; readonly value: WorkoutForm }

export interface DeletedAction {
  key:string; deletedAt:number; name:string; before:WorkoutRecord; afterRevision:number|null;
}
const recyclePrefix='recycle-action:';
const recycleLifetime=30*24*60*60*1000;

const recordStores: StoreName[] = ['sessions', 'sessionExercises', 'sets'];
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
function checkRevision(value: number | null): void {
  if (value !== null && (!Number.isSafeInteger(value) || value < 0)) throw new TypeError('版本应为非负安全整数或 null');
}
function checkReference(value: DraftReference): void {
  if (!nonempty(value.id) || !nonempty(value.token)) throw new TypeError('需要草稿 ID 和 token');
}
function parseDraft(input: unknown): StoredDraft {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('草稿格式无效');
  const d = input as StoredDraft;
  checkReference(d); checkRevision(d.expectedRevision);
  if (Object.keys(d).some(k => !['id', 'token', 'expectedRevision', 'record'].includes(k))) throw new TypeError('草稿含未支持字段');
  return { id: d.id, token: d.token, expectedRevision: d.expectedRevision, record: parseWorkout(d.record) };
}

function reconstruct(session: Session, exercises: ExerciseEntry[], sets: StoredSet[]): WorkoutRecord {
  try {
    if (exercises.some(e => e.sessionId !== session.id) || sets.some(s => s.sessionId !== session.id)) {
      throw new Error('训练关联不一致');
    }
    return parseWorkout({ schemaVersion: 1, session,
      exercises: exercises.toSorted((a, b) => a.position - b.position),
      sets: sets.map(s => s.record).toSorted((a, b) =>
        (exercises.find(e => e.id === a.exerciseEntryId)?.position ?? 0)
        - (exercises.find(e => e.id === b.exerciseEntryId)?.position ?? 0) || a.position - b.position) });
  } catch (error) {
    throw new StorageError('data_integrity', '已存记录校验失败，未自动修复或删除原数据', error);
  }
}

export class WorkoutRepository {
  private readonly db: IDBDatabase;
  private closed = false;

  private constructor(db: IDBDatabase) {
    this.db = db;
    db.onversionchange = () => this.close();
    db.onclose = () => { this.closed = true; };
  }

  static async open(options: OpenDatabaseOptions = {}): Promise<WorkoutRepository> {
    return new WorkoutRepository(await openWorkoutDatabase(options));
  }

  close(): void { this.closed = true; this.db.close(); }

  private async transaction<T>(stores: readonly StoreName[], mode: IDBTransactionMode,
    work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
    if (this.closed) throw new StorageError('closed', '数据库连接已关闭，请重新打开');
    let tx: IDBTransaction;
    try { tx = this.db.transaction([...stores], mode); }
    catch (error) { throw storageFailure(error); }
    let firstRequestError: DOMException | null = null;
    const completed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new DOMException('事务已回滚', 'AbortError'));
      tx.onerror = event => {
        // Later awaited requests may receive AbortError; preserve the original failing write.
        firstRequestError ??= (event.target as IDBRequest).error;
      };
      // Request error bubbles to abort. Do not preventDefault: a failed write must roll back all stores.
    });
    void completed.catch(() => {});
    try {
      // work only awaits IDB requests: no network or timers inside a live transaction.
      const result = await work(tx);
      await completed;
      return result;
    } catch (error) {
      try { tx.abort(); } catch { /* Transaction may already be aborted or complete. */ }
      await completed.catch(() => {});
      if (error instanceof RevisionConflictError || error instanceof WorkoutValidationError
        || error instanceof TypeError) throw error;
      throw storageFailure(error instanceof DOMException && error.name === 'AbortError' ? firstRequestError ?? error : error);
    }
  }

  private async readParts(tx: IDBTransaction, id: string): Promise<{
    session: Session | undefined; exercises: ExerciseEntry[]; sets: StoredSet[];
  }> {
    const [session, exercises, sets] = await Promise.all([
      requestValue<Session | undefined>(tx.objectStore('sessions').get(id)),
      requestValue<ExerciseEntry[]>(tx.objectStore('sessionExercises').index('sessionId').getAll(id)),
      requestValue<StoredSet[]>(tx.objectStore('sets').index('sessionId').getAll(id)),
    ]);
    if (!session && (exercises.length || sets.length)) throw new StorageError('data_integrity', '发现无所属训练的组或条目，未修改原数据');
    return { session, exercises, sets };
  }

  async get(id: string): Promise<WorkoutRecord | null> {
    if (!nonempty(id)) throw new TypeError('需要训练 ID');
    return this.transaction(recordStores, 'readonly', async tx => {
      const data = await this.readParts(tx, id);
      return data.session ? reconstruct(data.session, data.exercises, data.sets) : null;
    });
  }

  async list(): Promise<readonly WorkoutRecord[]> {
    return this.transaction(recordStores, 'readonly', async tx => {
      const [sessions, exercises, sets] = await Promise.all([
        requestValue<Session[]>(tx.objectStore('sessions').getAll()),
        requestValue<ExerciseEntry[]>(tx.objectStore('sessionExercises').getAll()),
        requestValue<StoredSet[]>(tx.objectStore('sets').getAll()),
      ]);
      const sessionIds = new Set(sessions.map(s => s.id));
      if (exercises.some(e => !sessionIds.has(e.sessionId)) || sets.some(s => !sessionIds.has(s.sessionId))) {
        throw new StorageError('data_integrity', '发现孤立记录，未隐藏或删除原数据');
      }
      return sessions.toSorted((a, b) => a.localDate === b.localDate
        ? a.id < b.id ? -1 : a.id > b.id ? 1 : 0 : a.localDate > b.localDate ? -1 : 1)
        .map(s => reconstruct(s, exercises.filter(e => e.sessionId === s.id), sets.filter(g => g.sessionId === s.id)));
    });
  }

  /** expectedRevision=null creates; otherwise CAS-replaces. Promise resolves only after commit. */
  async save(input: unknown, expectedRevision: number | null, clearDraft?: DraftReference, clearFormDraft?: DraftReference, nextDraft?: FormDraft): Promise<SaveResult> {
    const record = parseWorkout(input);
    checkRevision(expectedRevision);
    const draftRef = clearDraft ? { ...clearDraft } : undefined;
    if (draftRef) checkReference(draftRef);
    const formRef = clearFormDraft ? { ...clearFormDraft } : undefined;
    if (formRef) checkReference(formRef);
    const replacement=nextDraft?{id:'active',token:nextDraft.token,value:parseForm(nextDraft.value),...pendingText(nextDraft.pendingText)}:null;
    if(replacement&&(!formRef||formRef.id!=='active'||!nonempty(replacement.token)||replacement.token===formRef.token||replacement.value.id===record.session.id||replacement.value.expectedRevision!==null))throw new TypeError('新草稿无效');
    return this.transaction([...recordStores, 'drafts', 'metadata', 'formDrafts'], 'readwrite', async tx => {
      const data = await this.readParts(tx, record.session.id);
      if (expectedRevision === null ? data.session !== undefined : data.session?.revision !== expectedRevision) {
        throw new RevisionConflictError();
      }
      if (data.session) reconstruct(data.session, data.exercises, data.sets);
      const tombstone = await requestValue(tx.objectStore('metadata').get('deleted:' + record.session.id));
      if (tombstone) throw new StorageError('identity_collision', '已删除训练的 ID 不可复用，请使用新 ID');
      const committed = parseWorkout({ ...record,
        session: { ...record.session, revision: expectedRevision === null ? 0 : expectedRevision + 1 } });
      for (const e of data.exercises) tx.objectStore('sessionExercises').delete(e.id);
      for (const s of data.sets) tx.objectStore('sets').delete(s.record.id);
      tx.objectStore('sessions').put(committed.session);
      // add, not put: collisions with another session must abort rather than steal its IDs.
      for (const e of committed.exercises) tx.objectStore('sessionExercises').add(e);
      for (const s of committed.sets) tx.objectStore('sets').add({ sessionId: committed.session.id, record: s });
      let draftCleared = false;
      if (draftRef) {
        const draft = await requestValue<StoredDraft | undefined>(tx.objectStore('drafts').get(draftRef.id));
        if (draft?.token === draftRef.token) {
          if (draft.record.session.id !== committed.session.id) throw new TypeError('不能清除另一训练的草稿');
          tx.objectStore('drafts').delete(draftRef.id); draftCleared = true;
        }
      }
      if (formRef) {
        const draft = await requestValue<FormDraft | undefined>(tx.objectStore('formDrafts').get(formRef.id));
        if (draft?.token === formRef.token) {
          if (draft.value.id !== committed.session.id) throw new TypeError('不能清理另一训练的表单');
          if(replacement)tx.objectStore('formDrafts').put(replacement);
          else tx.objectStore('formDrafts').delete(formRef.id);
        } else if(replacement)throw new DraftConflictError();
      }
      return { record: committed, draftCleared };
    });
  }

  async delete(id: string, expectedRevision: number,formDraft?:DraftReference): Promise<void> {
    if (!nonempty(id)) throw new TypeError('需要训练 ID');
    checkRevision(expectedRevision);
    if(formDraft)checkReference(formDraft);
    return this.transaction([...recordStores, 'metadata',...(formDraft?['formDrafts' as const]:[])], 'readwrite', async tx => {
      if(formDraft){const current=await requestValue<FormDraft|undefined>(tx.objectStore('formDrafts').get(formDraft.id));if(!current||current.token!==formDraft.token||parseForm(current.value).id!==id)throw new DraftConflictError();tx.objectStore('formDrafts').delete(formDraft.id);}
      const data = await this.readParts(tx, id);
      if (!data.session || data.session.revision !== expectedRevision) throw new RevisionConflictError();
      reconstruct(data.session, data.exercises, data.sets);
      tx.objectStore('sessions').delete(id);
      for (const e of data.exercises) tx.objectStore('sessionExercises').delete(e.id);
      for (const s of data.sets) tx.objectStore('sets').delete(s.record.id);
      tx.objectStore('metadata').put({ key: 'deleted:' + id });
    });
  }

  /** Atomic bulk deletion: compare the complete confirmation snapshot before any write. */
  async removeRecords(snapshot:readonly WorkoutRecord[], targets?:readonly {sessionId:string;exerciseIds:readonly string[]}[]):Promise<void> {
    const expected=snapshot.map(r=>({id:r.session.id,revision:r.session.revision}));
    const selection=targets?.map(t=>({sessionId:t.sessionId,exerciseIds:[...t.exerciseIds]}));
    return this.transaction([...recordStores,'metadata','formDrafts','drafts'],'readwrite',async tx=>{
      const sessions=await requestValue<Session[]>(tx.objectStore('sessions').getAll());
      if(sessions.length!==expected.length||sessions.some(s=>!expected.some(e=>e.id===s.id&&e.revision===s.revision)))throw new RevisionConflictError();
      const affected=selection?new Set(selection.map(t=>t.sessionId)):new Set(sessions.map(s=>s.id));
      const drafts=await requestValue<FormDraft[]>(tx.objectStore('formDrafts').getAll());
      if(drafts.some(d=>d.value.expectedRevision!==null&&affected.has(d.value.id)))throw new StorageError('data_integrity','相关训练有未完成的编辑草稿，请先继续编辑或舍弃草稿。');
      for(const session of sessions.filter(s=>affected.has(s.id))){
        const data=await this.readParts(tx,session.id);
        const record=reconstruct(session,data.exercises,data.sets);
        const ids=selection?new Set(selection.filter(t=>t.sessionId===session.id).flatMap(t=>t.exerciseIds)):new Set(record.exercises.map(e=>e.id));
        if([...ids].some(id=>!record.exercises.some(e=>e.id===id)))throw new RevisionConflictError();
        const exercises=record.exercises.filter(e=>!ids.has(e.id)).map((e,i)=>({...e,position:i+1}));
        const sets=record.sets.filter(s=>!ids.has(s.exerciseEntryId));
        if(exercises.length){const next=parseWorkout({...record,session:{...session,revision:session.revision+1},exercises,sets});tx.objectStore('sessions').put(next.session);for(const e of next.exercises)tx.objectStore('sessionExercises').put(e);}
        else{tx.objectStore('sessions').delete(session.id);tx.objectStore('metadata').put({key:'deleted:'+session.id});}
        for(const e of record.exercises.filter(e=>ids.has(e.id)))tx.objectStore('sessionExercises').delete(e.id);
        for(const g of record.sets.filter(g=>ids.has(g.exerciseEntryId)))tx.objectStore('sets').delete(g.id);
      }
    });
  }

  async listDeletedActions():Promise<DeletedAction[]> {
    return this.transaction(['metadata'],'readwrite',async tx=>{
      const rows=await requestValue<Array<{key:string}>>(tx.objectStore('metadata').getAll());
      const result:DeletedAction[]=[];
      for(const row of rows.filter(r=>r.key.startsWith(recyclePrefix))){
        const item=row as DeletedAction;
        if(item.deletedAt+recycleLifetime<=Date.now())tx.objectStore('metadata').delete(item.key);
        else result.push(item);
      }
      return result.sort((a,b)=>b.deletedAt-a.deletedAt);
    });
  }

  /** Delete exactly one selected occurrence; snapshot and mutation commit together. */
  async removeAction(sessionId:string,exerciseId:string,expectedRevision:number):Promise<DeletedAction> {
    return this.transaction([...recordStores,'metadata','formDrafts','drafts'],'readwrite',async tx=>{
      const session=await requestValue<Session|undefined>(tx.objectStore('sessions').get(sessionId));
      if(!session||session.revision!==expectedRevision)throw new RevisionConflictError();
      const forms=await requestValue<FormDraft[]>(tx.objectStore('formDrafts').getAll());
      const drafts=await requestValue<StoredDraft[]>(tx.objectStore('drafts').getAll());
      if(forms.some(d=>d.value.id===sessionId)||drafts.some(d=>d.record.session.id===sessionId))throw new Error('这次训练有编辑草稿，请先保存或舍弃草稿。');
      const data=await this.readParts(tx,sessionId),before=reconstruct(session,data.exercises,data.sets);
      const removed=before.exercises.find(e=>e.id===exerciseId);
      if(!removed)throw new RevisionConflictError();
      const exercises=before.exercises.filter(e=>e.id!==exerciseId).map((e,i)=>({...e,position:i+1}));
      const sets=before.sets.filter(s=>s.exerciseEntryId!==exerciseId);
      const after=exercises.length?parseWorkout({...before,session:{...session,revision:session.revision+1},exercises,sets}):null;
      const receipt:DeletedAction={key:recyclePrefix+crypto.randomUUID(),deletedAt:Date.now(),name:removed.rawName,before,afterRevision:after?.session.revision??null};
      tx.objectStore('metadata').add(receipt);
      if(after){tx.objectStore('sessions').put(after.session);for(const e of after.exercises)tx.objectStore('sessionExercises').put(e);}
      else{tx.objectStore('sessions').delete(sessionId);tx.objectStore('metadata').put({key:'deleted:'+sessionId});}
      tx.objectStore('sessionExercises').delete(exerciseId);
      for(const set of before.sets.filter(s=>s.exerciseEntryId===exerciseId))tx.objectStore('sets').delete(set.id);
      return receipt;
    });
  }

  async restoreAction(key:string):Promise<void> {
    return this.transaction([...recordStores,'metadata','formDrafts','drafts'],'readwrite',async tx=>{
      if(!key.startsWith(recyclePrefix))throw new Error('恢复条目无效');
      const receipt=await requestValue<DeletedAction|undefined>(tx.objectStore('metadata').get(key));
      if(!receipt||receipt.deletedAt+recycleLifetime<=Date.now())throw new Error('该删除记录已恢复或超过30天');
      const before=parseWorkout(receipt.before),id=before.session.id;
      const current=await requestValue<Session|undefined>(tx.objectStore('sessions').get(id));
      if((current?.revision??null)!==receipt.afterRevision)throw new Error('这次训练删除后已有修改，为避免覆盖，不能直接撤销；可下载删除前快照恢复为新草稿。');
      const forms=await requestValue<FormDraft[]>(tx.objectStore('formDrafts').getAll());
      const drafts=await requestValue<StoredDraft[]>(tx.objectStore('drafts').getAll());
      if(forms.some(d=>d.value.id===id)||drafts.some(d=>d.record.session.id===id))throw new Error('这次训练有编辑草稿，请先处理草稿再恢复。');
      // Identity collisions abort the transaction instead of overwriting another workout.
      for(const e of before.exercises){const old=await requestValue<ExerciseEntry|undefined>(tx.objectStore('sessionExercises').get(e.id));if(old&&old.sessionId!==id)throw new RevisionConflictError();}
      for(const set of before.sets){const old=await requestValue<StoredSet|undefined>(tx.objectStore('sets').get(set.id));if(old&&old.sessionId!==id)throw new RevisionConflictError();}
      const restored=parseWorkout({...before,session:{...before.session,revision:(receipt.afterRevision??before.session.revision)+1}});
      tx.objectStore('sessions').put(restored.session);
      for(const e of restored.exercises)tx.objectStore('sessionExercises').put(e);
      for(const set of restored.sets)tx.objectStore('sets').put({sessionId:id,record:set});
      tx.objectStore('metadata').delete('deleted:'+id);
      tx.objectStore('metadata').delete(key);
      // Consecutive deletions can be undone in reverse order without weakening revision checks.
      const receipts=await requestValue<DeletedAction[]>(tx.objectStore('metadata').getAll());
      for(const older of receipts){
        if(older.key.startsWith(recyclePrefix)&&older.key!==key&&older.before.session.id===id&&older.afterRevision===before.session.revision)
          tx.objectStore('metadata').put({...older,afterRevision:restored.session.revision});
      }
    });
  }

  async saveDraft(input: unknown, previousToken: string | null): Promise<StoredDraft> {
    const draft = parseDraft(input);
    if (previousToken !== null && !nonempty(previousToken)) throw new TypeError('需要旧草稿 token 或 null');
    if (draft.token === previousToken) throw new TypeError('每次修改草稿需新的 token');
    return this.transaction(['drafts'], 'readwrite', async tx => {
      const current = await requestValue<StoredDraft | undefined>(tx.objectStore('drafts').get(draft.id));
      if (previousToken === null ? current !== undefined : current?.token !== previousToken) throw new DraftConflictError();
      tx.objectStore('drafts').put(draft);
      return draft;
    });
  }

  async getDraft(id: string): Promise<StoredDraft | null> {
    if (!nonempty(id)) throw new TypeError('需要草稿 ID');
    return this.transaction(['drafts'], 'readonly', async tx => {
      const value: unknown = await requestValue(tx.objectStore('drafts').get(id));
      if (value === undefined) return null;
      try { return parseDraft(value); }
      catch (error) { throw new StorageError('data_integrity', '草稿校验失败，未删除原数据', error); }
    });
  }

  async deleteDraft(id: string, expectedToken: string): Promise<void> {
    checkReference({ id, token: expectedToken });
    return this.transaction(['drafts'], 'readwrite', async tx => {
      const draft = await requestValue<StoredDraft | undefined>(tx.objectStore('drafts').get(id));
      if (draft?.token !== expectedToken) throw new DraftConflictError();
      tx.objectStore('drafts').delete(id);
    });
  }

  async bodyPreferences(date:string):Promise<BodyPreferences>{
    return this.transaction(['settings'],'readonly',async tx=>{
      const store=tx.objectStore('settings');
      const body:BodyPreferences={feelings:{},goals:{}};
      const daily=feedbackPrefix+date+':';
      const read=(prefix:string)=>requestValue<{key:string;value:unknown}[]>(
        store.getAll(IDBKeyRange.bound(prefix,prefix+'\uffff')));
      const [feelings,goals]=await Promise.all([read(daily),read(goalPrefix)]);
      for(const {key,value} of feelings)body.feelings[key.slice(daily.length) as RegionId]=parseFeedback(key,value);
      for(const {key,value} of goals)body.goals[key.slice(goalPrefix.length) as RegionId]=parseGoal(key,value);
      return body;
    });
  }

  async setRollingGoal(region:RegionId,value:number|null,previous:number|null){
    const key=goalPrefix+region;
    if(value!==null)parseGoal(key,value);
    return this.transaction(['settings'],'readwrite',async tx=>{
      const store=tx.objectStore('settings');
      const row=await requestValue<{value:unknown}|undefined>(store.get(key));
      if((row?parseGoal(key,row.value):null)!==previous)throw new RevisionConflictError();
      if(value===null)store.delete(key);
      else store.put({key,value});
    });
  }

  async getFeedback(date:string,region:RegionId):Promise<Feeling|null>{
    const key=feedbackKey(date,region);
    return this.transaction(['settings'],'readonly',async tx=>{
      const row=await requestValue<{value:unknown}|undefined>(tx.objectStore('settings').get(key));
      return row?parseFeedback(key,row.value):null;
    });
  }

  async setFeedback(date:string,region:RegionId,value:Feeling|null,previous:Feeling|null){
    const key=feedbackKey(date,region);
    if(value!==null)parseFeedback(key,value);
    return this.transaction(['settings'],'readwrite',async tx=>{
      const store=tx.objectStore('settings');
      const row=await requestValue<{value:unknown}|undefined>(store.get(key));
      if((row?parseFeedback(key,row.value):null)!==previous)throw new RevisionConflictError();
      if(value===null)store.delete(key);
      else store.put({key,value});
    });
  }

  async getPreferences(): Promise<Preferences | null> {
    return this.transaction(['settings'], 'readonly', async tx => {
      const row = await requestValue<{ key: string; value: unknown } | undefined>(tx.objectStore('settings').get('preferences'));
      return row ? parsePreferences(row.value) : null;
    });
  }

  async setPreferences(value: unknown): Promise<Preferences> {
    const p = parsePreferences(value);
    return this.transaction(['settings'], 'readwrite', async tx => {
      tx.objectStore('settings').put({ key: 'preferences', value: p }); return p;
    });
  }

  async getFormDraft(): Promise<FormDraft | null> {
    return this.transaction(['formDrafts'], 'readonly', async tx => {
      const row = await requestValue<FormDraft | undefined>(tx.objectStore('formDrafts').get('active'));
      if (!row) return null;
      if (!nonempty(row.token)) throw new StorageError('data_integrity', '草稿标记无效');
      return { id: 'active', token: row.token, value: parseForm(row.value), ...pendingText(row.pendingText) };
    });
  }

  async saveFormDraft(value: unknown, previousToken: string | null, token: string, input?:string): Promise<FormDraft> {
    const form = parseForm(value);
    if (!nonempty(token) || previousToken === token) throw new TypeError('草稿需新的 token');
    return this.transaction(['formDrafts'], 'readwrite', async tx => {
      const current = await requestValue<FormDraft | undefined>(tx.objectStore('formDrafts').get('active'));
      if (previousToken === null ? current !== undefined : current?.token !== previousToken) throw new DraftConflictError();
      const row: FormDraft = { id: 'active', token, value: form, ...pendingText(input) };
      tx.objectStore('formDrafts').put(row); return row;
    });
  }

  async discardFormDraft(token: string): Promise<void> {
    return this.transaction(['formDrafts'], 'readwrite', async tx => {
      const current = await requestValue<FormDraft | undefined>(tx.objectStore('formDrafts').get('active'));
      if (current?.token !== token) throw new DraftConflictError();
      tx.objectStore('formDrafts').delete('active');
    });
  }

  async getPersonalExercises():Promise<PersonalExercises|null> {
    return this.transaction(['settings'],'readonly',async tx=>{const row=await requestValue<{value:unknown}|undefined>(tx.objectStore('settings').get('personalExercises'));return row?parsePersonal(row.value):null;});
  }
  async savePersonalExercises(input:unknown,expectedRevision:number|null):Promise<PersonalExercises> {
    const next=parsePersonal(input);checkRevision(expectedRevision);
    return this.transaction(['settings'],'readwrite',async tx=>{const row=await requestValue<{value:unknown}|undefined>(tx.objectStore('settings').get('personalExercises'));const current=row?parsePersonal(row.value):null;
      if((current?.revision??null)!==expectedRevision)throw new TypeError('动作归档已在其他页面变化，请重新打开');
      if(next.revision!==(expectedRevision===null?1:expectedRevision+1))throw new TypeError('动作归档版本不连续');
      tx.objectStore('settings').put({key:'personalExercises',value:next});return next;});
  }
  async getPlanning(): Promise<Planning | null> {
    return this.transaction(['settings'], 'readonly', async tx => {
      const row = await requestValue<{ value: unknown } | undefined>(tx.objectStore('settings').get('planning'));
      return row ? parsePlanning(row.value) : null;
    });
  }
  async savePlanning(input: unknown, expectedRevision: number | null): Promise<Planning> {
    const p = parsePlanning(input); checkRevision(expectedRevision);
    return this.transaction(['settings'], 'readwrite', async tx => {
      const row = await requestValue<{ value: unknown } | undefined>(tx.objectStore('settings').get('planning'));
      const current = row ? parsePlanning(row.value) : null;
      if ((current?.revision ?? null) !== expectedRevision) throw new TypeError('目标或安排已在另一页面变化，请重新打开核对');
      if (expectedRevision === Number.MAX_SAFE_INTEGER) throw new TypeError('安排版本已达上限');
      const value = parsePlanning({ ...p, revision: expectedRevision === null ? 0 : expectedRevision + 1 });
      tx.objectStore('settings').put({ key: 'planning', value }); return value;
    });
  }
  async getAcceptedSuggestion(): Promise<AcceptedSuggestion | null> {
    return this.transaction(['settings'], 'readonly', async tx => {
      const row = await requestValue<{ value: unknown } | undefined>(tx.objectStore('settings').get('acceptedSuggestion'));
      return row ? parseAccepted(row.value) : null;
    });
  }
  async acceptSuggestion(input: unknown): Promise<AcceptedSuggestion> {
    const accepted = parseAccepted(input);
    return this.transaction([...recordStores, 'settings'], 'readwrite', async tx => {
      const sessions = await requestValue<Session[]>(tx.objectStore('sessions').getAll());
      const records: WorkoutRecord[] = [];
      for (const session of sessions) { const parts = await this.readParts(tx, session.id); records.push(reconstruct(session, parts.exercises, parts.sets)); }
      const settings = tx.objectStore('settings');
      const p = await requestValue<{ value: unknown } | undefined>(settings.get('planning'));
      const prefsRow = await requestValue<{ value: unknown } | undefined>(settings.get('preferences'));
      const prefs = prefsRow ? parsePreferences(prefsRow.value) : defaultPreferences();
      const scope = localDate(new Date(), prefs.timeZone) + '|' + prefs.weekStartsOn + '|' + prefs.timeZone;
      const planning = p ? parsePlanning(p.value) : null;
      if (scope !== accepted.scope || evidenceKey(records, planning, scope) !== accepted.candidate.evidenceKey) throw new TypeError('记录、目标或日期已变化，建议已过期，请重新生成');
      const calculated = recommendation(records, planning, accepted.candidate.exerciseId, scope, accepted.contextConfirmed);
      if (JSON.stringify(calculated) !== JSON.stringify(accepted.candidate)) throw new TypeError('建议与当前程序计算不一致，未采纳');
      settings.put({ key: 'acceptedSuggestion', value: accepted }); return accepted;
    });
  }

  async exportBackup(): Promise<Backup> {
    return this.transaction(['sessions', 'sessionExercises', 'sets', 'drafts', 'metadata', 'settings', 'formDrafts'], 'readonly', async tx => {
      const stores: Record<string, unknown[]> = {};
      const names: StoreName[] = ['sessions', 'sessionExercises', 'sets', 'drafts', 'metadata', 'settings', 'formDrafts'];
      await Promise.all(names.map(async name => { stores[name] = await requestValue(tx.objectStore(name).getAll()); }));
      // Deleted snapshots are local recovery material, not active-record backups.
      stores.metadata=stores.metadata!.filter(row=>!(row as {key:string}).key.startsWith(recyclePrefix));
      const withIntent = (stores.formDrafts as FormDraft[]).some(row=>Object.hasOwn(row.value,'intent'));
      const hasGoals=stores.settings!.some(row=>(row as {key:string}).key.startsWith(goalPrefix));
      const hasFeedback=stores.settings!.some(row=>(row as {key:string}).key.startsWith(feedbackPrefix));
      const backup: Backup = { format: 'musclering-backup', schemaVersion: hasGoals ? 6 : hasFeedback ? 5 : stores.settings!.some(row=>(row as {key:string}).key==='personalExercises') ? 4 : withIntent ? 3 : 2, databaseVersion: 2, exportedAt: new Date().toISOString(), stores };
      validateBackup(backup); return backup;
    });
  }

  /** Merge only: collisions abort the entire import; existing preferences and form draft are retained. */
  async importBackup(input: unknown): Promise<number> {
    const backup = validateBackup(input);
    const names: StoreName[] = ['sessions', 'sessionExercises', 'sets', 'drafts', 'metadata', 'settings', 'formDrafts'];
    return this.transaction(names, 'readwrite', async tx => {
      for (const session of backup.stores.sessions as Session[]) {
        if (await requestValue(tx.objectStore('metadata').get('deleted:' + session.id))) throw new StorageError('identity_collision', '备份含已删除训练ID，整次导入已取消');
      }
      for (const name of names) for (const row of backup.stores[name] ?? []) {
        const r = row as { key?: string; id?: string };
        if (name === 'metadata') {
          if (r.key === 'schema') continue;
          const id = r.key!.slice('deleted:'.length);
          if (await requestValue(tx.objectStore('sessions').get(id))) throw new StorageError('identity_collision', '备份删除标记与本机训练冲突');
          tx.objectStore(name).put(row);
        } else if (name === 'settings' || name === 'formDrafts') {
          const key = name === 'settings' ? r.key! : r.id!;
          const existing=await requestValue<{value:unknown}|undefined>(tx.objectStore(name).get(key));
          if(name==='settings'&&key.startsWith(goalPrefix)&&existing&&existing.value!==(row as {value:unknown}).value)
            throw new TypeError('肌群目标与本机冲突，整次导入已取消');
          if(name==='settings'&&key.startsWith(feedbackPrefix)&&existing&&existing.value!==(row as {value:unknown}).value)
            throw new TypeError('同一天的肌群反馈与本机冲突，整次导入已取消');
          if(name==='settings'&&key==='personalExercises'&&existing&&JSON.stringify(parsePersonal(existing.value))!==JSON.stringify(parsePersonal((row as {value:unknown}).value)))throw new TypeError('备份与本机动作归档不同，整次导入已取消');
          if(!existing)tx.objectStore(name).add(row);
        } else tx.objectStore(name).add(row);
      }
      return backup.stores.sessions!.length;
    });
  }
}

export interface Backup {
  readonly format: 'musclering-backup'; readonly schemaVersion: 1 | 2 | 3 | 4 | 5 | 6;
  readonly databaseVersion: 1 | 2; readonly exportedAt: string;
  readonly stores: Readonly<Record<string, unknown[]>>;
}

export function validateBackup(input: unknown): Backup {
  // Clone before validation so caller edits cannot affect the later transaction.
  const b = structuredClone(input) as Backup;
  const names = ['sessions', 'sessionExercises', 'sets', 'drafts', 'metadata', 'settings', 'formDrafts'];
  if (!b || b.format !== 'musclering-backup' || ![1, 2, 3, 4, 5, 6].includes(b.schemaVersion) || ![1, 2].includes(b.databaseVersion)
    || Object.keys(b).some(k => !['format', 'schemaVersion', 'databaseVersion', 'exportedAt', 'stores'].includes(k))
    || typeof b.exportedAt !== 'string' || !b.stores || typeof b.stores !== 'object'
    || Object.keys(b.stores).some(k => !names.includes(k))) throw new TypeError('不支持的备份格式或版本');
  for (const name of names) {
    if (b.databaseVersion === 1 && (name === 'settings' || name === 'formDrafts') && b.stores[name] === undefined) continue;
    if (!Array.isArray(b.stores[name]) || b.stores[name]!.length > 100_000) throw new TypeError('备份store无效');
    const keys = new Set<unknown>();
    for (const row of b.stores[name]!) {
      if (!row || typeof row !== 'object') throw new TypeError('备份行无效');
      const r = row as { id?: unknown; key?: unknown; record?: SetRecord; value?: unknown; token?: unknown; pendingText?: unknown };
      const key = name === 'sets' ? r.record?.id : name === 'metadata' || name === 'settings' ? r.key : r.id;
      if (!nonempty(key) || keys.has(key)) throw new TypeError('备份ID无效或重复'); keys.add(key);
      if (name === 'drafts') parseDraft(row);
      if (name === 'formDrafts') {
        pendingText(r.pendingText);
        if (r.id !== 'active' || !nonempty(r.token)) throw new TypeError('表单草稿无效'); const form = parseForm(r.value);
        if (b.schemaVersion < 3 && Object.hasOwn(form,'intent')) throw new TypeError('含计划模式的草稿需备份版本3');
      }
      if (name === 'settings') {
        if (Object.keys(r).some(k => !['key', 'value'].includes(k))) throw new TypeError('未知设置');
        if (r.key === 'preferences') parsePreferences(r.value);
        else if (b.schemaVersion >= 6 && key.startsWith(goalPrefix)) parseGoal(key,r.value);
        else if (b.schemaVersion >= 5 && key.startsWith(feedbackPrefix)) parseFeedback(key,r.value);
        else if (b.schemaVersion >= 4 && r.key === 'personalExercises') parsePersonal(r.value);
        else if (b.schemaVersion >= 2 && r.key === 'planning') parsePlanning(r.value);
        else if (b.schemaVersion >= 2 && r.key === 'acceptedSuggestion') parseAccepted(r.value);
        else throw new TypeError('未知设置');
      }
      if (name === 'metadata' && key !== 'schema' && !key.startsWith('deleted:')) throw new TypeError('未知元数据');
    }
  }
  const sessions = b.stores.sessions as Session[];
  const exercises = b.stores.sessionExercises as ExerciseEntry[];
  const sets = b.stores.sets as StoredSet[];
  const ids = new Set(sessions.map(s => s.id));
  if (exercises.some(e => !ids.has(e.sessionId)) || sets.some(s => !ids.has(s.sessionId))) throw new TypeError('备份含孤立记录');
  for (const s of sessions) reconstruct(s, exercises.filter(e => e.sessionId === s.id), sets.filter(g => g.sessionId === s.id));
  for (const m of b.stores.metadata as { key: string; version?: number }[]) {
    if (m.key === 'schema' ? m.version !== b.databaseVersion : ids.has(m.key.slice(8))) throw new TypeError('备份元数据冲突');
  }
  if (!b.stores.metadata!.some(m => (m as { key: string }).key === 'schema')) throw new TypeError('缺少版本标记');
  return b;
}
