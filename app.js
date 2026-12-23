const $ = (selector) => document.querySelector(selector);
const STORAGE_KEY = 'studyflow.tasks.v1';
const SCHEDULE_STORAGE_KEY = 'studyflow.schedule.v1';
const SCHEDULE_PDF_STORAGE_KEY = 'studyflow.schedule.pdf.v1';
const PDF_IMPORT_BUILD = '2026.12.22-r5';
const CHAT_STORAGE_KEY = 'studyflow.chat.v1';
const PREFERENCES_STORAGE_KEY = 'studyflow.preferences.v1';
const CUSTOMIZATION_DB_NAME = 'studyflow-custom-assets.v1';
const CUSTOMIZATION_STORE_NAME = 'assets';
let customBackgroundObjectUrl = null;
const DEFAULT_PREFERENCES = { theme:'light', accent:'terracotta', fontScale:1, density:'comfortable', focusMinutes:25, breakMinutes:5, reduceMotion:false };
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
let flashcards=[];let flashcardReviewQueue=[];let flashcardReviewPosition=0;let flashcardAnswerVisible=false;let activeFlashcardDeck="all";
let currentProfile = null;
let cloudReady = false;
let workspaceSaveTimer = null;
let workspaceActivation = null;
let workspaceActivationUserId = null;
let socialFriends = [];
let sharedTasks = [];
let socialRelationships = [];
let socialRefreshing = false;
let socialRefreshQueued = false;
let socialRealtimeChannel = null;
let activeMessageFriendId = null;
let friendMessageLoadToken = 0;
let notebookPages = [{text:'',drawing:''}];
let notebookPageIndex = 0;
let notebookMode = 'draw';
let notebookTool = 'pen';
let notebookDrawing = false;
let notebookUndoStack = [];
let tutorVoiceEnabled = localStorage.getItem('studyflow-tutor-voice') === 'true';
let notebookSaveTimer = null;
let notebookImageLoadToken = 0;
let notebookLoadToken = 0;
let desktopNotes = [];
let desktopNoteActiveId = null;
let desktopNotesLoadToken = 0;
let desktopNotesSaveTimer = null;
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
    accent:['terracotta','forest','blue','plum'].includes(valid.accent) ? valid.accent : DEFAULT_PREFERENCES.accent,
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
  preferences=normalizePreferences(preferences);
  localStorage.setItem(PREFERENCES_STORAGE_KEY,JSON.stringify(preferences));
  applyPreferencesUI();
  queueWorkspaceSync();
}
function applyPreferencesUI() {
  const root=document.documentElement;
  const accentMap={
    terracotta:{main:'#526b9a',soft:'rgba(82,107,154,.13)'},
    forest:{main:'#347f78',soft:'rgba(52,127,120,.13)'},
    blue:{main:'#688db4',soft:'rgba(104,141,180,.14)'},
    plum:{main:'#8879a5',soft:'rgba(136,121,165,.14)'}
  };
  const accent=accentMap[preferences.accent]||accentMap.terracotta;
  root.dataset.theme=preferences.theme;
  root.dataset.density=preferences.density;
  root.dataset.reduceMotion=String(preferences.reduceMotion);
  root.style.setProperty('--accent',accent.main);
  root.style.setProperty('--purple',accent.main);
  root.style.setProperty('--accent-soft',accent.soft);
  root.style.setProperty('--font-scale',String(preferences.fontScale));
  if($('#settingTheme'))$('#settingTheme').value=preferences.theme;
  if($('#settingAccent'))$('#settingAccent').value=preferences.accent;
  if($('#settingFontScale'))$('#settingFontScale').value=String(Math.round(preferences.fontScale*100));
  if($('#settingFontScaleValue'))$('#settingFontScaleValue').textContent=Math.round(preferences.fontScale*100)+'%';
  if($('#settingDensity'))$('#settingDensity').value=preferences.density;
  if($('#settingFocusMinutes'))$('#settingFocusMinutes').value=String(preferences.focusMinutes);
  if($('#settingBreakMinutes'))$('#settingBreakMinutes').value=String(preferences.breakMinutes);
  if($('#settingReduceMotion'))$('#settingReduceMotion').checked=preferences.reduceMotion;
  if($('#timerBreak'))$('#timerBreak').textContent='Перерыв '+preferences.breakMinutes+' мин';
  if(typeof timerHandle!=='undefined'&&!timerHandle&&typeof updateTimer==='function'){
    timerDurationSeconds=preferences.focusMinutes*60;
    timerSeconds=timerDurationSeconds;
    updateTimer();
    if($('#timerHint'))$('#timerHint').textContent=preferences.focusMinutes+' минут на одну задачу. Затем — короткий перерыв.';
    if($('#timerStart'))$('#timerStart').textContent='Начать фокус';
  }
}

function openCustomizationDB(){
  return new Promise((resolve,reject)=>{
    if(!('indexedDB' in window)){reject(new Error('В этом браузере недоступно локальное хранилище изображений.'));return;}
    const request=indexedDB.open(CUSTOMIZATION_DB_NAME,1);
    request.onupgradeneeded=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains(CUSTOMIZATION_STORE_NAME))db.createObjectStore(CUSTOMIZATION_STORE_NAME);
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error||new Error('Не удалось открыть хранилище фона.'));
  });
}
async function storeCustomizationAsset(key,value,mode='readwrite'){
  const db=await openCustomizationDB();
  return new Promise((resolve,reject)=>{
    const transaction=db.transaction(CUSTOMIZATION_STORE_NAME,mode);
    const store=transaction.objectStore(CUSTOMIZATION_STORE_NAME);
    const request=mode==='readonly'?store.get(key):value===null?store.delete(key):store.put(value,key);
    request.onsuccess=()=>resolve(request.result??true);
    request.onerror=()=>reject(request.error||new Error('Не удалось сохранить изображение.'));
    transaction.oncomplete=()=>db.close();
    transaction.onerror=()=>{db.close();reject(transaction.error||new Error('Ошибка локального хранилища.'));};
    transaction.onabort=()=>{db.close();reject(transaction.error||new Error('Сохранение фонового изображения отменено.'));};
  });
}
function applyCustomBackground(blob){
  if(customBackgroundObjectUrl)URL.revokeObjectURL(customBackgroundObjectUrl);
  customBackgroundObjectUrl=URL.createObjectURL(blob);
  document.body.classList.add('has-custom-background');
  document.documentElement.style.setProperty('--custom-bg-image',`url("${customBackgroundObjectUrl}")`);
  if($('#customBackgroundStatus'))$('#customBackgroundStatus').textContent='Пользовательское изображение активно в этом браузере';
}
async function loadCustomBackground(){
  try{
    const blob=await storeCustomizationAsset('site-background',null,'readonly');
    if(blob instanceof Blob)applyCustomBackground(blob);
  }catch(error){
    console.warn('Custom background could not be loaded:',error);
    if($('#customBackgroundStatus'))$('#customBackgroundStatus').textContent='Локальный фон недоступен в этом браузере';
  }
}
async function optimizeBackgroundImage(file){
  if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Выбери изображение JPG, PNG или WebP.');
  if(file.size>15*1024*1024)throw new Error('Файл больше 15 МБ. Выбери изображение меньшего размера.');
  if(typeof createImageBitmap!=='function')throw new Error('Этот браузер не поддерживает обработку изображения.');
  const bitmap=await createImageBitmap(file);
  try{
    const maxSide=2200;
    const scale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const context=canvas.getContext('2d',{alpha:false});
    if(!context)throw new Error('Не удалось подготовить изображение.');
    context.fillStyle='#f3f4f9';context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',0.84));
    if(!blob)throw new Error('Не удалось сжать изображение.');
    if(blob.size>3*1024*1024)throw new Error('После обработки изображение всё ещё слишком большое. Выбери другую картинку.');
    return blob;
  }finally{bitmap.close?.();}
}
async function bindCustomBackgroundControls(){
  const input=$('#customBackgroundFile');
  const remove=$('#removeCustomBackground');
  if(!input||!remove)return;
  input.addEventListener('change',async event=>{
    const file=event.target.files?.[0];
    if(!file)return;
    const status=$('#customBackgroundStatus');
    status.textContent='Подготавливаю изображение…';
    try{
      const blob=await optimizeBackgroundImage(file);
      await storeCustomizationAsset('site-background',blob);
      applyCustomBackground(blob);
      showToast('Фоновое изображение установлено');
    }catch(error){
      status.textContent=error.message||'Не удалось установить изображение';
      showToast(status.textContent);
    }finally{input.value='';}
  });
  remove.addEventListener('click',async()=>{
    try{
      await storeCustomizationAsset('site-background',null);
      document.body.classList.remove('has-custom-background');
      document.documentElement.style.removeProperty('--custom-bg-image');
      if(customBackgroundObjectUrl){URL.revokeObjectURL(customBackgroundObjectUrl);customBackgroundObjectUrl=null;}
      $('#customBackgroundStatus').textContent='Используется стандартный фон';
      showToast('Пользовательский фон удалён');
    }catch(error){showToast(error.message||'Не удалось убрать фон');}
  });
  await loadCustomBackground();
}

function savePdfSchedule() {
  if (!pdfScheduleData) {
    localStorage.removeItem(SCHEDULE_PDF_STORAGE_KEY);
    queueWorkspaceSync();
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
async function loadPdfJs() {
  if(!pdfjsModulePromise){
    pdfjsModulePromise=(async()=>{
      const cdns=[
        {
          module:'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.mjs',
          worker:'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.mjs'
        },
        {
          module:'https://unpkg.com/pdfjs-dist@6.5.438/build/pdf.mjs',
          worker:'https://unpkg.com/pdfjs-dist@6.5.438/build/pdf.worker.mjs'
        }
      ];
      let lastError=null;
      for(const source of cdns){
        try{
          const pdfjs=await import(source.module);
          pdfjs.GlobalWorkerOptions.workerSrc=source.worker;
          return pdfjs;
        }catch(error){
          lastError=error;
          console.warn('PDF.js CDN failed:',source.module,error);
        }
      }
      throw new Error('Не удалось загрузить PDF.js с двух CDN. Проверь интернет или блокировщик контента. '+(lastError?.message||''));
    })().catch(error=>{
      pdfjsModulePromise=null;
      throw error;
    });
  }
  return pdfjsModulePromise;
}
function pdfPageToLines(items) {
  const rows=[];
  for(const item of items||[]){
    const value=typeof item.str==='string'?item.str.trim():'';
    if(!value)continue;
    const x=Number(item.transform?.[4]||0);
    const y=Number(item.transform?.[5]||0);
    let row=rows.find(candidate=>Math.abs(candidate.y-y)<=3.4);
    if(!row){row={y,items:[]};rows.push(row);}
    row.items.push({x,value});
  }
  return rows.sort((a,b)=>b.y-a.y)
    .map(row=>row.items.sort((a,b)=>a.x-b.x).map(item=>item.value).join(' ').replace(/\s+/g,' ').trim())
    .filter(Boolean);
}
function parsePdfSchedulePage(items,pageWidth,fileName,pageText='') {
  const dayPattern=/(понедельник|вторник|среда|четверг|пятница|суббота|воскресенье)[,\s]+(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/ig;
  const timePattern=/(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/;
  const months={января:1,февраля:2,марта:3,апреля:4,мая:5,июня:6,июля:7,августа:8,сентября:9,октября:10,ноября:11,декабря:12};
  const source=(items||[]).map((item,index)=>({
    index,
    text:String(item.str||'').replace(/\s+/g,' ').trim(),
    x:Number(item.transform?.[4]||0),
    y:Number(item.transform?.[5]||0),
    width:Math.max(0,Number(item.width)||0)
  })).filter(item=>item.text);
  const yearMatch=(String(fileName||'')+' '+String(pageText||'')).match(/(?:19|20)\d{2}/);
  const year=yearMatch?Number(yearMatch[0]):new Date().getFullYear();
  const columnOf=x=>Math.min(2,Math.max(0,Math.floor((x/Math.max(pageWidth,1))*3)));
  const rows=[];
  for(const item of source){
    let row=rows.find(candidate=>Math.abs(candidate.y-item.y)<=3.8);
    if(!row){row={y:item.y,items:[]};rows.push(row);}
    row.items.push(item);
  }

  // Read each day label independently inside its own visual column.
  const headers=[];
  for(const row of rows){
    for(let column=0;column<3;column++){
      const columnItems=row.items.filter(item=>columnOf(item.x+item.width/2)===column).sort((a,b)=>a.x-b.x);
      if(!columnItems.length)continue;
      const combined=columnItems.map(item=>item.text).join(' ');
      dayPattern.lastIndex=0;
      const match=dayPattern.exec(combined);
      if(!match)continue;
      const month=months[match[3].toLocaleLowerCase('ru')];
      const dayNumber=Number(match[2]);
      const date=year+'-'+String(month).padStart(2,'0')+'-'+String(dayNumber).padStart(2,'0');
      const dateObject=dateFromISO(date);
      headers.push({
        date,
        dayName:match[1].charAt(0).toLocaleUpperCase('ru')+match[1].slice(1).toLocaleLowerCase('ru'),
        y:row.y,
        column,
        dateLabel:new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric',month:'short'}).format(dateObject)
      });
    }
  }

  const timeItems=source.map(item=>{
    const match=item.text.match(timePattern);
    if(!match)return null;
    const end=match.index+match[0].length;
    return {
      ...item,
      start:match[1],
      end:match[2],
      column:columnOf(item.x+item.width/2),
      inlineTail:item.text.slice(end).trim()
    };
  }).filter(Boolean).sort((a,b)=>b.y-a.y);

  // The PDF has two timetable rows separated by a large blank gutter.
  // Cluster lesson anchors by their vertical positions, not exact header coordinates.
  const uniqueY=[...new Set(timeItems.map(item=>Math.round(item.y*10)/10))].sort((a,b)=>b-a);
  const timeBands=[];
  for(const y of uniqueY){
    const band=timeBands[timeBands.length-1];
    if(!band||band[band.length-1]-y>75)timeBands.push([y]);
    else band.push(y);
  }
  const headerBands=[];
  for(const header of headers){
    let band=headerBands.find(candidate=>Math.abs(candidate[0].y-header.y)<=10);
    if(!band){band=[];headerBands.push(band);}
    band.push(header);
  }
  const bandCenters=timeBands.map(band=>band.reduce((sum,y)=>sum+y,0)/band.length);
  const headerCenters=headerBands.map(band=>band.reduce((sum,header)=>sum+header.y,0)/band.length);
  const events=[];
  for(const timeItem of timeItems){
    const roundedY=Math.round(timeItem.y*10)/10;
    const timeBandIndex=timeBands.findIndex(band=>band.includes(roundedY));
    if(timeBandIndex<0||!headerBands.length)continue;
    let headerBandIndex=0;
    for(let i=1;i<headerCenters.length;i++){
      if(Math.abs(headerCenters[i]-bandCenters[timeBandIndex])<Math.abs(headerCenters[headerBandIndex]-bandCenters[timeBandIndex]))headerBandIndex=i;
    }
    const header=headerBands[headerBandIndex].find(day=>day.column===timeItem.column);
    if(!header)continue;

    const sameBandTimes=timeItems.filter(other=>{
      const otherY=Math.round(other.y*10)/10;
      return timeBands[timeBandIndex].includes(otherY)&&other.column===timeItem.column;
    });
    const candidateItems=source.filter(item=>{
      if(item.index===timeItem.index||timePattern.test(item.text))return false;
      dayPattern.lastIndex=0;
      if(dayPattern.test(item.text))return false;
      if(columnOf(item.x+item.width/2)!==timeItem.column)return false;
      return Math.abs(item.y-timeItem.y)<=14;
    });
    const assigned=candidateItems.filter(item=>{
      const nearest=sameBandTimes.reduce((best,other)=>{
        const distance=Math.abs(other.y-item.y);
        return distance<best.distance?{item:other,distance}:{...best};
      },{item:null,distance:Infinity});
      return nearest.item?.index===timeItem.index;
    });
    const titleRows=[];
    for(const item of assigned){
      let row=titleRows.find(candidate=>Math.abs(candidate.y-item.y)<=3.8);
      if(!row){row={y:item.y,items:[]};titleRows.push(row);}
      row.items.push(item);
    }
    const note=assigned.some(item=>/^КР\.?$/i.test(item.text))?'КР':'';
    const titleParts=[];
    if(timeItem.inlineTail)titleParts.push(timeItem.inlineTail);
    for(const row of titleRows.sort((a,b)=>b.y-a.y)){
      const text=row.items.sort((a,b)=>a.x-b.x)
        .map(item=>item.text)
        .filter(value=>!/^КР\.?$/i.test(value))
        .join(' ')
        .trim();
      if(text&&!titleParts.includes(text))titleParts.push(text);
    }
    const title=titleParts.join(' ').replace(/\s+/g,' ').trim();
    if(!title)continue;
    events.push({
      id:header.date+'-'+timeItem.start,
      title:title+(note?' · КР':''),
      date:header.date,
      dayName:header.dayName,
      dateLabel:header.dateLabel,
      time:timeItem.start+'–'+timeItem.end,
      startTime:timeItem.start,
      endTime:timeItem.end,
      note,
      stamp:header.date+'T'+timeItem.start
    });
  }
  return {
    events,
    days:headers.map(({date,dayName,dateLabel})=>({date,dayName,dateLabel}))
      .filter((day,index,all)=>all.findIndex(other=>other.date===day.date)===index)
  };
}
async function extractTextFromPdf(file,onProgress=()=>{}) {
  const pdfjs=await loadPdfJs();
  const bytes=new Uint8Array(await file.arrayBuffer());
  const signature=new TextDecoder().decode(bytes.slice(0,5));
  if(signature!=='%PDF-')throw new Error('Файл не распознан как PDF. Проверь, что выбран именно PDF-документ.');
  const loadingTask=pdfjs.getDocument({data:bytes,useSystemFonts:true,isEvalSupported:false});
  loadingTask.onProgress=progress=>{
    if(progress?.total)onProgress(Math.round(progress.loaded/progress.total*100));
  };
  const pdf=await loadingTask.promise;
  if(pdf.numPages>30){throw new Error('В файле больше 30 страниц. Выбери только страницы с расписанием.');}
  const pageLines=[],allEvents=[],allDays=[];
    let totalTextItems=0,totalTimeItems=0,totalHeaders=0;
    for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++){
      const page=await pdf.getPage(pageNumber);
      const content=await page.getTextContent({includeMarkedContent:false});
      const items=content.items||[];
      totalTextItems+=items.filter(item=>String(item.str||'').trim()).length;
      const lines=pdfPageToLines(items);
      if(lines.length)pageLines.push('Страница '+pageNumber+':\n'+lines.join('\n'));
      const width=page.getViewport({scale:1}).width;
      const parsed=parsePdfSchedulePage(items,width,file.name,lines.join('\n'));
      allEvents.push(...parsed.events);
      allDays.push(...parsed.days);
      totalTimeItems+=items.filter(item=>/(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/.test(String(item.str||''))).length;
      totalHeaders+=parsed.days.length;
    }
    const text=pageLines.join('\n\n').trim();
    if(totalTextItems<3||text.replace(/\s/g,'').length<25){
      throw new Error('PDF открыт, но текстового слоя не найден. Похоже, это скан или фотография: для таких файлов нужна отдельная функция распознавания изображения.');
    }
    const uniqueDays=[...new Map(allDays.map(day=>[day.date,day])).values()].sort((a,b)=>a.date.localeCompare(b.date));
    const uniqueEvents=[...new Map(allEvents.map(event=>[event.date+'|'+event.time+'|'+event.title,event])).values()].sort((a,b)=>a.stamp.localeCompare(b.stamp));
    if(!uniqueEvents.length){
      throw new Error('Текст PDF извлечён ('+totalTextItems+' фрагментов, '+totalTimeItems+' интервалов времени, '+totalHeaders+' заголовков дней), но занятия не сопоставлены. Проверь, что в документе дни и время расположены в колонках.');
    }
  return {text:text.slice(0,14000),pages:pdf.numPages,events:uniqueEvents,days:uniqueDays,textItems:totalTextItems};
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
async function createAvatarSignedUrl(path) {
  if(!path||!supabaseClient)return '';
  try{
    const {data,error}=await supabaseClient.storage.from('avatars').createSignedUrl(path,3600);
    if(error)throw error;
    return data?.signedUrl||'';
  }catch(error){console.warn('Avatar URL unavailable:',error.message||error);return '';}
}
function setAvatarImage(imageSelector,initialSelector,url) {
  const img=$(imageSelector),initial=$(initialSelector);
  if(!img||!initial)return;
  if(url){img.src=url;img.classList.remove('hidden');initial.classList.add('hidden');}
  else{img.removeAttribute('src');img.classList.add('hidden');initial.classList.remove('hidden');}
}
async function refreshOwnAvatarPresentation() {
  const url=await createAvatarSignedUrl(currentProfile?.avatar_path);
  const initial=(currentProfile?.display_name||'У').trim().charAt(0).toUpperCase()||'У';
  setAvatarImage('#sidebarAvatarImage','#sidebarAvatar',url);
  setAvatarImage('#topAvatarImage','#topAvatarInitial',url);
  setAvatarImage('#profileAvatarImage','#profileAvatarInitial',url);
  $('#profileAvatarInitial').textContent=initial;
}
function setProfileUI(profile,user) {
  const name=profile?.display_name||'Ученик';
  const email=user?.email||'';
  const initial=name.trim().charAt(0).toUpperCase()||'У';
  $('#sidebarAvatar').textContent=initial;
  $('#topAvatarInitial').textContent=initial;
  $('#profileAvatarInitial').textContent=initial;
  $('#sidebarProfileName').textContent=name;
  $('#sidebarProfileEmail').textContent=email;
  $('#profileDisplayName').value=name;
  $('#profileEmail').value=email;
  $('#profileDataNote').textContent='Твой профиль виден только тебе и принятым друзьям. Email не показывается другим пользователям.';
  $('#myFriendCode').textContent=profile?.friend_code||'Код создаётся…';
  void refreshOwnAvatarPresentation();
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
    loadFlashcards();
    sharedTasks = [];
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
      $('#focusSessions').textContent = `${focusCount} ${focusCount === 1 ? 'сессия' : 'сессии'} сегодня`;
      if(typeof window.renderStudyFlowProgress==='function')window.renderStudyFlowProgress();
      renderTasks();
      renderSchedule(scheduleEvents);
      armScheduleReminders();
      
      selectAgent(selectedAgent);
      void checkAIService();
      void loadAndRenderNotebookForCurrentUser();
      void loadDesktopNotes();
      void refreshSocialData();
      subscribeSocialRealtime();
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
  if(socialRealtimeChannel&&supabaseClient){void supabaseClient.removeChannel(socialRealtimeChannel);socialRealtimeChannel=null;}
  stopTimer();
  timerDurationSeconds = DEFAULT_PREFERENCES.focusMinutes * 60;
  timerSeconds = timerDurationSeconds;
  updateTimer();
  cloudReady = false;
  clearTimeout(workspaceSaveTimer);
  workspaceSaveTimer = null;
  currentUser = null;
  currentProfile = null;
  flashcards=[];flashcardReviewQueue=[];renderFlashcards();renderFlashcardReview();
  focusCount=0;
  socialFriends=[];sharedTasks=[];socialRelationships=[];
  resetFriendMessenger('Войди, чтобы отправлять сообщения друзьям.');
  notebookLoadToken++;notebookImageLoadToken++;notebookPages=[{text:'',drawing:''}];notebookPageIndex=0;renderNotebookPage();
  resetDesktopNotes();
  void renderMessengerContacts();
  $('#myFriendCode').textContent='—';
  $('#friendRequests').innerHTML='<p class="community-empty">Войди, чтобы увидеть запросы.</p>';
  $('#friendsList').innerHTML='<p class="community-empty">Войди, чтобы увидеть друзей.</p>';
  $('#sharedTaskList').innerHTML='<p class="community-empty">Войди, чтобы увидеть общие задачи.</p>';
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
  
  showLoggedOutScreen('Ты вышел из аккаунта.');
}

function setFriendStatus(message){
  const node=$('#friendStatus');
  if(node)node.textContent=message;
}
async function appendPersonRow(container,profile,subtitle,actions=[]){
  const row=document.createElement('div');row.className='person-row';
  const avatar=document.createElement('div');avatar.className='person-avatar';
  avatar.textContent=(profile?.display_name||'У').trim().charAt(0).toUpperCase()||'У';
  if(profile?.avatar_path){
    const url=await createAvatarSignedUrl(profile.avatar_path);
    if(url){const img=document.createElement('img');img.src=url;img.alt='';avatar.textContent='';avatar.appendChild(img);}
  }
  const meta=document.createElement('div');meta.className='person-meta';
  const name=document.createElement('strong');name.textContent=profile?.display_name||'Пользователь';
  const detail=document.createElement('small');detail.textContent=subtitle||'';
  meta.append(name,detail);row.append(avatar,meta);
  if(actions.length){
    const actionWrap=document.createElement('div');actionWrap.className='person-actions';
    actions.forEach(action=>{
      const button=document.createElement('button');button.type='button';button.textContent=action.label;
      button.dataset[action.dataset]=action.id;actionWrap.appendChild(button);
    });
    row.appendChild(actionWrap);
  }
  container.appendChild(row);
}
function renderSharedTasks(rows){
  sharedTasks=Array.isArray(rows)?rows:[];
  const list=$('#sharedTaskList');list.innerHTML='';
  if(!sharedTasks.length){
    list.innerHTML='<p class="community-empty">Пока нет общих задач. Выбери друга и создай первую.</p>';
    renderSchedule(scheduleEvents);
    return;
  }
  sharedTasks.forEach(task=>{
    const row=document.createElement('article');
    row.className='shared-task-item'+(task.is_done?' completed':'');
    const check=document.createElement('input');check.type='checkbox';check.checked=Boolean(task.is_done);
    check.setAttribute('aria-label','Отметить общую задачу выполненной');check.dataset.sharedToggle=task.id;
    const main=document.createElement('div');main.className='shared-task-main';
    const title=document.createElement('div');title.className='shared-task-title';title.textContent=task.title;
    const meta=document.createElement('div');meta.className='shared-task-meta';
    const subject=document.createElement('span');subject.textContent=task.subject||'Без предмета';
    const due=document.createElement('span');due.textContent=task.due_date?'Срок: '+formatDate(task.due_date):'Без срока';
    const partner=document.createElement('span');partner.className='shared-task-owner';
    partner.textContent=task.owner_id===currentUser?.id?'Создана тобой':'Тебя пригласили';
    meta.append(subject,due,partner);main.append(title,meta);row.append(check,main);
    if(task.owner_id===currentUser?.id){
      const remove=document.createElement('button');remove.type='button';remove.className='shared-task-delete';
      remove.textContent='×';remove.title='Удалить общую задачу';remove.dataset.sharedDelete=task.id;row.appendChild(remove);
    }
    list.appendChild(row);
  });
  renderSchedule(scheduleEvents);
}
function renderFriendSelect(){
  const select=$('#sharedTaskPartner'),previous=select.value;
  select.innerHTML='';
  const placeholder=document.createElement('option');placeholder.value='';
  placeholder.textContent=socialFriends.length?'Выбери друга':'Сначала добавь друга';select.appendChild(placeholder);
  socialFriends.forEach(friend=>{
    const option=document.createElement('option');option.value=friend.id;
    option.textContent=friend.display_name||'Друг';select.appendChild(option);
  });
  select.value=socialFriends.some(friend=>friend.id===previous)?previous:'';
  select.disabled=!socialFriends.length;
  $('#sharedTaskForm').querySelector('button[type="submit"]').disabled=!socialFriends.length;
}
function resetFriendMessenger(message='Выбери друга слева, чтобы открыть переписку.') {
  activeMessageFriendId=null;
  friendMessageLoadToken++;
  const name=$('#messengerFriendName');
  const state=$('#messengerFriendState');
  const status=$('#friendMessageStatus');
  const messages=$('#friendMessages');
  const input=$('#friendMessageInput');
  const send=$('#sendFriendMessageButton');
  if(name)name.textContent='Выбери друга';
  if(state)state.textContent='Личные сообщения';
  if(status)status.textContent='';
  if(messages)messages.innerHTML='<div class="messenger-empty">'+message+'</div>';
  if(input){input.value='';input.disabled=true;}
  if(send)send.disabled=true;
}
async function renderMessengerContacts() {
  const list=$('#messengerContacts');
  if(!list)return;
  list.innerHTML='';
  if(activeMessageFriendId&&!socialFriends.some(friend=>friend.id===activeMessageFriendId)){
    resetFriendMessenger('Этот пользователь больше не входит в список друзей.');
  }
  if(!socialFriends.length){
    list.innerHTML='<p class="community-empty">Здесь появятся подтверждённые друзья.</p>';
    return;
  }
  for(const friend of socialFriends){
    await appendPersonRow(list,friend,'Открыть личную переписку',[
      {label:activeMessageFriendId===friend.id?'Открыто':'Открыть',dataset:'messengerOpen',id:friend.id}
    ]);
    const row=list.lastElementChild;
    if(row){
      row.classList.add('messenger-contact-row');
      if(activeMessageFriendId===friend.id)row.classList.add('is-current');
    }
  }
}
function renderFriendMessages(rows) {
  const list=$('#friendMessages');
  if(!list)return;
  list.innerHTML='';
  if(!rows.length){
    list.innerHTML='<div class="messenger-empty">Пока нет сообщений. Напиши первым.</div>';
    return;
  }
  rows.forEach(message=>{
    const own=message.sender_id===currentUser?.id;
    const bubble=document.createElement('article');
    bubble.className='friend-message-bubble '+(own?'is-own':'is-other');
    const body=document.createElement('p');
    body.textContent=message.body||'';
    const time=document.createElement('time');
    const date=new Date(message.created_at);
    time.dateTime=Number.isNaN(date.getTime())?'':date.toISOString();
    time.textContent=Number.isNaN(date.getTime())?'':date.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
    bubble.append(body,time);
    list.appendChild(bubble);
  });
  list.scrollTop=list.scrollHeight;
}
async function refreshActiveFriendMessages() {
  if(!currentUser||!supabaseClient||!cloudReady||!activeMessageFriendId)return;
  const friend=socialFriends.find(item=>item.id===activeMessageFriendId);
  if(!friend)return resetFriendMessenger('Этот пользователь больше не входит в список друзей.');
  const token=++friendMessageLoadToken;
  $('#friendMessageStatus').textContent='Загружаю…';
  try{
    const me=currentUser.id, other=friend.id;
    const filter='and(sender_id.eq.'+me+',recipient_id.eq.'+other+'),and(sender_id.eq.'+other+',recipient_id.eq.'+me+')';
    const {data,error}=await supabaseClient.from('friend_messages')
      .select('id,sender_id,recipient_id,body,created_at')
      .or(filter)
      .order('created_at',{ascending:false})
      .limit(150);
    if(error)throw error;
    if(token!==friendMessageLoadToken||activeMessageFriendId!==other)return;
    renderFriendMessages((data||[]).reverse());
    $('#friendMessageStatus').textContent='';
  }catch(error){
    if(token!==friendMessageLoadToken)return;
    console.error('StudyFlow friend messages failed:',error);
    $('#friendMessageStatus').textContent='Не удалось загрузить сообщения';
  }
}
async function openFriendConversation(friendId) {
  const friend=socialFriends.find(item=>item.id===friendId);
  if(!friend||!currentUser||!cloudReady)return;
  activeMessageFriendId=friend.id;
  $('#messengerFriendName').textContent=friend.display_name||'Друг';
  $('#messengerFriendState').textContent='Личная переписка · только для вас двоих';
  $('#friendMessageInput').disabled=false;
  $('#sendFriendMessageButton').disabled=false;
  await renderMessengerContacts();
  await refreshActiveFriendMessages();
  $('#friendMessageInput').focus();
}
async function sendFriendMessage(event) {
  event.preventDefault();
  if(!currentUser||!cloudReady||!activeMessageFriendId)return;
  const body=$('#friendMessageInput').value.trim().slice(0,1000);
  if(!body)return;
  const recipient=socialFriends.find(friend=>friend.id===activeMessageFriendId);
  if(!recipient)return resetFriendMessenger('Этот пользователь больше не входит в список друзей.');
  const button=$('#sendFriendMessageButton');
  button.disabled=true;
  $('#friendMessageStatus').textContent='Отправляю…';
  try{
    const {error}=await supabaseClient.from('friend_messages').insert({
      sender_id:currentUser.id,
      recipient_id:recipient.id,
      body
    });
    if(error)throw error;
    $('#friendMessageInput').value='';
    $('#friendMessageStatus').textContent='';
    await refreshActiveFriendMessages();
  }catch(error){
    console.error('StudyFlow friend message send failed:',error);
    $('#friendMessageStatus').textContent='Не удалось отправить. Проверь подключение.';
  }finally{
    if(activeMessageFriendId===recipient.id)button.disabled=false;
  }
}
function subscribeSocialRealtime(){
  if(!currentUser||!supabaseClient||!cloudReady)return;
  if(socialRealtimeChannel){
    void supabaseClient.removeChannel(socialRealtimeChannel);
    socialRealtimeChannel=null;
  }
  socialRealtimeChannel=supabaseClient.channel('studyflow-social-'+currentUser.id)
    .on('postgres_changes',{event:'*',schema:'public',table:'friendships'},()=>{void refreshSocialData();})
    .on('postgres_changes',{event:'*',schema:'public',table:'shared_tasks'},()=>{void refreshSocialData();})
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'friend_messages'},payload=>{
      const row=payload.new||{};
      if(activeMessageFriendId&&currentUser&&
        ((row.sender_id===currentUser.id&&row.recipient_id===activeMessageFriendId)||
         (row.sender_id===activeMessageFriendId&&row.recipient_id===currentUser.id))){
        void refreshActiveFriendMessages();
      }
    })
    .subscribe((status,error)=>{
      if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){
        console.warn('StudyFlow social live updates unavailable:',error?.message||status);
      }
    });
}
async function refreshSocialData(){
  if(!currentUser||!supabaseClient||!cloudReady)return;
  if(socialRefreshing){socialRefreshQueued=true;return;}
  socialRefreshing=true;
  try{
    const {data:relationships,error}=await supabaseClient.from('friendships')
      .select('id,requester_id,addressee_id,status,created_at')
      .or('requester_id.eq.'+currentUser.id+',addressee_id.eq.'+currentUser.id)
      .order('created_at',{ascending:false});
    if(error)throw error;
    socialRelationships=relationships||[];
    const otherIds=[...new Set(socialRelationships.map(row=>
      row.requester_id===currentUser.id?row.addressee_id:row.requester_id
    ))];
    let profiles=[];
    if(otherIds.length){
      const profileResult=await supabaseClient.from('profiles')
        .select('id,display_name,avatar_path,friend_code').in('id',otherIds);
      if(profileResult.error)throw profileResult.error;
      profiles=profileResult.data||[];
    }
    const byId=new Map(profiles.map(profile=>[profile.id,profile]));
    socialFriends=socialRelationships
      .filter(row=>row.status==='accepted')
      .map(row=>byId.get(row.requester_id===currentUser.id?row.addressee_id:row.requester_id))
      .filter(Boolean);
    await renderMessengerContacts();
    $('#myFriendCode').textContent=currentProfile?.friend_code||'Код недоступен';

    const requests=$('#friendRequests');requests.innerHTML='';
    const inbound=socialRelationships.filter(row=>row.status==='pending'&&row.addressee_id===currentUser.id);
    const outbound=socialRelationships.filter(row=>row.status==='pending'&&row.requester_id===currentUser.id);
    if(!inbound.length&&!outbound.length)requests.innerHTML='<p class="community-empty">Пока нет новых запросов.</p>';
    else{
      for(const row of inbound)await appendPersonRow(requests,byId.get(row.requester_id),'Хочет добавить тебя в друзья',[
        {label:'Принять',dataset:'friendAccept',id:row.id},
        {label:'Отклонить',dataset:'friendReject',id:row.id}
      ]);
      for(const row of outbound)await appendPersonRow(requests,byId.get(row.addressee_id),'Запрос отправлен · ожидает ответа',[
        {label:'Отменить',dataset:'friendCancel',id:row.id}
      ]);
    }
    const friendList=$('#friendsList');friendList.innerHTML='';
    if(!socialFriends.length)friendList.innerHTML='<p class="community-empty">Список пока пуст. Добавь друга по его коду.</p>';
    else{
      for(const profile of socialFriends){
        const rel=socialRelationships.find(row=>row.status==='accepted'&&
          (row.requester_id===profile.id||row.addressee_id===profile.id));
        await appendPersonRow(friendList,profile,'Общие задачи и переписка',[
          {label:'Написать',dataset:'friendMessageOpen',id:profile.id},
          ...(rel?[{label:'Удалить',dataset:'friendRemove',id:rel.id}]:[])
        ]);
      }
    }
    renderFriendSelect();
    const shared=await supabaseClient.from('shared_tasks').select('*')
      .order('created_at',{ascending:false}).limit(100);
    if(shared.error)throw shared.error;
    renderSharedTasks(shared.data||[]);
  }catch(error){
    console.error('StudyFlow social data failed:',error);
    setFriendStatus(error.message||'Не удалось загрузить друзей. Проверь обновление базы данных.');
  }finally{
    socialRefreshing=false;
    if(socialRefreshQueued){socialRefreshQueued=false;void refreshSocialData();}
  }
}
async function handleFriendAction(id,action){
  if(!currentUser)return;
  try{
    if(action==='friendAccept'||action==='friendReject'){
      const status=action==='friendAccept'?'accepted':'declined';
      const {error}=await supabaseClient.from('friendships').update({status,responded_at:new Date().toISOString()})
        .eq('id',id).eq('addressee_id',currentUser.id).eq('status','pending');
      if(error)throw error;
      showToast(status==='accepted'?'Вы теперь друзья':'Запрос отклонён');
    }else{
      const {error}=await supabaseClient.from('friendships').delete().eq('id',id)
        .or('requester_id.eq.'+currentUser.id+',addressee_id.eq.'+currentUser.id);
      if(error)throw error;
      showToast(action==='friendRemove'?'Друг удалён':'Запрос отменён');
    }
    await refreshSocialData();
  }catch(error){showToast(error.message||'Не удалось изменить список друзей');}
}
function bindSocialControls(){
  $('#refreshCommunity').addEventListener('click',()=>{void refreshSocialData();showToast('Обновляю список друзей и общие задачи');});
  $('#copyFriendCode').addEventListener('click',async()=>{
    const code=currentProfile?.friend_code;
    if(!code)return showToast('Код друга пока недоступен');
    try{await navigator.clipboard.writeText(code);showToast('Код друга скопирован');}
    catch{setFriendStatus('Код для копирования: '+code);}
  });
  $('#addFriendForm').addEventListener('submit',async event=>{
    event.preventDefault();
    if(!currentUser||!cloudReady)return;
    const code=$('#friendCodeInput').value.trim().toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,12);
    if(code.length!==12)return setFriendStatus('Код друга должен состоять из 12 символов. Проверь его и попробуй снова.');
    const button=$('#addFriendForm button[type="submit"]');button.disabled=true;setFriendStatus('Проверяю код…');
    try{
      const lookup=await supabaseClient.rpc('lookup_friend_by_code',{input_code:code});
      if(lookup.error)throw lookup.error;
      const match=Array.isArray(lookup.data)?lookup.data[0]:lookup.data;
      if(!match?.profile_id)throw new Error('Пользователь с таким кодом не найден.');
      const {error}=await supabaseClient.from('friendships').insert({
        requester_id:currentUser.id,addressee_id:match.profile_id,status:'pending'
      });
      if(error){
        if(error.code==='23505')throw new Error('Запрос уже отправлен или вы уже друзья.');
        throw error;
      }
      $('#friendCodeInput').value='';
      setFriendStatus('Запрос отправлен. Друг появится в списке после подтверждения.');
      await refreshSocialData();
    }catch(error){setFriendStatus(error.message||'Не удалось отправить запрос.');}
    finally{button.disabled=false;}
  });
  $('#friendRequests').addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button)return;
    for(const key of ['friendAccept','friendReject','friendCancel']){
      const id=button.dataset[key];if(id){void handleFriendAction(id,key);return;}
    }
  });
  $('#friendsList').addEventListener('click',event=>{
    const writeButton=event.target.closest('button[data-friend-message-open]');
    if(writeButton){void openFriendConversation(writeButton.dataset.friendMessageOpen);return;}
    const removeButton=event.target.closest('button[data-friend-remove]');
    if(removeButton)void handleFriendAction(removeButton.dataset.friendRemove,'friendRemove');
  });
  $('#messengerContacts').addEventListener('click',event=>{
    const button=event.target.closest('button[data-messenger-open]');
    if(button)void openFriendConversation(button.dataset.messengerOpen);
  });
  $('#friendMessageForm').addEventListener('submit',sendFriendMessage);
  $('#sharedTaskForm').addEventListener('submit',async event=>{
    event.preventDefault();if(!currentUser||!socialFriends.length)return;
    const partner=$('#sharedTaskPartner').value,title=$('#sharedTaskTitle').value.trim();
    if(!partner||!title)return;
    const button=$('#sharedTaskForm button[type="submit"]');button.disabled=true;
    try{
      const {error}=await supabaseClient.from('shared_tasks').insert({
        owner_id:currentUser.id,partner_id:partner,title:title.slice(0,120),
        subject:$('#sharedTaskSubject').value.trim().slice(0,60),
        due_date:$('#sharedTaskDue').value||null,priority:'normal',is_done:false
      });
      if(error)throw error;
      $('#sharedTaskForm').reset();renderFriendSelect();
      showToast('Общая задача создана');await refreshSocialData();
    }catch(error){showToast(error.message||'Не удалось создать общую задачу');}
    finally{button.disabled=!socialFriends.length;}
  });
  $('#sharedTaskList').addEventListener('change',async event=>{
    const id=event.target.dataset.sharedToggle;if(!id)return;
    try{
      const {error}=await supabaseClient.from('shared_tasks')
        .update({is_done:event.target.checked,updated_at:new Date().toISOString()}).eq('id',id);
      if(error)throw error;
      await refreshSocialData();
    }catch(error){showToast(error.message||'Не удалось обновить общую задачу');}
  });
  $('#sharedTaskList').addEventListener('click',async event=>{
    const button=event.target.closest('button[data-shared-delete]');if(!button)return;
    try{
      const {error}=await supabaseClient.from('shared_tasks').delete().eq('id',button.dataset.sharedDelete);
      if(error)throw error;
      showToast('Общая задача удалена');await refreshSocialData();
    }catch(error){showToast(error.message||'Не удалось удалить общую задачу');}
  });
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
    await refreshSocialData();
    showToast('Профиль обновлён');
  } catch (error) {
    showToast(error.message || 'Не удалось сохранить профиль');
  } finally { button.disabled = false; }
});
async function uploadProfileAvatar(file){
  if(!currentUser||!currentProfile)return;
  const allowed={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
  if(!allowed[file.type])throw new Error('Поддерживаются только JPG, PNG и WebP.');
  if(file.size>2*1024*1024)throw new Error('Файл должен быть меньше 2 МБ.');
  const path=currentUser.id+'/avatar.'+allowed[file.type];
  $('#avatarStatus').textContent='Загружаю изображение…';
  const {error:uploadError}=await supabaseClient.storage.from('avatars').upload(path,file,{
    upsert:true,contentType:file.type,cacheControl:'3600'
  });
  if(uploadError)throw uploadError;
  const oldPath=currentProfile.avatar_path;
  const {data,error}=await supabaseClient.from('profiles')
    .update({avatar_path:path,updated_at:new Date().toISOString()})
    .eq('id',currentUser.id).select('*').single();
  if(error){
    if(oldPath!==path)await supabaseClient.storage.from('avatars').remove([path]);
    throw error;
  }
  currentProfile=data;
  if(oldPath&&oldPath!==path)await supabaseClient.storage.from('avatars').remove([oldPath]);
  await refreshOwnAvatarPresentation();
  $('#avatarStatus').textContent='Аватарка сохранена';
  showToast('Аватарка обновлена');
}
$('#avatarFile').addEventListener('change',async event=>{
  const file=event.target.files?.[0];if(!file)return;
  try{await uploadProfileAvatar(file);}
  catch(error){$('#avatarStatus').textContent=error.message||'Не удалось загрузить аватарку';showToast(error.message||'Не удалось загрузить аватарку');}
  finally{event.target.value='';}
});
$('#removeAvatar').addEventListener('click',async()=>{
  if(!currentUser||!currentProfile?.avatar_path)return;
  const oldPath=currentProfile.avatar_path;
  try{
    const {data,error}=await supabaseClient.from('profiles')
      .update({avatar_path:null,updated_at:new Date().toISOString()})
      .eq('id',currentUser.id).select('*').single();
    if(error)throw error;
    currentProfile=data;
    await supabaseClient.storage.from('avatars').remove([oldPath]);
    await refreshOwnAvatarPresentation();
    $('#avatarStatus').textContent='Фото удалено';showToast('Аватарка удалена');
  }catch(error){showToast(error.message||'Не удалось удалить фото');}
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
  if(typeof renderDesktopDeadlines==='function')renderDesktopDeadlines();
  if(typeof renderSchedule==='function')renderSchedule(scheduleEvents);
  if(typeof window.renderStudyFlowProgress==='function')window.renderStudyFlowProgress();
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
  tasks = tasks.map(task => task.id === id ? {...task, done:event.target.checked, completedAt:event.target.checked?new Date().toISOString():null} : task);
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
  const backup = { app: 'StudyFlow', exportedAt: new Date().toISOString(), tasks, scheduleEvents, pdfScheduleData, preferences };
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
    if (parsed.preferences && typeof parsed.preferences === 'object') { preferences = normalizePreferences(parsed.preferences); savePreferences(); }
    if (Array.isArray(parsed.scheduleEvents)) {
      scheduleEvents = parsed.scheduleEvents.filter(item => item && typeof item.title === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date || '')).slice(0,500);
      saveSchedule();
      $('#scheduleStatus').textContent = `Восстановлено событий: ${scheduleEvents.length}`;
    }
    if (parsed.pdfScheduleData && typeof parsed.pdfScheduleData.text === 'string') {
      pdfScheduleData = { name: String(parsed.pdfScheduleData.name || 'Расписание.pdf'), pages: Number(parsed.pdfScheduleData.pages || 0), eventsCount: Number(parsed.pdfScheduleData.eventsCount || 0), days: Array.isArray(parsed.pdfScheduleData.days) ? parsed.pdfScheduleData.days.slice(0,60) : [], uploadedAt: parsed.pdfScheduleData.uploadedAt || new Date().toISOString(), text: parsed.pdfScheduleData.text.slice(0,14000) };
      savePdfSchedule(); 
      $('#scheduleStatus').textContent = 'Восстановлено PDF-расписание';
    } else if (Array.isArray(parsed.scheduleEvents)) {
      pdfScheduleData = null; savePdfSchedule(); 
    }
    if (Array.isArray(parsed.scheduleEvents)) renderSchedule(scheduleEvents, pdfScheduleData?.days || []);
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
  $('#resetSettings').addEventListener('click',()=>{preferences={...DEFAULT_PREFERENCES};savePreferences();showToast('Настройки сброшены');});
}


function renderSchedule(events,dayHeaders=null) {
  const list=$('#scheduleList');list.innerHTML='';
  const headers=Array.isArray(dayHeaders)?dayHeaders:(pdfScheduleData?.days||[]);
  const personalTaskEvents=tasks.filter(task=>/^\d{4}-\d{2}-\d{2}$/.test(task.due||'')).map(task=>({
    title:task.title||'Личная задача',date:task.due,time:'Дедлайн',
    note:(task.subject?task.subject+' · ':'')+(task.done?'Выполнено · личная':'Личная задача'),
    kind:'personal-task',isDone:Boolean(task.done),stamp:task.due+'T23:59'
  }));
  const sharedTaskEvents=sharedTasks.filter(task=>/^\d{4}-\d{2}-\d{2}$/.test(task.due_date||'')).map(task=>({
    title:task.title||'Общая задача',date:task.due_date,time:'Дедлайн',
    note:(task.subject?task.subject+' · ':'')+(task.is_done?'Выполнено · общая':'Общая задача'),
    kind:'shared-task',isDone:Boolean(task.is_done),stamp:task.due_date+'T23:59'
  }));
  const expandedEvents=[];
  (Array.isArray(events)?events:[]).forEach(event=>{expandedEvents.push(event);if(event.repeat==='weekly'&&/^\\d{4}-\\d{2}-\\d{2}$/.test(event.date||'')){const start=dateFromISO(event.date);for(let offset=7;offset<=28;offset+=7){const next=new Date(start);next.setDate(next.getDate()+offset);const date=localDate(next);expandedEvents.push({...event,date,stamp:date+'T'+String(event.time||'00:00')});}}});
  const combinedEvents=[...expandedEvents,...personalTaskEvents,...sharedTaskEvents];
  const groups=new Map();
  headers.forEach(day=>{
    if(!day?.date)return;
    groups.set(day.date,{date:day.date,dayName:day.dayName||'',dateLabel:formatDate(day.date),events:[]});
  });
  combinedEvents.forEach(event=>{
    const key=event.date||'undated';
    if(!groups.has(key)){
      const dateObject=event.date?dateFromISO(event.date):null;
      groups.set(key,{
        date:key,
        dayName:event.dayName||(dateObject?new Intl.DateTimeFormat('ru-RU',{weekday:'long'}).format(dateObject):'Без даты'),
        dateLabel:event.date?formatDate(event.date):'Без даты',
        events:[]
      });
    }
    groups.get(key).events.push(event);
  });
  const ordered=[...groups.values()].sort((a,b)=>a.date.localeCompare(b.date));
  if(!ordered.length){
    list.innerHTML='<div class="schedule-empty"><span>▦</span><div><strong>Расписание пока пустое</strong><small>Добавь задачу со сроком или загрузи PDF либо календарь .ics.</small></div></div>';
    return;
  }
  ordered.forEach(day=>{
    const card=document.createElement('article');card.className='schedule-day';
    const heading=document.createElement('h3');heading.className='schedule-day-heading';
    heading.textContent=day.dayName?(day.dayName+(day.dateLabel?', '+day.dateLabel:'')):day.dateLabel;
    card.appendChild(heading);
    const rows=document.createElement('div');rows.className='schedule-day-events';
    if(!day.events.length){
      const empty=document.createElement('div');empty.className='schedule-day-empty';empty.textContent='Занятий и задач нет';rows.appendChild(empty);
    }
    day.events.sort((a,b)=>String(a.stamp||'').localeCompare(String(b.stamp||'')));
    day.events.forEach(event=>{
      const row=document.createElement('div');row.className='schedule-event';if(/^#[0-9a-f]{6}$/i.test(event.color||'')){row.classList.add('has-subject-color');row.style.setProperty('--event-color',event.color);}
      if(event.kind){
        row.classList.add('schedule-task-event',event.kind);
        if(event.isDone)row.classList.add('is-complete');
      }
      const time=document.createElement('div');time.className='event-time';time.textContent=event.time||'Весь день';
      const divider=document.createElement('div');divider.className='event-divider';
      const details=document.createElement('div');details.className='event-details';
      const name=document.createElement('div');name.className='event-name';name.textContent=event.title||'Занятие';
      details.appendChild(name);
      if(event.note){
        const note=document.createElement('span');note.className='event-note';
        if(event.kind==='personal-task')note.classList.add('is-personal-task');
        if(event.kind==='shared-task')note.classList.add('is-shared-task');
        if(event.isDone)note.classList.add('is-complete');
        note.textContent=event.note;details.appendChild(note);
      }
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
  $('#scheduleStatus').textContent = 'PDF-импорт '+PDF_IMPORT_BUILD+': открываю файл…';
  try {
    const result=await extractTextFromPdf(file,percent=>{
      $('#scheduleStatus').textContent='PDF-импорт '+PDF_IMPORT_BUILD+': читаю '+percent+'%';
    });
    scheduleEvents=result.events;saveSchedule();
    pdfScheduleData={name:file.name,pages:result.pages,eventsCount:result.events.length,days:result.days,uploadedAt:new Date().toISOString(),text:result.text};
    savePdfSchedule();renderSchedule(scheduleEvents,result.days);
    $('#scheduleStatus').textContent='PDF-импорт '+PDF_IMPORT_BUILD+': загружено занятий: '+result.events.length+' · '+result.pages+' стр.';
    showToast('Распознано занятий: '+result.events.length);
  } catch (error) {
    console.error('PDF schedule import failed:', error);
    $('#scheduleStatus').textContent='Ошибка PDF ['+PDF_IMPORT_BUILD+']: '+String(error.message||'неизвестная ошибка').slice(0,140);
    showToast(error.message || 'Не удалось прочитать PDF');
  } finally {
    if (label) { label.textContent = previousLabel; label.classList.remove('is-loading'); }
    event.target.value = '';
  }
});
$('#scheduleFile').addEventListener('change', async event => {
  const file = event.target.files?.[0]; if (!file) return;
  if (!file.name.toLowerCase().endsWith('.ics')) { showToast('Нужен файл календаря .ics'); return; }
  try {
    const text = await file.text(); const events = parseICS(text).filter(item => item.date >= localDate());
    scheduleEvents=events;saveSchedule();
    if(pdfScheduleData){pdfScheduleData.days=[];pdfScheduleData.eventsCount=0;savePdfSchedule();}
    renderSchedule(scheduleEvents,[]);$('#scheduleStatus').textContent=`Загружено событий: ${events.length}`;
    showToast(`Импортировано событий: ${events.length}`);
  } catch { showToast('Не удалось прочитать файл календаря'); }
  event.target.value = '';
});
$('#clearSchedule').addEventListener('click', () => {
  scheduleEvents=[];saveSchedule();renderSchedule(scheduleEvents,[]);
  pdfScheduleData=null;savePdfSchedule();
  $('#scheduleStatus').textContent='Расписание очищено'; showToast('Расписание очищено');
});
$('#demoSchedule').addEventListener('click', () => {
  const today = new Date();
  const make = (offset, hour, minute, title) => { const date = new Date(today); date.setDate(today.getDate()+offset); const dateKey = localDate(date); return { title, date:dateKey, time:`${hour}:${minute}`, dateLabel:new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric',month:'short'}).format(date), stamp:`${dateKey}T${hour}:${minute}` }; };
  const events = [make(0,'09','00','Математика'),make(0,'11','30','Английский язык'),make(1,'10','00','История'),make(2,'12','15','Информатика')];
  scheduleEvents = events; saveSchedule(); renderSchedule(scheduleEvents, []); $('#scheduleStatus').textContent = 'Пример расписания сохранён в аккаунте';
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
    if (timerSeconds <= 0) { stopTimer(); if (timerDurationSeconds===preferences.focusMinutes*60) { focusCount++; localStorage.setItem(`studyflow.focus.${currentUser?.id || 'guest'}.${localDate()}`, String(focusCount)); const totalFocusKey='studyflow.focus.total.'+String(currentUser?.id||'guest');localStorage.setItem(totalFocusKey,String(Number(localStorage.getItem(totalFocusKey)||0)+1)); $('#focusSessions').textContent = `${focusCount} ${focusCount === 1 ? 'сессия' : 'сессии'} сегодня`; $('#timerHint').textContent = 'Фокус-сессия завершена. Сделай небольшой перерыв.'; showToast('Фокус-сессия завершена — время для перерыва'); } else { $('#timerHint').textContent = 'Перерыв завершён. Можно вернуться к задаче или отдохнуть дольше.'; showToast('Перерыв завершён'); } $('#timerStart').textContent = 'Начать заново'; }
  }, 1000);
});
$('#timerBreak').addEventListener('click', () => {
  stopTimer();timerSeconds=preferences.breakMinutes*60;timerDurationSeconds=preferences.breakMinutes*60;updateTimer();
  $('#timerStart').textContent='Начать перерыв';
  $('#timerHint').textContent = 'Перерыв ' + preferences.breakMinutes + ' минут. Отдохни и вернись к задаче, когда будешь готов.';
  showToast('Таймер перерыва установлен на ' + preferences.breakMinutes + ' минут');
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
  const source=element?.textContent||'';
  if(!element||!(source.includes('\\(')||source.includes('\\[')||source.includes('$')))return;
  try{
    if(!window.MathJax?.typesetPromise){
      if(!mathJaxPromise){
        window.MathJax={
          tex:{
            inlineMath:[['\\(','\\)'],['$','$']],
            displayMath:[['\\[','\\]'],['$$','$$']],
            processEscapes:true
          },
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
  const scheduleContext=scheduleEvents.slice(0,60).map(({title,date,time,note})=>({title,date,time,note}));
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
const NOTEBOOK_MAX_PAGES=40;
let notebookBooks=[{id:'main',name:'Общие заметки'}];
let activeNotebookBook='main';
function notebookBooksKey(){return 'studyflow-notebook-books:'+String(currentUser?.id||'guest');}
function notebookStorageKey(){return 'studyflow-notebook:'+String(currentUser?.id||'guest')+(activeNotebookBook==='main'?'':':'+activeNotebookBook);}
function loadNotebookBookList(){
  try{const saved=JSON.parse(localStorage.getItem(notebookBooksKey())||'null');if(Array.isArray(saved)&&saved.length)notebookBooks=saved.filter(book=>book&&/^[a-z0-9-]{1,48}$/i.test(book.id)&&typeof book.name==='string').slice(0,20);}catch{notebookBooks=[{id:'main',name:'Общие заметки'}];}
  if(!notebookBooks.some(book=>book.id==='main'))notebookBooks.unshift({id:'main',name:'Общие заметки'});
  renderNotebookBookSelect();
}
function renderNotebookBookSelect(){
  const select=$('#notebookBookSelect');if(!select)return;select.innerHTML='';
  notebookBooks.forEach(book=>{const option=document.createElement('option');option.value=book.id;option.textContent=book.name;select.appendChild(option);});
  select.value=activeNotebookBook;
}
function normalizeNotebookPages(value){
  const pages=Array.isArray(value)?value:[];
  const clean=pages.slice(0,NOTEBOOK_MAX_PAGES).map(page=>({
    text:typeof page?.text==='string'?page.text.slice(0,20000):'',
    drawing:typeof page?.drawing==='string'&&page.drawing.startsWith('data:image/')?page.drawing:''
  }));
  return clean.length?clean:[{text:'',drawing:''}];
}
async function loadNotebookPages(){
  const loadToken=++notebookLoadToken;
  const loadKey=notebookStorageKey();
  try{
    const saved=await storeCustomizationAsset(loadKey,null,'readonly');
    if(loadToken!==notebookLoadToken)return;
    notebookPages=normalizeNotebookPages(saved);
  }catch(error){
    console.warn('StudyFlow notebook could not load:',error);
    notebookPages=[{text:'',drawing:''}];
    $('#notebookSaveState').textContent='Локальное хранилище недоступно';
  }
  notebookPageIndex=Math.min(notebookPageIndex,notebookPages.length-1);
  renderNotebookPage();
}
function saveNotebookSoon(){
  clearTimeout(notebookSaveTimer);
  $('#notebookSaveState').textContent='Сохранение…';
  const saveKey=notebookStorageKey();
  const snapshot=notebookPages.map(page=>({text:page.text,drawing:page.drawing}));
  notebookSaveTimer=setTimeout(async()=>{
    try{
      await storeCustomizationAsset(saveKey,snapshot);
      $('#notebookSaveState').textContent='Сохранено в этом браузере';
    }catch(error){
      console.error('StudyFlow notebook save failed:',error);
      $('#notebookSaveState').textContent='Не удалось сохранить';
      showToast('Не удалось сохранить страницу тетради');
    }
  },320);
}
function captureNotebookDrawing(){
  const canvas=$('#notebookCanvas');
  if(!canvas||!notebookPages[notebookPageIndex])return;
  try{
    notebookPages[notebookPageIndex].drawing=canvas.toDataURL('image/png');
    saveNotebookSoon();
  }catch(error){console.warn('Notebook drawing capture failed:',error);}
}
function saveNotebookCurrent(){
  if(!notebookPages[notebookPageIndex])return;
  if(notebookMode==='draw')captureNotebookDrawing();
  else notebookPages[notebookPageIndex].text=$('#notebookText').value;
  saveNotebookSoon();
}
function resizeNotebookCanvas(){
  const canvas=$('#notebookCanvas');
  if(!canvas||$('#notebook').classList.contains('hidden'))return;
  const drawing=notebookPages[notebookPageIndex]?.drawing||'';
  const width=Math.max(320,Math.round(canvas.clientWidth||880));
  const height=Math.max(360,Math.round(canvas.clientHeight||560));
  const ratio=Math.min(window.devicePixelRatio||1,2);
  canvas.width=Math.round(width*ratio);
  canvas.height=Math.round(height*ratio);
  const ctx=canvas.getContext('2d');
  ctx.setTransform(ratio,0,0,ratio,0,0);
  ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
  if(drawing){
    const token=++notebookImageLoadToken;
    const image=new Image();
    image.onload=()=>{
      if(token!==notebookImageLoadToken||$('#notebook').classList.contains('hidden'))return;
      ctx.drawImage(image,0,0,width,height);
    };
    image.src=drawing;
  }
}
function setNotebookMode(mode){
  notebookMode=mode==='text'?'text':'draw';
  $('#notebookCanvas').classList.toggle('hidden',notebookMode!=='draw');
  $('#notebookText').classList.toggle('hidden',notebookMode!=='text');
  $('#notebookDrawTools').classList.toggle('hidden',notebookMode!=='draw');
  $('#notebookTextTools').classList.toggle('hidden',notebookMode!=='text');
  document.querySelectorAll('[data-notebook-mode]').forEach(button=>button.classList.toggle('active',button.dataset.notebookMode===notebookMode));
  if(notebookMode==='draw')resizeNotebookCanvas();
  else $('#notebookText').focus();
}
function setNotebookTool(tool){
  notebookTool=['eraser','highlighter'].includes(tool)?tool:'pen';
  document.querySelectorAll('[data-notebook-tool]').forEach(button=>button.classList.toggle('active',button.dataset.notebookTool===notebookTool));
  $('#notebookCanvas').style.cursor=notebookTool==='eraser'?'cell':'crosshair';
}
function desktopNotesStorageKey(){
  return 'studyflow-desktop-notes:'+String(currentUser?.id||'guest');
}
function normalizeDesktopNotes(value){
  if(!Array.isArray(value))return [];
  return value.slice(0,80).filter(note=>note&&typeof note==='object').map(note=>({
    id:String(note.id||crypto.randomUUID?.()||Date.now()),
    title:String(note.title||'').trim().slice(0,64)||'Без названия',
    body:String(note.body||'').slice(0,2400),
    updatedAt:typeof note.updatedAt==='string'?note.updatedAt:new Date().toISOString()
  }));
}
function renderDesktopNotes(){
  const list=$('#desktopNoteList');if(!list)return;
  list.innerHTML='';
  $('#desktopNoteCount').textContent=String(desktopNotes.length);
  if(!desktopNotes.length){
    list.innerHTML='<p class="rail-empty">Пока заметок нет. Добавь первую ниже.</p>';
  }else{
    desktopNotes.slice().sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).forEach(note=>{
      const row=document.createElement('div');row.className='desktop-note-row'+(note.id===desktopNoteActiveId?' is-active':'');
      const select=document.createElement('button');select.type='button';select.className='desktop-note-select';select.dataset.noteSelect=note.id;
      const title=document.createElement('strong');title.textContent=note.title;
      const preview=document.createElement('span');preview.textContent=note.body||'Пустая заметка';
      select.append(title,preview);
      row.appendChild(select);list.appendChild(row);
    });
  }
  $('#desktopNoteDelete').disabled=!desktopNoteActiveId;
}
function setDesktopNoteEditor(note=null){
  desktopNoteActiveId=note?.id||null;
  $('#desktopNoteTitle').value=note?.title||'';
  $('#desktopNoteBody').value=note?.body||'';
  $('#desktopNoteDelete').disabled=!desktopNoteActiveId;
  $('#desktopNoteSave').textContent=desktopNoteActiveId?'Обновить':'Сохранить';
  renderDesktopNotes();
}
function saveDesktopNotesSoon(){
  clearTimeout(desktopNotesSaveTimer);
  const storageKey=desktopNotesStorageKey();
  const snapshot=desktopNotes.map(note=>({...note}));
  $('#desktopNoteStatus').textContent='Сохранение…';
  desktopNotesSaveTimer=setTimeout(async()=>{
    try{
      await storeCustomizationAsset(storageKey,snapshot);
      $('#desktopNoteStatus').textContent='Сохранено в этом браузере';
    }catch(error){
      console.error('StudyFlow quick notes save failed:',error);
      $('#desktopNoteStatus').textContent='Не удалось сохранить';
      showToast('Не удалось сохранить заметку');
    }
  },260);
}
async function loadDesktopNotes(){
  const token=++desktopNotesLoadToken;
  const storageKey=desktopNotesStorageKey();
  try{
    const value=await storeCustomizationAsset(storageKey,null,'readonly');
    if(token!==desktopNotesLoadToken)return;
    desktopNotes=normalizeDesktopNotes(value);
    setDesktopNoteEditor(null);
    $('#desktopNoteStatus').textContent='Сохранено в этом браузере';
  }catch(error){
    if(token!==desktopNotesLoadToken)return;
    desktopNotes=[];
    setDesktopNoteEditor(null);
    $('#desktopNoteStatus').textContent='Локальное хранилище недоступно';
    console.warn('StudyFlow quick notes load failed:',error);
  }
  renderDesktopNotes();
}
function resetDesktopNotes(){
  clearTimeout(desktopNotesSaveTimer);
  desktopNotesLoadToken++;
  desktopNotes=[];
  desktopNoteActiveId=null;
  setDesktopNoteEditor(null);
  $('#desktopNoteStatus').textContent='Войди, чтобы открыть личные заметки';
}
const RAIL_COLLAPSE_STORAGE_KEY='studyflow.desktopRail.collapsed.v1';
function bindDesktopRailCollapse(){
  let saved={};
  try{saved=JSON.parse(localStorage.getItem(RAIL_COLLAPSE_STORAGE_KEY)||'{}')||{};}catch{saved={};}
  const persist=()=>{
    try{localStorage.setItem(RAIL_COLLAPSE_STORAGE_KEY,JSON.stringify(saved));}catch{}
  };
  document.querySelectorAll('[data-rail-card-toggle]').forEach(button=>{
    const card=button.closest('[data-rail-card]');
    const body=document.getElementById(button.getAttribute('aria-controls'));
    if(!card||!body)return;
    const key=button.dataset.railCardToggle;
    const apply=collapsed=>{
      card.classList.toggle('is-collapsed',collapsed);
      body.hidden=collapsed;
      button.setAttribute('aria-expanded',String(!collapsed));
      button.setAttribute('aria-label',(collapsed?'Развернуть ':'Свернуть ')+(key==='notes'?'быстрые заметки':'ближайшие сроки'));
      button.title=collapsed?'Развернуть':'Свернуть';
    };
    apply(Boolean(saved[key]));
    button.addEventListener('click',()=>{
      saved[key]=!card.classList.contains('is-collapsed');
      apply(saved[key]);persist();
    });
  });
}
function renderDesktopDeadlines(){
  const list=$('#desktopDeadlineList');if(!list)return;
  list.innerHTML='';
  const pending=tasks.filter(task=>!task.done&&task.due)
    .sort((a,b)=>String(a.due).localeCompare(String(b.due)))
    .slice(0,5);
  if(!pending.length){
    list.innerHTML='<p class="rail-empty">Нет задач с указанным сроком.</p>';return;
  }
  pending.forEach(task=>{
    const row=document.createElement('button');row.type='button';row.className='rail-deadline-item';row.dataset.openTab='tasks';
    const dot=document.createElement('span');dot.className='rail-deadline-dot'+(daysUntil(task.due)<0?' is-overdue':daysUntil(task.due)<=2?' is-soon':'');
    const text=document.createElement('span');text.className='rail-deadline-text';
    const title=document.createElement('strong');title.textContent=task.title;
    const date=document.createElement('small');date.textContent=daysUntil(task.due)<0?'Просрочено · '+formatDate(task.due):daysUntil(task.due)===0?'Сегодня':daysUntil(task.due)===1?'Завтра':formatDate(task.due);
    text.append(title,date);row.append(dot,text);list.appendChild(row);
  });
}
function bindDesktopNotes(){
  $('#desktopNoteForm').addEventListener('submit',event=>{
    event.preventDefault();
    const title=$('#desktopNoteTitle').value.trim().slice(0,64)||'Без названия';
    const body=$('#desktopNoteBody').value.trim().slice(0,2400);
    if(!title&&!body)return;
    if(!currentUser)return showToast('Войди, чтобы сохранять личные заметки');
    if(desktopNoteActiveId){
      desktopNotes=desktopNotes.map(note=>note.id===desktopNoteActiveId?{...note,title,body,updatedAt:new Date().toISOString()}:note);
    }else{
      if(desktopNotes.length>=80)return showToast('Достигнут лимит в 80 заметок');
      const id=crypto.randomUUID?crypto.randomUUID():String(Date.now());
      desktopNotes.push({id,title,body,updatedAt:new Date().toISOString()});
      desktopNoteActiveId=id;
    }
    const saved=desktopNotes.find(note=>note.id===desktopNoteActiveId)||null;
    setDesktopNoteEditor(saved);saveDesktopNotesSoon();showToast('Заметка сохранена');
  });
  $('#desktopNoteNew').addEventListener('click',()=>setDesktopNoteEditor(null));
  $('#desktopNoteDelete').addEventListener('click',()=>{
    if(!desktopNoteActiveId)return;
    if(!window.confirm('Удалить эту заметку?'))return;
    desktopNotes=desktopNotes.filter(note=>note.id!==desktopNoteActiveId);
    setDesktopNoteEditor(null);saveDesktopNotesSoon();showToast('Заметка удалена');
  });
  $('#desktopNoteList').addEventListener('click',event=>{
    const button=event.target.closest('button[data-note-select]');if(!button)return;
    const note=desktopNotes.find(item=>item.id===button.dataset.noteSelect);
    if(note)setDesktopNoteEditor(note);
  });
}
function renderNotebookPage(){
  const page=notebookPages[notebookPageIndex]||{text:'',drawing:''};
  $('#notebookText').value=page.text;
  $('#notebookUndo').disabled=notebookUndoStack.length===0;
  $('#notebookPageLabel').textContent='Страница '+(notebookPageIndex+1)+' из '+notebookPages.length;
  $('#notebookPrev').disabled=notebookPageIndex<=0;
  $('#notebookNext').disabled=notebookPageIndex>=notebookPages.length-1;
  $('#notebookDeletePage').disabled=notebookPages.length<=1;
  $('#notebookSaveState').textContent='Локальное сохранение';
  setNotebookMode(notebookMode);
}
function changeNotebookPage(delta){
  if(notebookMode==='text')saveNotebookCurrent();else captureNotebookDrawing();
  const next=notebookPageIndex+delta;
  if(next<0||next>=notebookPages.length)return;
  notebookPageIndex=next;renderNotebookPage();
}
function notebookPoint(event){
  const rect=$('#notebookCanvas').getBoundingClientRect();
  return {x:event.clientX-rect.left,y:event.clientY-rect.top};
}
function startNotebookDrawing(event){
  if(notebookMode!=='draw'||event.button!==0)return;
  const canvas=$('#notebookCanvas'),ctx=canvas.getContext('2d'),point=notebookPoint(event);
  notebookUndoStack.push(canvas.toDataURL('image/png'));if(notebookUndoStack.length>20)notebookUndoStack.shift();$('#notebookUndo').disabled=false;
  notebookDrawing=true;canvas.setPointerCapture(event.pointerId);
  ctx.beginPath();ctx.moveTo(point.x,point.y);
  ctx.lineCap='round';ctx.lineJoin='round';
  ctx.lineWidth=notebookTool==='eraser'?Math.max(14,Number($('#notebookPenSize').value)*4):notebookTool==='highlighter'?Math.max(10,Number($('#notebookPenSize').value)*3):Number($('#notebookPenSize').value);
  ctx.strokeStyle=notebookTool==='eraser'?'#ffffff':$('#notebookPenColor').value;
  ctx.globalAlpha=notebookTool==='highlighter'?.28:1;
  ctx.globalCompositeOperation=notebookTool==='eraser'?'destination-out':'source-over';
  ctx.lineTo(point.x+.1,point.y+.1);ctx.stroke();
}
function continueNotebookDrawing(event){
  if(!notebookDrawing)return;
  const ctx=$('#notebookCanvas').getContext('2d'),point=notebookPoint(event);
  ctx.lineTo(point.x,point.y);ctx.stroke();
}
function stopNotebookDrawing(){
  if(!notebookDrawing)return;
  notebookDrawing=false;
  const ctx=$('#notebookCanvas').getContext('2d');
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
  saveNotebookCurrent();
}
function bindNotebook(){
  const canvas=$('#notebookCanvas');
  canvas.addEventListener('pointerdown',startNotebookDrawing);
  canvas.addEventListener('pointermove',continueNotebookDrawing);
  canvas.addEventListener('pointerup',stopNotebookDrawing);
  canvas.addEventListener('pointercancel',stopNotebookDrawing);
  $('#notebookText').addEventListener('input',()=>{
    if(!notebookPages[notebookPageIndex])return;
    notebookPages[notebookPageIndex].text=$('#notebookText').value;
    saveNotebookSoon();
  });
  document.querySelectorAll('[data-notebook-mode]').forEach(button=>button.addEventListener('click',()=>{
    if(notebookMode==='text')saveNotebookCurrent();else captureNotebookDrawing();
    setNotebookMode(button.dataset.notebookMode);
  }));
  document.querySelectorAll('[data-notebook-tool]').forEach(button=>button.addEventListener('click',()=>setNotebookTool(button.dataset.notebookTool)));
  $('#notebookPenColor').addEventListener('change',saveNotebookCurrent);
  $('#notebookGrid').addEventListener('change',()=>$('#notebookCanvas').classList.toggle('notebook-grid-on',$('#notebookGrid').checked));
  $('#notebookGrid').dispatchEvent(new Event('change'));
  $('#notebookUndo').addEventListener('click',()=>{const canvas=$('#notebookCanvas'),snapshot=notebookUndoStack.pop();if(!snapshot)return;const image=new Image();image.onload=()=>{const ctx=canvas.getContext('2d'),ratio=Math.min(window.devicePixelRatio||1,2);ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,canvas.clientWidth,canvas.clientHeight);ctx.drawImage(image,0,0,canvas.clientWidth,canvas.clientHeight);saveNotebookCurrent();$('#notebookUndo').disabled=!notebookUndoStack.length;};image.src=snapshot;});
  $('#notebookTextSize').addEventListener('input',event=>{$('#notebookText').style.fontSize=event.target.value+'px';});
  document.querySelectorAll('[data-text-insert]').forEach(button=>button.addEventListener('click',()=>{const area=$('#notebookText'),a=area.selectionStart,b=area.selectionEnd;area.setRangeText(button.dataset.textInsert,a,b,'end');area.dispatchEvent(new Event('input',{bubbles:true}));area.focus();}));
  document.querySelectorAll('[data-text-wrap]').forEach(button=>button.addEventListener('click',()=>{const area=$('#notebookText'),a=area.selectionStart,b=area.selectionEnd,mark=button.dataset.textWrap,selected=area.value.slice(a,b);area.setRangeText(mark+selected+mark,a,b,'select');area.dispatchEvent(new Event('input',{bubbles:true}));area.focus();}));
  $('#notebookPrev').addEventListener('click',()=>changeNotebookPage(-1));
  $('#notebookNext').addEventListener('click',()=>changeNotebookPage(1));
  $('#notebookAddPage').addEventListener('click',()=>{
    if(notebookMode==='text')saveNotebookCurrent();else captureNotebookDrawing();
    if(notebookPages.length>=NOTEBOOK_MAX_PAGES)return showToast('Достигнут лимит в '+NOTEBOOK_MAX_PAGES+' страниц');
    notebookPages.push({text:'',drawing:''});notebookPageIndex=notebookPages.length-1;renderNotebookPage();saveNotebookSoon();
  });
  $('#notebookDeletePage').addEventListener('click',()=>{
    if(notebookPages.length<=1)return;
    if(!window.confirm('Удалить эту страницу тетради?'))return;
    notebookPages.splice(notebookPageIndex,1);notebookPageIndex=Math.min(notebookPageIndex,notebookPages.length-1);renderNotebookPage();saveNotebookSoon();
  });
  $('#notebookClearDrawing').addEventListener('click',()=>{
    if(!window.confirm('Очистить рисунок на этой странице?'))return;
    const canvas=$('#notebookCanvas'),ctx=canvas.getContext('2d'),ratio=Math.min(window.devicePixelRatio||1,2);
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.restore();ctx.setTransform(ratio,0,0,ratio,0,0);
    saveNotebookCurrent();
  });
  $('#notebookCalculatorToggle').addEventListener('click',()=>{
    const panel=$('#notebookCalculator');panel.classList.toggle('hidden');
    if(!panel.classList.contains('hidden'))$('#notebookCalculatorDisplay').focus();
  });
  $('#notebookCalculatorClose').addEventListener('click',()=>$('#notebookCalculator').classList.add('hidden'));
  $('#notebookCalculator').addEventListener('click',event=>{
    const button=event.target.closest('[data-calc-key]');if(!button)return;
    const display=$('#notebookCalculatorDisplay'),key=button.dataset.calcKey;
    if(key==='clear'){display.value='';$('#notebookCalculatorStatus').textContent='';return;}
    if(key==='back'){display.value=display.value.slice(0,-1);return;}
    if(key==='='){
      try{display.value=String(evaluateNotebookExpression(display.value));$('#notebookCalculatorStatus').textContent='Готово';}
      catch(error){$('#notebookCalculatorStatus').textContent=error.message||'Проверь выражение';}
      return;
    }
    display.value+=key;$('#notebookCalculatorStatus').textContent='';
  });
  $('#notebookCalculatorDisplay').addEventListener('keydown',event=>{
    if(event.key==='Enter'){event.preventDefault();try{event.target.value=String(evaluateNotebookExpression(event.target.value));$('#notebookCalculatorStatus').textContent='Готово';}catch(error){$('#notebookCalculatorStatus').textContent=error.message;}}
    if(event.key==='Escape')$('#notebookCalculator').classList.add('hidden');
  });
  window.addEventListener('resize',()=>{
    if($('#notebook')&&!$('#notebook').classList.contains('hidden')){captureNotebookDrawing();resizeNotebookCanvas();}
  });
  setNotebookTool('pen');
  renderNotebookPage();
}
function evaluateNotebookExpression(source){
  const input=String(source||'').replace(/,/g,'.').replace(/\s+/g,'').toLowerCase();
  if(!input||input.length>160)throw new Error('Введи выражение');
  const tokens=input.match(/(?:\d+(?:\.\d*)?|\.\d+)|[a-z]+|[()+\-*/^%!]/g)||[];
  if(tokens.join('')!==input)throw new Error('Проверь выражение');
  let index=0;const constants={pi:Math.PI,e:Math.E};
  const funcs={sin:Math.sin,cos:Math.cos,tan:Math.tan,sqrt:Math.sqrt,abs:Math.abs,log:Math.log10,ln:Math.log,round:Math.round,floor:Math.floor,ceil:Math.ceil};
  function primary(){const t=tokens[index++];if(t==='('){const v=expression();if(tokens[index++]!==')')throw new Error('Не хватает закрывающей скобки');return v;}if(t in constants)return constants[t];if(t in funcs){if(tokens[index++]!=='(')throw new Error('После функции нужна скобка');const a=expression();if(tokens[index++]!==')')throw new Error('Не хватает закрывающей скобки');if((t==='sqrt'&&a<0)||((t==='log'||t==='ln')&&a<=0))throw new Error('Аргумент функции вне допустимого диапазона');return funcs[t](a);}const n=Number(t);if(t===undefined||!Number.isFinite(n))throw new Error('Проверь число');return n;}
  function unary(){if(tokens[index]==='+'){index++;return unary();}if(tokens[index]==='-'){index++;return -unary();}return primary();}
  function postfix(){let v=unary();while(tokens[index]==='%'||tokens[index]==='!'){const op=tokens[index++];if(op==='%')v/=100;else{if(v<0||v>170||!Number.isInteger(v))throw new Error('Факториал доступен для целых чисел от 0 до 170');let f=1;for(let n=2;n<=v;n++)f*=n;v=f;}}return v;}
  function power(){let v=postfix();if(tokens[index]==='^'){index++;v=Math.pow(v,power());}return v;}
  function term(){let v=power();while(tokens[index]==='*'||tokens[index]==='/'){const op=tokens[index++],r=power();if(op==='/'&&r===0)throw new Error('Делить на ноль нельзя');v=op==='*'?v*r:v/r;}return v;}
  function expression(){let v=term();while(tokens[index]==='+'||tokens[index]==='-'){const op=tokens[index++],r=term();v=op==='+'?v+r:v-r;}return v;}
  const result=expression();if(index!==tokens.length||!Number.isFinite(result))throw new Error('Проверь выражение');return Number(result.toPrecision(10));
}
async function loadAndRenderNotebookForCurrentUser(){
  loadNotebookBookList();
  if(!notebookBooks.some(book=>book.id===activeNotebookBook))activeNotebookBook='main';
  renderNotebookBookSelect();
  await loadNotebookPages();
}
function speakTutorReply(text){
  if(!('speechSynthesis' in window)||!tutorVoiceEnabled)return;
  window.speechSynthesis.cancel();
  const clean=String(text||'').replace(/\$\$?[\s\S]*?\$\$?/g,' математическая формула ').slice(0,5000);
  const u=new SpeechSynthesisUtterance(clean),voices=window.speechSynthesis.getVoices();
  u.voice=voices.find(v=>v.lang.toLowerCase().startsWith('ru'))||null;u.lang=u.voice?.lang||'ru-RU';u.rate=1.03;u.pitch=1.12;u.volume=1;window.speechSynthesis.speak(u);
}
function bindTutorExperience(){
  const toggle=$('#tutorVoiceEnabled');toggle.checked=tutorVoiceEnabled;
  toggle.addEventListener('change',()=>{tutorVoiceEnabled=toggle.checked;localStorage.setItem('studyflow-tutor-voice',String(tutorVoiceEnabled));if(!tutorVoiceEnabled&&'speechSynthesis'in window)window.speechSynthesis.cancel();if(tutorVoiceEnabled&& !('speechSynthesis'in window))showToast('Озвучка не поддерживается этим браузером');});
  $('#tutorVoiceStop').addEventListener('click',()=>{if('speechSynthesis'in window)window.speechSynthesis.cancel();});
  const button=$('#tutorFullscreen'),chat=$('.agent-chat');
  const setExpanded=expanded=>{
    chat.classList.toggle('tutor-expanded',expanded);
    button.textContent=expanded?'⤢ Свернуть чат':'⛶ Увеличить чат';
    button.setAttribute('aria-expanded',String(expanded));
    if(expanded)$('#agentMessage').focus();
  };
  button.addEventListener('click',()=>setExpanded(!chat.classList.contains('tutor-expanded')));
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&chat.classList.contains('tutor-expanded'))setExpanded(false);});
}
$('#chatForm').addEventListener('submit', async event => {
  event.preventDefault();
  const input = $('#agentMessage');
  const message = input.value.trim();
  if (!message) return;

  const level=$('#tutorExplainLevel')?.value||'standard';
  const levelInstruction={simple:'Объясняй простыми словами и короткими шагами.',standard:'Объясняй подробно и последовательно.',advanced:'Дай углублённое объяснение с дополнительными нюансами.'}[level];
  const contextualMessage=levelInstruction+'\n\n'+message;
  const agentKey = selectedAgent;
  appendBubble(message, 'user');
  input.value = '';
  const pending = document.createElement('div');
  pending.className = 'assistant-bubble';
  pending.textContent = 'Думаю...';
  $('#chatMessages').appendChild(pending);
  $('#chatMessages').scrollTop = $('#chatMessages').scrollHeight;

  const sendButton = $('#chatForm').querySelector('button[type="submit"]');
  sendButton.disabled = true;
  input.disabled = true;
  try {
    const answer = await askAgent(contextualMessage, agentKey);
    pending.textContent = answer;
    await renderMathInBubble(pending);
    speakTutorReply(answer);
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
function renderEmbeddedAgentHistory(agentKey,threadId){
  const thread=$('#'+threadId);if(!thread)return;
  thread.innerHTML='';
  const history=chatHistory[agentKey]||[];
  if(!history.length){const empty=document.createElement('p');empty.className='agent-helper-empty';empty.textContent='Напиши вопрос, и помощник ответит с учётом твоих данных.';thread.appendChild(empty);return;}
  history.slice(-8).forEach(message=>{
    const bubble=document.createElement('div');
    bubble.className='agent-helper-bubble '+(message.role==='user'?'is-user':'is-assistant');
    bubble.textContent=message.content;
    thread.appendChild(bubble);
    if(message.role!=='user')void renderMathInBubble(bubble);
  });
  thread.scrollTop=thread.scrollHeight;
}
document.querySelectorAll('[data-embedded-agent-form]').forEach(form=>{
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const agentKey=form.dataset.embeddedAgentForm;
    const input=form.querySelector('input');
    const button=form.querySelector('button[type="submit"]');
    const threadId=agentKey+'HelperThread';
    const message=input.value.trim();
    if(!message)return;
    input.disabled=true;button.disabled=true;
    const thread=$('#'+threadId);
    const pending=document.createElement('div');
    pending.className='agent-helper-bubble is-assistant';
    pending.textContent='Думаю...';
    thread.appendChild(pending);thread.scrollTop=thread.scrollHeight;
    try{
      await askAgent(message,agentKey);
      renderEmbeddedAgentHistory(agentKey,threadId);
    }catch(error){
      pending.textContent=error.message||'Не удалось получить ответ от помощника.';
    }finally{
      input.disabled=false;button.disabled=false;input.value='';input.focus();
      thread.scrollTop=thread.scrollHeight;
    }
  });
});



function renderStudyAnalytics(){
  const total=tasks.length,done=tasks.filter(t=>t.done).length,overdue=tasks.filter(t=>!t.done&&t.due&&daysUntil(t.due)<0).length;
  $('#analyticsCompletion').textContent=(total?Math.round(done/total*100):0)+'%';
  $('#analyticsWeekDone').textContent=tasks.filter(t=>t.done&&t.completedAt&&Date.now()-new Date(t.completedAt).getTime()<=604800000).length;
  $('#analyticsOverdue').textContent=overdue;
  const chart=$('#analyticsChart');chart.innerHTML='';
  for(let offset=6;offset>=0;offset--){
    const date=new Date();date.setHours(0,0,0,0);date.setDate(date.getDate()-offset);
    const key=localDate(date),count=tasks.filter(t=>t.done&&t.completedAt&&localDate(new Date(t.completedAt))===key).length;
    const col=document.createElement('div');col.className='analytics-day';
    const bar=document.createElement('span');bar.className='analytics-bar';bar.style.height=Math.max(3,Math.min(100,count*24))+'%';bar.title=count+' задач';
    const label=document.createElement('small');label.textContent=new Intl.DateTimeFormat('ru-RU',{weekday:'short'}).format(date).replace('.','');
    col.append(bar,label);chart.appendChild(col);
  }
  const subjects=new Map();tasks.forEach(t=>{const key=(t.subject||'Без предмета').trim();const value=subjects.get(key)||{done:0,total:0};value.total++;if(t.done)value.done++;subjects.set(key,value);});
  const subjectNode=$('#analyticsSubjects');subjectNode.innerHTML='';
  [...subjects.entries()].sort((x,y)=>y[1].total-x[1].total).slice(0,8).forEach(([name,v])=>{const chip=document.createElement('span');chip.className='subject-stat';chip.textContent=name+' · '+v.done+'/'+v.total;subjectNode.appendChild(chip);});
  if(!subjects.size)subjectNode.textContent='Статистика по предметам появится после добавления задач.';
}
function renderStudyRewards(){
  const completed=tasks.filter(t=>t.done).length,focus=Number(localStorage.getItem('studyflow.focus.total.'+String(currentUser?.id||'guest'))||0),xp=completed*20+focus*10,level=Math.floor(xp/100)+1,progress=xp%100;
  $('#rewardLevel').textContent='Уровень '+level;$('#rewardXP').textContent=xp+' XP';$('#rewardNext').textContent='До следующего уровня: '+(100-progress)+' XP';
  $('#rewardProgress').style.width=progress+'%';$('#rewardFocus').textContent=focus+' фокус-сессий';
  const key='studyflow-streak:'+String(currentUser?.id||'guest'),today=localDate();let log={};
  try{log=JSON.parse(localStorage.getItem(key)||'{}')||{};}catch{}
  const activeToday=tasks.some(t=>t.done&&t.completedAt&&localDate(new Date(t.completedAt))===today)||Number(focusCount)>0;
  if(activeToday&&!log.lastDate)log={lastDate:today,streak:1};
  else if(activeToday&&log.lastDate!==today){const yesterday=new Date();yesterday.setDate(yesterday.getDate()-1);log.streak=log.lastDate===localDate(yesterday)?(Number(log.streak)||0)+1:1;log.lastDate=today;}
  localStorage.setItem(key,JSON.stringify(log));$('#rewardStreak').textContent=(log.streak||1)+' дней подряд';
  const count=tasks.filter(t=>t.done&&t.completedAt&&localDate(new Date(t.completedAt))===today).length;
  $('#dailyGoalCount').textContent=Math.min(count,3)+'/3';
  const enabled=localStorage.getItem('studyflow-daily-goal-enabled:'+String(currentUser?.id||'guest'));
  $('#dailyGoalEnabled').checked=enabled!=='false';
  const achievements=[['Первый шаг',completed>=1],['Пять побед',completed>=5],['Десять задач',completed>=10],['Фокус-мастер',focus>=5],['Постоянство',Number(log.streak)>=3]];
  const list=$('#achievementList');list.innerHTML='';
  achievements.forEach(([label,ok])=>{const badge=document.createElement('span');badge.className='achievement'+(ok?' unlocked':'');badge.textContent=(ok?'✓ ':'○ ')+label;list.appendChild(badge);});
}
function armScheduleReminders(){
  if(!('Notification'in window)||Notification.permission!=='granted')return;
  scheduleEvents.filter(item=>item.reminder&&!item.reminderArmed).forEach(item=>{
    const stamp=String(item.date||'')+'T'+(item.time&&item.time!=='Весь день'?item.time:'09:00')+':00';
    const delay=new Date(stamp).getTime()-Date.now();
    if(delay>0&&delay<604800000){item.reminderArmed=true;window.setTimeout(()=>new Notification('StudyFlow · '+(item.title||'Занятие'),{body:'Скоро начинается занятие по расписанию.'}),delay);}
  });
}

const FLASHCARD_STORAGE_PREFIX='studyflow.flashcards.v1:';
function flashcardStorageKey(){return FLASHCARD_STORAGE_PREFIX+String(currentUser?.id||'guest');}
function loadFlashcards(){try{const saved=JSON.parse(localStorage.getItem(flashcardStorageKey())||'[]');flashcards=Array.isArray(saved)?saved.filter(c=>c&&typeof c.front==='string'&&typeof c.back==='string').slice(0,2000):[];}catch{flashcards=[];}renderFlashcards();}
function saveFlashcards(){try{localStorage.setItem(flashcardStorageKey(),JSON.stringify(flashcards));renderFlashcards();}catch{showToast('Не удалось сохранить карточки. Освободи место в браузере.');}}
function flashcardDue(card){const time=Date.parse(card.dueAt||'');return !Number.isFinite(time)||time<=Date.now();}
function renderFlashcards(){
 const due=flashcards.filter(flashcardDue).length,decks=new Set(flashcards.map(c=>c.deck||'Без предмета'));
 $('#flashcardTotal').textContent=flashcards.length;$('#flashcardDue').textContent=due;$('#flashcardDecks').textContent=decks.size;$('#flashcardDueBadge').textContent=due+' К ПОВТОРЕНИЮ';
 const filters=$('#flashcardDeckFilters');filters.innerHTML='';
 const all=document.createElement('button');all.type='button';all.className='task-filter'+(activeFlashcardDeck==='all'?' active':'');all.dataset.flashcardDeck='all';all.textContent='Все наборы';filters.appendChild(all);
 [...decks].sort((a,b)=>a.localeCompare(b,'ru')).forEach(name=>{const b=document.createElement('button');b.type='button';b.className='task-filter'+(activeFlashcardDeck===name?' active':'');b.dataset.flashcardDeck=name;b.textContent=name;filters.appendChild(b);});
 const query=$('#flashcardSearch').value.trim().toLocaleLowerCase('ru'),list=$('#flashcardList');list.innerHTML='';
 const visible=flashcards.filter(c=>(activeFlashcardDeck==='all'||(c.deck||'Без предмета')===activeFlashcardDeck)&&(!query||(c.front+' '+c.back+' '+c.deck).toLocaleLowerCase('ru').includes(query)));
 if(!visible.length){list.innerHTML='<div class="empty-state"><div class="empty-icon">▧</div><strong>'+(flashcards.length?'Ничего не найдено':'Пока нет карточек')+'</strong><span>'+(flashcards.length?'Измени поиск или выбери другой набор.':'Добавь первую карточку выше.')+'</span></div>';return;}
 visible.slice(0,100).forEach(card=>{const item=document.createElement('article');item.className='flashcard-item';const head=document.createElement('div');head.className='flashcard-item-head';const deck=document.createElement('span');deck.textContent=card.deck||'Без предмета';const status=document.createElement('span');status.textContent=flashcardDue(card)?'К повторению':'Позже';head.append(deck,status);const front=document.createElement('p');front.textContent=card.front;const back=document.createElement('p');back.className='flashcard-answer-preview';back.textContent='Ответ: '+card.back;const actions=document.createElement('div');actions.className='flashcard-item-actions';const remove=document.createElement('button');remove.type='button';remove.textContent='Удалить';remove.addEventListener('click',()=>{if(confirm('Удалить эту карточку?')){flashcards=flashcards.filter(x=>x.id!==card.id);saveFlashcards();}});actions.append(remove);item.append(head,front,back,actions);list.appendChild(item);});
}
function startFlashcardReview(){flashcardReviewQueue=flashcards.filter(flashcardDue).sort((a,b)=>Date.parse(a.dueAt||0)-Date.parse(b.dueAt||0)).map(c=>c.id);flashcardReviewPosition=0;flashcardAnswerVisible=false;renderFlashcardReview();}
function renderFlashcardReview(){
 const face=$('#flashcardFace'),actions=$('#flashcardReviewActions'),title=$('#flashcardReviewTitle'),count=$('#flashcardReviewCount'),hint=$('#flashcardReviewHint'),card=flashcards.find(c=>c.id===flashcardReviewQueue[flashcardReviewPosition]);
 count.textContent=Math.max(0,flashcardReviewQueue.length-flashcardReviewPosition)+' карточек';
 if(!card){$('#flashcardFaceText').textContent=flashcardReviewQueue.length?'Сеанс завершён. Хорошая работа!':'Нет карточек, которые пора повторить.';face.querySelector('.flashcard-face-label').textContent='ГОТОВО';title.textContent='Повторение завершено';actions.innerHTML='<button class="button button-primary" id="flashcardStart" type="button">Повторить ещё раз</button>';$('#flashcardStart').addEventListener('click',startFlashcardReview);hint.textContent='Новые интервалы уже сохранены.';return;}
 title.textContent=card.deck||'Учебная карточка';face.querySelector('.flashcard-face-label').textContent=flashcardAnswerVisible?'ОТВЕТ':'ВОПРОС';$('#flashcardFaceText').textContent=flashcardAnswerVisible?card.back:card.front;actions.innerHTML='';
 if(!flashcardAnswerVisible){const reveal=document.createElement('button');reveal.className='button button-primary';reveal.type='button';reveal.textContent='Показать ответ';reveal.addEventListener('click',()=>{flashcardAnswerVisible=true;renderFlashcardReview();});actions.appendChild(reveal);hint.textContent='Попробуй вспомнить ответ до нажатия кнопки.';}
 else{[['again','Снова'],['hard','Трудно'],['good','Хорошо'],['easy','Легко']].forEach(pair=>{const b=document.createElement('button');b.type='button';b.className='flashcard-rating';b.textContent=pair[1];b.addEventListener('click',()=>rateFlashcard(card.id,pair[0]));actions.appendChild(b);});hint.textContent='Оцени, насколько легко удалось вспомнить ответ.';}
}
function rateFlashcard(id,rating){
 const card=flashcards.find(c=>c.id===id);if(!card)return;const reps=Number(card.repetitions)||0,interval=Number(card.intervalDays)||0,ease=Number(card.ease)||2.5;let next=1,newEase=ease;
 if(rating==='again'){next=.01;newEase=Math.max(1.3,ease-.2);card.repetitions=0;}
 else if(rating==='hard'){next=Math.max(1,interval?interval*1.2:1);newEase=Math.max(1.3,ease-.15);card.repetitions=reps+1;}
 else if(rating==='good'){next=reps===0?1:reps===1?3:Math.max(1,interval*ease);card.repetitions=reps+1;}
 else{next=reps===0?4:Math.max(4,interval*ease*1.3);newEase=Math.min(3.2,ease+.15);card.repetitions=reps+1;}
 card.intervalDays=Number(next.toFixed(2));card.ease=Number(newEase.toFixed(2));card.dueAt=new Date(Date.now()+next*86400000).toISOString();card.lastReviewedAt=new Date().toISOString();saveFlashcards();flashcardReviewPosition++;flashcardAnswerVisible=false;renderFlashcardReview();
}
function bindFlashcards(){
 $('#flashcardForm').addEventListener('submit',e=>{e.preventDefault();if(flashcards.length>=2000)return showToast('Достигнут лимит в 2000 карточек');const deck=$('#flashcardDeck').value.trim(),front=$('#flashcardFront').value.trim(),back=$('#flashcardBack').value.trim();if(!deck||!front||!back)return;flashcards.unshift({id:crypto.randomUUID?crypto.randomUUID():String(Date.now()),deck:deck.slice(0,48),front:front.slice(0,700),back:back.slice(0,1200),createdAt:new Date().toISOString(),dueAt:new Date().toISOString(),intervalDays:0,repetitions:0,ease:2.5});e.target.reset();activeFlashcardDeck='all';saveFlashcards();renderFlashcardReview();showToast('Карточка добавлена');});
 $('#flashcardSearch').addEventListener('input',renderFlashcards);
 $('#flashcardDeckFilters').addEventListener('click',e=>{const b=e.target.closest('[data-flashcard-deck]');if(!b)return;activeFlashcardDeck=b.dataset.flashcardDeck;renderFlashcards();});
 $('#flashcardStart').addEventListener('click',startFlashcardReview);
 $('#flashcardExport').addEventListener('click',()=>{const blob=new Blob([JSON.stringify({format:'studyflow-flashcards-v1',cards:flashcards},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='studyflow-flashcards.json';link.click();URL.revokeObjectURL(url);});
 $('#flashcardImport').addEventListener('change',async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;if(file.size>2*1024*1024)return showToast('Файл импорта должен быть меньше 2 МБ');try{const data=JSON.parse(await file.text()),incoming=Array.isArray(data)?data:data.cards;if(!Array.isArray(incoming))throw new Error('Формат файла не распознан');const clean=incoming.slice(0,2000).filter(c=>c&&typeof c.front==='string'&&typeof c.back==='string').map(c=>({id:crypto.randomUUID?crypto.randomUUID():String(Date.now()+Math.random()),deck:String(c.deck||'Импорт').slice(0,48),front:c.front.slice(0,700),back:c.back.slice(0,1200),createdAt:c.createdAt||new Date().toISOString(),dueAt:c.dueAt||new Date().toISOString(),intervalDays:Number(c.intervalDays)||0,repetitions:Number(c.repetitions)||0,ease:Number(c.ease)||2.5}));flashcards=[...clean,...flashcards].slice(0,2000);saveFlashcards();showToast('Импортировано карточек: '+clean.length);}catch(err){showToast(err.message||'Не удалось прочитать файл');}});
 loadFlashcards();renderFlashcardReview();
}

function bindStudyFlowAdditions(){
  window.renderStudyFlowProgress=()=>{renderStudyAnalytics();renderStudyRewards();};
  document.querySelectorAll('[data-tutor-prompt]').forEach(button=>button.addEventListener('click',()=>{
    const topic=prompt('По какой теме подготовиться?');if(!topic||!topic.trim())return;
    const templates={
      exam:'Включи режим подготовки к экзамену по теме «'+topic.trim()+'». Составь план повторения, объясни ключевые понятия, затем задавай вопросы по одному и проверяй мои ответы.',
      flashcards:'Создай 10 учебных карточек по теме «'+topic.trim()+'»: вопрос или термин и краткий точный ответ.',
      quiz:'Составь тренировочный тест из 10 вопросов по теме «'+topic.trim()+'». Задавай вопросы по одному, не показывай ответы заранее и проверяй мои ответы.'
    };
    $('#agentMessage').value=templates[button.dataset.tutorPrompt];activateStudyFlowTab('assistants');$('#chatForm').requestSubmit();
  }));
  $('#dailyGoalEnabled').addEventListener('change',event=>localStorage.setItem('studyflow-daily-goal-enabled:'+String(currentUser?.id||'guest'),String(event.target.checked)));
  loadNotebookBookList();
  $('#notebookBookSelect').addEventListener('change',async event=>{
    if(notebookMode==='text')saveNotebookCurrent();else captureNotebookDrawing();
    activeNotebookBook=event.target.value;notebookPageIndex=0;notebookUndoStack=[];await loadNotebookPages();
  });
  $('#notebookAddBook').addEventListener('click',async()=>{
    if(notebookBooks.length>=20)return showToast('Достигнут лимит в 20 тетрадей');
    const name=prompt('Название предмета или тетради:');if(!name||!name.trim())return;
    const raw=crypto.randomUUID?crypto.randomUUID():String(Date.now()),id='book-'+raw.replace(/[^a-z0-9-]/gi,'').slice(0,40);
    notebookBooks.push({id,name:name.trim().slice(0,48)});localStorage.setItem(notebookBooksKey(),JSON.stringify(notebookBooks));
    activeNotebookBook=id;renderNotebookBookSelect();notebookPageIndex=0;notebookPages=[{text:'',drawing:''}];saveNotebookSoon();await loadNotebookPages();
  });
  $('#notebookSearch').addEventListener('keydown',event=>{
    if(event.key!=='Enter')return;const query=event.target.value.trim().toLocaleLowerCase('ru');if(!query)return;
    const found=notebookPages.findIndex(page=>page.text.toLocaleLowerCase('ru').includes(query));
    if(found<0)return showToast('Совпадений в этой тетради не найдено');
    if(notebookMode!=='text')setNotebookMode('text');notebookPageIndex=found;renderNotebookPage();
    const area=$('#notebookText'),at=area.value.toLocaleLowerCase('ru').indexOf(query);area.focus();area.setSelectionRange(at,at+query.length);
  });
  $('#notebookExportPDF').addEventListener('click',()=>{
    if(notebookMode==='text')saveNotebookCurrent();else captureNotebookDrawing();
    const title=notebookBooks.find(book=>book.id===activeNotebookBook)?.name||'Тетрадь';
    const pages=notebookPages.map((page,index)=>'<article><h2>Страница '+(index+1)+'</h2><pre>'+escapeHTML(page.text||'')+'</pre>'+(page.drawing?'<img src="'+page.drawing+'" alt="Рисунок страницы">':'')+'</article>').join('');
    const win=window.open('','_blank');if(!win)return showToast('Разреши всплывающие окна для экспорта PDF');
    win.document.write('<!doctype html><html lang="ru"><meta charset="utf-8"><title>'+escapeHTML(title)+'</title><style>body{font:15px Arial;color:#17233a;margin:24px}article{min-height:90vh;page-break-after:always}pre{white-space:pre-wrap;font:inherit;line-height:1.6}img{max-width:100%;max-height:65vh;object-fit:contain}@media print{article{break-after:page}}</style><h1>'+escapeHTML(title)+'</h1>'+pages+'</html>');
    win.document.close();window.setTimeout(()=>win.print(),350);
  });
  $('#notebookImageFile').addEventListener('change',event=>{
    const file=event.target.files?.[0];if(!file)return;
    if(file.size>5*1024*1024||!/^image\/(png|jpeg|webp)$/.test(file.type)){showToast('Выбери PNG, JPG или WebP до 5 МБ');event.target.value='';return;}
    const reader=new FileReader();reader.onload=()=>{
      if(notebookMode!=='draw')setNotebookMode('draw');
      const image=new Image();image.onload=()=>{const canvas=$('#notebookCanvas'),ctx=canvas.getContext('2d'),scale=Math.min(1,canvas.clientWidth/image.width,canvas.clientHeight/image.height);ctx.drawImage(image,8,8,image.width*scale,image.height*scale);saveNotebookCurrent();};image.src=reader.result;
    };reader.readAsDataURL(file);event.target.value='';
  });
  $('#scheduleEventDate').min=localDate();
  $('#scheduleEventForm').addEventListener('submit',event=>{
    event.preventDefault();const title=$('#scheduleEventTitle').value.trim(),date=$('#scheduleEventDate').value,time=$('#scheduleEventTime').value||'Весь день';
    if(!title||!date)return;
    const item={id:crypto.randomUUID?crypto.randomUUID():String(Date.now()),title,date,time,note:'Занятие',color:$('#scheduleEventColor').value,repeat:$('#scheduleEventRepeat').value,reminder:$('#scheduleEventReminder').checked,stamp:date+'T'+(time==='Весь день'?'00:00':time)};
    scheduleEvents.push(item);saveSchedule();renderSchedule(scheduleEvents);event.target.reset();$('#scheduleEventDate').value=localDate();$('#scheduleEventEditor').open=false;
    if(item.reminder&&'Notification'in window&&Notification.permission==='default')Notification.requestPermission().then(()=>armScheduleReminders());else armScheduleReminders();
    showToast('Занятие добавлено в расписание');
  });
  armScheduleReminders();window.renderStudyFlowProgress();
}

const STUDYFLOW_TABS=new Set(['overview','tasks','schedule','focus','assistants','notebook','flashcards','community','settings','rules']);
function activateStudyFlowTab(tab,{updateHistory=true}={}){
  if(!STUDYFLOW_TABS.has(tab))tab='overview';
  document.querySelectorAll('[data-tab-view]').forEach(view=>{
    const active=view.dataset.tabView===tab;
    view.classList.toggle('hidden',!active);
    view.setAttribute('aria-hidden',String(!active));
  });
  document.querySelectorAll('.content-grid,.lower-grid').forEach(grid=>{
    const panels=[...grid.children].filter(child=>child.hasAttribute('data-tab-view'));
    grid.classList.toggle('tab-single',panels.filter(panel=>!panel.classList.contains('hidden')).length<=1);
  });
  document.querySelectorAll('[data-tab]').forEach(link=>{
    const active=link.dataset.tab===tab;
    link.classList.toggle('active',active);
    if(active)link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  $('#sidebar')?.classList.remove('open');
  if(tab==='notebook'&&typeof resizeNotebookCanvas==='function')requestAnimationFrame(()=>resizeNotebookCanvas());
  if(tab==='notebook'&&typeof resizeNotebookCanvas==='function')requestAnimationFrame(()=>resizeNotebookCanvas());
  if(updateHistory&&window.location.hash!=='#'+tab)history.pushState({studyFlowTab:tab},'','#'+tab);
  window.scrollTo({top:0,behavior:preferences.reduceMotion?'auto':'smooth'});
}
document.querySelectorAll('[data-tab]').forEach(link=>link.addEventListener('click',event=>{
  event.preventDefault();activateStudyFlowTab(link.dataset.tab);
}));
document.querySelectorAll('[data-open-tab]').forEach(button=>button.addEventListener('click',()=>{
  activateStudyFlowTab(button.dataset.openTab);
  const formId=button.dataset.openForm;
  if(formId==='taskForm'){openTaskForm();return;}
  if(formId){
    requestAnimationFrame(()=>{
      const form=document.getElementById(formId);
      form?.scrollIntoView({behavior:preferences.reduceMotion?'auto':'smooth',block:'center'});
      form?.querySelector('input,select')?.focus({preventScroll:true});
    });
  }
}));
window.addEventListener('popstate',()=>{
  const requested=window.location.hash.slice(1);
  activateStudyFlowTab(STUDYFLOW_TABS.has(requested)?requested:'overview',{updateHistory:false});
});
$('#mobileMenu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
$('#taskDate').min=localDate();
bindPreferenceControls();bindSocialControls();bindCustomBackgroundControls();bindNotebook();bindDesktopNotes();bindDesktopRailCollapse();bindTutorExperience();bindStudyFlowAdditions();bindFlashcards();
renderEmbeddedAgentHistory('deadline','deadlineHelperThread');
renderEmbeddedAgentHistory('planner','plannerHelperThread');
renderEmbeddedAgentHistory('focus','focusHelperThread');
renderDesktopDeadlines();
applyPreferencesUI();
updateDate();renderTasks();renderSchedule(scheduleEvents);updateTimer();
$('#focusSessions').textContent = `${focusCount} ${focusCount === 1 ? 'сессия' : 'сессии'} сегодня`;
const initialRequestedTab=window.location.hash.slice(1);
activateStudyFlowTab(STUDYFLOW_TABS.has(initialRequestedTab)?initialRequestedTab:'overview',{updateHistory:false});
showAuthView('login');
showLoggedOutScreen();
initializeAuth();

