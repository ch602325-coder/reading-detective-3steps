// ============================================================================
// 漢字小偵探｜簡化聚焦版閱讀三步驟 ＋ 語音輸入 ＋ 步驟一解鎖 ＋ 學習歷程紀錄
// ============================================================================

(function () {
  const passages = window.PASSAGES || [];
  const rescueMethods = window.RESCUE_METHODS || {};
  const students = window.STUDENTS || [];
  const STORAGE_KEY = 'yc_reading_detective_portfolio_v2';
  const SESSION_KEY = 'yc_reading_detective_session_v1';
  const CLOUD_URL_KEY = 'yc_cloud_sync_url';
  const DEFAULT_CLOUD_API = 'https://reading-detective-115.netlify.app/api/portfolio';
  const IDB_NAME = 'yc_reading_detective_idb';
  const IDB_STORE = 'kv';
  const TEACHER_PIN = '1234';

  function getCloudApiUrl() {
    if (window.location.hostname === 'reading-detective-115.netlify.app') {
      return '/api/portfolio';
    }
    return DEFAULT_CLOUD_API;
  }

  const state = {
    currentUser: null, // { id, name, avatar, isTeacher }
    passageIdx: 0,
    step: 1,
    step3Tab: '6w', // '6w' | 'quiz'
    zhuyinOn: true,
    fontLevel: 1,
    showLogic: false,
    showPronoun: false,
    showVocab: true,
    circleMode: false,
    stepReadMode: false,
    revealedParas: 1,
    activeEvidence: [],
    portfolio: loadPortfolio()
  };

  const FONT_SIZES = [
    { label: '適中', val: '1.35rem' },
    { label: '標準', val: '1.55rem' },
    { label: '放大', val: '1.8rem' },
    { label: '大屏', val: '2.05rem' }
  ];

  // =========================================================================
  // 雙重本機持久化（localStorage ＋ IndexedDB 自動鏡像備份）＋ 上次進度恢復
  // =========================================================================
  let idbPromise = null;
  function openIDB() {
    if (!('indexedDB' in window)) return Promise.resolve(null);
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
    return idbPromise;
  }

  function idbSet(key, val) {
    openIDB().then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(val, key);
      } catch (e) {}
    });
  }

  function idbGet(key) {
    return openIDB().then((db) => {
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const req = tx.objectStore(IDB_STORE).get(key);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        } catch (e) {
          resolve(null);
        }
      });
    });
  }

  function mergeRecordLocal(existing, incoming) {
    if (!existing) return incoming;
    if (!incoming) return existing;
    const keepQuizFromExisting = Boolean(existing.quizSubmitted) && !incoming.quizSubmitted;
    const mergedSixW = Object.assign({}, existing.sixWInputs || {});
    Object.entries(incoming.sixWInputs || {}).forEach(([k, v]) => {
      if (typeof v === 'string' && v.trim()) mergedSixW[k] = v.trim();
    });
    const circledMap = new Map();
    (existing.circledItems || []).forEach((it) => circledMap.set(`${it.sentence}__${it.text}`, it));
    (incoming.circledItems || []).forEach((it) => circledMap.set(`${it.sentence}__${it.text}`, it));
    const vocabMap = new Map();
    (existing.vocabOpened || []).forEach((v) => vocabMap.set(v.word, { word: v.word, maxStep: v.maxStep || 1 }));
    (incoming.vocabOpened || []).forEach((v) => {
      const prev = vocabMap.get(v.word);
      vocabMap.set(v.word, { word: v.word, maxStep: Math.max(prev ? prev.maxStep : 0, v.maxStep || 1) });
    });
    const uniq = (a = [], b = []) => Array.from(new Set([...a, ...b]));
    const newerTime = String(incoming.lastActiveAt || '') >= String(existing.lastActiveAt || '')
      ? (incoming.lastActiveAt || existing.lastActiveAt)
      : (existing.lastActiveAt || incoming.lastActiveAt);

    return {
      enteredAt: existing.enteredAt || incoming.enteredAt || newerTime,
      lastActiveAt: newerTime,
      predictWho: (incoming.predictWho || '').trim() || existing.predictWho || '',
      predictWhat: (incoming.predictWhat || '').trim() || existing.predictWhat || '',
      predictReview: incoming.predictReview || existing.predictReview || '',
      sixWInputs: mergedSixW,
      sixWChecked: Boolean(existing.sixWChecked || incoming.sixWChecked),
      sixWRevealed: uniq(existing.sixWRevealed, incoming.sixWRevealed),
      circledItems: Array.from(circledMap.values()),
      vocabOpened: Array.from(vocabMap.values()),
      logicClicked: uniq(existing.logicClicked, incoming.logicClicked),
      pronounClicked: uniq(existing.pronounClicked, incoming.pronounClicked),
      rescueOpened: (incoming.rescueOpened || []).length >= (existing.rescueOpened || []).length
        ? (incoming.rescueOpened || []) : (existing.rescueOpened || []),
      ttsCount: Math.max(existing.ttsCount || 0, incoming.ttsCount || 0),
      voiceInputCount: Math.max(existing.voiceInputCount || 0, incoming.voiceInputCount || 0),
      pauseChecked: uniq(existing.pauseChecked, incoming.pauseChecked),
      evidenceBeforeAns: uniq(existing.evidenceBeforeAns, incoming.evidenceBeforeAns),
      quizDraft: keepQuizFromExisting ? (existing.quizDraft || {}) : Object.assign({}, existing.quizDraft || {}, incoming.quizDraft || {}),
      quizSubmitted: Boolean(existing.quizSubmitted || incoming.quizSubmitted),
      quizFirstTry: (Object.keys(existing.quizFirstTry || {}).length > 0 && keepQuizFromExisting)
        ? existing.quizFirstTry : Object.assign({}, incoming.quizFirstTry || {}, existing.quizFirstTry || {}),
      quizLatest: keepQuizFromExisting ? (existing.quizLatest || {}) : Object.assign({}, existing.quizLatest || {}, incoming.quizLatest || {}),
      selfChecks: (incoming.selfChecks || [false, false, false, false]).map((v, i) => Boolean(v || (existing.selfChecks && existing.selfChecks[i])))
    };
  }

  function mergeProfileLocal(existing, incoming) {
    const base = existing || { avatar: '🧑‍🎓', records: {}, timeline: [] };
    const inc = incoming || { avatar: base.avatar, records: {}, timeline: [] };
    const records = Object.assign({}, base.records || {});
    Object.entries(inc.records || {}).forEach(([pid, rec]) => {
      records[pid] = mergeRecordLocal(records[pid], rec);
    });
    const tlMap = new Map();
    [...(base.timeline || []), ...(inc.timeline || [])].forEach((ev) => {
      if (!ev) return;
      tlMap.set(`${ev.time}|${ev.student}|${ev.passage}|${ev.action}`, ev);
    });
    const timeline = Array.from(tlMap.values())
      .sort((a, b) => String(b.time || '').localeCompare(String(a.time || '')))
      .slice(0, 250);
    return { avatar: inc.avatar || base.avatar || '🧑‍🎓', records, timeline };
  }

  function loadPortfolio() {
    let localData = {};
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('yc_reading_detective_portfolio_v1');
      if (raw) localData = JSON.parse(raw);
    } catch (e) {
      console.warn('讀取學習歷程失敗', e);
    }
    // 自動合併 2026/12/11 基準課堂紀錄（確保永遠不遺失歷史紀錄）
    const seed = window.SEED_PORTFOLIO || {};
    Object.entries(seed).forEach(([stuName, prof]) => {
      localData[stuName] = mergeProfileLocal(prof, localData[stuName]);
    });
    return localData;
  }

  function loadLastSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }

  let saveFlashTimer = null;
  function flashSaveBadge(msg = '☁️ 已同步雲端') {
    const el = document.getElementById('saveBadge');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('saved-flash');
    clearTimeout(saveFlashTimer);
    saveFlashTimer = setTimeout(() => {
      el.classList.remove('saved-flash');
      el.textContent = msg.includes('本機') ? '💾 已存本機' : '☁️ 雲端同步中';
    }, 1800);
  }

  function saveSessionState() {
    if (!state.currentUser || state.currentUser.isTeacher) return;
    const p = currentPassage();
    const sess = {
      id: state.currentUser.id,
      name: state.currentUser.name,
      avatar: state.currentUser.avatar,
      passageId: p ? p.id : 'y113',
      step: state.step,
      step3Tab: state.step3Tab,
      savedAt: nowTimeStr()
    };
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(sess));
      idbSet(SESSION_KEY, sess);
    } catch (e) {}
  }

  let cloudPushTimer = null;
  function pushStudentProfileToCloud(studentName, immediate = false) {
    if (!studentName || !state.portfolio[studentName]) return;
    const doPush = () => {
      const apiUrl = getCloudApiUrl();
      if (!apiUrl) return;
      const payload = JSON.stringify({
        student: studentName,
        profile: state.portfolio[studentName]
      });
      fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: immediate
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.ok && data.profile) {
            state.portfolio[studentName] = mergeProfileLocal(state.portfolio[studentName], data.profile);
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.portfolio)); } catch (e) {}
            flashSaveBadge('☁️ 已同步雲端 ✓');
          } else {
            flashSaveBadge('💾 已存本機');
          }
        })
        .catch(() => {
          flashSaveBadge('💾 已存本機');
        });
    };

    clearTimeout(cloudPushTimer);
    if (immediate) {
      doPush();
    } else {
      cloudPushTimer = setTimeout(doPush, 750);
    }
  }

  async function pullCloudSummary() {
    try {
      const res = await fetch(getCloudApiUrl());
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok && data.summary) {
        window._cloudSummary = data.summary;
        renderLoginPicker();
      }
    } catch (e) {}
  }

  async function pullStudentFromCloud(studentName) {
    if (!studentName) return;
    try {
      const res = await fetch(`${getCloudApiUrl()}?student=${encodeURIComponent(studentName)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok && data.profile) {
        state.portfolio[studentName] = mergeProfileLocal(state.portfolio[studentName], data.profile);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state.portfolio));
          idbSet(STORAGE_KEY, state.portfolio);
        } catch (e) {}
        if (state.currentUser && state.currentUser.name === studentName) {
          currentUserAvatar.textContent = state.portfolio[studentName].avatar || state.currentUser.avatar;
          renderAll();
        }
        flashSaveBadge('☁️ 已同步雲端 ✓');
      }
    } catch (e) {}
  }

  async function pullAllFromCloudForTeacher() {
    const statusEl = document.getElementById('pfCloudStatus');
    if (statusEl) statusEl.textContent = '☁️ 正在從雲端同步各平板最新紀錄…';
    try {
      const res = await fetch(`${getCloudApiUrl()}?pin=${encodeURIComponent(TEACHER_PIN)}`);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (data && data.ok && data.portfolio) {
        Object.entries(data.portfolio).forEach(([stuName, prof]) => {
          state.portfolio[stuName] = mergeProfileLocal(state.portfolio[stuName], prof);
        });
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state.portfolio));
          idbSet(STORAGE_KEY, state.portfolio);
        } catch (e) {}
        if (statusEl) statusEl.textContent = `☁️ 雲端同步成功（${nowTimeStr().slice(11)}）`;
        renderPortfolioModal(false);
        return true;
      }
    } catch (e) {
      if (statusEl) statusEl.textContent = '⚠️ 目前顯示本機與 12/11 基準紀錄（雲端連線中）';
    }
    return false;
  }

  function syncCloudIfConfigured(studentName) {
    pushStudentProfileToCloud(studentName, true);
  }

  function currentProfileKey() {
    if (!state.currentUser) return null;
    return state.currentUser.isTeacher ? '教師測試紀錄' : state.currentUser.name;
  }

  function savePortfolio(immediateCloud = false) {
    try {
      const serialized = JSON.stringify(state.portfolio);
      localStorage.setItem(STORAGE_KEY, serialized);
      idbSet(STORAGE_KEY, state.portfolio);
      saveSessionState();
      const key = currentProfileKey();
      if (key) {
        pushStudentProfileToCloud(key, immediateCloud);
      } else {
        flashSaveBadge('💾 已自動存檔 ✓');
      }
    } catch (e) {
      console.warn('儲存學習歷程失敗', e);
    }
  }

  // 關掉分頁或切換 App 前強制寫入並同步雲端！
  function flushAllSaves() {
    if (state.currentUser) {
      savePortfolio(true);
    }
  }
  window.addEventListener('pagehide', flushAllSaves);
  window.addEventListener('beforeunload', flushAllSaves);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAllSaves();
  });

  function nowTimeStr() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function createEmptyRecord() {
    return {
      enteredAt: nowTimeStr(),
      lastActiveAt: nowTimeStr(),
      predictWho: '',
      predictWhat: '',
      predictReview: '',
      sixWInputs: {}, // { [label]: '學生語音或打字內容' }
      sixWChecked: false, // 必須 6 格皆填完並按「對答案」後才解鎖參考解答
      sixWRevealed: [],
      circledItems: [], // [{ text, sentence, status: 'ask_teacher'|'understood', studentGuess, teacherNote, time }]
      vocabOpened: [],
      logicClicked: [],
      pronounClicked: [],
      rescueOpened: [],
      ttsCount: 0,
      voiceInputCount: 0,
      pauseChecked: [],
      evidenceBeforeAns: [],
      quizDraft: {}, // 交卷前的暫存選項
      quizSubmitted: false, // 必須 3 題全部答完並交卷後才顯示對錯與解答
      quizFirstTry: {},
      quizLatest: {},
      selfChecks: [false, false, false, false]
    };
  }

  function ensureStudentProfile(name, avatar = '🧑‍🎓') {
    if (!state.portfolio[name]) {
      state.portfolio[name] = { avatar, records: {}, timeline: [] };
    }
    return state.portfolio[name];
  }

  function ensureRecord(passageId) {
    const key = currentProfileKey();
    if (!key) {
      if (!state._anonTemp) state._anonTemp = {};
      if (!state._anonTemp[passageId]) state._anonTemp[passageId] = createEmptyRecord();
      return state._anonTemp[passageId];
    }
    const avatar = state.currentUser.isTeacher ? '👩‍🏫' : state.currentUser.avatar;
    const prof = ensureStudentProfile(key, avatar);
    if (!prof.records[passageId]) {
      prof.records[passageId] = createEmptyRecord();
      savePortfolio();
    } else {
      if (!prof.records[passageId].sixWInputs) prof.records[passageId].sixWInputs = {};
      if (!prof.records[passageId].circledItems) prof.records[passageId].circledItems = [];
      if (!prof.records[passageId].quizDraft) prof.records[passageId].quizDraft = {};
      if (prof.records[passageId].quizSubmitted === undefined) {
        prof.records[passageId].quizSubmitted = Object.keys(prof.records[passageId].quizLatest || {}).length >= 3;
      }
      if (prof.records[passageId].sixWChecked === undefined) {
        prof.records[passageId].sixWChecked = false;
      }
    }
    return prof.records[passageId];
  }

  function logEvent(actionText) {
    const p = currentPassage();
    const rec = ensureRecord(p.id);
    rec.lastActiveAt = nowTimeStr();
    const key = currentProfileKey();
    if (!key) return;

    const avatar = state.currentUser.isTeacher ? '👩‍🏫' : state.currentUser.avatar;
    const prof = ensureStudentProfile(key, avatar);
    prof.timeline.unshift({
      time: nowTimeStr(),
      student: key,
      passage: `${p.yearLabel} ${p.shortTitle}`,
      step: `步驟${state.step}`,
      action: actionText
    });
    if (prof.timeline.length > 200) prof.timeline.length = 200;
    savePortfolio();
    syncCloudIfConfigured(key, p, rec, actionText);
  }

  // DOM 參照
  const loginOverlay = document.getElementById('loginOverlay');
  const loginStepName = document.getElementById('loginStepName');
  const loginStepAvatar = document.getElementById('loginStepAvatar');
  const loginStepTeacherPin = document.getElementById('loginStepTeacherPin');
  const teacherPinInput = document.getElementById('teacherPinInput');
  const teacherPinErr = document.getElementById('teacherPinErr');
  const avatarPreviewBig = document.getElementById('avatarPreviewBig');
  const avatarTitle = document.getElementById('avatarTitle');
  const avatarPickerGrid = document.getElementById('avatarPickerGrid');
  const studentPickerGrid = document.getElementById('studentPickerGrid');
  const customStudentName = document.getElementById('customStudentName');
  const currentUserAvatar = document.getElementById('currentUserAvatar');
  const currentUserName = document.getElementById('currentUserName');
  const passageSelect = document.getElementById('passageSelect');

  const AVATAR_CHOICES = [
    { icon: '🐱', label: '小貓' },
    { icon: '🐶', label: '小狗' },
    { icon: '🐰', label: '兔子' },
    { icon: '🦊', label: '狐狸' },
    { icon: '🐻', label: '小熊' },
    { icon: '🐼', label: '熊貓' },
    { icon: '🦁', label: '獅子' },
    { icon: '🐸', label: '青蛙' },
    { icon: '🦄', label: '獨角獸' },
    { icon: '🦖', label: '恐龍' },
    { icon: '🚀', label: '火箭' },
    { icon: '⭐', label: '星星' }
  ];
  let pendingStudent = null; // 選完名字後暫存，待挑完頭貼再正式登入

  const teacherMenuWrap = document.getElementById('teacherMenuWrap');
  const btnTeacherMenu = document.getElementById('btnTeacherMenu');
  const teacherDropdown = document.getElementById('teacherDropdown');
  const btnToggleZhuyin = document.getElementById('btnToggleZhuyin');
  const btnShowDemoGuide = document.getElementById('btnShowDemoGuide');
  const demoGuideBox = document.getElementById('demoGuideBox');

  const stepPills = document.querySelectorAll('.step-pill');
  const stagePanels = [
    document.getElementById('stage1'),
    document.getElementById('stage2'),
    document.getElementById('stage3')
  ];

  // 步驟一
  const s1GuideDesc = document.getElementById('s1GuideDesc');
  const s1ClueBox = document.getElementById('s1ClueBox');
  const whoChips = document.getElementById('whoChips');
  const whatChips = document.getElementById('whatChips');
  const predictWho = document.getElementById('predictWho');
  const predictWhat = document.getElementById('predictWhat');
  const step1Warn = document.getElementById('step1Warn');
  const btnGoStep2 = document.getElementById('btnGoStep2');

  // 步驟二
  const s2ArticleTitle = document.getElementById('s2ArticleTitle');
  const articlePaper = document.getElementById('articlePaper');
  const liveBanner = document.getElementById('liveBanner');
  const liveBannerText = document.getElementById('liveBannerText');
  const toggleCircleMode = document.getElementById('toggleCircleMode');
  const toggleVocab = document.getElementById('toggleVocab');
  const toggleLogic = document.getElementById('toggleLogic');
  const togglePronoun = document.getElementById('togglePronoun');
  const toggleStepRead = document.getElementById('toggleStepRead');
  const btnStopSpeak = document.getElementById('btnStopSpeak');
  const questionBag = document.getElementById('questionBag');
  const qbTitle = document.getElementById('qbTitle');
  const questionBagList = document.getElementById('questionBagList');

  // 自圈引導彈窗
  const circleModal = document.getElementById('circleModal');
  const circledTargetText = document.getElementById('circledTargetText');
  const circledContextBox = document.getElementById('circledContextBox');
  const btnPlanAI = document.getElementById('btnPlanAI');
  const btnPlanTeacher = document.getElementById('btnPlanTeacher');
  const circlePanelAI = document.getElementById('circlePanelAI');
  const circlePanelTeacher = document.getElementById('circlePanelTeacher');
  const socraticQuestionsBox = document.getElementById('socraticQuestionsBox');
  const aiExtraRow = document.getElementById('aiExtraRow');
  const aiLiveHintBox = document.getElementById('aiLiveHintBox');
  const circleGuessInput = document.getElementById('circleGuessInput');
  const teacherNoteInput = document.getElementById('teacherNoteInput');
  let activeCircleCtx = null;

  // 步驟三
  const subTab6W = document.getElementById('subTab6W');
  const subTabQuiz = document.getElementById('subTabQuiz');
  const panel6W = document.getElementById('panel6W');
  const panelQuiz = document.getElementById('panelQuiz');
  const sixWArticleBox = document.getElementById('sixWArticleBox');
  const sixWProgressBadge = document.getElementById('sixWProgressBadge');
  const sixWGrid = document.getElementById('sixWGrid');
  const sixWWarn = document.getElementById('sixWWarn');
  const btnCheck6W = document.getElementById('btnCheck6W');
  const savedPredictSummary = document.getElementById('savedPredictSummary');
  const prButtons = document.getElementById('prButtons');
  const quizSectionTitle = document.getElementById('quizSectionTitle');
  const quizSubHint = document.getElementById('quizSubHint');
  const quizArticleHint = document.getElementById('quizArticleHint');
  const quizArticleBox = document.getElementById('quizArticleBox');
  const quizQuestionsBox = document.getElementById('quizQuestionsBox');
  const quizScoreBadge = document.getElementById('quizScoreBadge');
  const quizWarn = document.getElementById('quizWarn');
  const quizSubmitBar = document.getElementById('quizSubmitBar');
  const btnSubmitQuiz = document.getElementById('btnSubmitQuiz');
  const selfCheckList = document.getElementById('selfCheckList');

  // 語音輸入 UI
  const micToast = document.getElementById('micToast');
  const micToastText = document.getElementById('micToastText');
  const btnStopMic = document.getElementById('btnStopMic');

  // 彈窗
  const rescueModal = document.getElementById('rescueModal');
  const rescueCatGrid = document.getElementById('rescueCatGrid');
  const rescueMethodDisplay = document.getElementById('rescueMethodDisplay');
  const vocabModal = document.getElementById('vocabModal');
  const vocabTitle = document.getElementById('vocabTitle');
  const vocabStepsList = document.getElementById('vocabStepsList');
  const portfolioModal = document.getElementById('portfolioModal');
  const pfStudentFilter = document.getElementById('pfStudentFilter');
  const pfTableBody = document.getElementById('pfTableBody');
  const pfTimelineList = document.getElementById('pfTimelineList');

  function currentPassage() { return passages[state.passageIdx]; }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // =========================================================================
  // 台灣繁體中文語音輸入 (Web Speech API SpeechRecognition)
  // =========================================================================
  const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
  let activeRecognition = null;
  let activeMicBtn = null;

  function stopVoiceInput() {
    if (activeRecognition) {
      try { activeRecognition.stop(); } catch (e) {}
      activeRecognition = null;
    }
    if (activeMicBtn) {
      activeMicBtn.classList.remove('listening');
      activeMicBtn.textContent = activeMicBtn.dataset.idleText || '🎤 說';
      activeMicBtn = null;
    }
    micToast.hidden = true;
  }

  function startVoiceInput(btn, inputEl, fieldLabel, onResultSave) {
    // 若正在錄同一顆，再點一下就停止
    if (activeMicBtn === btn) {
      stopVoiceInput();
      return;
    }
    stopVoiceInput();
    stopSpeaking();

    if (!SpeechRecognitionAPI) {
      alert('這個瀏覽器目前不支援語音輸入，請改用 Chrome 或 Edge 瀏覽器，或使用鍵盤上的麥克風輸入喔！');
      return;
    }

    const recognition = new SpeechRecognitionAPI();
    recognition.lang = 'zh-TW';
    recognition.interimResults = true;
    recognition.continuous = false;

    const baseText = inputEl.value.trim();
    if (!btn.dataset.idleText) btn.dataset.idleText = btn.textContent.trim();

    activeRecognition = recognition;
    activeMicBtn = btn;
    btn.classList.add('listening');
    btn.textContent = '🔴 聽你說…';
    micToastText.textContent = `正在聽你說「${fieldLabel}」……講完會自動寫進去！`;
    micToast.hidden = false;

    let finalStr = '';

    recognition.onresult = (event) => {
      let interim = '';
      finalStr = '';
      for (let i = 0; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalStr += transcript;
        else interim += transcript;
      }
      const spoken = (finalStr || interim).trim();
      if (spoken) {
        inputEl.value = baseText ? `${baseText} ${spoken}` : spoken;
        if (onResultSave) onResultSave(inputEl.value.trim(), false);
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed') {
        alert('麥克風權限被阻擋囉！請點網址列左邊的鎖頭／麥克風圖示，選擇「允許」即可用語音輸入。');
      } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
        console.warn('語音辨識錯誤:', event.error);
      }
      stopVoiceInput();
    };

    recognition.onend = () => {
      const val = inputEl.value.trim();
      if (finalStr.trim() && onResultSave) {
        const rec = ensureRecord(currentPassage().id);
        rec.voiceInputCount = (rec.voiceInputCount || 0) + 1;
        onResultSave(val, true);
      }
      stopVoiceInput();
    };

    try {
      recognition.start();
    } catch (e) {
      stopVoiceInput();
    }
  }

  btnStopMic.addEventListener('click', stopVoiceInput);

  // 綁定步驟一的兩顆語音輸入按鈕
  document.querySelectorAll('[data-mic-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.micTarget;
      const label = btn.dataset.micLabel;
      const inputEl = document.getElementById(targetId);
      startVoiceInput(btn, inputEl, label, (val, isFinal) => {
        const rec = ensureRecord(currentPassage().id);
        if (targetId === 'predictWho') rec.predictWho = val;
        else rec.predictWhat = val;
        savePortfolio();
        renderStage1Chips();
        updateStep1GateUI();
        if (isFinal) logEvent(`🎤 語音輸入${label}：「${val}」`);
      });
    });
  });

  // =========================================================================
  // 語音朗讀 (TTS zh-TW)
  // =========================================================================
  function speakText(text, reason) {
    stopVoiceInput();
    if (!('speechSynthesis' in window)) {
      alert('目前瀏覽器不支援語音朗讀。');
      return;
    }
    const rec = ensureRecord(currentPassage().id);
    rec.ttsCount = (rec.ttsCount || 0) + 1;
    logEvent(`使用語音朗讀（${reason || '文章'}）`);

    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'zh-TW';
    utter.rate = 0.86;
    utter.onstart = () => { if (btnStopSpeak) btnStopSpeak.hidden = false; };
    utter.onend = () => { if (btnStopSpeak) btnStopSpeak.hidden = true; };
    utter.onerror = () => { if (btnStopSpeak) btnStopSpeak.hidden = true; };
    window.speechSynthesis.speak(utter);
  }

  function stopSpeaking() {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    if (btnStopSpeak) btnStopSpeak.hidden = true;
  }

  // =========================================================================
  // 步驟一完成檢查與解鎖門檻
  // =========================================================================
  function isStep1Complete() {
    const rec = ensureRecord(currentPassage().id);
    return Boolean((rec.predictWho || '').trim() && (rec.predictWhat || '').trim());
  }

  function updateStep1GateUI() {
    const ok = isStep1Complete();
    btnGoStep2.classList.toggle('locked-btn', !ok);
    btnGoStep2.textContent = ok
      ? '✅ 猜好了！開始步驟 2：邊讀邊想 ➔'
      : '🔒 請先完成上面兩個猜測，才能開始讀文章';

    stepPills.forEach((pill) => {
      const s = Number(pill.dataset.step);
      if (s > 1) {
        pill.classList.toggle('locked', !ok);
      }
    });

    if (ok) step1Warn.hidden = true;
  }

  function showStep1BlockedAlert() {
    const rec = ensureRecord(currentPassage().id);
    const missingWho = !(rec.predictWho || '').trim();
    const missingWhat = !(rec.predictWhat || '').trim();
    if (missingWho && missingWhat) {
      step1Warn.textContent = '🕵️‍♂️ 小偵探，請先填寫（或按 🎤 說說看）「主角是誰」和「可能發生什麼事」，完成步驟 1 才能進入下一步喔！';
      predictWho.focus();
    } else if (missingWho) {
      step1Warn.textContent = '🕵️‍♂️ 還差一格！請先說說看或填寫「👤 我猜主角是誰？」。';
      predictWho.focus();
    } else {
      step1Warn.textContent = '🕵️‍♂️ 還差一格！請先說說看或填寫「❓ 我猜可能發生什麼事？」。';
      predictWhat.focus();
    }
    step1Warn.hidden = false;
  }

  // =========================================================================
  // 登入選名字 ➔ 挑選個人頭貼 ICON
  // =========================================================================
  const resumeBanner = document.getElementById('resumeBanner');
  const btnResumeSession = document.getElementById('btnResumeSession');
  const resumeAvatar = document.getElementById('resumeAvatar');
  const resumeTitle = document.getElementById('resumeTitle');
  const resumeMeta = document.getElementById('resumeMeta');

  function renderResumeBanner() {
    const sess = loadLastSession();
    if (!sess || !sess.name) {
      resumeBanner.hidden = true;
      return;
    }
    const prof = state.portfolio[sess.name];
    const pObj = passages.find((x) => x.id === sess.passageId && !x.isDemo) || passages.find((x) => !x.isDemo);
    const av = (prof && prof.avatar) ? prof.avatar : (sess.avatar || '🐱');
    const stepNameMap = { 1: '步驟 1（猜一猜）', 2: '步驟 2（邊讀邊想）', 3: '步驟 3（六何法與答題）' };

    resumeAvatar.textContent = av;
    resumeTitle.textContent = `歡迎回來，${sess.name}！繼續上次進度 ➔`;
    resumeMeta.textContent = `上次停在：${pObj ? pObj.yearLabel + ' ' + pObj.shortTitle : ''}・${stepNameMap[sess.step] || '步驟 1'}（${sess.savedAt || ''}）`;
    resumeBanner.hidden = false;

    btnResumeSession.onclick = () => {
      const targetIdx = pObj ? passages.indexOf(pObj) : 1;
      loginAs(
        { id: sess.id || ('stu_' + sess.name), name: sess.name, avatar: av, isTeacher: false },
        false,
        { passageIdx: targetIdx, step: sess.step || 1, step3Tab: sess.step3Tab || '6w' }
      );
    };
  }

  function showLoginNameStep() {
    loginStepName.hidden = false;
    loginStepAvatar.hidden = true;
    loginStepTeacherPin.hidden = true;
    renderResumeBanner();
    renderLoginPicker();
  }

  function showTeacherPinStep() {
    loginStepName.hidden = true;
    loginStepAvatar.hidden = true;
    loginStepTeacherPin.hidden = false;
    teacherPinInput.value = '';
    teacherPinErr.hidden = true;
    setTimeout(() => teacherPinInput.focus(), 50);
  }

  function openAvatarStep(stuObj) {
    const prof = state.portfolio[stuObj.name];
    const currentIcon = (prof && prof.avatar) ? prof.avatar : stuObj.avatar;
    pendingStudent = {
      id: stuObj.id,
      name: stuObj.name,
      avatar: currentIcon,
      isTeacher: false
    };

    avatarTitle.textContent = `哈囉，${stuObj.name}！選一個你喜歡的頭貼吧！`;
    avatarPreviewBig.textContent = pendingStudent.avatar;
    renderAvatarGrid();

    loginStepName.hidden = true;
    loginStepAvatar.hidden = false;
  }

  function renderAvatarGrid() {
    avatarPickerGrid.innerHTML = '';
    AVATAR_CHOICES.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'avatar-opt-btn' + (pendingStudent && pendingStudent.avatar === item.icon ? ' selected' : '');
      btn.innerHTML = `
        <span class="avatar-opt-emoji">${item.icon}</span>
        <span class="avatar-opt-name">${item.label}</span>
      `;
      btn.addEventListener('click', () => {
        if (!pendingStudent) return;
        pendingStudent.avatar = item.icon;
        avatarPreviewBig.textContent = item.icon;
        renderAvatarGrid();
      });
      avatarPickerGrid.appendChild(btn);
    });
  }

  function renderLoginPicker() {
    studentPickerGrid.innerHTML = '';
    students.forEach((stu) => {
      const prof = state.portfolio[stu.name];
      const cloudSum = window._cloudSummary && window._cloudSummary[stu.name];
      const shownAvatar = (prof && prof.avatar) ? prof.avatar : (cloudSum ? cloudSum.avatar : stu.avatar);
      const localDone = prof
        ? Object.keys(prof.records || {}).filter((pid) => {
            const r = prof.records[pid];
            return r && (r.quizSubmitted || Object.keys(r.quizLatest || {}).length >= 3);
          }).length
        : 0;
      const completedCount = Math.max(localDone, cloudSum ? cloudSum.completedCount : 0);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'student-card-btn';
      btn.innerHTML = `
        <span class="stu-avatar">${shownAvatar}</span>
        <span class="stu-name bpmf">${escapeHtml(stu.name)}</span>
        <span class="stu-stat">${completedCount > 0 ? `已完成 ${completedCount} 篇` : '點名字挑頭貼'}</span>
      `;
      btn.addEventListener('click', () => {
        openAvatarStep({ id: stu.id, name: stu.name, avatar: shownAvatar });
      });
      studentPickerGrid.appendChild(btn);
    });
  }

  document.getElementById('btnBackToNames').addEventListener('click', showLoginNameStep);

  document.getElementById('btnConfirmAvatar').addEventListener('click', () => {
    if (!pendingStudent) return;
    const prof = ensureStudentProfile(pendingStudent.name, pendingStudent.avatar);
    prof.avatar = pendingStudent.avatar;
    savePortfolio();
    loginAs(pendingStudent);
  });

  function loginAs(userObj, jumpToDemo = false, restorePos = null) {
    state.currentUser = userObj;
    currentUserAvatar.textContent = userObj.avatar;
    currentUserName.textContent = userObj.isTeacher ? '教師模式' : userObj.name;

    // 學生端徹底隱藏教師後台選單！
    teacherMenuWrap.hidden = !userObj.isTeacher;
    teacherDropdown.hidden = true;

    loginOverlay.hidden = true;
    loginStepName.hidden = false;
    loginStepAvatar.hidden = true;
    loginStepTeacherPin.hidden = true;

    if (jumpToDemo) {
      state.passageIdx = 0;
      state.step = 1;
      state.step3Tab = '6w';
    } else if (restorePos) {
      state.passageIdx = restorePos.passageIdx;
      state.step = restorePos.step || 1;
      state.step3Tab = restorePos.step3Tab || '6w';
    } else {
      // 若該學生之前有未完成的最後進度，自動接續；否則從第一篇正式測驗開始
      const lastSess = loadLastSession();
      if (!userObj.isTeacher && lastSess && lastSess.name === userObj.name) {
        const idx = passages.findIndex((p) => p.id === lastSess.passageId && !p.isDemo);
        state.passageIdx = idx >= 0 ? idx : passages.findIndex((p) => !p.isDemo);
        state.step = lastSess.step || 1;
        state.step3Tab = lastSess.step3Tab || '6w';
      } else {
        const firstReal = passages.findIndex((p) => !p.isDemo);
        state.passageIdx = firstReal >= 0 ? firstReal : 0;
        state.step = 1;
        state.step3Tab = '6w';
      }
    }

    state.revealedParas = 1;
    state.activeEvidence = [];
    if (!userObj.isTeacher) {
      const prof = ensureStudentProfile(userObj.name, userObj.avatar);
      prof.avatar = userObj.avatar;
      // 檢查步驟一門檻，若尚未完成則回到步驟一
      if (state.step > 1 && !isStep1Complete()) state.step = 1;
      saveSessionState();
      logEvent(restorePos ? `從上次進度繼續（步驟${state.step}）` : `選擇頭貼 ${userObj.avatar} 進入平台`);
      pullStudentFromCloud(userObj.name);
    } else {
      // 教師登入也同步記錄使用痕跡至雲端，方便跨載具實測！
      ensureStudentProfile('教師測試紀錄', '👩‍🏫');
      logEvent('👩‍🏫 登入教師端（測試跨載具雲端同步）');
      pullStudentFromCloud('教師測試紀錄');
    }
    renderAll();
  }

  document.getElementById('btnEnterTeacher').addEventListener('click', showTeacherPinStep);
  document.getElementById('btnPinBack').addEventListener('click', showLoginNameStep);

  function verifyTeacherPin() {
    if (teacherPinInput.value.trim() === TEACHER_PIN) {
      teacherPinErr.hidden = true;
      loginAs({ id: 'teacher', name: '教師示範', avatar: '👩‍🏫', isTeacher: true }, true);
    } else {
      teacherPinErr.hidden = false;
      teacherPinInput.value = '';
      teacherPinInput.focus();
    }
  }
  document.getElementById('btnPinConfirm').addEventListener('click', verifyTeacherPin);
  teacherPinInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') verifyTeacherPin();
  });

  document.getElementById('btnEnterCustom').addEventListener('click', () => {
    const nm = customStudentName.value.trim();
    if (!nm) { alert('請先輸入姓名喔！'); return; }
    customStudentName.value = '';
    openAvatarStep({ id: 'custom_' + nm, name: nm, avatar: '⭐' });
  });

  document.getElementById('btnSwitchUser').addEventListener('click', () => {
    stopSpeaking();
    stopVoiceInput();
    showLoginNameStep();
    loginOverlay.hidden = false;
  });

  // =========================================================================
  // 頂部下拉篇章選單 + 教師設定選單
  // =========================================================================
  function renderPassageSelect() {
    passageSelect.innerHTML = '';
    const isTeacher = Boolean(state.currentUser && state.currentUser.isTeacher);
    const userProf = state.currentUser && !isTeacher
      ? state.portfolio[state.currentUser.name]
      : null;

    passages.forEach((p, idx) => {
      // 學生端不顯示「教師示範範文」
      if (!isTeacher && p.isDemo) return;

      const rec = userProf && userProf.records ? userProf.records[p.id] : null;
      const done = rec && Object.keys(rec.quizLatest || {}).length >= p.questions.length;
      const opt = document.createElement('option');
      opt.value = idx;
      const prefix = p.isDemo ? '🎓 教師示範｜' : (p.featured ? `⭐ ${p.yearLabel}｜` : `${p.yearLabel}｜`);
      opt.textContent = `${prefix}${p.shortTitle}${done ? '（✓已完成）' : ''}`;
      if (idx === state.passageIdx) opt.selected = true;
      passageSelect.appendChild(opt);
    });
  }

  passageSelect.addEventListener('change', () => {
    stopSpeaking();
    stopVoiceInput();
    state.passageIdx = Number(passageSelect.value);
    state.step = 1;
    state.step3Tab = '6w';
    state.revealedParas = 1;
    state.activeEvidence = [];
    const p = currentPassage();
    logEvent(`切換至篇章：${p.yearLabel} ${p.shortTitle}`);
    renderAll();
  });

  // 教師齒輪下拉選單
  btnTeacherMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = teacherDropdown.hidden;
    teacherDropdown.hidden = !isHidden;
    btnTeacherMenu.setAttribute('aria-expanded', String(isHidden));
  });
  document.addEventListener('click', (e) => {
    if (!teacherDropdown.hidden && !teacherDropdown.contains(e.target) && e.target !== btnTeacherMenu) {
      teacherDropdown.hidden = true;
      btnTeacherMenu.setAttribute('aria-expanded', 'false');
    }
  });

  // =========================================================================
  // 切換主步驟（強制檢查步驟一完成！）
  // =========================================================================
  function setStep(stepNum) {
    if (stepNum > 1 && !isStep1Complete()) {
      setStep(1);
      showStep1BlockedAlert();
      return;
    }
    stopSpeaking();
    stopVoiceInput();
    state.step = stepNum;
    stepPills.forEach((pill) => {
      pill.classList.toggle('active', Number(pill.dataset.step) === stepNum);
    });
    stagePanels.forEach((panel, idx) => {
      panel.classList.toggle('active', idx + 1 === stepNum);
    });

    if (stepNum === 1) renderStage1();
    else if (stepNum === 2) renderStage2();
    else if (stepNum === 3) renderStage3();

    saveSessionState();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  stepPills.forEach((pill) => {
    pill.addEventListener('click', () => setStep(Number(pill.dataset.step)));
  });

  // =========================================================================
  // 步驟一：閱讀前（猜一猜）
  // =========================================================================
  function renderStage1() {
    const p = currentPassage();
    const rec = ensureRecord(p.id);
    demoGuideBox.hidden = !(p.isDemo && state.currentUser && state.currentUser.isTeacher);
    btnShowDemoGuide.hidden = !p.isDemo;

    if (p.hasOriginalTitle) {
      s1GuideDesc.textContent = '先看標題，用說的或寫下你的猜測（兩格都完成就能進入文章喔）！';
      s1ClueBox.innerHTML = `
        <span class="clue-badge bpmf">🔎 線索：文章標題</span>
        <div class="clue-title-big bpmf">〈${escapeHtml(p.originalTitle)}〉</div>
      `;
    } else {
      const firstPara = p.paragraphs[0].sentences.join('');
      const lastPara = p.paragraphs[p.paragraphs.length - 1].sentences.join('');
      s1GuideDesc.textContent = '這篇沒有標題！先看「首段」和「最後一段」，再用說的或寫下猜測！';
      s1ClueBox.innerHTML = `
        <span class="clue-badge bpmf">🔎 無標題線索：看首段 ＋ 最後一段</span>
        <div class="clue-excerpt bpmf">【首段】${escapeHtml(firstPara)}</div>
        <div class="clue-hidden-mid bpmf">……（中間先藏起來，猜完馬上解鎖！）……</div>
        <div class="clue-excerpt bpmf">【最後一段】${escapeHtml(lastPara)}</div>
      `;
    }

    whoChips.innerHTML = '';
    p.predictWhoChips.forEach((txt) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'quick-chip bpmf' + (rec.predictWho === txt ? ' selected' : '');
      chip.textContent = txt;
      chip.addEventListener('click', () => {
        rec.predictWho = txt;
        predictWho.value = txt;
        savePortfolio();
        renderStage1Chips();
        updateStep1GateUI();
        logEvent(`步驟一預測主角：「${txt}」`);
      });
      whoChips.appendChild(chip);
    });

    whatChips.innerHTML = '';
    p.predictWhatChips.forEach((txt) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'quick-chip bpmf' + (rec.predictWhat === txt ? ' selected' : '');
      chip.textContent = txt;
      chip.addEventListener('click', () => {
        rec.predictWhat = txt;
        predictWhat.value = txt;
        savePortfolio();
        renderStage1Chips();
        updateStep1GateUI();
        logEvent(`步驟一預測事情：「${txt}」`);
      });
      whatChips.appendChild(chip);
    });

    predictWho.value = rec.predictWho || '';
    predictWhat.value = rec.predictWhat || '';
    step1Warn.hidden = true;
    updateStep1GateUI();
  }

  function renderStage1Chips() {
    const rec = ensureRecord(currentPassage().id);
    whoChips.querySelectorAll('.quick-chip').forEach((c) => {
      c.classList.toggle('selected', c.textContent === rec.predictWho);
    });
    whatChips.querySelectorAll('.quick-chip').forEach((c) => {
      c.classList.toggle('selected', c.textContent === rec.predictWhat);
    });
  }

  predictWho.addEventListener('input', () => {
    ensureRecord(currentPassage().id).predictWho = predictWho.value.trim();
    savePortfolio();
    renderStage1Chips();
    updateStep1GateUI();
  });
  predictWhat.addEventListener('input', () => {
    ensureRecord(currentPassage().id).predictWhat = predictWhat.value.trim();
    savePortfolio();
    renderStage1Chips();
    updateStep1GateUI();
  });

  document.getElementById('btnSpeakClue').addEventListener('click', () => {
    const p = currentPassage();
    if (p.hasOriginalTitle) speakText('文章標題是：' + p.originalTitle, '標題線索');
    else speakText('首段：' + p.paragraphs[0].sentences.join('') + '。最後一段：' + p.paragraphs[p.paragraphs.length - 1].sentences.join(''), '首尾段線索');
  });

  btnGoStep2.addEventListener('click', () => {
    if (!isStep1Complete()) {
      showStep1BlockedAlert();
      return;
    }
    logEvent('完成步驟一，解鎖並進入步驟二');
    setStep(2);
  });

  // =========================================================================
  // 步驟二：閱讀時（邊讀邊想，清爽單欄）
  // =========================================================================
  function annotateSentenceHtml(sentence, p) {
    const tokens = [];
    Object.keys(p.vocabGuides || {}).forEach((w) => tokens.push({ word: w, kind: 'vocab' }));
    (p.logicWords || []).forEach((item) => {
      if (!item.word.includes('……')) tokens.push({ word: item.word, kind: 'logic', meta: item });
    });
    (p.pronouns || []).forEach((item) => tokens.push({ word: item.word, kind: 'pronoun', meta: item }));
    tokens.sort((a, b) => b.word.length - a.word.length);

    const ranges = [];
    tokens.forEach((tok) => {
      const re = new RegExp(escapeRegExp(tok.word), 'g');
      let m;
      while ((m = re.exec(sentence)) !== null) {
        const start = m.index;
        const end = start + tok.word.length;
        if (!ranges.some((r) => !(end <= r.start || start >= r.end))) {
          ranges.push({ start, end, tok });
        }
      }
    });
    ranges.sort((a, b) => a.start - b.start);

    let out = '';
    let cursor = 0;
    ranges.forEach((r) => {
      if (r.start > cursor) out += escapeHtml(sentence.slice(cursor, r.start));
      const txt = escapeHtml(sentence.slice(r.start, r.end));
      if (r.tok.kind === 'vocab') out += `<span class="tok-vocab" data-vocab="${escapeHtml(r.tok.word)}">${txt}</span>`;
      else if (r.tok.kind === 'logic') out += `<span class="tok-logic" data-logic="${escapeHtml(r.tok.word)}">${txt}</span>`;
      else if (r.tok.kind === 'pronoun') out += `<span class="tok-pronoun" data-pronoun="${escapeHtml(r.tok.word)}">${txt}</span>`;
      cursor = r.end;
    });
    if (cursor < sentence.length) out += escapeHtml(sentence.slice(cursor));
    return out;
  }

  function syncToolbarClasses() {
    articlePaper.classList.toggle('circle-mode', state.circleMode);
    articlePaper.classList.toggle('show-vocab', state.showVocab);
    articlePaper.classList.toggle('show-logic', state.showLogic);
    articlePaper.classList.toggle('show-pronoun', state.showPronoun);

    toggleCircleMode.classList.toggle('active', state.circleMode);
    toggleCircleMode.setAttribute('aria-pressed', String(state.circleMode));
    toggleVocab.classList.toggle('active', state.showVocab);
    toggleLogic.classList.toggle('active', state.showLogic);
    togglePronoun.classList.toggle('active', state.showPronoun);
    toggleStepRead.classList.toggle('active', state.stepReadMode);
  }

  function showLiveBanner(text, isPronoun = false) {
    liveBannerText.textContent = text;
    liveBanner.classList.toggle('pronoun-style', isPronoun);
    liveBanner.hidden = false;
  }

  document.getElementById('btnCloseBanner').addEventListener('click', () => {
    liveBanner.hidden = true;
  });

  function getFlatSentences(p) {
    const arr = [];
    p.paragraphs.forEach((para, pIdx) => {
      para.sentences.forEach((s, sIdx) => {
        arr.push({ pIdx, sIdx, text: s });
      });
    });
    return arr;
  }

  function renderQuestionBag() {
    const p = currentPassage();
    const rec = ensureRecord(p.id);
    const items = rec.circledItems || [];
    if (items.length === 0) {
      questionBag.hidden = true;
      return;
    }
    questionBag.hidden = false;
    const askCnt = items.filter((x) => x.status === 'ask_teacher').length;
    const doneCnt = items.filter((x) => x.status === 'understood').length;
    qbTitle.textContent = `🎒 我的卡關問題袋（待問老師 ${askCnt} 題｜已想懂 ${doneCnt} 題）`;

    questionBagList.innerHTML = '';
    items.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'qb-item';
      const isAsk = item.status === 'ask_teacher';
      const detail = isAsk
        ? (item.teacherNote ? `（想問：${item.teacherNote}）` : '')
        : (item.studentGuess ? `（我想懂的意思：${item.studentGuess}）` : '');

      row.innerHTML = `
        <div class="qb-item-text bpmf">
          <span class="qb-status ${isAsk ? 'ask' : 'done'}">${isAsk ? '🙋 待問老師' : '✅ 已想懂'}</span>
          「${escapeHtml(item.text)}」${escapeHtml(detail)}
        </div>
        <div class="inline-btns">
          <button type="button" class="btn-secondary-sm" data-reopen="${idx}">🤖 再思考／修改</button>
          ${isAsk ? `<button type="button" class="btn-primary-sm" data-markdone="${idx}">✅ 問完懂了</button>` : ''}
        </div>
      `;

      row.querySelector(`[data-reopen="${idx}"]`).addEventListener('click', () => {
        openCircleModal(item.text, item.sentence, item.prevSent || '', item.nextSent || '', item);
      });
      const doneBtn = row.querySelector(`[data-markdone="${idx}"]`);
      if (doneBtn) {
        doneBtn.addEventListener('click', () => {
          item.status = 'understood';
          savePortfolio();
          logEvent(`問題袋標記已懂：「${item.text.slice(0, 18)}」`);
          renderStage2();
        });
      }
      questionBagList.appendChild(row);
    });
  }

  function renderStage2() {
    const p = currentPassage();
    const rec = ensureRecord(p.id);
    if (!rec.circledItems) rec.circledItems = [];
    const flat = getFlatSentences(p);

    s2ArticleTitle.textContent = p.displayTitle;
    if (!state.circleMode) liveBanner.hidden = true;

    let html = '';
    p.paragraphs.forEach((para, pIdx) => {
      const locked = state.stepReadMode && pIdx >= state.revealedParas;
      const sHtml = para.sentences.map((s, sIdx) => {
        const matchItem = rec.circledItems.find((x) => x.sentence === s);
        let extraCls = '';
        if (matchItem) {
          extraCls = matchItem.status === 'ask_teacher' ? ' circled-ask' : ' circled-done';
        }
        return `<span class="sent-span${extraCls}" data-pidx="${pIdx}" data-sidx="${sIdx}">${annotateSentenceHtml(s, p)}</span>`;
      }).join(p.isPoem ? '\n' : '');

      html += `
        <div class="para-block${locked ? ' locked' : ''}">
          <div class="para-head">
            <span class="para-num">${escapeHtml(para.label)}</span>
            <button type="button" class="btn-para-speak" data-pidx="${pIdx}">🔊 唸這段</button>
          </div>
          <p class="para-text bpmf${p.isPoem ? ' poem-text' : ''}">${sHtml}</p>
          <div class="para-pause">
            <button type="button" class="btn-pause-toggle bpmf" data-pause="${para.id}">💡 讀完停一下：這段發生什麼事？</button>
            <div class="pause-summary bpmf" id="pause_${para.id}">${escapeHtml(para.pauseSummary)}</div>
          </div>
        </div>
      `;
    });

    if (state.stepReadMode && state.revealedParas < p.paragraphs.length) {
      html += `<button type="button" class="step-read-next bpmf" id="btnNextPara">📖 展開第 ${state.revealedParas + 1} 段 ▼</button>`;
    }

    articlePaper.innerHTML = html;
    syncToolbarClasses();
    renderQuestionBag();

    articlePaper.querySelectorAll('.btn-para-speak').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.pidx);
        speakText(p.paragraphs[idx].sentences.join(''), p.paragraphs[idx].label);
      });
    });

    articlePaper.querySelectorAll('.btn-pause-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.pause;
        const box = document.getElementById('pause_' + pid);
        if (box) {
          box.classList.toggle('show');
          if (box.classList.contains('show') && !rec.pauseChecked.includes(pid)) {
            rec.pauseChecked.push(pid);
            logEvent(`檢視段落大意（${pid}）`);
          }
        }
      });
    });

    const btnNextPara = document.getElementById('btnNextPara');
    if (btnNextPara) {
      btnNextPara.addEventListener('click', () => {
        state.revealedParas += 1;
        renderStage2();
      });
    }

    // 點擊句子（在「🖍️ 圈不會的字詞句」模式下，點任一句或反白詞都能圈出！）
    articlePaper.querySelectorAll('.sent-span').forEach((el) => {
      el.addEventListener('click', () => {
        if (!state.circleMode) return;
        const pIdx = Number(el.dataset.pidx);
        const sIdx = Number(el.dataset.sidx);
        const flatIdx = flat.findIndex((x) => x.pIdx === pIdx && x.sIdx === sIdx);
        const sentence = p.paragraphs[pIdx].sentences[sIdx];
        const prevSent = flatIdx > 0 ? flat[flatIdx - 1].text : '';
        const nextSent = flatIdx >= 0 && flatIdx < flat.length - 1 ? flat[flatIdx + 1].text : '';

        const selText = (window.getSelection ? window.getSelection().toString().trim() : '');
        const targetText = (selText && selText.length >= 1 && sentence.includes(selText)) ? selText : sentence;
        if (window.getSelection) window.getSelection().removeAllRanges();

        const existing = rec.circledItems.find((x) => x.sentence === sentence && x.text === targetText);
        openCircleModal(targetText, sentence, prevSent, nextSent, existing || null);
      });
    });

    articlePaper.querySelectorAll('.tok-vocab').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (state.circleMode) return; // 圈不會模式時交給外層句子點擊
        if (state.showVocab) {
          e.stopPropagation();
          openVocabModal(el.dataset.vocab);
        }
      });
    });

    articlePaper.querySelectorAll('.tok-logic').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (state.circleMode) return;
        if (!state.showLogic) return;
        e.stopPropagation();
        const word = el.dataset.logic;
        const item = p.logicWords.find((x) => x.word === word);
        if (item) {
          if (!rec.logicClicked.includes(word)) rec.logicClicked.push(word);
          logEvent(`點擊邏輯詞「${word}」`);
          showLiveBanner(`🟡 邏輯詞「${item.word}」（${item.type}）➔ ${item.tip}`, false);
        }
      });
    });

    articlePaper.querySelectorAll('.tok-pronoun').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (state.circleMode) return;
        if (!state.showPronoun) return;
        e.stopPropagation();
        const word = el.dataset.pronoun;
        const item = p.pronouns.find((x) => x.word === word);
        if (item) {
          if (!rec.pronounClicked.includes(word)) rec.pronounClicked.push(word);
          logEvent(`點擊代名詞「${word}」➔ ${item.target}`);
          showLiveBanner(`🔵 代名詞「${item.word}」指的是【${item.target}】➔ ${item.tip}`, true);
        }
      });
    });
  }

  toggleCircleMode.addEventListener('click', () => {
    state.circleMode = !state.circleMode;
    syncToolbarClasses();
    if (state.circleMode) {
      showLiveBanner('🖍️ 圈不會模式已開啟！直接「點一下看不懂的句子」（或反白字詞），就會跳出 AI 提示或存進問老師清單喔！', false);
    } else {
      liveBanner.hidden = true;
    }
  });
  toggleVocab.addEventListener('click', () => { state.showVocab = !state.showVocab; syncToolbarClasses(); });
  toggleLogic.addEventListener('click', () => { state.showLogic = !state.showLogic; syncToolbarClasses(); });
  togglePronoun.addEventListener('click', () => { state.showPronoun = !state.showPronoun; syncToolbarClasses(); });
  toggleStepRead.addEventListener('click', () => { state.stepReadMode = !state.stepReadMode; state.revealedParas = 1; renderStage2(); });

  document.getElementById('btnSpeakAll').addEventListener('click', () => {
    const p = currentPassage();
    speakText(p.paragraphs.map((x) => x.sentences.join('')).join('。'), '全文朗讀');
  });
  btnStopSpeak.addEventListener('click', stopSpeaking);
  document.getElementById('btnBackStep1').addEventListener('click', () => setStep(1));
  document.getElementById('btnGoStep3').addEventListener('click', () => {
    state.step3Tab = '6w';
    logEvent('進入步驟三：六何法整理');
    setStep(3);
  });

  // =========================================================================
  // 步驟三：A 六何法（含語音輸入） / B 找證據答題
  // =========================================================================
  function setStep3Tab(tab) {
    stopVoiceInput();
    state.step3Tab = tab;
    subTab6W.classList.toggle('active', tab === '6w');
    subTabQuiz.classList.toggle('active', tab === 'quiz');
    panel6W.hidden = tab !== '6w';
    panelQuiz.hidden = tab !== 'quiz';
    if (tab === 'quiz') {
      renderQuizArticle();
      renderQuizQuestions();
      updateQuizBadge();
    }
    saveSessionState();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  subTab6W.addEventListener('click', () => setStep3Tab('6w'));
  subTabQuiz.addEventListener('click', () => setStep3Tab('quiz'));
  document.getElementById('btnGoQuiz').addEventListener('click', () => {
    logEvent('完成六何法整理，前往找證據答題');
    setStep3Tab('quiz');
  });
  document.getElementById('btnBack6W').addEventListener('click', () => setStep3Tab('6w'));

  function renderStage3() {
    const p = currentPassage();
    const rec = ensureRecord(p.id);
    if (!rec.sixWInputs) rec.sixWInputs = {};
    if (!rec.quizDraft) rec.quizDraft = {};

    quizSectionTitle.textContent = p.isDemo
      ? '🏆 示範練習：找證據答題（3 題）'
      : `🏆 ${p.yearLabel} 篩選測驗：找證據答題（第 23～25 題）`;

    // 渲染六何法左側「文章對照區」（讓學生邊寫六何法、邊看得到文章！）
    let articleHtml = '';
    p.paragraphs.forEach((para) => {
      const text = para.sentences.map((s) => escapeHtml(s)).join(p.isPoem ? '\n' : '');
      articleHtml += `<p class="${p.isPoem ? 'poem-text' : ''}">${text}</p>`;
    });
    sixWArticleBox.innerHTML = articleHtml;

    // 渲染六何法語音填寫卡片（寫完 6 格前不顯示參考解答！）
    const isTeacher = Boolean(state.currentUser && state.currentUser.isTeacher);
    sixWGrid.innerHTML = '';
    p.sixW.forEach((item, idx) => {
      const savedVal = rec.sixWInputs[item.label] || '';
      const inputId = `sixw_in_${idx}`;
      const showAns = Boolean(rec.sixWChecked);

      const card = document.createElement('div');
      card.className = 'sixw-card' + (showAns ? ' revealed' : '');
      card.innerHTML = `
        <div class="sixw-top">
          <span class="sixw-label bpmf">${item.icon} ${escapeHtml(item.label)}</span>
          <span style="font-size:0.8rem;color:${savedVal ? '#15803d' : '#94a3b8'};font-weight:800;" class="sixw-state-tag">${savedVal ? '✅ 已填寫' : '尚未填寫'}</span>
        </div>
        <div class="sixw-q bpmf">${escapeHtml(item.q)}</div>
        <div class="sixw-input-row">
          <input type="text" id="${inputId}" class="bpmf" value="${escapeHtml(savedVal)}" placeholder="看著左邊文章，按「🎤 說」講出答案..." />
          <button type="button" class="btn-mic-sm bpmf">🎤 說</button>
        </div>
        <div class="sixw-ans bpmf">✅ 參考解答：${escapeHtml(item.ans)}</div>
      `;

      const inputEl = card.querySelector('input');
      const micBtn = card.querySelector('.btn-mic-sm');
      const tagEl = card.querySelector('.sixw-state-tag');

      function updateTag() {
        const filled = Boolean(inputEl.value.trim());
        tagEl.textContent = filled ? '✅ 已填寫' : '尚未填寫';
        tagEl.style.color = filled ? '#15803d' : '#94a3b8';
      }

      inputEl.addEventListener('input', () => {
        rec.sixWInputs[item.label] = inputEl.value.trim();
        savePortfolio();
        updateTag();
        update6WGateUI();
      });

      micBtn.addEventListener('click', () => {
        startVoiceInput(micBtn, inputEl, `六何法「${item.label}」`, (val, isFinal) => {
          rec.sixWInputs[item.label] = val;
          savePortfolio();
          updateTag();
          update6WGateUI();
          if (isFinal) logEvent(`🎤 語音填寫六何法「${item.label}」：「${val}」`);
        });
      });

      sixWGrid.appendChild(card);
    });

    update6WGateUI();

    // 預測回顧
    savedPredictSummary.innerHTML = `🔄 你原本猜：主角「${escapeHtml(rec.predictWho || '—')}」／事情「${escapeHtml(rec.predictWhat || '—')}」`;
    prButtons.querySelectorAll('.pr-btn').forEach((btn) => {
      btn.classList.toggle('active', rec.predictReview === btn.dataset.val);
      btn.onclick = () => {
        rec.predictReview = btn.dataset.val;
        prButtons.querySelectorAll('.pr-btn').forEach((b) => b.classList.toggle('active', b === btn));
        logEvent(`預測修正自評：${btn.textContent.trim()}`);
      };
    });

    // 自我檢核
    selfCheckList.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
      const idx = Number(cb.dataset.chk);
      cb.checked = Boolean(rec.selfChecks && rec.selfChecks[idx]);
      cb.onchange = () => {
        rec.selfChecks[idx] = cb.checked;
        savePortfolio();
      };
    });

    setStep3Tab(state.step3Tab);
  }

  function count6WFilled() {
    const p = currentPassage();
    const rec = ensureRecord(p.id);
    return p.sixW.filter((item) => Boolean((rec.sixWInputs && rec.sixWInputs[item.label] || '').trim())).length;
  }

  function update6WGateUI() {
    const p = currentPassage();
    const rec = ensureRecord(p.id);
    const total = p.sixW.length;
    const filled = count6WFilled();
    const isTeacher = Boolean(state.currentUser && state.currentUser.isTeacher);

    sixWProgressBadge.textContent = rec.sixWChecked
      ? `✅ 已對完答案（${filled} / ${total} 格）`
      : `已完成 ${filled} / ${total} 格`;
    sixWProgressBadge.style.background = (filled === total || rec.sixWChecked) ? '#dcfce7' : '#e0e7ff';
    sixWProgressBadge.style.color = (filled === total || rec.sixWChecked) ? '#14532d' : '#3730a3';

    if (rec.sixWChecked) {
      btnCheck6W.classList.remove('locked-btn');
      btnCheck6W.textContent = '👀 參考解答已展開（可對照修改你的答案）';
      sixWWarn.hidden = true;
    } else if (filled === total) {
      btnCheck6W.classList.remove('locked-btn');
      btnCheck6W.textContent = '✅ 我全部寫完了！打開參考解答對對看';
      sixWWarn.hidden = true;
    } else if (isTeacher) {
      btnCheck6W.classList.remove('locked-btn');
      btnCheck6W.textContent = `👩‍🏫 教師示範：展開參考解答（目前填 ${filled}/${total} 格）`;
    } else {
      btnCheck6W.classList.add('locked-btn');
      btnCheck6W.textContent = `🔒 請先寫完全部 ${total} 格六何法，才能看答案（目前 ${filled}/${total} 格）`;
    }
  }

  btnCheck6W.addEventListener('click', () => {
    const p = currentPassage();
    const rec = ensureRecord(p.id);
    const isTeacher = Boolean(state.currentUser && state.currentUser.isTeacher);
    const filled = count6WFilled();

    if (!isTeacher && filled < p.sixW.length) {
      sixWWarn.textContent = `🕵️‍♂️ 還差 ${p.sixW.length - filled} 格喔！看著左邊文章，按「🎤 說」把 6 格都完成，就可以看答案了！`;
      sixWWarn.hidden = false;
      return;
    }
    rec.sixWChecked = true;
    rec.sixWRevealed = p.sixW.map((x) => x.label);
    savePortfolio();
    logEvent('完成六何法 6 格並展開參考解答對照');
    sixWGrid.querySelectorAll('.sixw-card').forEach((c) => c.classList.add('revealed'));
    sixWWarn.hidden = true;
    update6WGateUI();
  });

  document.getElementById('btnSpeak6WArticle').addEventListener('click', () => {
    const p = currentPassage();
    speakText(p.paragraphs.map((x) => x.sentences.join('')).join('。'), '六何法文章朗讀');
  });

  function renderQuizArticle() {
    const p = currentPassage();
    const rec = ensureRecord(p.id);
    const showEvidence = Boolean(rec.quizSubmitted);
    let html = '';
    p.paragraphs.forEach((para) => {
      const inner = para.sentences
        .map((s) => `<span class="sent-span${showEvidence && state.activeEvidence.includes(s) ? ' evidence-lit' : ''}">${escapeHtml(s)}</span>`)
        .join(p.isPoem ? '\n' : '');
      html += `<p class="${p.isPoem ? 'poem-text' : ''}">${inner}</p>`;
    });
    quizArticleBox.innerHTML = html;
  }

  function updateQuizBadge() {
    const p = currentPassage();
    const rec = ensureRecord(p.id);
    const total = p.questions.length;

    if (!rec.quizSubmitted) {
      const picked = Object.keys(rec.quizDraft || {}).length;
      quizScoreBadge.textContent = `已選 ${picked} / ${total} 題（未交卷）`;
      quizScoreBadge.style.background = '#e0e7ff';
      quizScoreBadge.style.color = '#3730a3';
      quizSubHint.textContent = '請先選完這 3 題的答案，再按下方「✅ 交卷對答案」看看答對幾題！';
      quizArticleHint.textContent = '📄 原文對照區（交卷後可亮出每題的綠色證據句）';

      quizSubmitBar.hidden = false;
      if (picked === total) {
        btnSubmitQuiz.classList.remove('locked-btn');
        btnSubmitQuiz.textContent = '✅ 我全部答完了！交卷對答案！';
        quizWarn.hidden = true;
      } else {
        btnSubmitQuiz.classList.add('locked-btn');
        btnSubmitQuiz.textContent = `🔒 請先答完全部 ${total} 題，才能交卷對答案（目前 ${picked}/${total} 題）`;
      }
      return;
    }

    // 已交卷：顯示真實分數與破案狀態
    let right = 0;
    p.questions.forEach((q) => { if (rec.quizLatest[q.num] === q.answer) right += 1; });
    quizSubmitBar.hidden = true;
    quizWarn.hidden = true;
    quizSubHint.textContent = '🎉 交卷完成！點每題右上角的「📌 看證據句」，可以在左邊文章看到綠色證據喔！';
    quizArticleHint.textContent = '📄 原文對照區（綠色亮起的就是支持答案的證據句！）';

    if (right === total) {
      quizScoreBadge.textContent = `🏆 全對破案（${right}/${total}）`;
      quizScoreBadge.style.background = '#dcfce7';
      quizScoreBadge.style.color = '#14532d';
    } else {
      quizScoreBadge.textContent = `已交卷｜答對 ${right} / ${total} 題`;
      quizScoreBadge.style.background = '#fef9c3';
      quizScoreBadge.style.color = '#854d0e';
    }
    renderPassageSelect();
  }

  function renderQuizQuestions() {
    const p = currentPassage();
    const rec = ensureRecord(p.id);
    if (!rec.quizDraft) rec.quizDraft = {};
    const submitted = Boolean(rec.quizSubmitted);
    quizQuestionsBox.innerHTML = '';

    p.questions.forEach((q) => {
      const draftChoice = rec.quizDraft[q.num];
      const finalChoice = rec.quizLatest[q.num];
      const isCorrect = submitted && finalChoice === q.answer;

      const card = document.createElement('div');
      card.className = 'q-card';

      const optsHtml = q.options.map((opt, oIdx) => {
        let cls = 'q-opt bpmf';
        if (!submitted) {
          if (draftChoice === oIdx) cls += ' selected';
        } else {
          if (oIdx === q.answer) cls += ' correct';
          else if (oIdx === finalChoice) cls += ' wrong';
        }
        return `<button type="button" class="${cls}" data-o="${oIdx}" ${submitted ? 'disabled' : ''}>${escapeHtml(opt)}</button>`;
      }).join('');

      card.innerHTML = `
        <div class="q-top">
          <h4 class="q-title bpmf">第 ${q.num} 題：${escapeHtml(q.stem)}</h4>
          ${submitted ? '<button type="button" class="btn-clue-ev">📌 看證據句</button>' : ''}
        </div>
        <div class="q-options">${optsHtml}</div>
        <div class="q-feedback bpmf${submitted ? ' show ' + (isCorrect ? 'ok' : 'no') : ''}">
          ${submitted
            ? (isCorrect
                ? `🎉 答對了！<br>📌 ${escapeHtml(q.explain)}`
                : `💡 再看看左邊綠色證據句！正解是 ${escapeHtml(q.options[q.answer])}。<br>📌 ${escapeHtml(q.explain)}`)
            : ''}
        </div>
      `;

      const evBtn = card.querySelector('.btn-clue-ev');
      if (evBtn) {
        evBtn.addEventListener('click', () => {
          state.activeEvidence = q.evidence;
          renderQuizArticle();
        });
      }

      if (!submitted) {
        card.querySelectorAll('.q-opt').forEach((btn) => {
          btn.addEventListener('click', () => {
            const oIdx = Number(btn.dataset.o);
            rec.quizDraft[q.num] = oIdx;
            savePortfolio();
            renderQuizQuestions();
            updateQuizBadge();
          });
        });
      }

      quizQuestionsBox.appendChild(card);
    });
  }

  btnSubmitQuiz.addEventListener('click', () => {
    const p = currentPassage();
    const rec = ensureRecord(p.id);
    const missing = p.questions.filter((q) => rec.quizDraft[q.num] === undefined);

    if (missing.length > 0) {
      const nums = missing.map((q) => `第 ${q.num} 題`).join('、');
      quizWarn.textContent = `🕵️‍♂️ 還有題目沒選完喔！（${nums}）全部答完再一起交卷對答案！`;
      quizWarn.hidden = false;
      return;
    }

    rec.quizSubmitted = true;
    let rightCnt = 0;
    p.questions.forEach((q) => {
      const chosen = rec.quizDraft[q.num];
      const ok = chosen === q.answer;
      if (ok) rightCnt += 1;
      rec.quizLatest[q.num] = chosen;
      if (rec.quizFirstTry[q.num] === undefined) {
        rec.quizFirstTry[q.num] = {
          chosenIdx: chosen,
          chosenNum: chosen + 1,
          correct: ok,
          usedEvidenceBefore: false
        };
      }
    });

    state.activeEvidence = p.questions[0].evidence;
    savePortfolio();
    logEvent(`完成 3 題並交卷對答案（答對 ${rightCnt} / ${p.questions.length} 題）`);
    renderQuizArticle();
    renderQuizQuestions();
    updateQuizBadge();
  });

  document.getElementById('btnSpeakQuizArticle').addEventListener('click', () => {
    const p = currentPassage();
    speakText(p.paragraphs.map((x) => x.sentences.join('')).join('。'), '測驗原文');
  });
  document.getElementById('btnBackStep2').addEventListener('click', () => setStep(2));
  document.getElementById('btnNextPassage').addEventListener('click', () => {
    stopSpeaking();
    stopVoiceInput();
    const isTeacher = Boolean(state.currentUser && state.currentUser.isTeacher);
    let nextIdx = (state.passageIdx + 1) % passages.length;
    if (!isTeacher && passages[nextIdx] && passages[nextIdx].isDemo) {
      nextIdx = (nextIdx + 1) % passages.length;
    }
    state.passageIdx = nextIdx;
    state.step = 1;
    state.step3Tab = '6w';
    state.revealedParas = 1;
    state.activeEvidence = [];
    renderAll();
  });

  // =========================================================================
  // 彈窗：卡關流程圖 ＋ 難詞六步驟 ＋ 教師學習歷程後台
  // =========================================================================
  function openModal(el) { el.hidden = false; }
  function closeModal(el) { el.hidden = true; }

  function renderRescueMethod(cat) {
    const m = rescueMethods[cat];
    if (!m) return;
    rescueMethodDisplay.innerHTML = `<h4 class="bpmf" style="margin:0 0 8px;">${escapeHtml(m.title)}</h4>${m.html}`;
  }

  document.getElementById('btnOpenRescue').addEventListener('click', () => {
    ensureRecord(currentPassage().id).rescueOpened.push('open');
    logEvent('開啟「🆘 卡關了」解決流程圖');
    openModal(rescueModal);
  });

  rescueCatGrid.querySelectorAll('.cat-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      rescueCatGrid.querySelectorAll('.cat-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const cat = btn.dataset.cat;
      ensureRecord(currentPassage().id).rescueOpened.push(cat);
      logEvent(`卡關分類選擇：${cat}`);
      renderRescueMethod(cat);
    });
  });

  function openVocabModal(word) {
    const p = currentPassage();
    const g = p.vocabGuides && p.vocabGuides[word];
    if (!g) return;

    const rec = ensureRecord(p.id);
    let entry = rec.vocabOpened.find((v) => v.word === word);
    if (!entry) {
      entry = { word, maxStep: 1 };
      rec.vocabOpened.push(entry);
    }
    logEvent(`點開難詞「${word}」圈拆看猜代驗`);

    vocabTitle.textContent = `拆解卡關詞：「${g.word}」`;
    const steps = [
      { code: '① 圈', name: '圈出看不懂的詞', text: g.circle },
      { code: '② 拆', name: '找認識的字或部首', text: g.split },
      { code: '③ 看', name: '看看上下文線索', text: g.context },
      { code: '④ 猜', name: '猜一個可能的意思', text: g.guess },
      { code: '⑤ 代', name: '放回句子讀一次', text: g.replace },
      { code: '⑥ 驗', name: '合理嗎？', text: g.verify }
    ];

    vocabStepsList.innerHTML = '';
    steps.forEach((st, idx) => {
      const card = document.createElement('div');
      card.className = 'vstep-card' + (idx === 0 ? ' open' : '');
      card.innerHTML = `
        <div class="vstep-head bpmf">
          <span>${st.code}｜${st.name}</span>
          <span class="vstep-arrow">${idx === 0 ? '▼' : '▶ 點一下'}</span>
        </div>
        <div class="vstep-content bpmf">${escapeHtml(st.text)}</div>
      `;
      card.addEventListener('click', () => {
        card.classList.toggle('open');
        const arrow = card.querySelector('.vstep-arrow');
        arrow.textContent = card.classList.contains('open') ? '▼' : '▶ 點一下';
        if (card.classList.contains('open') && idx + 1 > entry.maxStep) {
          entry.maxStep = idx + 1;
          savePortfolio();
        }
      });
      vocabStepsList.appendChild(card);
    });
    openModal(vocabModal);
  }

  document.getElementById('btnRevealAllVocab').addEventListener('click', () => {
    vocabStepsList.querySelectorAll('.vstep-card').forEach((c) => {
      c.classList.add('open');
      c.querySelector('.vstep-arrow').textContent = '▼';
    });
  });

  // =========================================================================
  // 學生自圈「不會的字詞句」➔ AI 蘇格拉底引導（絕不直接給答案）或 問老師清單
  // =========================================================================
  function buildSocraticQuestions(targetText, sentence, p) {
    // 1. 優先使用該句專屬設計的蘇格拉底引導提問
    if (p.sentenceGuides && p.sentenceGuides[sentence]) {
      return [p.sentenceGuides[sentence].q1, p.sentenceGuides[sentence].q2];
    }
    // 2. 若學生圈的是單一難詞（長度 <= 4）
    if (targetText.length <= 4) {
      return [
        `先把「${targetText}」拆開看看，裡面有沒有你認識的字或部首（例如水部、木部、心部、口部）？`,
        `回頭讀一讀這句話的前一句和後一句，猜猜看把哪個簡單的意思放進去，整句會變通順？`
      ];
    }
    // 3. 若句子有比喻或擬人（「像、好像、笑著、說」）
    if (/[像似彷彿]|笑著|泡沫|蓮蓬頭/.test(targetText)) {
      return [
        '這句話好像把東西比喻成別的樣子！它真的是寫的那樣嗎？對照前一句，其實是在形容哪一個東西？',
        '閉上眼睛想一想這個畫面，作者為什麼要用這種說法來形容它呢？'
      ];
    }
    // 4. 若句子有代名詞或轉折／因果
    if (/[他她牠它這那]|因為|所以|但是|卻|還是|原來/.test(targetText)) {
      return [
        '找找看這句話裡有沒有「他／牠／它／這／那」，或是「因為／但是／原來」？它們把這句和哪一句連起來了？',
        '先找出這句話的主角是誰，再對照前一句和後一句，想想看主角為什麼這樣做？'
      ];
    }
    // 5. 通用跨句推論引導
    return [
      '先把長句子在逗號的地方切開慢慢讀：這句話的主角是誰？他做了什麼動作？',
      '對照上面框框裡的「前一句」和「後一句」，這句話跟前後發生了什麼關係？'
    ];
  }

  function setCirclePlanTab(plan) {
    btnPlanAI.classList.toggle('active', plan === 'ai');
    btnPlanTeacher.classList.toggle('active', plan === 'teacher');
    circlePanelAI.hidden = plan !== 'ai';
    circlePanelTeacher.hidden = plan !== 'teacher';
  }

  function openCircleModal(targetText, sentence, prevSent, nextSent, existingItem = null) {
    const p = currentPassage();
    activeCircleCtx = { targetText, sentence, prevSent, nextSent, existingItem };

    circledTargetText.textContent = `「${targetText}」`;

    let ctxHtml = '';
    if (prevSent) ctxHtml += `<div>⬅️ <b>前一句</b>：${escapeHtml(prevSent)}</div>`;
    if (targetText !== sentence) ctxHtml += `<div>📍 <b>所在整句</b>：${escapeHtml(sentence)}</div>`;
    if (nextSent) ctxHtml += `<div>➡️ <b>後一句</b>：${escapeHtml(nextSent)}</div>`;
    if (!ctxHtml) ctxHtml = '<div>📍 這已經是這篇文章的第一句囉，試著抓主角和動作！</div>';
    circledContextBox.innerHTML = ctxHtml;

    const [q1, q2] = buildSocraticQuestions(targetText, sentence, p);
    socraticQuestionsBox.innerHTML = `
      <div class="socratic-card bpmf">
        <span class="socratic-step-tag">🤖 小偵探引導 1｜看前後文找線索</span>
        <div>${escapeHtml(q1)}</div>
      </div>
      <div class="socratic-card bpmf">
        <span class="socratic-step-tag">🤖 小偵探引導 2｜自己推推看（不直接給答案喔！）</span>
        <div>${escapeHtml(q2)}</div>
      </div>
    `;

    circleGuessInput.value = existingItem ? (existingItem.studentGuess || '') : '';
    teacherNoteInput.value = existingItem ? (existingItem.teacherNote || '') : '';

    // 若教師有在後台設定 Gemini API Key，顯示進階即時 AI 引導按鈕
    const hasKey = Boolean(localStorage.getItem('yc_gemini_api_key'));
    aiExtraRow.hidden = !hasKey;
    aiLiveHintBox.hidden = true;
    aiLiveHintBox.textContent = '';

    setCirclePlanTab(existingItem && existingItem.status === 'ask_teacher' ? 'teacher' : 'ai');
    openModal(circleModal);
  }

  function saveCircledRecord(status) {
    if (!activeCircleCtx) return;
    const p = currentPassage();
    const rec = ensureRecord(p.id);
    if (!rec.circledItems) rec.circledItems = [];

    const guess = circleGuessInput.value.trim();
    const note = teacherNoteInput.value.trim();

    let item = rec.circledItems.find(
      (x) => x.sentence === activeCircleCtx.sentence && x.text === activeCircleCtx.targetText
    );
    if (!item) {
      item = {
        text: activeCircleCtx.targetText,
        sentence: activeCircleCtx.sentence,
        prevSent: activeCircleCtx.prevSent,
        nextSent: activeCircleCtx.nextSent,
        status,
        studentGuess: guess,
        teacherNote: note,
        time: nowTimeStr()
      };
      rec.circledItems.push(item);
    } else {
      item.status = status;
      if (guess) item.studentGuess = guess;
      if (note) item.teacherNote = note;
      item.time = nowTimeStr();
    }

    savePortfolio();
    const shortTxt = activeCircleCtx.targetText.slice(0, 16);
    if (status === 'ask_teacher') {
      logEvent(`🖍️ 自圈不懂放進「問老師清單」：「${shortTxt}」${note ? '（' + note + '）' : ''}`);
    } else {
      logEvent(`🖍️ 自圈不懂並經引導想懂：「${shortTxt}」${guess ? '（猜：' + guess + '）' : ''}`);
    }
    closeModal(circleModal);
    renderStage2();
  }

  btnPlanAI.addEventListener('click', () => setCirclePlanTab('ai'));
  btnPlanTeacher.addEventListener('click', () => setCirclePlanTab('teacher'));
  document.getElementById('btnMarkUnderstood').addEventListener('click', () => saveCircledRecord('understood'));
  document.getElementById('btnStillAskTeacher').addEventListener('click', () => saveCircledRecord('ask_teacher'));
  document.getElementById('btnSaveForTeacher').addEventListener('click', () => saveCircledRecord('ask_teacher'));

  // 彈窗內兩顆語音輸入按鈕
  document.getElementById('btnCircleGuessMic').addEventListener('click', function () {
    startVoiceInput(this, circleGuessInput, '我猜這句話的意思', null);
  });
  document.getElementById('btnTeacherNoteMic').addEventListener('click', function () {
    startVoiceInput(this, teacherNoteInput, '想問老師的話', null);
  });

  // 選填進階 AI 引導（教師自行在瀏覽器填入 Gemini API Key 時才啟用，絕不洩漏在程式碼中）
  document.getElementById('btnAiKeyConfig').addEventListener('click', () => {
    teacherDropdown.hidden = true;
    const cur = localStorage.getItem('yc_gemini_api_key') || '';
    const input = prompt(
      '【選填】若想開啟即時 AI 蘇格拉底加碼提問，可貼入 Gemini API Key（僅存於您這台電腦瀏覽器，不會上傳 GitHub；留空按確定即可關閉，系統預設已內建免 Key 蘇格拉底引導！）：',
      cur
    );
    if (input === null) return;
    if (input.trim()) {
      localStorage.setItem('yc_gemini_api_key', input.trim());
      alert('已啟用進階即時 AI 蘇格拉底引導！');
    } else {
      localStorage.removeItem('yc_gemini_api_key');
      alert('已清除 API Key，回復使用內建免 Key 蘇格拉底引導。');
    }
  });

  document.getElementById('btnAskMoreHint').addEventListener('click', async () => {
    const key = localStorage.getItem('yc_gemini_api_key');
    if (!key || !activeCircleCtx) return;
    aiLiveHintBox.hidden = false;
    aiLiveHintBox.textContent = '🤖 AI 小偵探正在想一個好問題引導你……';
    try {
      const promptText = `你是台灣國小三年級國語學習扶助的溫柔閱讀小偵探導師。
規則：絕對不可以把句子或詞語的標準答案直接告訴學生！請用簡單親切的繁體中文，只提出 1 到 2 個簡短的生活化引導問題（45字以內），引導學生對照前後文自己推測意思。
學生圈出不懂的地方：「${activeCircleCtx.targetText}」
前一句：「${activeCircleCtx.prevSent || '無'}」
所在整句：「${activeCircleCtx.sentence}」
後一句：「${activeCircleCtx.nextSent || '無'}」
學生目前的猜測：「${circleGuessInput.value.trim() || '還沒猜'}」`;

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: promptText }] }] })
        }
      );
      const data = await res.json();
      const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      aiLiveHintBox.textContent = reply ? `🤖 AI 小偵探問你：${reply.trim()}` : '🤖 試著把前後兩句再一起慢慢唸一次，看看主角發生了什麼事喔！';
    } catch (e) {
      aiLiveHintBox.textContent = '🤖 目前網路忙碌，先照上面兩個小偵探引導對照前後文想想看喔！';
    }
  });

  // =========================================================================
  // 教師學習歷程後台（含語音填寫之六何法內容與 CSV 匯出）
  // =========================================================================
  function renderPortfolioModal(autoPull = true) {
    const names = Object.keys(state.portfolio);
    const prevSel = pfStudentFilter.value || 'ALL';
    pfStudentFilter.innerHTML = `<option value="ALL">全部學生（${names.length} 人）</option>`;
    names.forEach((n) => {
      const opt = document.createElement('option');
      opt.value = n;
      opt.textContent = n;
      pfStudentFilter.appendChild(opt);
    });
    if (names.includes(prevSel)) pfStudentFilter.value = prevSel;
    renderPortfolioTable();
    if (autoPull) pullAllFromCloudForTeacher();
  }

  function renderPortfolioTable() {
    const filterName = pfStudentFilter.value || 'ALL';
    const names = filterName === 'ALL' ? Object.keys(state.portfolio) : [filterName];
    pfTableBody.innerHTML = '';
    const allEvents = [];
    let rowCount = 0;

    names.forEach((stuName) => {
      const prof = state.portfolio[stuName];
      if (!prof) return;
      (prof.timeline || []).forEach((ev) => allEvents.push(ev));

      Object.keys(prof.records || {}).forEach((pid) => {
        const rec = prof.records[pid];
        const pObj = passages.find((x) => x.id === pid);
        const pName = pObj ? `${pObj.yearLabel} ${pObj.shortTitle}` : pid;
        const totalQ = pObj ? pObj.questions.length : 3;

        const sixWEntries = Object.entries(rec.sixWInputs || {}).filter(([, v]) => v);
        const sixWStr = sixWEntries.length
          ? sixWEntries.map(([k, v]) => `${k.split(' ')[0]}:${v}`).join('；')
          : '—';

        const vocabStr = (rec.vocabOpened || []).length
          ? rec.vocabOpened.map((v) => `${v.word}(第${v.maxStep}步)`).join('、')
          : '無';

        const circledList = rec.circledItems || [];
        const circledSummary = circledList.length
          ? circledList.map((c) => `${c.status === 'ask_teacher' ? '🙋問師' : '✅已懂'}:${c.text.slice(0, 12)}${c.studentGuess ? '(' + c.studentGuess + ')' : ''}`).join('；')
          : '無';

        const qNums = pObj ? pObj.questions.map((q) => q.num) : [23, 24, 25];
        let rCnt = 0;
        let aCnt = 0;
        const qDetail = qNums.map((qn) => {
          const ft = rec.quizFirstTry && rec.quizFirstTry[qn];
          if (!ft) return `Q${qn}:未答`;
          aCnt += 1;
          if (ft.correct) rCnt += 1;
          return `Q${qn}:(${ft.chosenNum})${ft.correct ? '✓' : '✗'}`;
        }).join(' / ');

        const rateHtml = aCnt > 0
          ? `<span class="${rCnt === totalQ ? 'pf-badge-ok' : 'pf-badge-mid'}">${Math.round((rCnt / aCnt) * 100)}% (${rCnt}/${aCnt})</span>`
          : '—';

        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td><b>${escapeHtml(prof.avatar || '')} ${escapeHtml(stuName)}</b></td>
          <td>${escapeHtml(pName)}</td>
          <td>主角：${escapeHtml(rec.predictWho || '—')}<br>事：${escapeHtml(rec.predictWhat || '—')}</td>
          <td>${escapeHtml(sixWStr)}</td>
          <td>查詞：${escapeHtml(vocabStr)}<br>自圈：${escapeHtml(circledSummary)}<br>卡關：${(rec.rescueOpened || []).length}次｜語音：${rec.voiceInputCount || 0}次</td>
          <td>${escapeHtml(qDetail)}</td>
          <td>${rateHtml}</td>
          <td style="white-space:nowrap;">${escapeHtml(rec.lastActiveAt || '')}</td>
        `;
        pfTableBody.appendChild(tr);
        rowCount += 1;
      });
    });

    if (rowCount === 0) {
      pfTableBody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#64748b;padding:24px;">目前尚無學生學習紀錄，學生選擇名字進入操作後會自動記錄在這裡！</td></tr>';
    }

    allEvents.sort((a, b) => String(b.time).localeCompare(String(a.time)));
    pfTimelineList.innerHTML = '';
    if (allEvents.length === 0) {
      pfTimelineList.innerHTML = '<li style="color:#64748b;">尚無詳細操作紀錄</li>';
    } else {
      allEvents.slice(0, 30).forEach((ev) => {
        const li = document.createElement('li');
        li.textContent = `[${ev.time}] ${ev.student}｜${ev.passage}（${ev.step}）➔ ${ev.action}`;
        pfTimelineList.appendChild(li);
      });
    }
  }

  function exportPortfolioCSV() {
    const headers = [
      '學生姓名', '篇章', '進入時間', '最後更新',
      '步驟一_預測主角', '步驟一_預測事情', '步驟三_六何法學生填寫內容',
      '步驟二_自圈卡關字詞句(待問老師/已想懂)', '步驟二_查詞清單', '開啟卡關次數', '使用語音輸入次數', '使用語音朗讀次數',
      '測驗_首答明細', '首次答對題數', '已答題數', '首次正確率(%)'
    ];
    const rows = [headers];

    Object.keys(state.portfolio).forEach((stuName) => {
      const prof = state.portfolio[stuName];
      Object.keys(prof.records || {}).forEach((pid) => {
        const rec = prof.records[pid];
        const pObj = passages.find((x) => x.id === pid);
        const pName = pObj ? `${pObj.yearLabel}_${pObj.shortTitle}` : pid;
        const qNums = pObj ? pObj.questions.map((q) => q.num) : [23, 24, 25];
        let rCnt = 0; let aCnt = 0;
        const qStr = qNums.map((qn) => {
          const ft = rec.quizFirstTry && rec.quizFirstTry[qn];
          if (!ft) return `Q${qn}:未答`;
          aCnt += 1; if (ft.correct) rCnt += 1;
          return `Q${qn}:選(${ft.chosenNum})${ft.correct ? '對' : '錯'}`;
        }).join(' ; ');
        const rate = aCnt > 0 ? ((rCnt / aCnt) * 100).toFixed(1) + '%' : '';
        const sixWStr = Object.entries(rec.sixWInputs || {}).filter(([, v]) => v).map(([k, v]) => `${k}:${v}`).join(' | ');
        const circledStr = (rec.circledItems || []).map((c) => `${c.status === 'ask_teacher' ? '[待問老師]' : '[已想懂]'}${c.text}${c.studentGuess ? '(猜:' + c.studentGuess + ')' : ''}${c.teacherNote ? '(問:' + c.teacherNote + ')' : ''}`).join(' | ');
        const vocabStr = (rec.vocabOpened || []).map((v) => `${v.word}(第${v.maxStep}步)`).join('、');

        rows.push([
          stuName, pName, rec.enteredAt || '', rec.lastActiveAt || '',
          rec.predictWho || '', rec.predictWhat || '', sixWStr,
          circledStr, vocabStr, (rec.rescueOpened || []).length, rec.voiceInputCount || 0, rec.ttsCount || 0,
          qStr, rCnt, aCnt, rate
        ]);
      });
    });

    const csv = '\uFEFF' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `鹽埕國小_閱讀三步驟學習歷程_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // =========================================================================
  // 教師設定選單事件
  // =========================================================================
  function applyFontSize() {
    const f = FONT_SIZES[state.fontLevel];
    document.documentElement.style.setProperty('--article-size', f.val);
    document.getElementById('fontLabel').textContent = f.label;
  }

  btnToggleZhuyin.addEventListener('click', () => {
    state.zhuyinOn = !state.zhuyinOn;
    document.body.classList.toggle('zhuyin-on', state.zhuyinOn);
    btnToggleZhuyin.textContent = state.zhuyinOn ? '🔤 注音字體：已開啟' : '🔤 注音字體：已關閉';
  });
  document.getElementById('btnFontDec').addEventListener('click', () => {
    state.fontLevel = Math.max(0, state.fontLevel - 1);
    applyFontSize();
  });
  document.getElementById('btnFontInc').addEventListener('click', () => {
    state.fontLevel = Math.min(FONT_SIZES.length - 1, state.fontLevel + 1);
    applyFontSize();
  });
  document.getElementById('btnOpenPortfolio').addEventListener('click', () => {
    teacherDropdown.hidden = true;
    renderPortfolioModal(true);
    openModal(portfolioModal);
  });
  document.getElementById('btnSyncCloudNow').addEventListener('click', () => {
    pullAllFromCloudForTeacher();
  });
  btnShowDemoGuide.addEventListener('click', () => {
    teacherDropdown.hidden = true;
    demoGuideBox.hidden = !demoGuideBox.hidden;
  });
  document.getElementById('btnCloseDemoGuide').addEventListener('click', () => {
    demoGuideBox.hidden = true;
  });

  pfStudentFilter.addEventListener('change', renderPortfolioTable);
  document.getElementById('btnExportCSV').addEventListener('click', exportPortfolioCSV);
  document.getElementById('btnExportJSON').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state.portfolio, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `閱讀三步驟學習歷程備份_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
  document.getElementById('inputImportJSON').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = JSON.parse(reader.result);
        Object.keys(imported).forEach((stu) => {
          if (!state.portfolio[stu]) state.portfolio[stu] = imported[stu];
          else {
            state.portfolio[stu].records = Object.assign({}, state.portfolio[stu].records, imported[stu].records || {});
            state.portfolio[stu].timeline = (state.portfolio[stu].timeline || []).concat(imported[stu].timeline || []).slice(0, 200);
          }
        });
        savePortfolio();
        renderPortfolioModal();
        alert('已成功合併匯入平板紀錄！');
      } catch (err) {
        alert('檔案格式錯誤。');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });
  document.getElementById('btnClearLogs').addEventListener('click', async () => {
    const sel = pfStudentFilter.value || 'ALL';
    if (sel !== 'ALL') {
      if (!confirm(`確定要刪除「${sel}」在本機與雲端的紀錄嗎？（其他學生紀錄不會受影響）`)) return;
      delete state.portfolio[sel];
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.portfolio)); } catch (e) {}
      idbSet(STORAGE_KEY, state.portfolio);
      try {
        await fetch(`${getCloudApiUrl()}?pin=${encodeURIComponent(TEACHER_PIN)}&student=${encodeURIComponent(sel)}`, { method: 'DELETE' });
      } catch (e) {}
      renderPortfolioModal(false);
      renderPassageSelect();
      return;
    }
    if (confirm('確定要清空本機所有暫存紀錄嗎？（註：若只要清除單筆測試紀錄，請先在左側「篩選學生」選擇「教師測試紀錄」再按清空喔！）')) {
      state.portfolio = {};
      try {
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(SESSION_KEY);
      } catch (e) {}
      idbSet(STORAGE_KEY, {});
      idbSet(SESSION_KEY, null);
      renderPortfolioModal(false);
      renderResumeBanner();
      renderPassageSelect();
    }
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.close);
      if (target) closeModal(target);
    });
  });
  [rescueModal, vocabModal, circleModal, portfolioModal].forEach((m) => {
    m.addEventListener('click', (e) => { if (e.target === m) closeModal(m); });
  });

  // =========================================================================
  // 課堂投影 QR Code 產生器（優先使用高解析 Canvas，無縫備援外部 QR 圖）
  // =========================================================================
  const qrModal = document.getElementById('qrModal');
  const qrStage = document.getElementById('qrStage');
  const qrUrlInput = document.getElementById('qrUrlInput');
  const DEFAULT_LIVE_URL = 'https://ch602325-coder.github.io/reading-detective-3steps/';

  function getDefaultQRUrl() {
    const href = window.location.href.split('#')[0].split('?')[0];
    if (href.startsWith('https://') && !href.includes('localhost') && !href.includes('127.0.0.1')) {
      return href;
    }
    return DEFAULT_LIVE_URL;
  }

  function renderQRCode(urlText) {
    const cleanUrl = (urlText || '').trim() || DEFAULT_LIVE_URL;
    qrUrlInput.value = cleanUrl;
    qrStage.innerHTML = '';

    if (typeof window.qrcode === 'function') {
      try {
        const qr = window.qrcode(0, 'M');
        qr.addData(cleanUrl);
        qr.make();
        const count = qr.getModuleCount();
        const size = 280;
        const margin = 12;
        const cell = (size - margin * 2) / count;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = '#0f172a';
        for (let r = 0; r < count; r++) {
          for (let c = 0; c < count; c++) {
            if (qr.isDark(r, c)) {
              ctx.fillRect(
                Math.round(margin + c * cell),
                Math.round(margin + r * cell),
                Math.ceil(cell),
                Math.ceil(cell)
              );
            }
          }
        }
        qrStage.appendChild(canvas);
        return;
      } catch (e) {
        console.warn('本地 QR 繪製失敗，改用備援圖片', e);
      }
    }

    const img = document.createElement('img');
    img.alt = '平台進入 QR Code';
    img.src = `https://api.qrserver.com/v1/create-qr-code/?size=280x280&margin=12&data=${encodeURIComponent(cleanUrl)}`;
    qrStage.appendChild(img);
  }

  function openQRModal() {
    teacherDropdown.hidden = true;
    renderQRCode(qrUrlInput.value.trim() || getDefaultQRUrl());
    openModal(qrModal);
  }

  document.getElementById('btnOpenQRLogin').addEventListener('click', openQRModal);
  document.getElementById('btnOpenQRTop').addEventListener('click', openQRModal);
  document.getElementById('btnOpenQRMenu').addEventListener('click', openQRModal);
  document.getElementById('btnUpdateQR').addEventListener('click', () => renderQRCode(qrUrlInput.value));
  document.getElementById('btnCopyQRUrl').addEventListener('click', () => {
    const val = qrUrlInput.value.trim();
    if (navigator.clipboard && val) {
      navigator.clipboard.writeText(val).then(() => alert('已複製網址：' + val));
    } else {
      qrUrlInput.select();
      document.execCommand('copy');
      alert('已複製網址！');
    }
  });
  document.getElementById('btnDownloadQR').addEventListener('click', () => {
    const canvas = qrStage.querySelector('canvas');
    if (canvas) {
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = '漢字小偵探_閱讀三步驟_QRCode.png';
      a.click();
    } else {
      window.open(qrStage.querySelector('img')?.src || DEFAULT_LIVE_URL, '_blank');
    }
  });
  qrModal.addEventListener('click', (e) => { if (e.target === qrModal) closeModal(qrModal); });

  function renderAll() {
    renderPassageSelect();
    renderStage1();
    setStep(state.step);
  }

  const btnCloudCfg = document.getElementById('btnCloudSyncConfig');
  if (btnCloudCfg) {
    btnCloudCfg.addEventListener('click', () => {
      teacherDropdown.hidden = true;
      alert('本平台已自動啟用雲端資料庫跨載具同步，不需要手動設定喔！');
    });
  }

  // 初始化時：先從雲端拉取學生完成摘要；若本機空白則從 IndexedDB 復原！
  applyFontSize();
  renderRescueMethod('word');
  showLoginNameStep();
  renderAll();
  pullCloudSummary();

  if (Object.keys(state.portfolio).length === 0) {
    idbGet(STORAGE_KEY).then((backup) => {
      if (backup && Object.keys(backup).length > 0) {
        state.portfolio = backup;
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(backup)); } catch (e) {}
        renderResumeBanner();
        renderLoginPicker();
      }
    });
  }
  if (!loadLastSession()) {
    idbGet(SESSION_KEY).then((sess) => {
      if (sess && sess.name) {
        try { localStorage.setItem(SESSION_KEY, JSON.stringify(sess)); } catch (e) {}
        renderResumeBanner();
      }
    });
  }
})();
