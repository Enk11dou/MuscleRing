import {fatigueMap} from '../domain/fatigue.ts';
import {priorities,weightedVolumes} from './body-priority.ts';
import type {BodyPreferences} from '../domain/muscle-feedback.ts';
import {FatigueLegend,GoalList,MuscleStatus,PriorityList} from './MuscleStatus.tsx';
import type {RegionId} from '../domain/regions.ts';
import {EffortRating,RolePicker} from './TrainingReview.tsx';
import {autoAssign,classifyUnknown,proposal,roleMemory,regionVolume,rollingRange,TRACKING_START} from './training-load.ts';
import type {Roles} from './training-load.ts';
import {RestTimer} from './RestTimer.tsx';
import {ActionDeletion} from './ActionDeletion.tsx';
import type {ActionDeleteRequest} from './ActionDeletion.tsx';
import {RestAlertSettings} from './RestAlerts.tsx';
import {ExerciseRecall,HistoryNameInput} from './ExerciseRecall.tsx';
import {recallExercises,recalledSetText} from './exercise-recall.ts';
import type {RecalledExercise} from './exercise-recall.ts';
import {SpeechInput} from './SpeechInput.tsx';
import {RecordComposer,useRecordViewport} from './RecordComposer.tsx';
import {ExerciseTabs} from './ExerciseTabs.tsx';
import {selectionAfterChange} from './record-selection.ts';
import {AiDebug} from './AiDebug.tsx';
import {SwipeAction} from './SwipeAction.tsx';
import {personalName,personalRecords,emptyPersonalExercises} from '../domain/personal-exercises.ts';
import type {PersonalExercises} from '../domain/personal-exercises.ts';
import {MergeExercises} from './MergeExercises.tsx';
import { hasFormContent } from './plans.ts';
import { TrainingStats } from './TrainingStats.tsx';
import { commonExercise } from '../domain/exercises.ts';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { WorkoutRepository, validateBackup } from '../data/index.ts';
import type { Backup } from '../data/index.ts';
import type { WorkoutRecord } from '../domain/index.ts';
import { asNewForm, atFirstSave, blankForm, blankSet, defaultPreferences, fromRecord, localDate, parseForm, toRecord, uid } from './model.ts';
import type { Preferences, WorkoutForm, FormExercise, FormSet } from './model.ts';
import type {WorkoutAgent} from './workout-agent.ts';
import {sendSheet,hasExercises} from './sheet.ts';
import type {Marks,Choice} from './sheet.ts';
import { Brand, Icon, Modal, download } from './ui.tsx';
import { AiConnection } from './AiConnection.tsx';
import { regionActivities, regionEntries } from '../domain/regions.ts';
import { BodyMap, regionLabels } from './BodyMap.tsx';

type Screen = 'home' | 'history' | 'settings' | 'record' | 'suggestions';
const errorText = (error: unknown): string => {
  if (error instanceof TypeError && /fetch|network|load failed/i.test(error.message)) return '无法连接训练服务，输入已保留。请确认服务运行后重试；仍可手动记录。';
  if (error instanceof Error && error.name === 'RevisionConflictError') return '这条训练已在另一页面修改，请保留当前草稿，重新核对历史版本。';
  if (error instanceof Error && error.name === 'WorkoutValidationError') return '请检查各组数值、日期和时区；RPE应为0–10，次数须为正整数，未知请留空。';
  return error instanceof Error ? error.message : '操作未成功，输入仍保留在当前页面';
};
const dateLabel = (date: string) => new Date(date + 'T12:00:00Z').toLocaleDateString('zh-CN', { timeZone: 'UTC', month: 'long', day: 'numeric' });



export function App() {
  const [personal,setPersonal]=useState<PersonalExercises|null>(null);
  const [merging,setMerging]=useState(false);
  const [repo, setRepo] = useState<WorkoutRepository | null>(null);
  const [prefs, setPrefs] = useState<Preferences>(defaultPreferences);
  const [settings, setSettings] = useState<Preferences>(defaultPreferences);
  const [records, setRecords] = useState<readonly WorkoutRecord[]>([]);
  const memory=useMemo(()=>roleMemory(records),[records]);
  const [clock,setClock]=useState(()=>new Date());
  useEffect(()=>{
    const update=()=>setClock(new Date());
    const timer=setInterval(update,30000);
    window.addEventListener('focus',update);
    return ()=>{clearInterval(timer);window.removeEventListener('focus',update)};
  },[]);
  const [screen, setScreen] = useState<Screen>('home');
  const [form, setForm] = useState<WorkoutForm | null>(null);
  const [activeId,setActiveId]=useState<string|null>(null);
  const [recordMenu,setRecordMenu]=useState(false);
  const original=useMemo(()=>form?records.find(r=>r.session.id===form.id):undefined,[records,form?.id]);
  function isNewEntry(e:FormExercise){
    return !!form&&form.localDate>=TRACKING_START&&!original?.exercises.some(old=>old.id===e.id&&old.rawName===e.rawName);
  }
  const activeExercise=form?.exercises.find(e=>e.id===activeId)??form?.exercises[0];
  const recording=screen==='record'&&!!form;
  useRecordViewport(recording);
  const currentForm=useRef(form);currentForm.current=form;
  const recalled=useMemo(()=>form?recallExercises(records,personal??emptyPersonalExercises(),form):[],[records,personal,form?.id,form?.localDate,form?.expectedRevision]);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [draftState, setDraftState] = useState('');
  const [draftActive, setDraftActive] = useState(false);
  const [draftPrompt, setDraftPrompt] = useState<{proceed:()=>void;label:string}|null>(null);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [search, setSearch] = useState('');
  const [trash,setTrash]=useState(false);
  const [sheetInput,setSheetInput]=useState('');
  const [sheetPhase,setSheetPhase]=useState('');
  const [sheetMessages,setSheetMessages]=useState<string[]>([]);
  const [sheetPreview,setSheetPreview]=useState<FormExercise[]>([]);
  const [sheetChoices,setSheetChoices]=useState<Choice[]>([]);
  const [,setSheetMarks]=useState<Marks>({});
  const [sheetReceipt,setSheetReceipt]=useState<{before:WorkoutForm;after:WorkoutForm;text:string;count:number}|null>(null);
  const [connecting, setConnecting] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [speechActive,setSpeechActive]=useState(false);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [agentEnabled,setAgentEnabled]=useState(false);
  const agentSession=useRef<{id:string;agent:WorkoutAgent}|null>(null);
  const [backup, setBackup] = useState<Backup | null>(null);
  const [incomingForm, setIncomingForm] = useState<WorkoutForm | null>(null);
  const [conflict, setConflict] = useState<{ latest: WorkoutRecord | null } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [discardConfirm,setDiscardConfirm]=useState(false);
  const [actionDelete,setActionDelete]=useState<ActionDeleteRequest|null>(null);
  const [bulkDelete,setBulkDelete]=useState<{name:string|null;step:1|2;snapshot:readonly WorkoutRecord[];targets?:{sessionId:string;exerciseIds:string[]}[]}|null>(null);
  const [showFatigue,setShowFatigue]=useState(true);
  const [muscle, setMuscle] = useState<string | null>(null);
  const [manualEntry, setManualEntry] = useState(false);
  const token = useRef<string | null>(null);
  const generation = useRef(0);
  const saving = useRef(false);
  const autoBlocked = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const parseAbort = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true; let connection: WorkoutRepository | null = null;
    void (async () => {
      try {
        connection = await WorkoutRepository.open();
        const [saved, preferences, draft,personalState] = await Promise.all([connection.list(), connection.getPreferences(), connection.getFormDraft(),connection.getPersonalExercises()]);
        if (!active) { connection.close(); return; }
        setRepo(connection); setRecords(saved); setPersonal(personalState);
        const p = preferences ?? defaultPreferences(); setPrefs(p); setSettings(p);
        if (draft && (draft.pendingText?.trim()||hasFormContent(draft.value))) { token.current = draft.token; setDraftActive(true); setSheetInput(draft.pendingText??(hasExercises(draft.value)?'':draft.value.rawText)); setForm(draft.value); setDraftState('已恢复本地草稿'); }
        else if(draft) await connection.discardFormDraft(draft.token); // Only a content-free legacy draft; CAS protects another tab's edits.
      } catch (e) { if (active) setError(errorText(e)); }
      finally { if (active) setLoading(false); }
    })();
    void fetch('/api/v1/health').then(r => r.ok ? r.json() : null).then((r: { aiConfigured?: boolean;workoutAgent?:boolean } | null) => {
      if (active){setAiConfigured(r?.aiConfigured === true);setAgentEnabled(r?.workoutAgent===true);}
    }).catch(() => {});
    const online = () => setOffline(!navigator.onLine);
    window.addEventListener('online', online); window.addEventListener('offline', online);
    return () => { active = false; connection?.close(); window.removeEventListener('online', online); window.removeEventListener('offline', online); };
  }, []);

  useEffect(() => {
    if (!form || !repo || !draftActive || autoBlocked.current) return;
    const snapshot = structuredClone(form);
    setDraftState('草稿尚未写入');
    const timer = setTimeout(() => {
      if (saving.current) return;
      queue.current = queue.current.then(async () => {
        try {
          const row = await repo.saveFormDraft(snapshot, token.current, uid(),sheetInput); token.current = row.token;
          if (currentForm.current === form) setDraftState('草稿已保存在本机');
        } catch (e) {
          autoBlocked.current = true; setDraftState('草稿未能保存，请保留此页面'); setError(errorText(e));
        }
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [form, repo, draftActive,sheetInput]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (form && (!!sheetInput.trim() || (!draftActive&&form.expectedRevision===null&&hasFormContent(form)) || autoBlocked.current || (draftActive&&draftState.includes('尚未')) || saving.current)) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [form, draftState, draftActive,sheetInput]);

  async function refresh() { if(repo){const [rows,state]=await Promise.all([repo.list(),repo.getPersonalExercises()]);setClock(new Date());setRecords(rows);setPersonal(state);} }
  function navigate(next: Screen) {
    setRecordMenu(false);setScreen(next); setError(''); setNotice(''); window.scrollTo(0, 0); }
  const pendingInput = !!form && (!!sheetInput.trim() || draftActive || autoBlocked.current || (form.expectedRevision===null&&hasFormContent(form)));
  function edit(change: (value: WorkoutForm) => WorkoutForm) {
    if(!form)return;
    generation.current++; parseAbort.current?.abort(); setParsing(false); setSheetPreview([]);setSheetChoices([]);
    setSheetReceipt(null);setSheetMarks({});
    const next=change(form);
    if(hasFormContent(next)&&(manualEntry||form.expectedRevision!==null||next.intent==='execute_plan'))setDraftActive(true);
    setForm(next);
  }
  function guardInput(proceed:()=>void,label:string) {
    if(pendingInput){setError('');setDraftPrompt({proceed,label});return;}
    proceed();
  }
  function requestBulkDelete(name:string|null) {
    const prepare=()=>{const snapshot=structuredClone(records);const targets=name===null?undefined:snapshot.map(r=>({sessionId:r.session.id,exerciseIds:r.exercises.filter(e=>personalName(e.rawName,personal??emptyPersonalExercises())===name).map(e=>e.id)})).filter(t=>t.exerciseIds.length>0);setError('');setBulkDelete({name,step:1,snapshot,...(targets?{targets}:{})});};
    if(form&&form.expectedRevision!==null&&pendingInput)guardInput(prepare,'删除记录');else prepare();
  }
  async function confirmBulkDelete() {
    if(!repo||!bulkDelete||busy)return;
    if(bulkDelete.name===null&&bulkDelete.step===1){setBulkDelete({...bulkDelete,step:2});return;}
    setBusy(true);saving.current=true;
    try{await queue.current;await repo.removeRecords(bulkDelete.snapshot,bulkDelete.targets);await refresh();setBulkDelete(null);setNotice(bulkDelete.name===null?'所有已保存记录已删除，肌群反馈、目标、偏好与未完成草稿保留':'已删除“'+bulkDelete.name+'”的历史记录');}
    catch(e){await refresh().catch(()=>{});setError(e instanceof Error&&e.name==='RevisionConflictError'?'记录已在其他页面变化，本次未删除。请取消并重新确认。':errorText(e));}
    finally{setBusy(false);saving.current=false;}
  }

  function openForm(value:WorkoutForm,manual=false,active=false) {
    setActiveId(value.exercises[0]?.id??null);
    agentSession.current=null;
    token.current=null;autoBlocked.current=false;generation.current++;parseAbort.current?.abort();setParsing(false);setSheetPreview([]);setSheetChoices([]);setManualEntry(manual);setDraftActive(active);setDraftState('');setSheetInput(hasExercises(value)?'':value.rawText);setSheetReceipt(null);setSheetMarks({});setSheetMessages([]);setForm(value);navigate('record');
  }
  function start(record?: WorkoutRecord) {
    if(form&&record?.session.id===form.id){navigate('record');return;}
    if(!record&&form&&(form.expectedRevision===null||pendingInput)){navigate('record');return;}
    guardInput(()=>openForm(record?fromRecord(record):blankForm(prefs),!!record),record?'修改这条记录':'记录训练');
  }
  async function save() {
    if (!form || !repo || saving.current || legacyPlan) return;
    setError(''); setNotice('');
    try {
      const eligible=new Set<string>();
      const items=form.exercises.map(e=>{
        if(!isNewEntry(e))return e;
        eligible.add(e.id);
        return autoAssign(e,memory);
      });
      const forSave=atFirstSave({...form,exercises:items},new Date());
      if(original&&original.session.localDate!==form.localDate)delete forSave.endTime;
      if(!original&&form.localDate<TRACKING_START)delete forSave.effort;
      const record=toRecord(forSave);
      saving.current = true; setBusy(true); parseAbort.current?.abort(); setParsing(false);
      await queue.current;
      setDraftActive(true);
      const row = await repo.saveFormDraft(form, token.current, uid(),sheetInput); token.current = row.token;
      const next=sheetInput.trim()?{id:'active',token:uid(),value:blankForm(prefs),pendingText:sheetInput}:undefined;
      const result = await repo.save(record, form.expectedRevision, undefined, { id: 'active', token: row.token },next);
      token.current=next?.token??null; autoBlocked.current=false; generation.current++;
      setForm(next?.value??null);setDraftActive(!!next);setDraftState(next?'草稿已保存在本机':'');
      setSheetInput(next?.pendingText??'');setManualEntry(false);agentSession.current=null;
      setSheetReceipt(null);setSheetMarks({});setSheetMessages([]);setSheetPreview([]);setSheetChoices([]);
      setScreen('home');setSelected(result.record.session.id);
      await refresh();
      // Classification cannot block local saving or overwrite a later correction.
      if(aiConfigured&&!offline&&eligible.size){
        const saved=result.record;
        void classifyUnknown(saved,eligible).then(async enriched=>{
          if(!enriched||currentForm.current?.id===saved.session.id)return;
          const updated=await repo.save(enriched,saved.session.revision);
          setRecords(rows=>rows.map(r=>r.session.id===saved.session.id&&r.session.revision===saved.session.revision?updated.record:r));
        }).catch(()=>{ /* Keep the committed workout on conflict, deletion or unavailable storage. */ });
      }
      setNotice(next?'训练已保存，未发送的文字已留在「继续记录」':'训练已保存在本机');
    } catch (e) {
      // Only search for an invalid hidden tab when form validation failed.
      if (!saving.current) {
        for (const exercise of form.exercises) {
          try { toRecord({...form,exercises:[exercise]}); }
          catch { setActiveId(exercise.id); break; }
        }
      }
      setError(errorText(e));
      if (e instanceof Error && e.name === 'RevisionConflictError') {
        try { setConflict({ latest: await repo.get(form.id) }); } catch { /* Preserve the editing buffer. */ }
      }
    }
    finally { saving.current = false; setBusy(false); }
  }
  async function discard(proceed?:()=>void) {
    if (!repo || !form || busy) return;
    saving.current = true; setBusy(true); setError(''); generation.current++; parseAbort.current?.abort(); setParsing(false);
    try {
      await queue.current;
      if (token.current) await repo.discardFormDraft(token.current);
      token.current = null; generation.current++; setForm(null);setDraftActive(false);setDraftState('');setSheetInput('');setSheetMessages([]);setSheetReceipt(null);agentSession.current=null;setManualEntry(false);setDiscardConfirm(false); autoBlocked.current = false; setSheetPreview([]);setSheetChoices([]); if(proceed)proceed();else navigate('home');
    } catch (e) { setError(errorText(e)); }
    finally { saving.current = false; setBusy(false); }
  }
  function inputSheet(text:string) {
    generation.current++;parseAbort.current?.abort();setParsing(false);setSheetPreview([]);setSheetChoices([]);setSheetInput(text);
  }
  async function parse(selectedExerciseId?:string) {
    if(!form||legacyPlan||parsing||!sheetInput.trim())return;
    const before=structuredClone(form),text=sheetInput.trim(),epoch=generation.current;
    const controller=new AbortController();parseAbort.current?.abort();parseAbort.current=controller;
    setParsing(true);setError('');setNotice('');setSheetMessages([]);setSheetChoices([]);setSheetPreview([]);setSheetPhase('正在连接 AI…');
    const timer=setTimeout(()=>controller.abort(),125_000);
    try {
      const onEvent=(event:import('./sheet.ts').SheetEvent)=>{
        if(generation.current!==epoch)return;
        if(event.type==='phase')setSheetPhase(event.message);
        if(event.type==='preview')setSheetPreview(rows=>[...rows,event.exercise]);
        if(event.type==='clarification'){setSheetChoices(event.choices);setSheetPhase(event.message);}
      };
      let result;
      if(agentEnabled){
        if(agentSession.current?.id!==before.id){const {WorkoutAgent}=await import('./workout-agent.ts');agentSession.current={id:before.id,agent:new WorkoutAgent()};}
        if(controller.signal.aborted||generation.current!==epoch)return;
        // Send only names actually present in this request, never historical sets or weights.
        const names=[...new Set(recalled.flatMap(item=>[item.name,...item.aliases]))]
          .filter(name=>name.trim()&&text.includes(name));
        const fullNames=names.filter(name=>!names.some(other=>other!==name&&other.includes(name)));
        result=await agentSession.current.agent.send(before,text,controller.signal,onEvent,fullNames);
      }else result=await sendSheet(before,text,controller.signal,onEvent,selectedExerciseId);
      if(generation.current!==epoch||controller.signal.aborted)return;
      if(result){
        if(result.form.intent==='plan'||result.form.intent==='execute_plan'||result.form.exercises.some(e=>e.sets.some(s=>s.status==='planned')))throw new Error('计划功能已停用，训练单未改动；请只记录实际训练。');
        setSheetMessages(result.messages);
        if(result.count){
          setActiveId(current=>selectionAfterChange(before.exercises,result.form.exercises,current));
          generation.current++;setForm(result.form);setDraftActive(true);setManualEntry(true);
          setSheetReceipt({before,after:result.form,text,count:result.count});setSheetMarks(result.marks);setSheetInput('');
        }else if(!result.messages.length)setSheetMessages(['没有需要修改的内容，可以说出具体动作、组和数值。']);
        if(agentEnabled&&!result.count)setSheetInput('');
      }
    }catch(e){if(generation.current===epoch)setError(controller.signal.aborted?'已取消或超时，训练单未改动，输入仍保留':errorText(e));}
    finally{clearTimeout(timer);if(parseAbort.current===controller){setParsing(false);setSheetPreview([]);}}
  }
  function undoSheet(){
    if(!form||!sheetReceipt||JSON.stringify(form)!==JSON.stringify(sheetReceipt.after))return;
    generation.current++;parseAbort.current?.abort();setParsing(false);
    setActiveId(selectionAfterChange(form.exercises,sheetReceipt.before.exercises,activeId));
    setForm(structuredClone(sheetReceipt.before));setSheetInput(sheetReceipt.text);setSheetReceipt(null);setSheetMarks({});setSheetMessages([]);setNotice('已撤销上次 AI 修改');
  }
  async function storePreferences(value: Preferences) {
    if (!repo) return;
    setBusy(true); setError('');
    try { const p = await repo.setPreferences(value); setPrefs(p); setSettings(p); setNotice('偏好已保存'); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  const actualRecords = records.filter(r=>r.sets.some(s=>s.status==='completed'));
  const today = localDate(clock, prefs.timeZone);
  const {start:since}=rollingRange(today,'week'),{start:month}=rollingRange(today,'four');
  const baseline=actualRecords.filter(r=>r.session.localDate>=month&&r.session.localDate<=today);
  const recent=baseline.filter(r=>r.session.localDate>=since);
  const loads=useMemo(()=>fatigueMap(records.filter(r=>r.session.localDate>=TRACKING_START),clock,today,since),[records,clock,today,since]);
  const [bodyRow,setBodyRow]=useState<{date:string;data:BodyPreferences}|null>(null);
  const [bodyRevision,bumpBody]=useState(0);
  useEffect(()=>{
    if(!repo)return;
    let active=true;
    const refreshBody=()=>bumpBody(n=>n+1);
    window.addEventListener('focus',refreshBody);
    repo.bodyPreferences(today).then(data=>{
      if(active)setBodyRow({date:today,data});
    }).catch(()=>{
      if(active){setBodyRow(null);setError('肌群反馈和目标读取失败，请刷新重试。');}
    });
    return ()=>{active=false;window.removeEventListener('focus',refreshBody)};
  },[repo,today,records,bodyRevision]);
  const body=bodyRow?.date===today?bodyRow.data:null;
  const volumes=weightedVolumes(recent);
  const groups=body?priorities(loads,volumes,body):null;
  const weighted=muscle?volumes.get(muscle as RegionId):null;
  const fourWeeks=muscle?regionVolume(baseline,muscle).weighted:null;
  const weeklyCompletedSets = recent.reduce((count,record)=>count+record.sets.filter(set=>set.status==='completed').length,0);
  const legacyPlan = !!form && (form.intent==='plan'||form.intent==='execute_plan'||form.exercises.some(e=>e.sets.some(s=>s.status==='planned')));
  const showGroups = manualEntry || !!form?.exercises.some(e => e.rawName.trim() || e.sets.some(s => s.weight || s.reps));
  const activity = regionActivities(recent);
  const muscleRows = muscle ? regionEntries(recent,muscle).filter(row=>row.sets.some(set=>set.status==='completed')) : [];
  const detail = records.find(r => r.session.id === selected);

  function row(r: WorkoutRecord) {
    return <div key={r.session.id}><button className="training-row" onClick={() => {setSelected(r.session.id);start(r);}}>
      <span className="training-symbol"><Icon name="history"/></span><span className="row-title"><strong>{r.exercises.map(e => e.rawName).join(' · ') || '训练记录'}</strong><small>{dateLabel(r.session.localDate)} · {r.exercises.length} 个动作 · {r.sets.length} 组{r.session.effort?' · 耗能 '+r.session.effort+'/10':''}{r.session.durationMinutes?' · '+r.session.durationMinutes+' 分钟':''}</small></span>
      <span className="pill">{r.sets.some(s=>s.status==='completed') ? r.sets.filter(s=>s.status==='completed').length+' 组完成' : '待训练计划'}</span><Icon name="arrow"/>
    </button>
    </div>;
  }
  function addExercise() {
    const item:FormExercise={id:uid(),rawName:'',exerciseId:null,sets:[blankSet(prefs.unit)]};
    setManualEntry(true);
    edit(f=>({...f,exercises:[...f.exercises,item]}));
    setActiveId(item.id);
  }
  let content: ReactNode;
  if (loading) content = <section className="card empty" role="status">正在读取本地训练…</section>;
  else if (!repo) content = <section className="card empty"><h2>暂时无法打开本地记录</h2><p>已有数据未被清空。请保留当前页面，检查浏览器存储权限后重试。</p><button className="primary" onClick={() => location.reload()}>重新打开</button></section>;
  else if (!prefs.onboarded) content = <section className="onboarding">
    <BodyMap onSelect={setMuscle}/><h1>记录训练，<br/>看见你的身体。</h1><p>说说今天练了什么，逐组核对后保存。</p>
    <label className="field">习惯的重量单位<select value={settings.unit} onChange={e => setSettings({ ...settings, unit: e.target.value as 'kg' | 'lb' })}><option value="kg">公斤 kg</option><option value="lb">磅 lb</option></select></label>
    <button className="primary wide" disabled={busy} onClick={() => void storePreferences({ ...settings, onboarded: true })}>开始使用</button><button className="text-button" disabled={busy} onClick={() => void storePreferences({ ...prefs, onboarded: true })}>跳过设置</button>
  </section>;
  else if (screen === 'record' && form) content = <section className="editor">


    <h1 className="sr-only">{legacyPlan?'旧记录':form.expectedRevision!==null?'编辑训练':'记录训练'}</h1>
    {draftActive&&<span className={autoBlocked.current?'draft-banner':'sr-only'} role="status">{draftState}</span>}
    {legacyPlan&&<p className="legacy-notice">计划功能已停用。这份旧数据仅供查看，原有组数、数值与完成状态均保留，可在设置中导出备份。</p>}
    {autoBlocked.current && <section className="draft-banner"><p>当前输入仍在此页。可先下载草稿，再选择重新读取本机最新草稿。</p><button className="secondary" disabled={busy} onClick={() => {
      if (!repo || !window.confirm('将替换当前页面的草稿副本。请先下载需要保留的当前输入。')) return;
      setBusy(true); saving.current = true;
      void queue.current.then(() => repo.getFormDraft()).then(latest => {
        token.current = latest?.token ?? null; autoBlocked.current = false; generation.current++;
        if(latest)setSheetInput(latest.pendingText??(hasExercises(latest.value)?'':latest.value.rawText));
        setDraftActive(true);setForm(latest?.value ?? asNewForm(form)); setError(''); setSheetPreview([]);setSheetChoices([]);
        setNotice(latest ? '已读取本机最新草稿' : '本机暂无草稿，已将当前输入另存为新训练草稿');
      }).catch(e => setError(errorText(e))).finally(() => { saving.current = false; setBusy(false); });
    }}>读取本机最新草稿</button></section>}
    {form.localDate!==today&&<button className="record-other-date" onClick={()=>setRecordMenu(true)}>{form.localDate||'请选择训练日期'} ›</button>}
    {showGroups&&<ExerciseTabs items={form.exercises} active={activeExercise} select={setActiveId}
      add={addExercise} readOnly={legacyPlan||busy}/>}
    <div className="record-feedback">
      {aiConfigured&&!offline&&form.exercises.some(e=>isNewEntry(e)&&e.rawName.trim()&&
        (!e.regionIds||e.suggestedSecondary!==undefined)&&!proposal(e,memory)&&e.sets.some(s=>s.status==='completed'))&&
        <small className="auto-role-hint">保存后仅将未识别的动作名发送给 DeepSeek 判断部位</small>}
      {sheetReceipt&&<div className="sheet-receipt" role="status"><span>已更新 {sheetReceipt.count} 处</span><button className="text-button" disabled={parsing||busy} onClick={undoSheet}>撤销</button></div>}
      {sheetMessages.length>0&&<div className="sheet-messages" role="status">{sheetMessages.map((message,i)=><p key={i}>{message}</p>)}</div>}
    </div>
    <div className="editor-fields">
      {(!showGroups||!activeExercise)&&!legacyPlan&&<div className="record-empty">
        <p>在下方输入训练内容，或直接手动填写。</p>
        <button className="secondary wide" disabled={busy} onClick={()=>activeExercise?setManualEntry(true):addExercise()}><Icon name="plus"/>手动填写</button>
      </div>}
      {showGroups&&activeExercise&&<ExerciseEditor key={activeExercise.id} exercise={activeExercise} memory={memory} autoMatch={isNewEntry(activeExercise)}
        index={form.exercises.indexOf(activeExercise)} unit={prefs.unit} disabled={busy||legacyPlan}
        previous={recalled.find(item=>item.name===personalName(activeExercise.rawName,personal??emptyPersonalExercises()))}
        change={change=>edit(f=>({...f,exercises:f.exercises.map(e=>e.id===activeExercise.id?change(e):e)}))}
        remove={()=>{
          const remaining=form.exercises.filter(e=>e.id!==activeExercise.id);
          setActiveId(selectionAfterChange(form.exercises,remaining,activeExercise.id));
          edit(f=>({...f,exercises:remaining}));
        }}/>}
    </div>
      {sheetPreview.length>0&&<div className="sheet-preview" aria-label="已核对的内容，等待本次处理完成">{sheetPreview.map(e=><section key={e.id}><strong>{e.rawName}</strong>{e.sets.map((g,i)=><p key={g.id}>{i+1}　{g.weight||'重量未记'} {g.unit??''} × {g.reps||'次数未记'}</p>)}</section>)}</div>}

      {!legacyPlan&&<RecordComposer><fieldset disabled={busy} className="card ai-card sheet-composer"><h2 className="sr-only">用一句话记录或修改</h2>
        {!aiConfigured&&<button className="text-button" onClick={()=>setConnecting(true)}>连接 AI</button>}
        <HistoryNameInput value={sheetInput} onChange={inputSheet} history={recalled} disabled={busy||parsing||speechActive}/>
        <div className="sheet-send"><SpeechInput maxAppendLength={8000-sheetInput.length-1} disabled={busy||parsing||offline} onActiveChange={setSpeechActive} onAppend={text=>inputSheet(sheetInput+(sheetInput?'\n':'')+text)}/>
          <button className="primary" disabled={parsing||speechActive||offline||!sheetInput.trim()} onClick={()=>void parse()}>发送</button></div>
        {parsing&&<div className="sheet-progress" role="status"><span>{sheetPhase}</span><button className="text-button" onClick={()=>parseAbort.current?.abort()}>取消</button></div>}
        {sheetChoices.length>0&&<div className="sheet-choices"><p>要修改哪个动作？</p>{sheetChoices.map(c=><button className="secondary" key={c.id} onClick={()=>void parse(c.id)}>第{c.index}个动作 · {c.name}</button>)}</div>}
        {showGroups&&sheetInput.trim()&&<small className="composer-unsent">保存只记录表格，未发送的文字会保留在下一份草稿。</small>}
      </fieldset></RecordComposer>}
    {recordMenu&&<Modal title="训练选项" close={()=>setRecordMenu(false)}>
      <fieldset disabled={busy||legacyPlan}>
      <label className="record-date"><span>训练日期</span><input aria-label="训练日期" type="date" value={form.localDate} onChange={e=>edit(f=>({...f,localDate:e.target.value}))}/></label>
      {!legacyPlan&&form.localDate>=TRACKING_START&&<>
        <EffortRating effort={form.effort??0} setEffort={value=>edit(f=>{
          const {effort,...rest}=f;
          return value?{...rest,effort:value}:rest;
        })}/>
        {form.expectedRevision!==null&&<div className="review-times"><label>结束时间
          <input aria-label="结束时间" type="time" value={form.endTime??''} onChange={e=>edit(f=>{
            const {endTime,...rest}=f;
            return e.target.value?{...rest,endTime:e.target.value}:rest;
          })}/>
        </label></div>}
      </>}
      </fieldset>
    <button type="button" className="primary wide" onClick={()=>setRecordMenu(false)}>完成</button>
    <div className="editor-more-actions"><div className="editor-destructive-actions" role="group" aria-label="草稿与训练操作"><button className="action-delete" disabled={busy} onClick={()=>{setRecordMenu(false);setError('');setDiscardConfirm(true);}}>舍弃当前草稿</button>{form.expectedRevision!==null&&<button className="action-delete" disabled={busy} onClick={()=>{setRecordMenu(false);setSelected(form.id);setDeleting(true);}}>删除这次训练</button>}{autoBlocked.current&&<button className="secondary" onClick={()=>download('MuscleRing-未完成草稿.json',{format:'musclering-form',value:form})}>下载草稿</button>}</div></div>
    </Modal>}
  </section>;
  else if (screen === 'history') {
    const filtered = records.filter(r => (r.session.localDate + r.session.notes + r.exercises.map(e => e.rawName + ' ' + (commonExercise(e.exerciseId)?.name ?? '')).join(' ')).toLowerCase().includes(search.toLowerCase()));
    content = <><div className="page-heading"><h1>训练历史</h1><button className="primary" onClick={()=>start()}><Icon name="plus"/>记录训练</button></div>
      <label className="field search-field"><span className="sr-only">搜索历史</span><input type="search" placeholder="搜索动作、日期或备注" value={search} onChange={e => setSearch(e.target.value)}/></label>
      <section className="card"><div className="section-title"><h2>全部记录</h2><span className="muted">{filtered.length} 次训练</span></div>{filtered.length ? filtered.map(row) : <Empty title={search ? '没有匹配的记录' : '训练档案从这里开始'} text="记录一次训练，下一次就有迹可循。"/>}</section></>;
  } else if(screen==='suggestions') content=<TrainingStats key={personal?.revision??0} records={records} identityRecords={personalRecords(records,personal??emptyPersonalExercises())} manageExercises={()=>setMerging(true)} prefs={prefs} openRecord={id=>{const r=records.find(r=>r.session.id===id);if(r){setSelected(id);start(r);}}} openAllRecords={()=>navigate('history')} deleteAction={(name,entries)=>guardInput(()=>setActionDelete({name,entries,records:structuredClone(records)}),'删除动作')}/>;
  else if (screen === 'settings') content = <><div className="page-heading"><div><h1>个人设置</h1></div></div>
    <section className="settings-group"><h2>训练偏好</h2><div className="settings-grid"><label className="field">显示与新组默认单位<select value={settings.unit} onChange={e => setSettings({ ...settings, unit: e.target.value as 'kg' | 'lb' })}><option value="kg">公斤 kg</option><option value="lb">磅 lb</option></select></label>
</div><p className="muted">修改偏好不会覆盖历史记录的原始单位、重量或日期。</p><button className="primary" disabled={busy} onClick={() => void storePreferences(settings)}>保存偏好</button>
    <RestAlertSettings/></section>
    <section className="settings-group"><h2>数据管理</h2><p>训练存储在当前浏览器。清理浏览器或设备故障可能导致丢失，请定期导出。</p><div className="actions"><button className="secondary" disabled={busy} onClick={() => { void repo.exportBackup().then(value => { download('MuscleRing-backup-' + today + '.json', value); setNotice('备份已生成'); }).catch(e => setError(errorText(e))); }}><Icon name="download"/>导出备份</button><button className="secondary" disabled={busy} onClick={() => fileInput.current?.click()}>导入备份</button></div>
      <input className="sr-only" aria-label="备份文件" ref={fileInput} type="file" accept=".json,application/json" onChange={event => {
        const file = event.target.files?.[0]; event.target.value = '';
        if (!file) return;
        if (file.size > 10 * 1024 * 1024) { setError('备份不能超过10MB'); return; }
        void file.text().then(text => {
          const input = JSON.parse(text) as { format?: string; value?: unknown };
          if (input.format === 'musclering-form') { setIncomingForm(parseForm(input.value)); setError(''); return; }
          setBackup(validateBackup(input)); setError('');
        }).catch(e => setError(errorText(e)));
      }}/><small>备份含每日肌群反馈和近7天目标。训练 ID、肌群目标或同日同部位反馈冲突时整次取消导入。已有偏好与当前草稿保留。备份不包含回收站，可在回收站单独下载快照。</small>
      <button className="trash-link" onClick={()=>setTrash(true)}>回收站<Icon name="arrow"/></button></section>
    <section className="settings-group"><h2>高级设置</h2>
    <details className="card settings-ai" open={!aiConfigured}><summary>AI 连接 · {aiConfigured ? '已配置' : '未配置'}</summary><AiConnection configured={aiConfigured} onConnected={() => setAiConfigured(true)}/></details>
    <AiDebug/>
    <details className="metadata"><summary>关于部位标注与数据</summary><p>整理或修改记录时发送当前描述、当前训练单与本页对话至 DeepSeek，不发送已保存训练历史或设置。训练保存在当前浏览器，密钥仅留在本机服务端。身体颜色表示关联完成组数，不代表刺激或恢复；肩部分区为示意。</p></details>
    <section className="settings-delete-records"><p className="muted">删除本浏览器全部已保存训练，保留偏好和未完成草稿。删除后无法直接撤销。</p><button className="action-delete" disabled={busy||!records.length} onClick={()=>requestBulkDelete(null)}>删除全部记录</button></section>
    </section>
  </>;

  else content = <>
    <div className="page-heading body-heading"><div><h1>我的身体</h1><p>{showFatigue?'按训练记录试算':dateLabel(since)+' — '+dateLabel(today)}</p></div>
      <div className="load-tabs" role="group" aria-label="人体图视图">
        <button aria-pressed={showFatigue} onClick={()=>setShowFatigue(true)}>疲劳</button>
        <button aria-pressed={!showFatigue} onClick={()=>setShowFatigue(false)}>训练量</button>
      </div>
    </div>
    <div className="home-entry"><button className="primary wide" onClick={()=>start()}><Icon name="plus"/>{pendingInput?'继续记录':'记录训练'}</button></div>
    <section className="home-body" aria-label={showFatigue?'肌群疲劳估计':'近7天身体部位记录'}>
      <BodyMap onSelect={setMuscle} activity={activity} volumes={volumes} feelings={body?.feelings} fatigue={showFatigue?loads:undefined}/>
    </section>
    {showFatigue?<><FatigueLegend/>{groups&&<PriorityList groups={groups} open={setMuscle}/>}</>:<p className="volume-key">近7天加权组数 · 主力 ×1，协同 ×½</p>}
    {!showFatigue&&body&&<GoalList goals={body.goals} volumes={volumes} loads={loads} open={setMuscle}/>}
    <button className="home-week-summary" onClick={()=>{navigate('suggestions')}} aria-label={`查看近7天统计，训练${recent.length}次，完成${weeklyCompletedSets}组`}>近7天训练 <strong>{recent.length}</strong> 次 · <strong>{weeklyCompletedSets}</strong> 组 <span aria-hidden="true">›</span></button>
    <p className="volume-key">{showFatigue?'点部位看负荷与反馈 · 不代表恢复程度':'点部位查看或设置近7天目标'}</p>


  </>;

  return <div className={recording?"app-shell record-shell":"app-shell"}><header className="topbar">
    <div className="topbar-left">{screen==='record'?<button className="text-button editor-back" onClick={()=>navigate('home')}>‹ 返回</button>:<button className="brand-button" aria-label="回到身体首页" onClick={()=>navigate('home')}><Brand/></button>}</div>
    <div className="topbar-center"><RestTimer showIdle={prefs.onboarded&&screen==='record'&&!!form&&!legacyPlan} page={screen}/></div>
    <div className="header-actions">{screen==='record'?<>
      <button className="record-options" aria-label="训练选项" disabled={busy} onClick={()=>setRecordMenu(true)}>•••</button>
      {form&&!legacyPlan&&<button className="primary record-save" aria-label="保存训练" disabled={!showGroups||busy||speechActive||parsing||!form.exercises.length} onClick={()=>void save()}>{busy?'保存中…':'保存'}</button>}</>:screen==='settings'?<button className="icon-button" aria-label="返回首页" onClick={()=>navigate('home')}><Icon name="home"/></button>:<button className="icon-button" aria-label="设置" onClick={()=>navigate('settings')}><Icon name="settings"/></button>}</div>
    </header><main id="main">{offline&&<p className="top-status" role="status">离线 · 本地记录可用</p>}{error && !backup && !deleting && !conflict && !incomingForm && !bulkDelete && <div className="alert error" role="alert"><span>{error}</span><button className="icon-button" aria-label="关闭错误提示" onClick={() => setError('')}><Icon name="close" size={16}/></button></div>}{notice && <div className="alert success" role="status"><Icon name="check"/>{notice}</div>}{repo&&<ActionDeletion repo={repo} trash={trash} setTrash={setTrash} request={actionDelete} close={()=>setActionDelete(null)} changed={refresh}/ >}{content}</main>
    {prefs.onboarded&&!recording&&<nav className="bottom-nav" aria-label="主导航">{([['home','body','身体'],['suggestions','week','统计']] as const).map(([key,icon,label])=><button key={key} aria-current={screen===key?'page':undefined} className={screen===key?'active':''} disabled={busy} onClick={()=>navigate(key)}><Icon name={icon} size={23}/><span>{label}</span></button>)}</nav>}
    {discardConfirm&&form&&<Modal title="舍弃当前草稿？" close={()=>{if(!busy)setDiscardConfirm(false);}}>
      <p>当前未保存的输入和修改将被舍弃，已正式保存的训练不会删除。</p>
      {error&&<p className="alert error" role="alert">{error}</p>}
      <div className="actions"><button className="secondary" disabled={busy} onClick={()=>setDiscardConfirm(false)}>继续编辑</button><button className="action-delete" disabled={busy} onClick={()=>void discard()}>{busy?'正在舍弃…':'确认舍弃'}</button></div>
    </Modal>}
    {bulkDelete&&<Modal title={bulkDelete.name===null?(bulkDelete.step===1?'删除所有记录？':'最后确认：删除所有记录'):'删除“'+bulkDelete.name+'”？'} close={()=>{if(!busy){setBulkDelete(null);setError('');}}}>
      <p>{bulkDelete.name===null?`将删除全部 ${bulkDelete.snapshot.length} 次已保存训练与计划。肌群反馈、偏好和未完成草稿保留。`:'将删除所有日期中这个动作及已合并别名的训练组，不限当前统计范围。同次训练的其他动作保留；如果没有其他动作，整次训练一并删除。'}</p>
      <p>{bulkDelete.name===null&&bulkDelete.step===1?'下一步还需再次确认。':'删除后无法直接撤销。'}</p>
      {error&&<div className="alert error" role="alert">{error}</div>}
      <div className="actions"><button className="secondary" disabled={busy} onClick={()=>{setBulkDelete(null);setError('');}}>取消</button><button className="action-delete" disabled={busy} onClick={()=>void confirmBulkDelete()}>{busy?'正在删除…':bulkDelete.name===null?(bulkDelete.step===1?'继续删除':'确认删除所有记录'):'确认删除动作'}</button></div>
    </Modal>}
    {draftPrompt&&form&&<Modal title={draftActive?'有一份未完成草稿':'有尚未整理的输入'} close={()=>setDraftPrompt(null)}>
      <p>{form.exercises.map(e=>e.rawName).filter(Boolean).join('、')||form.rawText||'当前训练尚未保存'}。</p><p>可以继续修改，或舍弃后{draftPrompt.label}。已保存的训练不会删除。</p>
      {error&&<p className="alert error" role="alert">{error}</p>}
      <div className="draft-choice"><button className="primary" disabled={busy} onClick={()=>{setDraftPrompt(null);navigate('record');}}>{draftActive?'继续修改草稿':'继续当前输入'}</button><button className="action-delete" disabled={busy} onClick={()=>void discard(()=>{const proceed=draftPrompt.proceed;setDraftPrompt(null);proceed();})}>舍弃{draftActive?'草稿':'输入'}并{draftPrompt.label}</button></div>
    </Modal>}
    {merging && <MergeExercises records={records} value={personal} close={()=>setMerging(false)} save={async next=>{if(!repo)throw new Error('本地存储尚未打开');try{const saved=await repo.savePersonalExercises(next,personal?.revision??null);setPersonal(saved);setNotice('动作归档已更新，原始训练记录保留');}catch(e){await refresh();throw e;}}}/>}
    {connecting && <Modal title="连接 DeepSeek" close={() => setConnecting(false)}><AiConnection configured={aiConfigured} onConnected={() => setAiConfigured(true)}/><button className="text-button" onClick={() => setConnecting(false)}>返回训练记录</button></Modal>}
    {muscle&&<Modal title={regionLabels[muscle as keyof typeof regionLabels]??muscle} close={()=>setMuscle(null)}>{['shoulders','shoulder_front','shoulder_side','shoulder_rear'].includes(muscle)&&<div className="shoulder-region-tabs">{(['shoulder_front','shoulder_side','shoulder_rear','shoulders'] as const).map(region=><button type="button" key={region} aria-pressed={muscle===region} onClick={()=>setMuscle(region)}>{regionLabels[region]}</button>)}</div>}
    {repo&&body&&prefs.onboarded&&loads.has(muscle as RegionId)&&<MuscleStatus key={today+muscle} region={muscle as RegionId} load={loads.get(muscle as RegionId)!} date={today} repo={repo} body={body} volume={volumes.get(muscle as RegionId)} changed={()=>bumpBody(n=>n+1)}/>}
    <p className="muted">近7天折算 {weighted??'—'} 组 · 近28天周均 {fourWeeks===null?'—':Number((fourWeeks/4).toFixed(2))} 组</p><p className="muted">近7天原始关联 {activity.find(a=>a.region===muscle)?.completed??0} 组。仅统计有权重的组，含热身。近28天总量除以4，缺记会偏低。</p>{['shoulders','shoulder_front','shoulder_side','shoulder_rear'].includes(muscle)&&<p className="muted">肩部分界为插画示意；未细分记录不计入各束。</p>}{muscleRows.length?muscleRows.map(({record,exercise,sets})=><button className="muscle-training-row" key={record.session.id+exercise.id} onClick={()=>{setMuscle(null);setSelected(record.session.id);start(record);}}><span><strong>{exercise.rawName}</strong><small>{record.session.localDate} · {!exercise.regionMapping?.secondaryIds?'未分权重':exercise.regionMapping.secondaryIds.some(id=>id===muscle)?'协同 ×½':'主力 ×1'}</small></span><span>{sets.filter(s=>s.status==='completed').length} 组 ›</span></button>):<p>近7天暂无关联记录。</p>}</Modal>}


    {backup && <Modal title="确认导入备份" close={() => { if (!busy) setBackup(null); }}>{error && <div className="alert error" role="alert">{error}</div>}<p>包含 {backup.stores.sessions?.length ?? 0} 次训练和 {backup.stores.sets?.length ?? 0} 组记录。</p><p>合并到本机；已有偏好和当前草稿保留。训练或组 ID、肌群目标、同日同部位反馈冲突会取消整次导入，不覆盖已有训练。</p><div className="actions"><button className="secondary" disabled={busy} onClick={() => setBackup(null)}>取消</button><button className="primary" disabled={busy} onClick={() => {
      if (!repo) return; setBusy(true);
      void repo.importBackup(backup).then(async count => { await refresh(); setBackup(null); setNotice('已导入 ' + count + ' 次训练'); }).catch(e => setError(errorText(e))).finally(() => setBusy(false));
    }}>确认合并导入</button></div></Modal>}
    {deleting && detail && <Modal title="删除这次训练？" close={() => { if (!busy) setDeleting(false); }}>{error && <div className="alert error" role="alert">{error}</div>}<p>将删除{dateLabel(detail.session.localDate)}的 {detail.sets.length} 组记录。此操作无法直接撤销，请确认已有所需备份。</p><div className="actions"><button className="secondary" disabled={busy} onClick={() => setDeleting(false)}>保留记录</button><button className="action-delete" disabled={busy} onClick={() => {
      if(!repo)return;setBusy(true);saving.current=true;
      void queue.current.then(()=>repo.delete(detail.session.id,detail.session.revision,form?.id===detail.session.id&&token.current?{id:'active',token:token.current}:undefined)).then(async()=>{if(form?.id===detail.session.id){generation.current++;setForm(null);setDraftActive(false);setDraftState('');token.current=null;autoBlocked.current=false;}await refresh();setDeleting(false);navigate('suggestions');setNotice('训练已删除');}).catch(e=>setError(errorText(e))).finally(()=>{setBusy(false);saving.current=false;});
    }}>确认删除</button></div></Modal>}
    {incomingForm && <Modal title="恢复下载的草稿" close={() => setIncomingForm(null)}><p>包含 {incomingForm.exercises.length} 个动作。将另存为新的可编辑训练，不改写历史；原始文字和未完成数值都会保留。</p>{form && <p>当前已有未完成草稿，请先保存或舍弃，再恢复文件。</p>}<button className="primary" disabled={busy || !!form} onClick={() => { token.current = null; autoBlocked.current = false; generation.current++;setDraftActive(true); setForm(asNewForm(incomingForm)); setIncomingForm(null); navigate('record'); }}>恢复为新的训练草稿</button></Modal>}
    {conflict && form && <Modal title="训练版本已变化" close={() => setConflict(null)}><p>当前草稿保留 {form.exercises.reduce((n, e) => n + e.sets.length, 0)} 组。{conflict.latest ? '本机最新版本包含 ' + conflict.latest.sets.length + ' 组。不会自动合并或覆盖。' : '原训练已被删除，可以把草稿另存为新的训练。'}</p><div className="actions"><button className="secondary" onClick={() => setConflict(null)}>保留草稿，继续核对</button><button className="primary" onClick={() => {
      const latest = conflict.latest;
      edit(f => latest ? { ...f, expectedRevision: latest.session.revision } : asNewForm(f));
      setConflict(null); setError(''); setNotice(latest ? '已选择用当前草稿替换最新版本；请核对后再次保存。' : '已改为新训练，请核对后保存。');
    }}>{conflict.latest ? '选择以我的草稿替换最新版本' : '另存为新训练'}</button></div></Modal>}
  </div>;
}

function Empty({ title, text }: { title: string; text: string }) { return <div className="empty"><span className="empty-mark" aria-hidden="true">＋</span><h3>{title}</h3><p>{text}</p></div>; }
function ExerciseEditor({exercise,index,change,remove,unit,previous,disabled,memory,autoMatch}:{autoMatch:boolean;memory:Map<string,Roles>;disabled:boolean;previous:RecalledExercise|undefined;exercise:FormExercise;index:number;change:(fn:(e:FormExercise)=>FormExercise)=>void;remove:()=>void;unit:'kg'|'lb'}) {
 const [confirmRemove,setConfirmRemove]=useState(false);
 const [recalledSet,setRecalledSet]=useState<FormSet|null>(null);
 const priorSets=previous?.sessions.length===1?previous.sessions[0]?.sets:undefined;
 let completedIndex=0;
 const references=exercise.sets.map(s=>s.status==='completed'?priorSets?.[completedIndex++]:undefined);
 const lastSet=exercise.sets.at(-1);
 const canRepeat=lastSet?.status==='completed'&&!!(lastSet.weight.trim()||lastSet.reps.trim()||lastSet.basis==='bodyweight');
 const appendSet=(set:FormSet)=>{
   change(e=>{
     const last=e.sets.at(-1);
     // Only reuse a completely untouched placeholder, never a partially entered set.
     const empty=last&&last.status==='completed'&&last.kind==='unknown'&&!last.weight&&!last.reps&&!last.notes&&!last.sourceText&&!last.rpe&&!last.count&&last.basis==='unknown';
     return {...e,sets:empty?[...e.sets.slice(0,-1),{...set,id:last.id}]:[...e.sets,set]};
   });
   setSortNotice('已添加一组');
 };

 const drag=useRef<{id:string;target:string;startX:number;startY:number;offsetY:number;left:number;width:number}|null>(null);
 const [ghost,setGhost]=useState<{set:FormSet;index:number;top:number;left:number;width:number}|null>(null);
 const [dragTarget,setDragTarget]=useState<string|null>(null);
 const [exerciseMenu,setExerciseMenu]=useState(false);
 const rows=useRef<HTMLDivElement>(null);
 const previousCount=useRef(exercise.sets.length);
 useLayoutEffect(()=>{
   if(exercise.sets.length>previousCount.current&&rows.current){
     rows.current.scrollTop=rows.current.scrollHeight;
   }
   previousCount.current=exercise.sets.length;
 },[exercise.sets.length]);
 const [sortNotice,setSortNotice]=useState('');
 const reorder=(source:string,target:string)=>{if(source===target)return;change(e=>{const sets=[...e.sets],from=sets.findIndex(s=>s.id===source),to=sets.findIndex(s=>s.id===target);if(from<0||to<0)return e;const [moved]=sets.splice(from,1);sets.splice(to,0,moved!);return {...e,sets};});setSortNotice('训练组顺序已调整');};

 const update=(id:string,patch:Partial<FormSet>)=>change(e=>({...e,sets:e.sets.map(s=>s.id===id?{...s,...patch}:s)}));
 const needsUnit=exercise.sets.some(s=>s.weight.trim()&&s.unit===null);
 const nameField=<label className="field exercise-name-field"><span className="sr-only">动作名称</span><input value={exercise.rawName} placeholder="例如：卧推" onChange={event=>change(e=>({id:e.id,sets:e.sets,rawName:event.target.value,exerciseId:null}))}/></label>;
 return <fieldset disabled={disabled} className="card exercise-editor minimal-exercise set-table-card">
  <div className="exercise-table-title exercise-name-row">
    {nameField}
    <button className="exercise-options" type="button" aria-label="动作选项" onClick={()=>setExerciseMenu(true)}>•••</button>
  </div>
  {exerciseMenu&&<Modal title={exercise.rawName.trim()||'动作选项'} close={()=>setExerciseMenu(false)}>
    <h3>调整身体部位</h3>
    {exercise.regionIds?.length&&!exercise.secondaryIds&&!exercise.suggestedSecondary?<p>{exercise.suggestedSecondary===null?'自动识别':'原关联'} · {exercise.regionIds.map(id=>regionLabels[id]).join('、')}</p>:null}
    <RolePicker initial={autoMatch||exercise.secondaryIds?proposal(exercise,memory):null}
      apply={pick=>change(e=>{
        const {regionIds,secondaryIds,suggestedSecondary,autoMapped,...base}=e;
        return pick?{...base,...pick.value}:{...base,regionIds:[]};
      })}/>
    <div className="actions">
      <button type="button" className="action-delete" onClick={()=>{setExerciseMenu(false);setConfirmRemove(true)}}>删除动作</button>
      <button type="button" className="primary" onClick={()=>setExerciseMenu(false)}>完成</button>
    </div>
  </Modal>}
  <div className="record-sets" ref={rows}>
  {exercise.rawName.trim()&&<ExerciseRecall item={previous} onChoose={set=>setRecalledSet({
    ...blankSet(unit),kind:set.kind,weight:set.load.value===null?'':String(set.load.value),
    reps:set.reps===null?'':String(set.reps),unit:set.load.unit,basis:set.load.basis,
    count:set.load.implementCount===null?'':String(set.load.implementCount)
  })}/>}
  <div className="set-table-scroll"><div className="set-table-heading" aria-hidden="true"><span>组</span><span>重量 / 单位</span><span>次数</span><span>RPE</span><span>备注</span><span/></div><div className="set-list">{exercise.sets.map((s,i)=><SwipeAction key={s.id} kind="set" name={'第'+(i+1)+'组'} remove={()=>change(e=>({...e,sets:e.sets.filter(g=>g.id!==s.id)}))}><div className={"minimal-set"+(dragTarget===s.id?(i>exercise.sets.findIndex(g=>g.id===ghost?.set.id)?' drag-target-after':' drag-target-before'):'')+(ghost?.set.id===s.id?' drag-source':'')} data-set-id={s.id}>
   <button type="button" className="set-order set-drag-handle" aria-label={'拖动第'+(i+1)+'组调整顺序'} title="按住拖动排序；键盘方向键也可调整" onPointerDown={event=>{event.stopPropagation();if(event.button!==0||exercise.sets.length<2)return;const rect=event.currentTarget.closest('[data-set-id]')!.getBoundingClientRect();event.currentTarget.setPointerCapture(event.pointerId);drag.current={id:s.id,target:s.id,startX:event.clientX,startY:event.clientY,offsetY:event.clientY-rect.top,left:rect.left,width:rect.width};}} onPointerMove={event=>{if(!drag.current)return;const d=drag.current;const dy=event.clientY-d.startY;event.stopPropagation();if(Math.abs(dy)<=6)return;event.stopPropagation();event.currentTarget.setPointerCapture(event.pointerId);setGhost({set:s,index:i,top:event.clientY-d.offsetY,left:d.left,width:d.width});const rows=event.currentTarget.closest('.set-list')!.querySelectorAll<HTMLElement>('[data-set-id]');for(const row of rows){const rect=row.getBoundingClientRect();if(event.clientY>=rect.top&&event.clientY<=rect.bottom){drag.current.target=row.dataset.setId!;if(Math.abs(event.clientY-drag.current.startY)>6)setDragTarget(drag.current.target);break;}}}} onPointerUp={()=>{const current=drag.current;drag.current=null;setDragTarget(null);setGhost(null);if(current)reorder(current.id,current.target);}} onPointerCancel={()=>{drag.current=null;setDragTarget(null);setGhost(null);}} onLostPointerCapture={()=>{drag.current=null;setDragTarget(null);setGhost(null);}} onKeyDown={event=>{if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;event.preventDefault();const target=exercise.sets[i+(event.key==='ArrowUp'?-1:1)];if(target)reorder(s.id,target.id);}}><span className="set-row-number">{i+1}</span><span className="set-grip-dots" aria-hidden="true">⠿</span></button>
   <div className="inline-set-load"><input aria-label="重量" inputMode="decimal" value={s.weight} placeholder="—" onChange={e=>update(s.id,{weight:e.target.value})}/><select aria-label={'第'+(i+1)+'组单位'} value={s.unit??''} onChange={e=>update(s.id,{unit:e.target.value?e.target.value as 'kg'|'lb':null})}><option value="">—</option><option value="kg">kg</option><option value="lb">lb</option></select>{s.basis==='assisted'&&<span className="inline-assisted">辅</span>}</div>
   <label className="field"><span className="sr-only">次数</span><input aria-label="次数" inputMode="numeric" value={s.reps} placeholder="—" onChange={e=>update(s.id,{reps:e.target.value})}/></label>

   <label className="field inline-set-rpe"><span className="sr-only">本组RPE</span><input aria-label="本组RPE" inputMode="decimal" value={s.rpe??''} placeholder="—" title="RPE 0–10，可留空" onChange={e=>update(s.id,{rpe:e.target.value})}/></label>
   <label className="field inline-set-note"><span className="sr-only">本组备注</span><input placeholder="备注" value={s.notes} onChange={e=>update(s.id,{notes:e.target.value})}/></label>
   <button type="button" className="set-swipe-handle" aria-label={'左滑显示第'+(i+1)+'组删除按钮'} title="向左滑动显示删除；点击也可展开"><span className="set-grip-dots" aria-hidden="true">⠿</span></button>

   {references[i]&&<small className="set-reference">上次 {recalledSetText(references[i])}{references[i].rpe!=null?' · RPE '+references[i].rpe:''}</small>}
   {s.status!=='completed'&&<small className="set-advice">{s.status==='planned'?'未完成':'已跳过'}</small>}
  </div></SwipeAction>)}</div></div>
  {ghost&&<div className="set-drag-ghost" aria-hidden="true" style={{top:ghost.top,left:ghost.left,width:ghost.width}}><strong>{ghost.index+1} ⠿</strong><span>{ghost.set.weight||'—'} {ghost.set.unit??''}</span><span>{ghost.set.reps||'—'}次</span><span>RPE {ghost.set.rpe||'—'}</span><span>{ghost.set.notes||'备注'}</span></div>}
  <span className="sr-only" aria-live="polite">{sortNotice}</span>
  {needsUnit&&<div className="inline-question"><span>这些重量用什么单位？</span>{(['kg','lb'] as const).map(value=><button className="secondary" key={value} onClick={()=>change(e=>({...e,sets:e.sets.map(s=>s.unit===null?{...s,unit:value}:s)}))}>{value}</button>)}</div>}
  </div>
  <div className="set-quick-actions"><button type="button" className="add-set" onClick={()=>change(e=>({...e,sets:[...e.sets,blankSet(unit)]}))}>＋ 添加一组</button>
  <button type="button" className="add-set" disabled={!canRepeat} title="记录一组相同重量和次数，不复制RPE和备注" onClick={()=>{if(canRepeat&&lastSet)appendSet({...lastSet,id:uid(),notes:'',sourceText:'',rpe:''});}}>同上一组</button></div>
  {recalledSet&&<Modal title="带入历史组" close={()=>setRecalledSet(null)}>
    <p>{exercise.rawName} · {recalledSet.basis==='bodyweight'?'自重':recalledSet.basis==='assisted'?'辅助重量':recalledSet.basis==='per_implement'?'每只重量':'重量'}{recalledSet.count?` · ${recalledSet.count}件器械`:''}。核对本次实际完成的数值。</p>
    <div className="recall-entry-fields"><label className="field">重量<input inputMode="decimal" placeholder="未记录" value={recalledSet.weight} onChange={e=>setRecalledSet({...recalledSet,weight:e.target.value})}/></label>
    <label className="field">单位<select value={recalledSet.unit??''} onChange={e=>setRecalledSet({...recalledSet,unit:e.target.value===''?null:e.target.value as 'kg'|'lb'})}><option value="">未知</option><option value="kg">kg</option><option value="lb">lb</option></select></label>
    <label className="field">次数<input inputMode="numeric" placeholder="未记录" value={recalledSet.reps} onChange={e=>setRecalledSet({...recalledSet,reps:e.target.value})}/></label></div>
    <div className="actions"><button type="button" className="secondary" onClick={()=>setRecalledSet(null)}>取消</button><button type="button" className="primary" onClick={()=>{appendSet(recalledSet);setRecalledSet(null);}}>确认记录一组</button></div>
  </Modal>}
{confirmRemove&&<Modal title="删除这个动作？" close={()=>setConfirmRemove(false)}><p>将从当前训练单移除“{exercise.rawName||'未命名动作'}”及其 {exercise.sets.length} 组。保存训练前不会改写正式记录。</p><div className="actions"><button className="secondary" onClick={()=>setConfirmRemove(false)}>取消</button><button className="action-delete" onClick={()=>{setConfirmRemove(false);remove();}}>删除动作</button></div></Modal>}
<span className="sr-only">动作 {index+1}</span>
 </fieldset>;
}
