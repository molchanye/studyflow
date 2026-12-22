const $ = (selector) => document.querySelector(selector);
const STORAGE_KEY = 'studyflow.tasks.v1';
const SCHEDULE_STORAGE_KEY = 'studyflow.schedule.v1';
const SCHEDULE_PDF_STORAGE_KEY = 'studyflow.schedule.pdf.v1';
const CHAT_STORAGE_KEY = 'studyflow.chat.v1';
const PREFERENCES_STORAGE_KEY = 'studyflow.preferences.v1';
const DEFAULT_PREFERENCES = { theme:'dark', accent:'violet', fontScale:1, density:'comfortable', focusMinutes:25, breakMinutes:5, reduceMotion:false };
const AGENTS = {
  tutor: {
    name: 'Репетитор', title: 'Репетитор на связи',
    welcome: 'Привет! Какую тему разберём? Напиши вопрос, и я помогу начать.',
    prompt: 'Ты — школьный репетитор. Объясняй дружелюбно и понятно, по шагам, с короткими примерами. Не делай вид, что знаешь школьную программу пользователя. Если вопрос неоднозначный, уточни предмет или класс.'
  },
  planner: {
    name: 'Планировщик', title: 'Планировщик на связи',
    welcome: 'Расскажи, что нужно успеть. Я помогу разбить большую задачу на небольшие шаги.',
    prompt: 'Ты — учебный планировщик. Помогай делить задачи на конкретные небольшие шаги и предлагай реалистичный порядок выполнения. Учитывай дедлайны из контекста. Не составляй перегруженный график; оставляй время на отдых.'
  },
  deadline: {
    name: 'Дедлайн-менеджер', title: 'Дедлайн-менеджер на связи',
    welcome: 'Покажи список дел или спроси, что важнее выполнить в первую очередь.',
    prompt: 'Ты — менеджер учебных дедлайнов. Помогай определить приоритеты по сроку и важности, указывай ближайшие сроки и объясняй выбор. Не запугивай и не стыди пользователя. Если данных не хватает, попроси уточнить.'
  },
  focus: {
    name: 'Коуч фокуса', title: 'Коуч фокуса на связи',
    welcome: 'Что мешает сосредоточиться? Подберём короткий и выполнимый следующий шаг.',
    prompt: 'Ты — коуч учебного фокуса. Предлагай простые методы концентрации, короткие рабочие интервалы и перерывы. Не советуй сокращать сон или игнорировать отдых. Тон спокойный, без давления.'
  }
};
let tasks = loadTasks();
let scheduleEvents = loadSchedule();
let pdfScheduleData = loadPdfSchedule();
let pdfjsModulePromise = null;
let preferences = loadPreferences();
let taskFilter = 'all';
let taskSearch = '';
let editingTaskId = null;
let selectedAgent = 'tutor';
let timerSeconds = 25 * 60;
let timerDurationSeconds = 25 * 60;
let timerHandle = null;
let focusCount = Number(localStorage.getItem(`studyflow.focus.${localDate()}`) || 0);
let toastHandle = null;
let supabaseClient = null;
let currentUser = null;
let currentProfile = null;
let cloudReady = false;
let workspaceSaveTimer = null;
let workspaceActivation = null;
let workspaceActivationUserId = null;
let cloudSyncWarningShown = false;
const CONFIG = window.STUDYFLOW_CONFIG || {};
const AI_WORKER_URL = String(CONFIG.AI_WORKER_URL || '').trim();
const chatHistory = loadChatHistory();

function loadTasks() {
  try { const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); return Array.isArray(saved) ? saved : []; }
  catch { return []; }
}
function saveTasks() { localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks)); queueWorkspaceSync(); }
function loadSchedule() {
  try {
    const saved = JSON.parse(localStorage.getItem(SCHEDULE_STORAGE_KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch { return []; }
}
function saveSchedule() {
  localStorage.setItem(SCHEDULE_STORAGE_KEY, JSON.stringify(scheduleEvents));
  queueWorkspaceSync();
}
function loadPdfSchedule() {
  try {
    const saved = JSON.parse(localStorage.getItem(SCHEDULE_PDF_STORAGE_KEY) || 'null');
    return saved && typeof saved.text === 'string' ? saved : null;
  } catch { return null; }
}
function normalizePreferences(value = {}) {
  const valid = value && typeof value === 'object' ? value : {};
  return {
    theme:['dark','light','system'].includes(valid.theme) ? valid.theme : DEFAULT_PREFERENCES.theme,
    accent:['violet','blue','teal','rose'].includes(valid.accent) ? valid.accent : DEFAULT_PREFERENCES.accent,
    fontScale:Math.min(1.2,Math.max(0.9,Number(valid.fontScale)||1)),
    density:['comfortable','compact'].includes(valid.density) ? valid.density : DEFAULT_PREFERENCES.density,
    focusMinutes:Math.min(90,Math.max(10,Math.round(Number(valid.focusMinutes)||25))),
    breakMinutes:Math.min(30,Math.max(3,Math.round(Number(valid.breakMinutes)||5))),
    reduceMotion:Boolean(valid.reduceMotion)
  };
}
function loadPreferences() {
  try { return normalizePreferences(JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY)||'{}')); }
  catch { return { ...DEFAULT_PREFERENCES }; }
}
function savePreferences() {
  preferences = normalizePreferences(preferences);
  localStorage.setItem(PREFERENCES_STORAGE_KEY,JSON.stringify(preferences));
  applyPreferencesUI();
  queueWorkspaceSync();
}
function applyPreferencesUI() {
  const root = document.documentElement;
  const accentMap = {
    violet:{main:'#8e83ff',soft:'rgba(142,131,255,.18)'},
    blue:{main:'#62a8ff',soft:'rgba(98,168,255,.18)'},
    teal:{main:'#55c9b8',soft:'rgba(85,201,184,.18)'},
    rose:{main:'#f084ad',soft:'rgba(240,132,173,.18)'}
  };
  const accent = accentMap[preferences.accent] || accentMap.violet;
  root.dataset.theme = preferences.theme;
  root.dataset.density = preferences.density;
  root.dataset.reduceMotion = String(preferences.reduceMotion);
  root.style.setProperty('--accent',accent.main);
  root.style.setProperty('--purple',accent.main);
  root.style.setProperty('--accent-soft',accent.soft);
  root.style.setProperty('--font-scale',String(preferences.fontScale));
  if ($('#settingTheme')) $('#settingTheme').value=preferences.theme;
  if ($('#settingAccent')) $('#settingAccent').value=preferences.accent;
  if ($('#settingFontScale')) $('#settingFontScale').value=String(Math.round(preferences.fontScale*100));
  if ($('#settingFontScaleValue')) $('#settingFontScaleValue').textContent=Math.round(preferences.fontScale*100)+'%';
  if ($('#settingDensity')) $('#settingDensity').value=preferences.density;
  if ($('#settingFocusMinutes')) $('#settingFocusMinutes').value=String(preferences.focusMinutes);
  if ($('#settingBreakMinutes')) $('#settingBreakMinutes').value=String(preferences.breakMinutes);
  if ($('#settingReduceMotion')) $('#settingReduceMotion').checked=preferences.reduceMotion;
  if ($('#timerBreak')) $('#timerBreak').textContent='Перерыв '+preferences.breakMinutes+' мин';
  if (typeof timerHandle !== 'undefined' && !timerHandle && typeof updateTimer === 'function') {
    timerDurationSeconds=preferences.focusMinutes*60;
    timerSeconds=timerDurationSeconds;
    updateTimer();
    if ($('#timerHint')) $('#timerHint').textContent=preferences.focusMinutes+' минут на одну задачу. Затем — короткий перерыв.';
    if ($('#timerStart')) $('#timerStart').textContent='Начать фокус';
  }
}
function savePdfSchedule() {
  if (!pdfScheduleData) {
    localStorage.removeItem(SCHEDULE_PDF_STORAGE_KEY);
    return;
  }
  try {
    localStorage.setItem(SCHEDULE_PDF_STORAGE_KEY, JSON.stringify({
      name: String(pdfScheduleData.name || 'Расписание.pdf').slice(0,120),
      pages: Number(pdfScheduleData.pages || 0),
      eventsCount: Number(pdfScheduleData.eventsCount || 0),
      days: Array.isArray(pdfScheduleData.days) ? pdfScheduleData.days.slice(0,60) : [],
      uploadedAt: pdfScheduleData.uploadedAt || new Date().toISOString(),
      text: String(pdfScheduleData.text || '').slice(0,14000)
    }));
  } catch {
    showToast('Не удалось сохранить текст PDF: файл слишком большой для хранилища браузера');
  }
  queueWorkspaceSync();
}
function renderPdfSchedulePreview() {
  const panel = $('#pdfSchedulePreview');
  if (!panel) return;
  if (!pdfScheduleData?.text) {
    panel.classList.add('hidden');
    return;
  }
  panel.classList.remove('hidden');
  $('#pdfScheduleName').textContent = pdfScheduleData.name || 'Расписание из PDF';
  const count = Number(pdfScheduleData.eventsCount || 0);
  $('#pdfScheduleMeta').textContent = (count ? count + ' занятий распознано · ' : '') + (pdfScheduleData.pages || '?') + ' стр. · данные доступны ИИ-помощникам';
  $('#pdfScheduleText').textContent = pdfScheduleData.text.slice(0,4500);
}
async function loadPdfJs() {
  if (!pdfjsModulePromise) {
    pdfjsModulePromise = import('https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.mjs')
      .then(pdfjs => { pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.mjs'; return pdfjs; })
      .catch(error => { pdfjsModulePromise=null; throw new Error('Не удалось загрузить PDF.js: '+(error.message||error)); });
  }
  return pdfjsModulePromise;
}
function pdfPageToLines(items) {
  const rows=[];
  for(const item of items){
    const value=typeof item.str==='string'?item.str.trim():'';
    if(!value)continue;
    const x=Number(item.transform?.[4]||0),y=Number(item.transform?.[5]||0);
    let row=rows.find(candidate=>Math.abs(candidate.y-y)<=2.8);
    if(!row){row={y,items:[]};rows.push(row);}
    row.items.push({x,value});
  }
  return rows.sort((a,b)=>b.y-a.y)
    .map(row=>row.items.sort((a,b)=>a.x-b.x).map(item=>item.value).join('  ').replace(/\s+/g,' ').trim())
    .filter(Boolean);
}
function parsePdfSchedulePage(items,pageWidth,fileName) {
  const dayPattern=/(понедельник|вторник|среда|четверг|пятница|суббота|воскресенье)[,\s]+(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/i;
  const months={января:1,февраля:2,марта:3,апреля:4,мая:5,июня:6,июля:7,августа:8,сентября:9,октября:10,ноября:11,декабря:12};
  const points=(items||[]).map(item=>({text:String(item.str||'').replace(/\s+/g,' ').trim(),x:Number(item.transform?.[4]||0),y:Number(item.transform?.[5]||0)})).filter(item=>item.text);
  const rows=[];
  for(const item of points){
    let row=rows.find(candidate=>Math.abs(candidate.y-item.y)<=2.8);
    if(!row){row={y:item.y,items:[]};rows.push(row);}
    row.items.push(item);
  }
  const yearMatch=String(fileName||'').match(/(?:19|20)\d{2}/);
  const year=yearMatch?Number(yearMatch[0]):new Date().getFullYear();
  const colOf=x=>Math.min(2,Math.max(0,Math.floor((x/Math.max(pageWidth,1))*3)));
  const headers=[];
  for(const row of rows){
    const rowItems=row.items.slice().sort((a,b)=>a.x-b.x);
    const match=rowItems.map(item=>item.text).join(' ').match(dayPattern);
    if(!match)continue;
    const month=months[match[3].toLocaleLowerCase('ru')];
    const date=year+'-'+String(month).padStart(2,'0')+'-'+String(Number(match[2])).padStart(2,'0');
    const dateObject=dateFromISO(date);
    headers.push({
      date,
      dayName:match[1].charAt(0).toLocaleUpperCase('ru')+match[1].slice(1).toLocaleLowerCase('ru'),
      y:row.y,
      column:colOf(rowItems.reduce((sum,item)=>sum+item.x,0)/rowItems.length),
      dateLabel:new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric',month:'short'}).format(dateObject)
    });
  }
  const timeItems=points.map(item=>{
    const match=item.text.match(/(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/);
    return match?{...item,start:match[1],end:match[2],column:colOf(item.x)}:null;
  }).filter(Boolean);
  const events=[];
  for(const timeItem of timeItems){
    const header=headers.filter(day=>day.column===timeItem.column)
      .sort((a,b)=>Math.abs(a.y-timeItem.y)-Math.abs(b.y-timeItem.y))[0];
    if(!header)continue;
    const candidates=points.filter(item=>
      colOf(item.x)===timeItem.column &&
      !/(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/.test(item.text) &&
      Math.abs(item.y-timeItem.y)<=9.5 &&
      !dayPattern.test(item.text)
    );
    const titleRows=[];
    for(const item of candidates){
      let row=titleRows.find(candidate=>Math.abs(candidate.y-item.y)<=2.8);
      if(!row){row={y:item.y,items:[]};titleRows.push(row);}
      row.items.push(item);
    }
    const note=candidates.some(item=>/^КР\.?$/i.test(item.text))?'КР':'';
    const title=titleRows.sort((a,b)=>b.y-a.y)
      .map(row=>row.items.filter(item=>!/^КР\.?$/i.test(item.text))
        .sort((a,b)=>a.x-b.x).map(item=>item.text).join(' '))
      .join(' ').replace(/\s+/g,' ').trim();
    if(!title)continue;
    events.push({
      id:header.date+'-'+timeItem.start,
      title:title+(note?' · '+note:''),
      date:header.date,dayName:header.dayName,dateLabel:header.dateLabel,
      time:timeItem.start+'–'+timeItem.end,startTime:timeItem.start,endTime:timeItem.end,
      note,stamp:header.date+'T'+timeItem.start
    });
  }
  return {
    events,
    days:headers.map(({date,dayName,dateLabel})=>({date,dayName,dateLabel}))
  };
}
async function extractTextFromPdf(file) {
  const pdfjs=await loadPdfJs();
  const bytes=new Uint8Array(await file.arrayBuffer());
  const loadingTask=pdfjs.getDocument({data:bytes});
  const pdf=await loadingTask.promise;
  if(pdf.numPages>30){await pdf.destroy();throw new Error('В файле больше 30 страниц. Сохрани только страницы с расписанием и загрузи их отдельно.');}
  try{
    const pageLines=[],allEvents=[],allDays=[];
    for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++){
      const page=await pdf.getPage(pageNumber);
      const content=await page.getTextContent();
      const lines=pdfPageToLines(content.items||[]);
      if(lines.length)pageLines.push('Страница '+pageNumber+':\n'+lines.join('\n'));
      const width=page.getViewport({scale:1}).width;
      const parsed=parsePdfSchedulePage(content.items||[],width,file.name);
      allEvents.push(...parsed.events);
      allDays.push(...parsed.days);
    }
    const text=pageLines.join('\n\n').trim();
    if(text.replace(/\s/g,'').length<25)throw new Error('В PDF не найден текст. Возможно, это скан или фотография. Сейчас поддерживаются PDF с выделяемым текстом.');
    const uniqueDays=[...new Map(allDays.map(day=>[day.date,day])).values()].sort((a,b)=>a.date.localeCompare(b.date));
    const uniqueEvents=[...new Map(allEvents.map(event=>[event.date+'|'+event.time+'|'+event.title,event])).values()].sort((a,b)=>a.stamp.localeCompare(b.stamp));
    if(!uniqueEvents.length)throw new Error('Текст PDF прочитан, но занятия не распознаны. Нужен PDF с колонками дней, датами и интервалами времени.');
    return {text:text.slice(0,14000),pages:pdf.numPages,events:uniqueEvents,days:uniqueDays};
  }finally{await pdf.destroy();}
}
function loadChatHistory() {
  const empty = { tutor: [], planner: [], deadline: [], focus: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(CHAT_STORAGE_KEY) || '{}');
    for (const key of Object.keys(empty)) {
      if (Array.isArray(saved[key])) empty[key] = saved[key].slice(-12);
    }
  } catch { /* start with empty chats */ }
  return empty;
}
function saveChatHistory() {
  try { localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(chatHistory)); }
  catch { showToast('Не удалось сохранить историю чата: недостаточно места'); }
  queueWorkspaceSync();
}

function setAuthMessage(message, type = 'info') {
  const node = $('#authMessage');
  if (!node) return;
  node.textContent = message;
  node.dataset.type = type;
}
function showAuthView(view) {
  $('#authLoginView').classList.toggle('hidden', view !== 'login');
  $('#authSignupView').classList.toggle('hidden', view !== 'signup');
  setAuthMessage('');
}
function showLoggedOutScreen(message = '') {
  $('#authScreen').classList.remove('hidden');
  $('#appShell').classList.add('hidden');
  if (message) setAuthMessage(message);
}
function showLoggedInScreen() {
  $('#authScreen').classList.add('hidden');
  $('#appShell').classList.remove('hidden');
}
function setProfileUI(profile, user) {
  const name = profile?.display_name || 'Ученик';
  const email = user?.email || '';
  const initial = name.trim().charAt(0).toUpperCase() || 'У';
  $('#sidebarAvatar').textContent = initial;
  $('#topProfileButton').textContent = initial;
  $('#sidebarProfileName').textContent = name;
  $('#sidebarProfileEmail').textContent = email;
  $('#profileDisplayName').value = name;
  $('#profileEmail').value = email;
  $('#profileDataNote').textContent = 'Задачи, расписание и история ИИ синхронизируются с этим аккаунтом.';
}
function applyWorkspace(workspace) {
  tasks = Array.isArray(workspace?.tasks) ? workspace.tasks : [];
  scheduleEvents = Array.isArray(workspace?.schedule_events) ? workspace.schedule_events : [];
  pdfScheduleData = workspace?.pdf_schedule && typeof workspace.pdf_schedule.text === 'string'
    ? workspace.pdf_schedule : null;
  preferences=normalizePreferences(workspace?.preferences||preferences);
  localStorage.setItem(PREFERENCES_STORAGE_KEY,JSON.stringify(preferences));
  applyPreferencesUI();
  const storedChats = workspace?.chat_history && typeof workspace.chat_history === 'object'
    ? workspace.chat_history : {};
  for (const key of Object.keys(chatHistory)) {
    chatHistory[key] = Array.isArray(storedChats[key]) ? storedChats[key].slice(-12) : [];
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  localStorage.setItem(SCHEDULE_STORAGE_KEY, JSON.stringify(scheduleEvents));
  if (pdfScheduleData) localStorage.setItem(SCHEDULE_PDF_STORAGE_KEY, JSON.stringify(pdfScheduleData));
  else localStorage.removeItem(SCHEDULE_PDF_STORAGE_KEY);
  localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(chatHistory));
}
function workspacePayload() {
  return {
    user_id: currentUser.id,
    tasks,
    schedule_events: scheduleEvents,
    pdf_schedule: pdfScheduleData,
    chat_history: chatHistory,
    preferences,
    updated_at: new Date().toISOString()
  };
}
function queueWorkspaceSync() {
  if (!cloudReady || !supabaseClient || !currentUser) return;
  clearTimeout(workspaceSaveTimer);
  workspaceSaveTimer = setTimeout(async () => {
    try {
      const { error } = await supabaseClient
        .from('studyflow_workspaces')
        .upsert(workspacePayload(), { onConflict: 'user_id' });
      if (error) throw error;
      cloudSyncWarningShown = false;
    } catch (error) {
      console.error('StudyFlow cloud sync failed:', error);
      if (!cloudSyncWarningShown) {
        showToast('Не удалось синхронизировать данные. Проверь соединение и настройки базы.');
        cloudSyncWarningShown = true;
      }
    }
  }, 650);
}
async function activateUser(user) {
  if (workspaceActivation && workspaceActivationUserId === user.id) return workspaceActivation;
  if (currentUser?.id === user.id && cloudReady) return;
  workspaceActivationUserId = user.id;
  workspaceActivation = (async () => {
    cloudReady = false;
    currentUser = user;
    focusCount = Number(localStorage.getItem(`studyflow.focus.${user.id}.${localDate()}`) || 0);
    try {
      let { data: profile, error: profileError } = await supabaseClient
        .from('profiles').select('*').eq('id', user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile) {
        const created = await supabaseClient.from('profiles')
          .insert({ id: user.id, display_name: String(user.user_metadata?.display_name || 'Ученик').slice(0,48) })
          .select('*').single();
        if (created.error) throw created.error;
        profile = created.data;
      }
      currentProfile = profile;
      const result = await supabaseClient.from('studyflow_workspaces')
        .select('*').eq('user_id', user.id).maybeSingle();
      if (result.error) throw result.error;
      if (result.data) {
        applyWorkspace(result.data);
      } else {
        const { error } = await supabaseClient.from('studyflow_workspaces')
          .insert(workspacePayload());
        if (error) throw error;
      }
      cloudReady = true;
      setProfileUI(currentProfile, currentUser);
      showLoggedInScreen();
      renderTasks();
      renderSchedule(scheduleEvents);
      renderPdfSchedulePreview();
      selectAgent(selectedAgent);
      void checkAIService();
    } catch (error) {
      console.error('StudyFlow profile/workspace load failed:', error);
      cloudReady = false;
      currentUser = null;
      currentProfile = null;
      await supabaseClient.auth.signOut();
      showLoggedOutScreen('Не удалось загрузить профиль. Проверь, что SQL-схема из supabase/schema.sql выполнена в Supabase.');
    }
  })();
  try { await workspaceActivation; }
  finally {
    if (workspaceActivationUserId === user.id) {
      workspaceActivation = null;
      workspaceActivationUserId = null;
    }
  }
}
function deactivateUser() {
  cloudReady = false;
  clearTimeout(workspaceSaveTimer);
  workspaceSaveTimer = null;
  currentUser = null;
  currentProfile = null;
  focusCount = 0;
  preferences={...DEFAULT_PREFERENCES};
  localStorage.setItem(PREFERENCES_STORAGE_KEY,JSON.stringify(preferences));
  applyPreferencesUI();
  tasks = [];
  scheduleEvents = [];
  pdfScheduleData = null;
  for (const key of Object.keys(chatHistory)) chatHistory[key] = [];
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(SCHEDULE_STORAGE_KEY);
  localStorage.removeItem(SCHEDULE_PDF_STORAGE_KEY);
  localStorage.removeItem(CHAT_STORAGE_KEY);
  renderTasks();
  renderSchedule([]);
  renderPdfSchedulePreview();
  showLoggedOutScreen('Ты вышел из аккаунта.');
}
async function initializeAuth() {
  const url = String(CONFIG.SUPABASE_URL || '');
  const key = String(CONFIG.SUPABASE_ANON_KEY || '');
  if (!url.startsWith('https://') || !key || url.includes('YOUR-PROJECT') || key.includes('YOUR_SUPABASE')) {
    $('#authConfigWarning').classList.remove('hidden');
    setAuthMessage('Сначала настрой Supabase в config.js и выполни инструкцию в README_SETUP_RU.md.', 'error');
    return;
  }
  try {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    supabaseClient = createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    if (data.session?.user) await activateUser(data.session.user);
    else showLoggedOutScreen();
    supabaseClient.auth.onAuthStateChange((event, session) => {
      if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') && session?.user) {
        setTimeout(() => { void activateUser(session.user); }, 0);
      } else if (event === 'SIGNED_OUT') {
        deactivateUser();
      } else if (event === 'PASSWORD_RECOVERY' && session?.user) {
        setTimeout(async () => {
          await activateUser(session.user);
          $('#profileModal').classList.remove('hidden');
          $('#profileDataNote').textContent = 'Ссылка для восстановления подтверждена. Введи новый пароль в поле ниже.';
          $('#newPasswordPanel').classList.remove('hidden');
        }, 0);
      }
    });
  } catch (error) {
    console.error('Supabase initialization failed:', error);
    showLoggedOutScreen('Не удалось подключиться к сервису авторизации. Проверь config.js и интернет.');
  }
}
$('#showSignup').addEventListener('click', () => showAuthView('signup'));
$('#showLogin').addEventListener('click', () => showAuthView('login'));
$('#loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (!supabaseClient) return setAuthMessage('Supabase ещё не настроен.', 'error');
  const button = $('#loginForm button[type="submit"]');
  button.disabled = true;
  button.textContent = 'Входим…';
  try {
    const { error } = await supabaseClient.auth.signInWithPassword({
      email: $('#loginEmail').value.trim(),
      password: $('#loginPassword').value
    });
    if (error) throw error;
    setAuthMessage('Вход выполнен. Загружаем твой профиль…', 'success');
  } catch (error) {
    setAuthMessage(error.message || 'Не удалось войти. Проверь почту и пароль.', 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Войти в StudyFlow';
  }
});
$('#signupForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (!supabaseClient) return setAuthMessage('Supabase ещё не настроен.', 'error');
  const button = $('#signupForm button[type="submit"]');
  button.disabled = true;
  button.textContent = 'Создаём аккаунт…';
  try {
    const email = $('#signupEmail').value.trim();
    const name = $('#signupName').value.trim().slice(0,48);
    const { data, error } = await supabaseClient.auth.signUp({
      email, password: $('#signupPassword').value,
      options: { data: { display_name: name }, emailRedirectTo: window.location.href.split('#')[0] }
    });
    if (error) throw error;
    if (data.session?.user) {
      setAuthMessage('Аккаунт создан. Загружаем профиль…', 'success');
      await activateUser(data.session.user);
    } else {
      setAuthMessage('Аккаунт создан. Подтверди адрес электронной почты по ссылке из письма, затем войди. Для отправки писем администратор должен настроить SMTP в Supabase.', 'success');
    }
  } catch (error) {
    setAuthMessage(error.message || 'Не удалось создать аккаунт.', 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Создать аккаунт';
  }
});
$('#forgotPassword').addEventListener('click', async () => {
  if (!supabaseClient) return setAuthMessage('Supabase ещё не настроен.', 'error');
  const email = $('#loginEmail').value.trim();
  if (!email) return setAuthMessage('Сначала введи свой адрес электронной почты в поле выше.', 'error');
  try {
    const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.href.split('#')[0]
    });
    if (error) throw error;
    setAuthMessage('Если аккаунт существует, инструкция по восстановлению отправлена на почту.', 'success');
  } catch (error) {
    setAuthMessage(error.message || 'Не удалось отправить письмо для восстановления.', 'error');
  }
});
$('#openProfile').addEventListener('click', () => $('#profileModal').classList.remove('hidden'));
$('#topProfileButton').addEventListener('click', () => $('#profileModal').classList.remove('hidden'));
$('#closeProfile').addEventListener('click', () => $('#profileModal').classList.add('hidden'));
$('#profileModal').addEventListener('click', event => {
  if (event.target === $('#profileModal')) $('#profileModal').classList.add('hidden');
});
$('#profileForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (!currentUser) return;
  const displayName = $('#profileDisplayName').value.trim().slice(0,48);
  if (!displayName) return;
  const button = $('#profileForm button[type="submit"]');
  button.disabled = true;
  try {
    const { data, error } = await supabaseClient.from('profiles')
      .update({ display_name: displayName, updated_at: new Date().toISOString() })
      .eq('id', currentUser.id).select('*').single();
    if (error) throw error;
    currentProfile = data;
    setProfileUI(currentProfile, currentUser);
    showToast('Профиль обновлён');
  } catch (error) {
    showToast(error.message || 'Не удалось сохранить профиль');
  } finally { button.disabled = false; }
});
$('#logoutButton').addEventListener('click', async () => {
  if (!supabaseClient) return;
  const { error } = await supabaseClient.auth.signOut();
  if (error) showToast(error.message || 'Не удалось выйти из аккаунта');
  $('#profileModal').classList.add('hidden');
});
$('#passwordResetForm').addEventListener('submit', async event => {
  event.preventDefault();
  const password = $('#newPassword').value;
  if (password.length < 8) return showToast('Пароль должен содержать минимум 8 символов');
  const button = $('#passwordResetForm button[type="submit"]');
  button.disabled = true;
  try {
    const { error } = await supabaseClient.auth.updateUser({ password });
    if (error) throw error;
    $('#newPassword').value = '';
    $('#newPasswordPanel').classList.add('hidden');
    $('#profileDataNote').textContent = 'Пароль успешно изменён.';
    showToast('Пароль обновлён');
  } catch (error) {
    showToast(error.message || 'Не удалось изменить пароль');
  } finally { button.disabled = false; }
});
async function checkAIService() {
  if (!AI_WORKER_URL || AI_WORKER_URL.includes('YOUR-WORKER')) {
    setAIStatus('ИИ НЕ НАСТРОЕН');
    if ($('#aiHint')) $('#aiHint').textContent = 'Серверный ИИ ещё не подключён. Администратор должен развернуть Cloudflare Worker и указать его URL в config.js.';
    return false;
  }
  try {
    const healthUrl = AI_WORKER_URL.replace(/\/api\/chat\/?$/, '') + '/health';
    const response = await fetch(healthUrl, { method: 'GET' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const info = await response.json();
    setAIStatus('ИИ СЕРВЕРА ГОТОВ');
    if ($('#aiHint')) $('#aiHint').textContent = 'ИИ работает на сервере StudyFlow. Все вошедшие пользователи обращаются к общей модели; твои данные передаются только вместе с запросом и не используются для входа.';
    if ($('#loadAI')) {
      $('#loadAI').textContent = 'Проверить подключение';
      $('#loadAI').disabled = false;
    }
    return Boolean(info.ok);
  } catch (error) {
    setAIStatus('СЕРВЕР НЕДОСТУПЕН');
    if ($('#aiHint')) $('#aiHint').textContent = 'Не удалось связаться с сервером ИИ. Проверь публикацию Worker и URL в config.js.';
    return false;
  }
}
$('#loadAI').addEventListener('click', checkAIService);

function localDate(date = new Date()) {
  const y = date.getFullYear(); const m = String(date.getMonth()+1).padStart(2,'0'); const d = String(date.getDate()).padStart(2,'0');
  return `${y}-${m}-${d}`;
}
function dateFromISO(value) { const [y,m,d] = value.split('-').map(Number); return new Date(y, m-1, d); }
function formatDate(value) {
  if (!value) return 'Без даты';
  return new Intl.DateTimeFormat('ru-RU', { day:'numeric', month:'short' }).format(dateFromISO(value));
}
function daysUntil(value) {
  const today = dateFromISO(localDate()); const target = dateFromISO(value);
  return Math.round((target - today) / 86400000);
}
function showToast(message) {
  const toast = $('#toast'); toast.textContent = message; toast.classList.add('show');
  clearTimeout(toastHandle); toastHandle = setTimeout(() => toast.classList.remove('show'), 2400);
}
function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function updateDate() {
  const now = new Date();
  $('#todayLabel').textContent = new Intl.DateTimeFormat('ru-RU', { weekday:'long', day:'numeric', month:'long' }).format(now);
  $('#dateDay').textContent = now.getDate();
  $('#dateMonth').textContent = new Intl.DateTimeFormat('ru-RU', { month:'long' }).format(now);
}
function renderTasks() {
  const active = tasks.filter(task => !task.done);
  const done = tasks.filter(task => task.done);
  const urgent = active.filter(task => task.due && daysUntil(task.due) >= 0 && daysUntil(task.due) <= 2);
  $('#activeCount').textContent = active.length;
  $('#doneCount').textContent = done.length;
  $('#urgentCount').textContent = urgent.length;
  const total = Math.max(tasks.length, 1);
  $('#activeLine').style.width = `${Math.round(active.length / total * 100)}%`;
  $('#doneLine').style.width = `${Math.round(done.length / total * 100)}%`;
  $('#urgentLine').style.width = `${Math.min(100, urgent.length * 22)}%`;
  const list = $('#taskList'); list.innerHTML = '';
  const query = taskSearch.trim().toLocaleLowerCase('ru');
  const visibleTasks = tasks.filter(task => {
    const haystack = `${task.title || ''} ${task.subject || ''}`.toLocaleLowerCase('ru');
    const matchesSearch = !query || haystack.includes(query);
    const matchesFilter =
      taskFilter === 'all' ||
      (taskFilter === 'active' && !task.done) ||
      (taskFilter === 'done' && task.done) ||
      (taskFilter === 'overdue' && !task.done && task.due && daysUntil(task.due) < 0);
    return matchesSearch && matchesFilter;
  });
  const sorted = [...visibleTasks].sort((a,b) => Number(a.done)-Number(b.done) || (a.due || '9999').localeCompare(b.due || '9999'));
  sorted.forEach(task => {
    const item = document.createElement('div'); item.className = `task-item${task.done ? ' completed' : ''}`;
    const dueDays = task.due ? daysUntil(task.due) : null;
    let dueText = task.due ? formatDate(task.due) : 'Без дедлайна';
    if (dueDays === 0) dueText = 'Сегодня'; else if (dueDays === 1) dueText = 'Завтра'; else if (dueDays < 0) dueText = `Просрочено · ${formatDate(task.due)}`;
    const priorityText = task.priority === 'high' ? 'Высокий' : task.priority === 'low' ? 'Низкий' : 'Обычный';
    item.innerHTML = `<input class="task-check" type="checkbox" aria-label="Отметить выполненной" ${task.done ? 'checked' : ''} data-check="${escapeHTML(task.id)}"><div class="task-main"><div class="task-name">${escapeHTML(task.title)}</div><div class="task-meta">${escapeHTML(task.subject || 'Без предмета')}</div></div><div class="task-right"><span class="due-label">${escapeHTML(dueText)}</span><span class="priority ${escapeHTML(task.priority || 'normal')}">${priorityText}</span><button class="edit-task" data-edit="${escapeHTML(task.id)}" aria-label="Изменить задачу" title="Изменить">✎</button><button class="delete-task" data-delete="${escapeHTML(task.id)}" aria-label="Удалить задачу" title="Удалить">×</button></div>`;
    list.appendChild(item);
  });
  $('#emptyTasks').classList.toggle('hidden', tasks.length > 0);
  $('#noTaskResults').classList.toggle('hidden', tasks.length === 0 || visibleTasks.length > 0);
  list.classList.toggle('hidden', visibleTasks.length === 0);
  document.querySelectorAll('[data-task-filter]').forEach(button => button.classList.toggle('active', button.dataset.taskFilter === taskFilter));
  $('#taskFooter').textContent = `${active.length} активных · синхронизация аккаунта`;
}
function openTaskForm(task = null) {
  editingTaskId = task ? task.id : null;
  $('#taskForm').classList.remove('hidden');
  $('#taskDate').min = task?.due && task.due < localDate() ? task.due : localDate();
  $('#taskTitle').value = task?.title || '';
  $('#taskSubject').value = task?.subject || '';
  $('#taskDate').value = task?.due || '';
  $('#taskPriority').value = task?.priority || 'normal';
  $('#saveTaskButton').textContent = task ? 'Сохранить изменения' : 'Сохранить задачу';
  $('#taskTitle').focus();
}
function closeTaskForm() {
  editingTaskId = null;
  $('#taskForm').classList.add('hidden');
  $('#taskForm').reset();
  $('#taskDate').min = localDate();
  $('#saveTaskButton').textContent = 'Сохранить задачу';
}
$('#showAddTask').addEventListener('click', openTaskForm);
$('#emptyAddTask').addEventListener('click', openTaskForm);
$('#cancelTask').addEventListener('click', closeTaskForm);
$('#taskForm').addEventListener('submit', event => {
  event.preventDefault();
  const title = $('#taskTitle').value.trim(); if (!title) return;
  const wasEditing = Boolean(editingTaskId);
  const record = { title, subject: $('#taskSubject').value.trim(), due: $('#taskDate').value, priority: $('#taskPriority').value };
  if (editingTaskId) {
    tasks = tasks.map(task => task.id === editingTaskId ? { ...task, ...record } : task);
  } else {
    tasks.push({ id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), ...record, done:false });
  }
  saveTasks(); renderTasks(); closeTaskForm(); showToast(wasEditing ? 'Задача обновлена' : 'Задача добавлена');
});
$('#taskList').addEventListener('change', event => {
  const id = event.target.dataset.check; if (!id) return;
  tasks = tasks.map(task => task.id === id ? {...task, done:event.target.checked} : task);
  saveTasks(); renderTasks();
});
$('#taskList').addEventListener('click', event => {
  const editId = event.target.dataset.edit;
  if (editId) {
    const task = tasks.find(item => item.id === editId);
    if (task) openTaskForm(task);
    return;
  }
  const id = event.target.dataset.delete;
  if (!id) return;
  tasks = tasks.filter(task => task.id !== id);
  saveTasks(); renderTasks(); showToast('Задача удалена');
});
$('#taskSearch').addEventListener('input', event => {
  taskSearch = event.target.value;
  renderTasks();
});
$('#taskFilters').addEventListener('click', event => {
  const button = event.target.closest('[data-task-filter]');
  if (!button) return;
  taskFilter = button.dataset.taskFilter;
  renderTasks();
});
$('#exportTasks').addEventListener('click', () => {
  const backup = { app: 'StudyFlow', exportedAt: new Date().toISOString(), tasks, scheduleEvents, pdfScheduleData };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type:'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = `studyflow-backup-${localDate()}.json`;
  document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
  showToast('Резервная копия скачана');
});
$('#importTasksFile').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const incoming = Array.isArray(parsed) ? parsed : parsed.tasks;
    if (!Array.isArray(incoming)) throw new Error('В файле нет списка задач');
    const valid = incoming.filter(task => task && typeof task.title === 'string').map(task => ({
      id: String(task.id || (crypto.randomUUID ? crypto.randomUUID() : Date.now() + Math.random())),
      title: task.title.slice(0,120),
      subject: String(task.subject || '').slice(0,60),
      due: /^\d{4}-\d{2}-\d{2}$/.test(task.due || '') ? task.due : '',
      priority: ['high','normal','low'].includes(task.priority) ? task.priority : 'normal',
      done: Boolean(task.done)
    }));
    if (!valid.length && incoming.length) throw new Error('В файле нет корректных задач');
    tasks = valid; saveTasks(); renderTasks();
    if (Array.isArray(parsed.scheduleEvents)) {
      scheduleEvents = parsed.scheduleEvents.filter(item => item && typeof item.title === 'string' && /^\\d{4}-\\d{2}-\\d{2}$/.test(item.date || '')).slice(0,500);
      saveSchedule(); renderSchedule(scheduleEvents);
      $('#scheduleStatus').textContent = `Восстановлено событий: ${scheduleEvents.length}`;
    }
    if (parsed.pdfScheduleData && typeof parsed.pdfScheduleData.text === 'string') {
      pdfScheduleData = { name: String(parsed.pdfScheduleData.name || 'Расписание.pdf'), pages: Number(parsed.pdfScheduleData.pages || 0), uploadedAt: parsed.pdfScheduleData.uploadedAt || new Date().toISOString(), text: parsed.pdfScheduleData.text.slice(0,14000) };
      savePdfSchedule(); renderPdfSchedulePreview();
      $('#scheduleStatus').textContent = 'Восстановлено PDF-расписание';
    }
    showToast(`Импортировано задач: ${valid.length}`);
  } catch (error) {
    showToast(error.message || 'Не удалось прочитать резервную копию');
  }
  event.target.value = '';
});
$('#clearDone').addEventListener('click', event => { event.preventDefault(); const before = tasks.length; tasks = tasks.filter(task => !task.done); saveTasks(); renderTasks(); showToast(before === tasks.length ? 'Нет выполненных задач' : 'Выполненные задачи очищены'); });

function bindPreferenceControls(){
  $('#settingTheme').addEventListener('change',event=>{preferences.theme=event.target.value;savePreferences();});
  $('#settingAccent').addEventListener('change',event=>{preferences.accent=event.target.value;savePreferences();});
  $('#settingFontScale').addEventListener('input',event=>{preferences.fontScale=Number(event.target.value)/100;savePreferences();});
  $('#settingDensity').addEventListener('change',event=>{preferences.density=event.target.value;savePreferences();});
  $('#settingFocusMinutes').addEventListener('change',event=>{preferences.focusMinutes=Number(event.target.value)||25;savePreferences();});
  $('#settingBreakMinutes').addEventListener('change',event=>{preferences.breakMinutes=Number(event.target.value)||5;savePreferences();});
  $('#settingReduceMotion').addEventListener('change',event=>{preferences.reduceMotion=event.target.checked;savePreferences();});
  $('#resetSettings').addEventListener('click',()=>{
    preferences={...DEFAULT_PREFERENCES};savePreferences();showToast('Настройки сброшены');
  });
}


function renderSchedule(events,dayHeaders=null) {
  const list=$('#scheduleList');list.innerHTML='';
  const headers=Array.isArray(dayHeaders)?dayHeaders:(pdfScheduleData?.days||[]);
  const groups=new Map();
  headers.forEach(day=>{
    if(!day?.date)return;
    groups.set(day.date,{date:day.date,dayName:day.dayName||'',dateLabel:day.dateLabel||formatDate(day.date),events:[]});
  });
  events.forEach(event=>{
    const key=event.date||'undated';
    if(!groups.has(key)){
      const dateObject=event.date?dateFromISO(event.date):null;
      groups.set(key,{date:key,dayName:event.dayName||(dateObject?new Intl.DateTimeFormat('ru-RU',{weekday:'long'}).format(dateObject):'Без даты'),dateLabel:event.dateLabel||(dateObject?new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short'}).format(dateObject):'Без даты'),events:[]});
    }
    groups.get(key).events.push(event);
  });
  const ordered=[...groups.values()].sort((a,b)=>a.date.localeCompare(b.date));
  if(!ordered.length){
    list.innerHTML='<div class="schedule-empty"><span>▦</span><div><strong>Расписание пока пустое</strong><small>Загрузи PDF с расписанием или календарь .ics.</small></div></div>';
    return;
  }
  ordered.forEach(day=>{
    const card=document.createElement('article');card.className='schedule-day';
    const heading=document.createElement('h3');heading.className='schedule-day-heading';
    heading.textContent=day.dayName?(day.dayName+(day.dateLabel?', '+day.dateLabel:'')):day.dateLabel;
    card.appendChild(heading);
    const rows=document.createElement('div');rows.className='schedule-day-events';
    if(!day.events.length){const empty=document.createElement('div');empty.className='schedule-day-empty';empty.textContent='Занятий нет';rows.appendChild(empty);}
    day.events.sort((a,b)=>String(a.stamp||'').localeCompare(String(b.stamp||'')));
    day.events.forEach(event=>{
      const row=document.createElement('div');row.className='schedule-event';
      const time=document.createElement('div');time.className='event-time';time.textContent=event.time||'Весь день';
      const divider=document.createElement('div');divider.className='event-divider';
      const details=document.createElement('div');details.className='event-details';
      const name=document.createElement('div');name.className='event-name';name.textContent=event.title||'Занятие';
      details.appendChild(name);
      if(event.note){const note=document.createElement('span');note.className='event-note';note.textContent=event.note;details.appendChild(note);}
      row.append(time,divider,details);rows.appendChild(row);
    });
    card.appendChild(rows);list.appendChild(card);
  });
}
function parseICS(text) {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const blocks = unfolded.split('BEGIN:VEVENT').slice(1);
  const events = [];
  for (const block of blocks) {
    const section = block.split('END:VEVENT')[0];
    const lines = section.split(/\r?\n/);
    const summaryLine = lines.find(line => line.startsWith('SUMMARY')) || '';
    const startLine = lines.find(line => line.startsWith('DTSTART')) || '';
    const title = summaryLine.split(':').slice(1).join(':').trim() || 'Событие';
    const value = startLine.split(':').slice(1).join(':').trim();
    if (!value) continue;
    const match = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
    if (!match) continue;
    const [,year,month,day,hour,minute] = match;
    const date = `${year}-${month}-${day}`;
    const dateObj = dateFromISO(date);
    events.push({ title, date, time: hour ? `${hour}:${minute}` : 'Весь день', dateLabel: new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric',month:'short'}).format(dateObj), stamp: `${date}T${hour||'00'}:${minute||'00'}` });
  }
  return events.sort((a,b) => a.stamp.localeCompare(b.stamp));
}
$('#schedulePdfFile').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
    showToast('Выбери файл PDF');
    event.target.value = '';
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    showToast('PDF больше 20 МБ. Уменьши файл или оставь только страницы с расписанием.');
    event.target.value = '';
    return;
  }
  const label = document.querySelector('label[for="schedulePdfFile"]');
  const previousLabel = label?.textContent || '↑ Загрузить PDF';
  if (label) { label.textContent = 'Читаю PDF…'; label.classList.add('is-loading'); }
  $('#scheduleStatus').textContent = 'Извлечение текста из PDF…';
  try {
    const result = await extractTextFromPdf(file);
    scheduleEvents=result.events;
    saveSchedule();
    pdfScheduleData={name:file.name,pages:result.pages,eventsCount:result.events.length,days:result.days,uploadedAt:new Date().toISOString(),text:result.text};
    savePdfSchedule();
    renderSchedule(scheduleEvents,result.days);
    renderPdfSchedulePreview();
    $('#scheduleStatus').textContent='Загружено занятий: '+result.events.length+' · '+result.pages+' стр.';
    showToast('Распознано занятий: '+result.events.length);
  } catch (error) {
    console.error('PDF schedule import failed:', error);
    $('#scheduleStatus').textContent = 'Не удалось прочитать PDF';
    showToast(error.message || 'Не удалось прочитать PDF');
  } finally {
    if (label) { label.textContent = previousLabel; label.classList.remove('is-loading'); }
    event.target.value = '';
  }
});
$('#clearPdfSchedule').addEventListener('click', () => {
  pdfScheduleData = null;
  savePdfSchedule();
  renderPdfSchedulePreview();
  $('#scheduleStatus').textContent = 'Текст PDF удалён';
  renderSchedule(scheduleEvents,[]);
  showToast('Расписание из PDF удалено');
});
$('#scheduleFile').addEventListener('change', async event => {
  const file = event.target.files?.[0]; if (!file) return;
  if (!file.name.toLowerCase().endsWith('.ics')) { showToast('Нужен файл календаря .ics'); return; }
  try {
    const text = await file.text(); const events = parseICS(text).filter(item => item.date >= localDate());
    scheduleEvents = events; saveSchedule(); renderSchedule(scheduleEvents, []); $('#scheduleStatus').textContent = `Загружено событий: ${events.length}`;
    showToast(`Импортировано событий: ${events.length}`);
  } catch { showToast('Не удалось прочитать файл календаря'); }
  event.target.value = '';
});
$('#clearSchedule').addEventListener('click', () => {
  scheduleEvents=[];saveSchedule();renderSchedule(scheduleEvents,[]);
  if(pdfScheduleData){pdfScheduleData.days=[];pdfScheduleData.eventsCount=0;savePdfSchedule();renderPdfSchedulePreview();}
  $('#scheduleStatus').textContent='Расписание очищено'; showToast('Расписание очищено');
});
$('#demoSchedule').addEventListener('click', () => {
  const today = new Date();
  const make = (offset, hour, minute, title) => { const date = new Date(today); date.setDate(today.getDate()+offset); const dateKey = localDate(date); return { title, date:dateKey, time:`${hour}:${minute}`, dateLabel:new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric',month:'short'}).format(date), stamp:`${dateKey}T${hour}:${minute}` }; };
  const events = [make(0,'09','00','Математика'),make(0,'11','30','Английский язык'),make(1,'10','00','История'),make(2,'12','15','Информатика')];
  scheduleEvents = events; saveSchedule(); renderSchedule(scheduleEvents); $('#scheduleStatus').textContent = 'Пример расписания сохранён в этом браузере';
});

function updateTimer() {
  const minutes = Math.floor(timerSeconds/60); const seconds = timerSeconds%60;
  $('#timerDisplay').textContent = `${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;
}
function stopTimer() { clearInterval(timerHandle); timerHandle = null; }
$('#timerStart').addEventListener('click', () => {
  if (timerHandle) { stopTimer(); $('#timerStart').textContent = 'Продолжить'; $('#timerHint').textContent = 'Таймер на паузе. Продолжи, когда будешь готов.'; return; }
  if (timerSeconds <= 0) timerSeconds = timerDurationSeconds;
  $('#timerStart').textContent = 'Пауза'; $('#timerHint').textContent = 'Сосредоточься на одной задаче. Ты справишься.';
  timerHandle = setInterval(() => {
    timerSeconds--; updateTimer();
    if (timerSeconds <= 0) { stopTimer(); if (timerDurationSeconds === preferences.focusMinutes*60) { focusCount++; localStorage.setItem(`studyflow.focus.${currentUser?.id || 'guest'}.${localDate()}`, String(focusCount)); $('#focusSessions').textContent = `${focusCount} ${focusCount === 1 ? 'сессия' : 'сессии'} сегодня`; $('#timerHint').textContent = 'Фокус-сессия завершена. Сделай небольшой перерыв.'; showToast('Фокус-сессия завершена — время для перерыва'); } else { $('#timerHint').textContent = 'Перерыв завершён. Можно вернуться к задаче или отдохнуть дольше.'; showToast('Перерыв завершён'); } $('#timerStart').textContent = 'Начать заново'; }
  }, 1000);
});
$('#timerBreak').addEventListener('click', () => {
  stopTimer(); timerSeconds=preferences.breakMinutes*60; timerDurationSeconds=preferences.breakMinutes*60; updateTimer();
  $('#timerStart').textContent='Начать перерыв';
  $('#timerHint').textContent = 'Пять минут отдыха. Отойди от экрана, если можешь.';
  showToast('Таймер перерыва установлен на 5 минут');
});
$('#timerReset').addEventListener('click', () => {
  stopTimer(); timerSeconds=timerDurationSeconds; updateTimer();
  $('#timerStart').textContent=timerDurationSeconds===preferences.breakMinutes*60?'Начать перерыв':'Начать фокус';
  $('#timerHint').textContent=timerDurationSeconds===preferences.breakMinutes*60?'Перерыв '+preferences.breakMinutes+' минут.':preferences.focusMinutes+' минут на одну задачу. Затем — короткий перерыв.';
});

function selectAgent(key) {
  selectedAgent = key; const agent = AGENTS[key];
  document.querySelectorAll('.agent-item').forEach(button => button.classList.toggle('selected', button.dataset.agent === key));
  $('#chatAgentName').textContent = agent.title;
  $('#chatMessages').innerHTML = '';
  if (chatHistory[key]?.length) {
    chatHistory[key].forEach(message => appendBubble(message.content, message.role === 'user' ? 'user' : 'assistant'));
  } else {
    appendBubble(agent.welcome, 'assistant');
  }
}
document.querySelectorAll('.agent-item').forEach(button => button.addEventListener('click', () => selectAgent(button.dataset.agent)));
function setAIStatus(text) {
  const status = $('#aiMode');
  if (status) status.textContent = text;
}
let mathJaxPromise=null;
async function renderMathInBubble(element) {
  if(!element||!/(\\\(|\\\[|\$\$?)/.test(element.textContent||''))return;
  try{
    if(!window.MathJax?.typesetPromise){
      if(!mathJaxPromise){
        window.MathJax={
          tex:{inlineMath:[['\\(','\\)'],['
async function askAgent(message, agentKey) {
  if (!supabaseClient || !currentUser || !cloudReady) {
    throw new Error('Войди в аккаунт, чтобы пользоваться ИИ StudyFlow.');
  }
  if (!AI_WORKER_URL || AI_WORKER_URL.includes('YOUR-WORKER')) {
    throw new Error('Серверный ИИ ещё не настроен. Администратор должен развернуть Cloudflare Worker и заполнить config.js.');
  }
  const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
  if (sessionError) throw sessionError;
  const session = sessionData?.session;
  if (!session?.access_token) throw new Error('Сессия истекла. Войди в аккаунт ещё раз.');

  const tasksContext = tasks.filter(task => !task.done).slice(0,10)
    .map(({title,subject,due,priority}) => ({title,subject,due,priority}));
  const scheduleContext = scheduleEvents.slice(0,60).map(({title,date,time,note}) => ({title,date,time,note}));
  const messages = [
    ...chatHistory[agentKey].slice(-8),
    { role: 'user', content: message }
  ];
  const response = await fetch(AI_WORKER_URL, {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + session.access_token,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      agent: agentKey,
      messages,
      tasks: tasksContext,
      schedule: scheduleContext,
      pdfScheduleText: ''
    })
  });
  let result = {};
  try { result = await response.json(); } catch { /* use generic status below */ }
  if (!response.ok) {
    const error = new Error(result.error || ('Сервер ИИ вернул ошибку: ' + response.status));
    error.status = response.status;
    throw error;
  }
  if (typeof result.reply !== 'string' || !result.reply.trim()) {
    throw new Error('Сервер ИИ не вернул текстовый ответ.');
  }
  chatHistory[agentKey].push(
    { role: 'user', content: message },
    { role: 'assistant', content: result.reply.trim() }
  );
  if (chatHistory[agentKey].length > 12) {
    chatHistory[agentKey] = chatHistory[agentKey].slice(-12);
  }
  saveChatHistory();
  setAIStatus('СЕРВЕРНЫЙ ИИ ГОТОВ');
  return result.reply.trim();
}
$('#chatForm').addEventListener('submit', async event => {
  event.preventDefault();
  const input = $('#agentMessage');
  const message = input.value.trim();
  if (!message) return;

  const agentKey = selectedAgent;
  appendBubble(message, 'user');
  input.value = '';
  const pending = document.createElement('div');
  pending.className = 'assistant-bubble';
  pending.textContent = 'Отправляю запрос на сервер StudyFlow AI…';
  $('#chatMessages').appendChild(pending);
  $('#chatMessages').scrollTop = $('#chatMessages').scrollHeight;

  const sendButton = $('#chatForm').querySelector('button[type="submit"]');
  sendButton.disabled = true;
  input.disabled = true;
  try {
    const answer = await askAgent(message, agentKey);
    pending.textContent = answer;
    await renderMathInBubble(pending);
  } catch (error) {
    console.error('StudyFlow website AI failed:', error);
    pending.textContent = error.message || 'Не удалось получить ответ от ИИ.';
    setAIStatus(error.status === 429 ? 'ДНЕВНОЙ ЛИМИТ' : 'ОШИБКА ИИ');
  } finally {
    sendButton.disabled = false;
    input.disabled = false;
    input.focus();
    $('#chatMessages').scrollTop = $('#chatMessages').scrollHeight;
  }
});
document.querySelectorAll('[data-prompt]').forEach(button => {
  button.addEventListener('click', () => {
    $('#agentMessage').value = button.dataset.prompt || '';
    $('#chatForm').requestSubmit();
  });
});


$('#mobileMenu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
document.querySelectorAll('.nav-link').forEach(link => link.addEventListener('click', () => {
  $('#sidebar').classList.remove('open');
  document.querySelectorAll('.nav-link').forEach(item => item.classList.toggle('active', item === link));
}));
$('#taskDate').min=localDate();
bindPreferenceControls();
applyPreferencesUI();
updateDate();renderTasks();renderSchedule(scheduleEvents);renderPdfSchedulePreview();updateTimer();
$('#focusSessions').textContent = `${focusCount} ${focusCount === 1 ? 'сессия' : 'сессии'} сегодня`;
showAuthView('login');
showLoggedOutScreen();
initializeAuth();
,'
async function askAgent(message, agentKey) {
  if (!supabaseClient || !currentUser || !cloudReady) {
    throw new Error('Войди в аккаунт, чтобы пользоваться ИИ StudyFlow.');
  }
  if (!AI_WORKER_URL || AI_WORKER_URL.includes('YOUR-WORKER')) {
    throw new Error('Серверный ИИ ещё не настроен. Администратор должен развернуть Cloudflare Worker и заполнить config.js.');
  }
  const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
  if (sessionError) throw sessionError;
  const session = sessionData?.session;
  if (!session?.access_token) throw new Error('Сессия истекла. Войди в аккаунт ещё раз.');

  const tasksContext = tasks.filter(task => !task.done).slice(0,10)
    .map(({title,subject,due,priority}) => ({title,subject,due,priority}));
  const scheduleContext = scheduleEvents.slice(0,60).map(({title,date,time,note}) => ({title,date,time,note}));
  const messages = [
    ...chatHistory[agentKey].slice(-8),
    { role: 'user', content: message }
  ];
  const response = await fetch(AI_WORKER_URL, {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + session.access_token,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      agent: agentKey,
      messages,
      tasks: tasksContext,
      schedule: scheduleContext,
      pdfScheduleText: ''
    })
  });
  let result = {};
  try { result = await response.json(); } catch { /* use generic status below */ }
  if (!response.ok) {
    const error = new Error(result.error || ('Сервер ИИ вернул ошибку: ' + response.status));
    error.status = response.status;
    throw error;
  }
  if (typeof result.reply !== 'string' || !result.reply.trim()) {
    throw new Error('Сервер ИИ не вернул текстовый ответ.');
  }
  chatHistory[agentKey].push(
    { role: 'user', content: message },
    { role: 'assistant', content: result.reply.trim() }
  );
  if (chatHistory[agentKey].length > 12) {
    chatHistory[agentKey] = chatHistory[agentKey].slice(-12);
  }
  saveChatHistory();
  setAIStatus('СЕРВЕРНЫЙ ИИ ГОТОВ');
  return result.reply.trim();
}
$('#chatForm').addEventListener('submit', async event => {
  event.preventDefault();
  const input = $('#agentMessage');
  const message = input.value.trim();
  if (!message) return;

  const agentKey = selectedAgent;
  appendBubble(message, 'user');
  input.value = '';
  const pending = document.createElement('div');
  pending.className = 'assistant-bubble';
  pending.textContent = 'Отправляю запрос на сервер StudyFlow AI…';
  $('#chatMessages').appendChild(pending);
  $('#chatMessages').scrollTop = $('#chatMessages').scrollHeight;

  const sendButton = $('#chatForm').querySelector('button[type="submit"]');
  sendButton.disabled = true;
  input.disabled = true;
  try {
    const answer = await askAgent(message, agentKey);
    pending.textContent = answer;
  } catch (error) {
    console.error('StudyFlow website AI failed:', error);
    pending.textContent = error.message || 'Не удалось получить ответ от ИИ.';
    setAIStatus(error.status === 429 ? 'ДНЕВНОЙ ЛИМИТ' : 'ОШИБКА ИИ');
  } finally {
    sendButton.disabled = false;
    input.disabled = false;
    input.focus();
    $('#chatMessages').scrollTop = $('#chatMessages').scrollHeight;
  }
});
document.querySelectorAll('[data-prompt]').forEach(button => {
  button.addEventListener('click', () => {
    $('#agentMessage').value = button.dataset.prompt || '';
    $('#chatForm').requestSubmit();
  });
});


$('#mobileMenu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
document.querySelectorAll('.nav-link').forEach(link => link.addEventListener('click', () => {
  $('#sidebar').classList.remove('open');
  document.querySelectorAll('.nav-link').forEach(item => item.classList.toggle('active', item === link));
}));
$('#taskDate').min = localDate();
updateDate(); renderTasks(); renderSchedule(scheduleEvents); renderPdfSchedulePreview(); updateTimer();
$('#focusSessions').textContent = `${focusCount} ${focusCount === 1 ? 'сессия' : 'сессии'} сегодня`;
showAuthView('login');
showLoggedOutScreen();
initializeAuth();
]],displayMath:[['\\[','\\]'],['$','$']],processEscapes:true},
          options:{skipHtmlTags:['script','noscript','style','textarea','pre','code']},
          startup:{typeset:false}
        };
        mathJaxPromise=new Promise((resolve,reject)=>{
          const script=document.createElement('script');
          script.id='studyflow-mathjax';script.async=true;
          script.src='https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-chtml.js';
          script.onload=()=>Promise.resolve(window.MathJax.startup?.promise).then(resolve).catch(reject);
          script.onerror=()=>reject(new Error('MathJax CDN unavailable'));
          document.head.appendChild(script);
        });
      }
      await mathJaxPromise;
    }
    await window.MathJax.typesetPromise([element]);
  }catch(error){console.warn('StudyFlow formula rendering unavailable:',error);}
}
function appendBubble(text,type) {
  const bubble=document.createElement('div');
  bubble.className=type==='user'?'user-bubble':'assistant-bubble';
  bubble.textContent=text;
  const messages=$('#chatMessages');messages.appendChild(bubble);messages.scrollTop=messages.scrollHeight;
  if(type!=='user')void renderMathInBubble(bubble);
  return bubble;
}
async function askAgent(message, agentKey) {
  if (!supabaseClient || !currentUser || !cloudReady) {
    throw new Error('Войди в аккаунт, чтобы пользоваться ИИ StudyFlow.');
  }
  if (!AI_WORKER_URL || AI_WORKER_URL.includes('YOUR-WORKER')) {
    throw new Error('Серверный ИИ ещё не настроен. Администратор должен развернуть Cloudflare Worker и заполнить config.js.');
  }
  const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
  if (sessionError) throw sessionError;
  const session = sessionData?.session;
  if (!session?.access_token) throw new Error('Сессия истекла. Войди в аккаунт ещё раз.');

  const tasksContext = tasks.filter(task => !task.done).slice(0,10)
    .map(({title,subject,due,priority}) => ({title,subject,due,priority}));
  const scheduleContext = scheduleEvents.slice(0,60).map(({title,date,time,note}) => ({title,date,time,note}));
  const messages = [
    ...chatHistory[agentKey].slice(-8),
    { role: 'user', content: message }
  ];
  const response = await fetch(AI_WORKER_URL, {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + session.access_token,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      agent: agentKey,
      messages,
      tasks: tasksContext,
      schedule: scheduleContext,
      pdfScheduleText: ''
    })
  });
  let result = {};
  try { result = await response.json(); } catch { /* use generic status below */ }
  if (!response.ok) {
    const error = new Error(result.error || ('Сервер ИИ вернул ошибку: ' + response.status));
    error.status = response.status;
    throw error;
  }
  if (typeof result.reply !== 'string' || !result.reply.trim()) {
    throw new Error('Сервер ИИ не вернул текстовый ответ.');
  }
  chatHistory[agentKey].push(
    { role: 'user', content: message },
    { role: 'assistant', content: result.reply.trim() }
  );
  if (chatHistory[agentKey].length > 12) {
    chatHistory[agentKey] = chatHistory[agentKey].slice(-12);
  }
  saveChatHistory();
  setAIStatus('СЕРВЕРНЫЙ ИИ ГОТОВ');
  return result.reply.trim();
}
$('#chatForm').addEventListener('submit', async event => {
  event.preventDefault();
  const input = $('#agentMessage');
  const message = input.value.trim();
  if (!message) return;

  const agentKey = selectedAgent;
  appendBubble(message, 'user');
  input.value = '';
  const pending = document.createElement('div');
  pending.className = 'assistant-bubble';
  pending.textContent = 'Отправляю запрос на сервер StudyFlow AI…';
  $('#chatMessages').appendChild(pending);
  $('#chatMessages').scrollTop = $('#chatMessages').scrollHeight;

  const sendButton = $('#chatForm').querySelector('button[type="submit"]');
  sendButton.disabled = true;
  input.disabled = true;
  try {
    const answer = await askAgent(message, agentKey);
    pending.textContent = answer;
  } catch (error) {
    console.error('StudyFlow website AI failed:', error);
    pending.textContent = error.message || 'Не удалось получить ответ от ИИ.';
    setAIStatus(error.status === 429 ? 'ДНЕВНОЙ ЛИМИТ' : 'ОШИБКА ИИ');
  } finally {
    sendButton.disabled = false;
    input.disabled = false;
    input.focus();
    $('#chatMessages').scrollTop = $('#chatMessages').scrollHeight;
  }
});
document.querySelectorAll('[data-prompt]').forEach(button => {
  button.addEventListener('click', () => {
    $('#agentMessage').value = button.dataset.prompt || '';
    $('#chatForm').requestSubmit();
  });
});


$('#mobileMenu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
document.querySelectorAll('.nav-link').forEach(link => link.addEventListener('click', () => {
  $('#sidebar').classList.remove('open');
  document.querySelectorAll('.nav-link').forEach(item => item.classList.toggle('active', item === link));
}));
$('#taskDate').min = localDate();
updateDate(); renderTasks(); renderSchedule(scheduleEvents); renderPdfSchedulePreview(); updateTimer();
$('#focusSessions').textContent = `${focusCount} ${focusCount === 1 ? 'сессия' : 'сессии'} сегодня`;
showAuthView('login');
showLoggedOutScreen();
initializeAuth();
