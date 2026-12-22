const $ = (selector) => document.querySelector(selector);
const STORAGE_KEY = 'studyflow.tasks.v1';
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
let selectedAgent = 'tutor';
let timerSeconds = 25 * 60;
let timerHandle = null;
let focusCount = 0;
let toastHandle = null;
let localEngine = null;
let localEngineLoading = null;
const LOCAL_MODEL_ID = 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC';
const WEBLLM_MODULE_URL = 'https://esm.run/@mlc-ai/web-llm';
const chatHistory = { tutor: [], planner: [], deadline: [], focus: [] };

function loadTasks() {
  try { const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); return Array.isArray(saved) ? saved : []; }
  catch { return []; }
}
function saveTasks() { localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks)); }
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
  const sorted = [...tasks].sort((a,b) => Number(a.done)-Number(b.done) || (a.due || '9999').localeCompare(b.due || '9999'));
  sorted.forEach(task => {
    const item = document.createElement('div'); item.className = `task-item${task.done ? ' completed' : ''}`;
    const dueDays = task.due ? daysUntil(task.due) : null;
    let dueText = task.due ? formatDate(task.due) : 'Без дедлайна';
    if (dueDays === 0) dueText = 'Сегодня'; else if (dueDays === 1) dueText = 'Завтра'; else if (dueDays < 0) dueText = `Просрочено · ${formatDate(task.due)}`;
    const priorityText = task.priority === 'high' ? 'Высокий' : task.priority === 'low' ? 'Низкий' : 'Обычный';
    item.innerHTML = `<input class="task-check" type="checkbox" aria-label="Отметить выполненной" ${task.done ? 'checked' : ''} data-check="${task.id}"><div class="task-main"><div class="task-name">${escapeHTML(task.title)}</div><div class="task-meta">${escapeHTML(task.subject || 'Без предмета')}</div></div><div class="task-right"><span class="due-label">${escapeHTML(dueText)}</span><span class="priority ${task.priority}">${priorityText}</span><button class="delete-task" data-delete="${task.id}" aria-label="Удалить задачу">×</button></div>`;
    list.appendChild(item);
  });
  $('#emptyTasks').classList.toggle('hidden', tasks.length > 0);
  list.classList.toggle('hidden', tasks.length === 0);
  $('#taskFooter').textContent = `${active.length} активных · данные этого браузера`;
}
function openTaskForm() { $('#taskForm').classList.remove('hidden'); $('#taskTitle').focus(); }
function closeTaskForm() { $('#taskForm').classList.add('hidden'); $('#taskForm').reset(); }
$('#showAddTask').addEventListener('click', openTaskForm);
$('#emptyAddTask').addEventListener('click', openTaskForm);
$('#cancelTask').addEventListener('click', closeTaskForm);
$('#taskForm').addEventListener('submit', event => {
  event.preventDefault();
  const title = $('#taskTitle').value.trim(); if (!title) return;
  tasks.push({ id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), title, subject: $('#taskSubject').value.trim(), due: $('#taskDate').value, priority: $('#taskPriority').value, done:false });
  saveTasks(); renderTasks(); closeTaskForm(); showToast('Задача добавлена');
});
$('#taskList').addEventListener('change', event => {
  const id = event.target.dataset.check; if (!id) return;
  tasks = tasks.map(task => task.id === id ? {...task, done:event.target.checked} : task);
  saveTasks(); renderTasks();
});
$('#taskList').addEventListener('click', event => {
  const id = event.target.dataset.delete; if (!id) return;
  tasks = tasks.filter(task => task.id !== id); saveTasks(); renderTasks(); showToast('Задача удалена');
});
$('#clearDone').addEventListener('click', event => { event.preventDefault(); const before = tasks.length; tasks = tasks.filter(task => !task.done); saveTasks(); renderTasks(); showToast(before === tasks.length ? 'Нет выполненных задач' : 'Выполненные задачи очищены'); });

function renderSchedule(events) {
  const list = $('#scheduleList'); list.innerHTML = '';
  if (!events.length) {
    list.innerHTML = '<div class="schedule-empty"><span>▦</span><div><strong>Расписание пока пустое</strong><small>Можно загрузить файл календаря или посмотреть пример.</small></div></div>';
    return;
  }
  events.slice(0,8).forEach(event => {
    const row = document.createElement('div'); row.className = 'schedule-event';
    row.innerHTML = `<div class="event-time">${escapeHTML(event.time || 'Весь день')}</div><div class="event-divider"></div><div><div class="event-name">${escapeHTML(event.title)}</div><div class="event-date">${escapeHTML(event.dateLabel)}</div></div>`;
    list.appendChild(row);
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
$('#scheduleFile').addEventListener('change', async event => {
  const file = event.target.files?.[0]; if (!file) return;
  if (!file.name.toLowerCase().endsWith('.ics')) { showToast('Нужен файл календаря .ics'); return; }
  try {
    const text = await file.text(); const events = parseICS(text).filter(item => item.date >= localDate());
    renderSchedule(events); $('#scheduleStatus').textContent = `Загружено событий: ${events.length}`;
    showToast(`Импортировано событий: ${events.length}`);
  } catch { showToast('Не удалось прочитать файл календаря'); }
  event.target.value = '';
});
$('#demoSchedule').addEventListener('click', () => {
  const today = new Date();
  const make = (offset, hour, minute, title) => { const date = new Date(today); date.setDate(today.getDate()+offset); const dateKey = localDate(date); return { title, date:dateKey, time:`${hour}:${minute}`, dateLabel:new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric',month:'short'}).format(date), stamp:`${dateKey}T${hour}:${minute}` }; };
  const events = [make(0,'09','00','Математика'),make(0,'11','30','Английский язык'),make(1,'10','00','История'),make(2,'12','15','Информатика')];
  renderSchedule(events); $('#scheduleStatus').textContent = 'Показан пример расписания';
});

function updateTimer() {
  const minutes = Math.floor(timerSeconds/60); const seconds = timerSeconds%60;
  $('#timerDisplay').textContent = `${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;
}
function stopTimer() { clearInterval(timerHandle); timerHandle = null; }
$('#timerStart').addEventListener('click', () => {
  if (timerHandle) { stopTimer(); $('#timerStart').textContent = 'Продолжить'; $('#timerHint').textContent = 'Таймер на паузе. Продолжи, когда будешь готов.'; return; }
  if (timerSeconds <= 0) timerSeconds = 25*60;
  $('#timerStart').textContent = 'Пауза'; $('#timerHint').textContent = 'Сосредоточься на одной задаче. Ты справишься.';
  timerHandle = setInterval(() => {
    timerSeconds--; updateTimer();
    if (timerSeconds <= 0) { stopTimer(); focusCount++; $('#focusSessions').textContent = `${focusCount} ${focusCount === 1 ? 'сессия' : 'сессии'} сегодня`; $('#timerStart').textContent = 'Начать заново'; $('#timerHint').textContent = 'Сессия завершена. Сделай небольшой перерыв.'; showToast('Фокус-сессия завершена — время для перерыва'); }
  }, 1000);
});
$('#timerReset').addEventListener('click', () => { stopTimer(); timerSeconds=25*60; updateTimer(); $('#timerStart').textContent='Начать фокус'; $('#timerHint').textContent='25 минут на одну задачу. Затем — короткий перерыв.'; });

function selectAgent(key) {
  selectedAgent = key; const agent = AGENTS[key];
  document.querySelectorAll('.agent-item').forEach(button => button.classList.toggle('selected', button.dataset.agent === key));
  $('#chatAgentName').textContent = agent.title;
  $('#chatMessages').innerHTML = `<div class="assistant-bubble">${escapeHTML(agent.welcome)}</div>`;
}
document.querySelectorAll('.agent-item').forEach(button => button.addEventListener('click', () => selectAgent(button.dataset.agent)));
function demoReply(agentKey, message) {
  const lower = message.toLowerCase();
  const active = tasks.filter(task => !task.done).sort((a,b) => (a.due||'9999').localeCompare(b.due||'9999'));
  if (agentKey === 'planner') {
    if (active.length) return `Планировщик (демо-подсказка):\n1. Начни с задачи «${active[0].title}» — ${active[0].due ? formatDate(active[0].due) : 'срок не указан'}.\n2. Разбей её на 2–3 небольших действия.\n3. Выдели один рабочий интервал на 25 минут.\n4. После него оцени, что осталось.\n\nЧтобы получить сгенерированный ответ, сначала загрузи локальную ИИ-модель кнопкой над чатом.`;
    return 'Планировщик (демо-подсказка):\n1. Запиши все задания.\n2. Укажи для каждого срок.\n3. Выбери одну важную задачу.\n4. Начни с 20–25 минут работы, затем сделай перерыв.\n\nЧтобы получить сгенерированный ответ, сначала загрузи локальную ИИ-модель.';
  }
  if (agentKey === 'deadline') {
    if (active.length) return `Дедлайн-менеджер (демо-подсказка):\nВ списке ${active.length} активных задач.\nБлижайшая по сроку: «${active[0].title}» (${active[0].due ? formatDate(active[0].due) : 'без даты'}).\n\nУточни объём задачи и запланируй первый небольшой шаг. Оставь запас времени.`;
    return 'Дедлайн-менеджер (демо-подсказка): пока нет активных задач. Добавь задание и срок — тогда можно будет определить, что требует внимания раньше.';
  }
  if (agentKey === 'focus') return 'Коуч фокуса (демо-подсказка):\n1. Убери одно отвлекающее уведомление.\n2. Открой только материал по текущей задаче.\n3. Поставь таймер на 25 минут.\n4. После сигнала сделай короткий перерыв.\n\nОтдых — тоже часть плана.';
  if (/дроб|процент|алгебр|уравн|математ/.test(lower)) return 'Репетитор (демо-подсказка): давай разберём тему по шагам. Сначала уточни, что именно непонятно: правило, формула или пример задачи. Для генеративного объяснения загрузи локальную ИИ-модель.';
  return 'Это демонстрационный режим без генеративной модели. Нажми «Загрузить ИИ на этом устройстве», чтобы включить настоящие ответы локальной языковой модели.';
}
function setAIStatus(text) {
  const status = $('#aiMode');
  if (status) status.textContent = text;
}
async function loadLocalAI() {
  if (localEngine) {
    showToast('Локальный ИИ уже загружен');
    return localEngine;
  }
  if (localEngineLoading) return localEngineLoading;
  if (!('gpu' in navigator)) {
    setAIStatus('WEBGPU НЕДОСТУПЕН');
    showToast('Для локального ИИ нужен браузер с WebGPU. Остальные функции сайта работают.');
    return null;
  }
  if (!window.isSecureContext) {
    setAIStatus('НУЖЕН HTTPS');
    showToast('Открой сайт по HTTPS (GitHub Pages это поддерживает).');
    return null;
  }
  const button = $('#loadAI');
  button.disabled = true;
  button.textContent = 'Загрузка модели…';
  setAIStatus('ЗАГРУЗКА 0%');
  localEngineLoading = (async () => {
    try {
      const webllm = await import(WEBLLM_MODULE_URL);
      const engine = await webllm.CreateMLCEngine(LOCAL_MODEL_ID, {
        initProgressCallback: (progress) => {
          const percent = Math.max(0, Math.min(100, Math.round((progress.progress || 0) * 100)));
          setAIStatus(`ЗАГРУЗКА ${percent}%`);
          button.textContent = `Загрузка модели… ${percent}%`;
        }
      });
      localEngine = engine;
      setAIStatus('ИИ НА УСТРОЙСТВЕ');
      button.textContent = 'ИИ загружен';
      button.disabled = true;
      showToast('Локальный ИИ готов к работе');
      return localEngine;
    } catch (error) {
      console.error('WebLLM initialization failed:', error);
      setAIStatus('НЕ УДАЛОСЬ ЗАГРУЗИТЬ');
      button.disabled = false;
      button.textContent = 'Повторить загрузку ИИ';
      showToast('Не удалось загрузить модель. Проверь WebGPU, память устройства и интернет.');
      return null;
    } finally {
      localEngineLoading = null;
    }
  })();
  return localEngineLoading;
}
$('#loadAI').addEventListener('click', loadLocalAI);
function appendBubble(text, type) {
  const bubble = document.createElement('div'); bubble.className = type === 'user' ? 'user-bubble' : 'assistant-bubble'; bubble.textContent = text;
  const messages = $('#chatMessages'); messages.appendChild(bubble); messages.scrollTop = messages.scrollHeight;
}
async function askAgent(message) {
  if (!localEngine) return demoReply(selectedAgent, message);
  const agent = AGENTS[selectedAgent];
  const tasksContext = tasks.filter(task => !task.done).slice(0,10).map(({title,subject,due,priority}) => ({title,subject,due,priority}));
  const taskText = tasksContext.length ? JSON.stringify(tasksContext, null, 2) : 'Активных задач нет.';
  const history = chatHistory[selectedAgent].slice(-6);
  const messages = [
    { role: 'system', content: `${agent.prompt}\n\nОтвечай на русском языке, ясно и по делу. Не выдумывай факты. Учитывай учебные задачи ученика, если они относятся к вопросу.\nТекущие активные задачи: ${taskText}` },
    ...history,
    { role: 'user', content: message }
  ];
  try {
    setAIStatus('ИИ ДУМАЕТ…');
    const response = await localEngine.chat.completions.create({
      messages,
      temperature: 0.65,
      max_tokens: 360
    });
    const reply = response.choices?.[0]?.message?.content?.trim();
    if (!reply) throw new Error('Empty local model response');
    chatHistory[selectedAgent].push({ role: 'user', content: message }, { role: 'assistant', content: reply });
    if (chatHistory[selectedAgent].length > 12) chatHistory[selectedAgent] = chatHistory[selectedAgent].slice(-12);
    setAIStatus('ИИ НА УСТРОЙСТВЕ');
    return reply;
  } catch (error) {
    console.error('Local inference failed:', error);
    setAIStatus('ОШИБКА ИИ');
    return 'Не получилось получить ответ от локальной модели. Попробуй ещё раз или перезагрузи страницу. Если устройство перегружено, закрой другие вкладки.';
  }
}
$('#chatForm').addEventListener('submit', async event => {
  event.preventDefault(); const input = $('#agentMessage'); const message = input.value.trim(); if (!message) return;
  appendBubble(message, 'user'); input.value = '';
  const pending = document.createElement('div'); pending.className='assistant-bubble'; pending.textContent = localEngine ? 'Модель готовит ответ на этом устройстве…' : 'Показываю пример. Для настоящего ответа сначала загрузи ИИ.'; $('#chatMessages').appendChild(pending);
  const answer = await askAgent(message); pending.textContent = answer;
});

$('#mobileMenu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
document.querySelectorAll('.nav-link').forEach(link => link.addEventListener('click', () => $('#sidebar').classList.remove('open')));
$('#taskDate').min = localDate();
updateDate(); renderTasks(); updateTimer();
