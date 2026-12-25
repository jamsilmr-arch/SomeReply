// Signal Note UI 연결. 상대 메시지·대화 맥락·캡처·상대 취향은 저장하지 않고,
// 설정과 방문 식당 기록(상대 정보 없음)만 localStorage에 유지한다.
(function () {
  'use strict';
  var core = window.SomeReplyCore;
  var RULES = window.SomeReplyRules || [];
  // v7에서도 키를 바꾸지 않는다. 기존 사용자의 설정·API 키가 그대로 유지돼야 한다.
  var STORAGE_KEY = 'someReply.settings.v1';
  // 방문 기록은 설정과 분리된 키에 저장한다. 기존 설정·API 키를 건드리지 않는다.
  var VISITS_KEY = 'someReply.visits.v1';

  var defaults = {
    provider: 'claude',
    apiKey: '',
    models: {
      claude: core.DEFAULT_MODELS.claude,
      openai: core.DEFAULT_MODELS.openai,
      custom: core.DEFAULT_MODELS.custom
    },
    baseUrl: '',
    stage: '썸 초반',
    purpose: '대화 이어가기',
    tone: '존댓말',
    laugh: '가끔',
    length: '보통',
    situation: '첫 연락',
    budget: '3~5만원',
    mood: '가볍게',
    courseFoods: [],
    coursePlace: ''
  };

  function loadSettings() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return JSON.parse(JSON.stringify(defaults));
      var saved = JSON.parse(raw);
      var merged = JSON.parse(JSON.stringify(defaults));
      Object.keys(defaults).forEach(function (k) {
        if (k === 'models') {
          if (saved.models) {
            Object.keys(defaults.models).forEach(function (p) {
              if (typeof saved.models[p] === 'string') merged.models[p] = saved.models[p];
            });
          }
        } else if (k === 'courseFoods') {
          merged.courseFoods = core.normalizeFoodSelection(saved.courseFoods);
        } else if (typeof saved[k] === 'string') {
          merged[k] = saved[k];
        }
      });
      return merged;
    } catch (e) {
      return JSON.parse(JSON.stringify(defaults));
    }
  }

  var settings = loadSettings();
  // 캡처는 메모리에만 둔다. [{ dataUrl, mediaType, data }]
  var captures = [];
  var signalCaptures = [];

  function saveSettings() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (e) { /* 저장 실패 무시 */ }
  }

  function loadVisits() {
    try {
      var raw = localStorage.getItem(VISITS_KEY);
      return core.normalizeVisits(raw ? JSON.parse(raw) : []);
    } catch (e) {
      return [];
    }
  }

  var visits = loadVisits();
  var editingVisitId = '';
  var visitRating = 5;

  function saveVisits() {
    try { localStorage.setItem(VISITS_KEY, JSON.stringify(visits)); } catch (e) { /* 저장 실패 무시 */ }
  }

  function $(id) { return document.getElementById(id); }

  var els = {
    settingsToggle: $('settingsToggle'),
    settingsPanel: $('settingsPanel'),
    apiKeyInput: $('apiKeyInput'),
    modelInput: $('modelInput'),
    baseUrlField: $('baseUrlField'),
    baseUrlInput: $('baseUrlInput'),
    saveSettingsBtn: $('saveSettingsBtn'),
    deleteKeyBtn: $('deleteKeyBtn'),
    tabReplyBtn: $('tabReplyBtn'),
    tabSignalBtn: $('tabSignalBtn'),
    tabFirstBtn: $('tabFirstBtn'),
    tabCourseBtn: $('tabCourseBtn'),
    tabRulesBtn: $('tabRulesBtn'),
    replyTab: $('replyTab'),
    signalTab: $('signalTab'),
    firstTab: $('firstTab'),
    courseTab: $('courseTab'),
    rulesTab: $('rulesTab'),
    rulesList: $('rulesList'),
    captureInput: $('captureInput'),
    captureAddBtn: $('captureAddBtn'),
    capturePreview: $('capturePreview'),
    captureNote: $('captureNote'),
    messageInput: $('messageInput'),
    contextInput: $('contextInput'),
    generateBtn: $('generateBtn'),
    copyPromptBtn: $('copyPromptBtn'),
    statusText: $('statusText'),
    resultsSection: $('resultsSection'),
    resultsList: $('resultsList'),
    rawFallback: $('rawFallback'),
    rawText: $('rawText'),
    copyRawBtn: $('copyRawBtn'),
    signalCaptureInput: $('signalCaptureInput'),
    signalCaptureAddBtn: $('signalCaptureAddBtn'),
    signalCapturePreview: $('signalCapturePreview'),
    signalCaptureNote: $('signalCaptureNote'),
    signalConversationInput: $('signalConversationInput'),
    generateSignalBtn: $('generateSignalBtn'),
    copySignalPromptBtn: $('copySignalPromptBtn'),
    signalStatusText: $('signalStatusText'),
    signalResultsSection: $('signalResultsSection'),
    signalVerdictText: $('signalVerdictText'),
    signalDetailList: $('signalDetailList'),
    signalRawFallback: $('signalRawFallback'),
    signalRawText: $('signalRawText'),
    copySignalRawBtn: $('copySignalRawBtn'),
    firstContactFields: $('firstContactFields'),
    reconnectFields: $('reconnectFields'),
    meetFields: $('meetFields'),
    firstRouteInput: $('firstRouteInput'),
    firstCommonInput: $('firstCommonInput'),
    reconnectElapsedInput: $('reconnectElapsedInput'),
    reconnectLastInput: $('reconnectLastInput'),
    reconnectTopicInput: $('reconnectTopicInput'),
    meetPlaceInput: $('meetPlaceInput'),
    meetOptionsInput: $('meetOptionsInput'),
    generateFirstBtn: $('generateFirstBtn'),
    copyFirstPromptBtn: $('copyFirstPromptBtn'),
    firstStatusText: $('firstStatusText'),
    firstResultsSection: $('firstResultsSection'),
    firstResultsList: $('firstResultsList'),
    firstFollowUpCard: $('firstFollowUpCard'),
    firstFollowUpText: $('firstFollowUpText'),
    copyFollowUpBtn: $('copyFollowUpBtn'),
    firstRawFallback: $('firstRawFallback'),
    firstRawText: $('firstRawText'),
    copyFirstRawBtn: $('copyFirstRawBtn'),
    coursePlaceInput: $('coursePlaceInput'),
    courseWhenInput: $('courseWhenInput'),
    coursePreferenceInput: $('coursePreferenceInput'),
    generateCourseBtn: $('generateCourseBtn'),
    copyCoursePromptBtn: $('copyCoursePromptBtn'),
    courseStatusText: $('courseStatusText'),
    courseResultsSection: $('courseResultsSection'),
    courseResultsList: $('courseResultsList'),
    courseBackup: $('courseBackup'),
    courseProposalCard: $('courseProposalCard'),
    courseProposalText: $('courseProposalText'),
    copyProposalBtn: $('copyProposalBtn'),
    courseRawFallback: $('courseRawFallback'),
    courseRawText: $('courseRawText'),
    copyCourseRawBtn: $('copyCourseRawBtn'),
    visitSection: $('visitSection'),
    visitNameInput: $('visitNameInput'),
    visitAreaInput: $('visitAreaInput'),
    visitDateInput: $('visitDateInput'),
    visitRatingText: $('visitRatingText'),
    visitFoodSelect: $('visitFoodSelect'),
    visitMenusInput: $('visitMenusInput'),
    visitMemoInput: $('visitMemoInput'),
    visitSaveBtn: $('visitSaveBtn'),
    visitResetBtn: $('visitResetBtn'),
    visitStatusText: $('visitStatusText'),
    visitSearchInput: $('visitSearchInput'),
    visitFoodFilter: $('visitFoodFilter'),
    visitSortSelect: $('visitSortSelect'),
    visitEmpty: $('visitEmpty'),
    visitList: $('visitList')
  };

  function setStatus(text, ok) {
    els.statusText.textContent = text || '';
    els.statusText.className = 'status' + (ok ? ' ok' : '');
  }

  function setCourseStatus(text, ok) {
    els.courseStatusText.textContent = text || '';
    els.courseStatusText.className = 'status' + (ok ? ' ok' : '');
  }

  function setVisitStatus(text, ok) {
    els.visitStatusText.textContent = text || '';
    els.visitStatusText.className = 'status' + (ok ? ' ok' : '');
  }

  function setSignalStatus(text, ok) {
    els.signalStatusText.textContent = text || '';
    els.signalStatusText.className = 'status' + (ok ? ' ok' : '');
  }

  function setFirstStatus(text, ok) {
    els.firstStatusText.textContent = text || '';
    els.firstStatusText.className = 'status' + (ok ? ' ok' : '');
  }

  // 탭 전환 (답장 / 신호 판독 / 먼저 연락 / 데이트 코스 / 규칙)
  var TABS = [
    { btn: 'tabReplyBtn', panel: 'replyTab' },
    { btn: 'tabSignalBtn', panel: 'signalTab' },
    { btn: 'tabFirstBtn', panel: 'firstTab' },
    { btn: 'tabCourseBtn', panel: 'courseTab' },
    { btn: 'tabRulesBtn', panel: 'rulesTab' }
  ];

  function showTab(panelId) {
    // 노트 탭은 읽기 전용이라 열려 있던 API 설정 패널은 닫는다.
    if (panelId === 'rulesTab') {
      els.settingsPanel.hidden = true;
      els.settingsToggle.setAttribute('aria-expanded', 'false');
    }
    TABS.forEach(function (tab) {
      var active = tab.panel === panelId;
      els[tab.panel].hidden = !active;
      els[tab.btn].classList.toggle('active', active);
      els[tab.btn].setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  els.tabReplyBtn.addEventListener('click', function () { showTab('replyTab'); });
  els.tabSignalBtn.addEventListener('click', function () { showTab('signalTab'); });
  els.tabFirstBtn.addEventListener('click', function () { showTab('firstTab'); });
  els.tabCourseBtn.addEventListener('click', function () { showTab('courseTab'); });
  els.tabRulesBtn.addEventListener('click', function () { showTab('rulesTab'); });

  // 노트 탭: rules.js의 RULES 배열을 그대로 렌더링한다 (단일 출처). 규칙이 추가·수정되면 노트도 자동 반영된다.
  function renderRules() {
    els.rulesList.innerHTML = '';
    RULES.forEach(function (rule, index) {
      var li = document.createElement('li');
      var num = document.createElement('span');
      num.className = 'rule-num';
      num.textContent = String(index + 1);
      var text = document.createElement('span');
      text.className = 'rule-text';
      text.textContent = rule;
      li.appendChild(num);
      li.appendChild(text);
      els.rulesList.appendChild(li);
    });
  }

  // 먼저 연락 탭: 상황에 맞는 입력 묶음만 보여준다.
  function syncFirstFields() {
    els.firstContactFields.hidden = settings.situation !== '첫 연락';
    els.reconnectFields.hidden = settings.situation !== '재연락';
    els.meetFields.hidden = settings.situation !== '약속 제안';
  }

  // 칩 그룹: 클릭하면 settings에 반영하고 active 표시를 바꾼다.
  // stage처럼 두 탭에 같은 그룹이 있으면 양쪽 모두 함께 동기화된다.
  function syncChips() {
    document.querySelectorAll('.chips[data-group]').forEach(function (group) {
      var key = group.getAttribute('data-group');
      group.querySelectorAll('.chip').forEach(function (chip) {
        var active = chip.getAttribute('data-value') === settings[key];
        chip.classList.toggle('active', active);
        chip.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    });
  }

  document.querySelectorAll('.chips[data-group]').forEach(function (group) {
    var key = group.getAttribute('data-group');
    group.querySelectorAll('.chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        settings[key] = chip.getAttribute('data-value');
        if (key === 'provider') syncSettingsInputs();
        if (key === 'situation') syncFirstFields();
        syncChips();
        saveSettings();
      });
    });
  });

  // 음식 종류 칩: 복수 선택. 아무것도 안 고르면 상관없음.
  function syncFoodChips() {
    document.querySelectorAll('[data-food-value]').forEach(function (chip) {
      var active = settings.courseFoods.indexOf(chip.getAttribute('data-food-value')) !== -1;
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  document.querySelectorAll('[data-food-value]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      settings.courseFoods = core.toggleFoodSelection(
        settings.courseFoods, chip.getAttribute('data-food-value'));
      syncFoodChips();
      saveSettings();
    });
  });

  function syncSettingsInputs() {
    els.apiKeyInput.value = settings.apiKey || '';
    els.modelInput.value = settings.models[settings.provider] || '';
    els.baseUrlInput.value = settings.baseUrl || '';
    els.baseUrlField.hidden = settings.provider !== 'custom';
  }

  function readSettingsInputs() {
    settings.apiKey = els.apiKeyInput.value.trim();
    settings.models[settings.provider] = els.modelInput.value.trim();
    settings.baseUrl = els.baseUrlInput.value.trim();
  }

  els.settingsToggle.addEventListener('click', function () {
    var open = els.settingsPanel.hidden;
    els.settingsPanel.hidden = !open;
    els.settingsToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) syncSettingsInputs();
  });

  els.saveSettingsBtn.addEventListener('click', function () {
    readSettingsInputs();
    saveSettings();
    setStatus('API 설정을 이 기기에 저장했습니다.', true);
  });

  els.deleteKeyBtn.addEventListener('click', function () {
    settings.apiKey = '';
    els.apiKeyInput.value = '';
    saveSettings();
    setStatus('API 키를 삭제했습니다.', true);
  });

  function style() {
    return { tone: settings.tone, laugh: settings.laugh, length: settings.length };
  }

  function currentPrompt() {
    return core.buildPrompt(
      {
        message: els.messageInput.value,
        context: els.contextInput.value,
        stage: settings.stage,
        purpose: settings.purpose,
        captureCount: captures.length
      },
      style(),
      RULES
    );
  }

  function currentCoursePrompt() {
    return core.buildCoursePrompt(
      {
        place: els.coursePlaceInput.value,
        when: els.courseWhenInput.value,
        stage: settings.stage,
        budget: settings.budget,
        mood: settings.mood,
        foods: settings.courseFoods,
        preference: els.coursePreferenceInput.value,
        visits: visits
      },
      style()
    );
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        resolve();
      } catch (e) {
        reject(e);
      } finally {
        document.body.removeChild(ta);
      }
    });
  }

  // --- 캡처 ---
  function renderCaptureList(list, previewEl, noteEl, addBtn, renderAgain) {
    previewEl.innerHTML = '';
    list.forEach(function (cap, index) {
      var item = document.createElement('div');
      item.className = 'capture-item';
      var img = document.createElement('img');
      img.src = cap.dataUrl;
      img.alt = '대화 캡처 ' + (index + 1);
      var removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'capture-remove';
      removeBtn.textContent = '삭제';
      removeBtn.setAttribute('aria-label', '캡처 ' + (index + 1) + ' 삭제');
      removeBtn.addEventListener('click', function () {
        list.splice(index, 1);
        renderAgain();
      });
      item.appendChild(img);
      item.appendChild(removeBtn);
      previewEl.appendChild(item);
    });
    noteEl.hidden = list.length === 0;
    addBtn.textContent = list.length >= core.MAX_CAPTURES
      ? '캡처 최대 ' + core.MAX_CAPTURES + '장'
      : '캡처 올리기 (' + list.length + '/' + core.MAX_CAPTURES + ')';
  }

  function renderCaptures() {
    renderCaptureList(captures, els.capturePreview, els.captureNote, els.captureAddBtn, renderCaptures);
  }

  function renderSignalCaptures() {
    renderCaptureList(signalCaptures, els.signalCapturePreview, els.signalCaptureNote, els.signalCaptureAddBtn, renderSignalCaptures);
  }

  // 이미지를 긴 변 MAX_IMAGE_EDGE 이하로 줄여 JPEG data URL로 만든다.
  function processImageFile(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var size = core.resizeDimensions(img.naturalWidth, img.naturalHeight, core.MAX_IMAGE_EDGE);
          var canvas = document.createElement('canvas');
          canvas.width = size.width;
          canvas.height = size.height;
          canvas.getContext('2d').drawImage(img, 0, 0, size.width, size.height);
          var dataUrl = canvas.toDataURL('image/jpeg', core.IMAGE_JPEG_QUALITY);
          URL.revokeObjectURL(url);
          resolve({
            dataUrl: dataUrl,
            mediaType: 'image/jpeg',
            data: dataUrl.split(',')[1] || ''
          });
        } catch (e) {
          URL.revokeObjectURL(url);
          reject(e);
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('이미지를 읽지 못했습니다.'));
      };
      img.src = url;
    });
  }

  function handleCaptureAdd(list, inputEl, statusFn) {
    if (list.length >= core.MAX_CAPTURES) {
      statusFn('캡처는 최대 ' + core.MAX_CAPTURES + '장까지 올릴 수 있습니다.');
      return;
    }
    inputEl.click();
  }

  function handleCaptureChange(list, inputEl, renderFn, statusFn) {
    var files = Array.prototype.slice.call(inputEl.files || [])
      .filter(function (f) { return /^image\//.test(f.type); });
    inputEl.value = '';
    if (!files.length) return;
    var room = core.MAX_CAPTURES - list.length;
    if (files.length > room) {
      statusFn('캡처는 최대 ' + core.MAX_CAPTURES + '장까지라 앞의 ' + room + '장만 올립니다.');
      files = files.slice(0, room);
    }
    Promise.all(files.map(processImageFile)).then(function (processed) {
      processed.forEach(function (cap) { list.push(cap); });
      renderFn();
      statusFn('캡처 ' + processed.length + '장을 올렸습니다. 저장되지 않습니다.', true);
    }).catch(function () {
      statusFn('이미지를 처리하지 못했습니다. 다른 캡처로 시도하세요.');
    });
  }

  els.captureAddBtn.addEventListener('click', function () {
    handleCaptureAdd(captures, els.captureInput, setStatus);
  });
  els.captureInput.addEventListener('change', function () {
    handleCaptureChange(captures, els.captureInput, renderCaptures, setStatus);
  });
  els.signalCaptureAddBtn.addEventListener('click', function () {
    handleCaptureAdd(signalCaptures, els.signalCaptureInput, setSignalStatus);
  });
  els.signalCaptureInput.addEventListener('change', function () {
    handleCaptureChange(signalCaptures, els.signalCaptureInput, renderSignalCaptures, setSignalStatus);
  });

  // --- 답장 ---
  function guardReplyInput() {
    if (core.hasReplyInput(els.messageInput.value, captures.length)) return true;
    setStatus('상대 메시지를 입력하거나 대화 캡처를 먼저 올려주세요.');
    els.messageInput.focus();
    return false;
  }

  els.copyPromptBtn.addEventListener('click', function () {
    if (!guardReplyInput()) return;
    copyText(currentPrompt()).then(function () {
      setStatus(captures.length
        ? '프롬프트를 복사했습니다. 캡처를 AI 채팅에 직접 첨부하고 프롬프트를 붙여넣으세요.'
        : '프롬프트를 복사했습니다. 원하는 AI에 붙여넣으세요.', true);
    }).catch(function () {
      setStatus('복사에 실패했습니다. 브라우저 권한을 확인하세요.');
    });
  });

  function makeCopyBtn(text, statusFn) {
    var copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'copy-btn';
    copyBtn.textContent = '복사';
    copyBtn.addEventListener('click', function () {
      copyText(text).then(function () {
        copyBtn.textContent = '복사됨';
        setTimeout(function () { copyBtn.textContent = '복사'; }, 1500);
      }).catch(function () {
        statusFn('복사에 실패했습니다.');
      });
    });
    return copyBtn;
  }

  function renderResults(parsed) {
    els.resultsSection.hidden = false;
    els.resultsList.innerHTML = '';
    if (parsed.ok) {
      els.rawFallback.hidden = true;
      parsed.replies.forEach(function (reply) {
        var card = document.createElement('article');
        card.className = 'reply-card';

        var head = document.createElement('div');
        head.className = 'reply-head';
        var tone = document.createElement('span');
        tone.className = 'reply-tone';
        tone.textContent = reply.tone;
        head.appendChild(tone);
        head.appendChild(makeCopyBtn(reply.text, setStatus));

        var body = document.createElement('p');
        body.className = 'reply-text';
        body.textContent = reply.text;
        card.appendChild(head);
        card.appendChild(body);

        if (reply.intent) {
          var intent = document.createElement('p');
          intent.className = 'reply-intent';
          intent.textContent = reply.intent;
          card.appendChild(intent);
        }
        els.resultsList.appendChild(card);
      });
    } else {
      els.rawFallback.hidden = false;
      els.rawText.textContent = parsed.raw;
    }
    els.resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  els.copyRawBtn.addEventListener('click', function () {
    copyText(els.rawText.textContent).then(function () {
      setStatus('원문을 복사했습니다.', true);
    }).catch(function () {
      setStatus('복사에 실패했습니다.');
    });
  });

  // API 호출 준비 확인. 문제 있으면 statusFn으로 알리고 null 반환.
  function apiSettingsOrWarn(statusFn) {
    readSettingsInputs();
    saveSettings();
    var model = settings.models[settings.provider] || '';
    if (!settings.apiKey) {
      statusFn('API 키가 없습니다. API 설정에서 키를 입력하거나, 프롬프트 복사를 쓰세요.');
      els.settingsPanel.hidden = false;
      els.settingsToggle.setAttribute('aria-expanded', 'true');
      syncSettingsInputs();
      return null;
    }
    if (!model) {
      statusFn('모델명이 비어 있습니다. API 설정에서 모델명을 입력하세요.');
      els.settingsPanel.hidden = false;
      syncSettingsInputs();
      return null;
    }
    if (settings.provider === 'custom' && !settings.baseUrl) {
      statusFn('커스텀 제공자는 Base URL이 필요합니다.');
      els.settingsPanel.hidden = false;
      syncSettingsInputs();
      return null;
    }
    return { provider: settings.provider, apiKey: settings.apiKey, model: model, baseUrl: settings.baseUrl };
  }

  els.generateBtn.addEventListener('click', function () {
    if (!guardReplyInput()) return;
    var apiSettings = apiSettingsOrWarn(setStatus);
    if (!apiSettings) return;
    els.generateBtn.disabled = true;
    els.generateBtn.textContent = '만드는 중…';
    setStatus('');
    var images = captures.map(function (cap) {
      return { mediaType: cap.mediaType, data: cap.data };
    });
    core.callApi(apiSettings, currentPrompt(), null, images).then(function (text) {
      renderResults(core.parseReplyResponse(text));
      setStatus('답장 3안을 만들었습니다.', true);
    }).catch(function (err) {
      setStatus((err && err.message ? err.message : '호출에 실패했습니다.') + ' 프롬프트 복사로 대신할 수 있습니다.');
    }).finally(function () {
      els.generateBtn.disabled = false;
      els.generateBtn.textContent = '답장 3안 만들기';
    });
  });

  // --- 신호 판독 ---
  function currentSignalPrompt() {
    return core.buildSignalPrompt(
      {
        conversation: els.signalConversationInput.value,
        stage: settings.stage,
        captureCount: signalCaptures.length
      },
      RULES
    );
  }

  function guardSignalInput() {
    if (core.hasReplyInput(els.signalConversationInput.value, signalCaptures.length)) return true;
    setSignalStatus('대화 내용을 입력하거나 대화 캡처를 먼저 올려주세요.');
    els.signalConversationInput.focus();
    return false;
  }

  els.copySignalPromptBtn.addEventListener('click', function () {
    if (!guardSignalInput()) return;
    copyText(currentSignalPrompt()).then(function () {
      setSignalStatus(signalCaptures.length
        ? '프롬프트를 복사했습니다. 캡처를 AI 채팅에 직접 첨부하고 프롬프트를 붙여넣으세요.'
        : '프롬프트를 복사했습니다. 원하는 AI에 붙여넣으세요.', true);
    }).catch(function () {
      setSignalStatus('복사에 실패했습니다. 브라우저 권한을 확인하세요.');
    });
  });

  function signalCard(title, items) {
    if (!items.length) return null;
    var card = document.createElement('article');
    card.className = 'reply-card';
    var head = document.createElement('div');
    head.className = 'reply-head';
    var label = document.createElement('span');
    label.className = 'reply-tone';
    label.textContent = title;
    head.appendChild(label);
    card.appendChild(head);
    var ul = document.createElement('ul');
    ul.className = 'signal-list';
    items.forEach(function (item) {
      var li = document.createElement('li');
      li.textContent = item;
      ul.appendChild(li);
    });
    card.appendChild(ul);
    return card;
  }

  function renderSignal(parsed) {
    els.signalResultsSection.hidden = false;
    els.signalDetailList.innerHTML = '';
    if (parsed.ok) {
      els.signalRawFallback.hidden = true;
      els.signalVerdictText.textContent = parsed.verdict;
      [
        signalCard('근거', parsed.evidence),
        signalCard('반대 근거·주의', parsed.counter),
        signalCard('다음 행동', parsed.nextAction ? [parsed.nextAction] : []),
        signalCard('하지 말 것', parsed.avoid)
      ].forEach(function (card) {
        if (card) els.signalDetailList.appendChild(card);
      });
    } else {
      els.signalVerdictText.textContent = '';
      els.signalRawFallback.hidden = false;
      els.signalRawText.textContent = parsed.raw;
    }
    els.signalResultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  els.copySignalRawBtn.addEventListener('click', function () {
    copyText(els.signalRawText.textContent).then(function () {
      setSignalStatus('원문을 복사했습니다.', true);
    }).catch(function () {
      setSignalStatus('복사에 실패했습니다.');
    });
  });

  els.generateSignalBtn.addEventListener('click', function () {
    if (!guardSignalInput()) return;
    var apiSettings = apiSettingsOrWarn(setSignalStatus);
    if (!apiSettings) return;
    els.generateSignalBtn.disabled = true;
    els.generateSignalBtn.textContent = '판독 중…';
    setSignalStatus('');
    var images = signalCaptures.map(function (cap) {
      return { mediaType: cap.mediaType, data: cap.data };
    });
    core.callApi(apiSettings, currentSignalPrompt(), null, images).then(function (text) {
      renderSignal(core.parseSignalResponse(text));
      setSignalStatus('신호 판독을 만들었습니다. 단정이 아니니 반대 근거도 확인하세요.', true);
    }).catch(function (err) {
      setSignalStatus((err && err.message ? err.message : '호출에 실패했습니다.') + ' 프롬프트 복사로 대신할 수 있습니다.');
    }).finally(function () {
      els.generateSignalBtn.disabled = false;
      els.generateSignalBtn.textContent = '신호 판독하기';
    });
  });

  // --- 먼저 연락 (첫 연락 / 재연락 / 약속 제안) ---
  function currentFirstPrompt() {
    return core.buildFirstContactPrompt(
      {
        situation: settings.situation,
        stage: settings.stage,
        route: els.firstRouteInput.value,
        common: els.firstCommonInput.value,
        elapsed: els.reconnectElapsedInput.value,
        lastSituation: els.reconnectLastInput.value,
        newTopic: els.reconnectTopicInput.value,
        placeActivity: els.meetPlaceInput.value,
        dateOptions: els.meetOptionsInput.value
      },
      style(),
      RULES
    );
  }

  function guardFirstInput() {
    if (settings.situation === '첫 연락' && !els.firstRouteInput.value.trim()) {
      setFirstStatus('알게 된 경로를 먼저 입력하세요.');
      els.firstRouteInput.focus();
      return false;
    }
    if (settings.situation === '재연락' &&
        !els.reconnectElapsedInput.value.trim() && !els.reconnectLastInput.value.trim()) {
      setFirstStatus('마지막 대화 후 경과나 마지막 상황 중 하나는 입력하세요.');
      els.reconnectElapsedInput.focus();
      return false;
    }
    if (settings.situation === '약속 제안' &&
        !els.meetPlaceInput.value.trim() && !els.meetOptionsInput.value.trim()) {
      setFirstStatus('희망 장소·활동이나 날짜·시간 선택지 중 하나는 입력하세요.');
      els.meetPlaceInput.focus();
      return false;
    }
    return true;
  }

  els.copyFirstPromptBtn.addEventListener('click', function () {
    if (!guardFirstInput()) return;
    copyText(currentFirstPrompt()).then(function () {
      setFirstStatus('프롬프트를 복사했습니다. 원하는 AI에 붙여넣으세요.', true);
    }).catch(function () {
      setFirstStatus('복사에 실패했습니다. 브라우저 권한을 확인하세요.');
    });
  });

  function renderFirst(parsed) {
    els.firstResultsSection.hidden = false;
    els.firstResultsList.innerHTML = '';
    if (parsed.ok) {
      els.firstRawFallback.hidden = true;
      parsed.messages.forEach(function (msg) {
        var card = document.createElement('article');
        card.className = 'reply-card';
        var head = document.createElement('div');
        head.className = 'reply-head';
        var tone = document.createElement('span');
        tone.className = 'reply-tone';
        tone.textContent = msg.tone;
        head.appendChild(tone);
        head.appendChild(makeCopyBtn(msg.text, setFirstStatus));
        var body = document.createElement('p');
        body.className = 'reply-text';
        body.textContent = msg.text;
        card.appendChild(head);
        card.appendChild(body);
        if (msg.intent) {
          var intent = document.createElement('p');
          intent.className = 'reply-intent';
          intent.textContent = msg.intent;
          card.appendChild(intent);
        }
        els.firstResultsList.appendChild(card);
      });
      els.firstFollowUpCard.hidden = !parsed.followUp;
      els.firstFollowUpText.textContent = parsed.followUp || '';
    } else {
      els.firstFollowUpCard.hidden = true;
      els.firstRawFallback.hidden = false;
      els.firstRawText.textContent = parsed.raw;
    }
    els.firstResultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  els.copyFollowUpBtn.addEventListener('click', function () {
    copyText(els.firstFollowUpText.textContent).then(function () {
      els.copyFollowUpBtn.textContent = '복사됨';
      setTimeout(function () { els.copyFollowUpBtn.textContent = '복사'; }, 1500);
    }).catch(function () {
      setFirstStatus('복사에 실패했습니다.');
    });
  });

  els.copyFirstRawBtn.addEventListener('click', function () {
    copyText(els.firstRawText.textContent).then(function () {
      setFirstStatus('원문을 복사했습니다.', true);
    }).catch(function () {
      setFirstStatus('복사에 실패했습니다.');
    });
  });

  els.generateFirstBtn.addEventListener('click', function () {
    if (!guardFirstInput()) return;
    var apiSettings = apiSettingsOrWarn(setFirstStatus);
    if (!apiSettings) return;
    els.generateFirstBtn.disabled = true;
    els.generateFirstBtn.textContent = '만드는 중…';
    setFirstStatus('');
    core.callApi(apiSettings, currentFirstPrompt()).then(function (text) {
      renderFirst(core.parseFirstContactResponse(text));
      setFirstStatus('문장 3안을 만들었습니다.', true);
    }).catch(function (err) {
      setFirstStatus((err && err.message ? err.message : '호출에 실패했습니다.') + ' 프롬프트 복사로 대신할 수 있습니다.');
    }).finally(function () {
      els.generateFirstBtn.disabled = false;
      els.generateFirstBtn.textContent = '문장 3안 만들기';
    });
  });

  // --- 데이트 코스 ---
  function guardCourseInput() {
    if (els.coursePlaceInput.value.trim()) return true;
    setCourseStatus('데이트 장소·지역을 먼저 입력하세요.');
    els.coursePlaceInput.focus();
    return false;
  }

  function saveCoursePlace() {
    settings.coursePlace = els.coursePlaceInput.value.trim();
    saveSettings();
  }

  els.coursePlaceInput.addEventListener('change', saveCoursePlace);

  els.copyCoursePromptBtn.addEventListener('click', function () {
    if (!guardCourseInput()) return;
    saveCoursePlace();
    copyText(currentCoursePrompt()).then(function () {
      setCourseStatus('프롬프트를 복사했습니다. 원하는 AI에 붙여넣으세요.', true);
    }).catch(function () {
      setCourseStatus('복사에 실패했습니다. 브라우저 권한을 확인하세요.');
    });
  });

  function mapLink(label, href) {
    var a = document.createElement('a');
    a.className = 'map-link';
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = label;
    return a;
  }

  function renderCourse(parsed) {
    els.courseResultsSection.hidden = false;
    els.courseResultsList.innerHTML = '';
    if (parsed.ok) {
      els.courseRawFallback.hidden = true;
      var area = els.coursePlaceInput.value.trim();
      parsed.course.forEach(function (place) {
        var card = document.createElement('article');
        card.className = 'reply-card';

        var head = document.createElement('div');
        head.className = 'reply-head';
        var title = document.createElement('span');
        title.className = 'course-title';
        title.textContent = place.order + '. ' + place.name;
        head.appendChild(title);
        if (place.type) {
          var type = document.createElement('span');
          type.className = 'reply-tone';
          type.textContent = place.type;
          head.appendChild(type);
        }
        card.appendChild(head);

        var meta = [];
        if (place.duration) meta.push('소요 ' + place.duration);
        if (place.move) meta.push('이동 ' + place.move);
        if (meta.length) {
          var metaEl = document.createElement('p');
          metaEl.className = 'course-meta';
          metaEl.textContent = meta.join(' · ');
          card.appendChild(metaEl);
        }
        if (place.why) {
          var why = document.createElement('p');
          why.className = 'reply-intent';
          why.textContent = place.why;
          card.appendChild(why);
        }

        if (place.menus && place.menus.length) {
          var menusEl = document.createElement('p');
          menusEl.className = 'course-menus';
          menusEl.textContent = '먹어봐야 할 메뉴: ' + place.menus.join(' · ');
          card.appendChild(menusEl);
        }

        var query = area && place.name.indexOf(area) === -1 ? area + ' ' + place.name : place.name;
        var links = core.mapLinks(query);
        var linkRow = document.createElement('div');
        linkRow.className = 'map-links';
        linkRow.appendChild(mapLink('네이버지도', links.naver));
        linkRow.appendChild(mapLink('카카오맵', links.kakao));
        if (isFoodPlace(place)) {
          var recordBtn = document.createElement('button');
          recordBtn.type = 'button';
          recordBtn.className = 'map-link record-btn';
          recordBtn.textContent = '기록하기';
          recordBtn.addEventListener('click', function () {
            prefillVisitForm(place, area);
          });
          linkRow.appendChild(recordBtn);
        }
        card.appendChild(linkRow);

        els.courseResultsList.appendChild(card);
      });

      els.courseBackup.hidden = !parsed.backup;
      els.courseBackup.textContent = parsed.backup ? '대안: ' + parsed.backup : '';
      els.courseProposalCard.hidden = !parsed.proposal;
      els.courseProposalText.textContent = parsed.proposal || '';
    } else {
      els.courseBackup.hidden = true;
      els.courseProposalCard.hidden = true;
      els.courseRawFallback.hidden = false;
      els.courseRawText.textContent = parsed.raw;
    }
    els.courseResultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  els.copyProposalBtn.addEventListener('click', function () {
    copyText(els.courseProposalText.textContent).then(function () {
      els.copyProposalBtn.textContent = '복사됨';
      setTimeout(function () { els.copyProposalBtn.textContent = '복사'; }, 1500);
    }).catch(function () {
      setCourseStatus('복사에 실패했습니다.');
    });
  });

  els.copyCourseRawBtn.addEventListener('click', function () {
    copyText(els.courseRawText.textContent).then(function () {
      setCourseStatus('원문을 복사했습니다.', true);
    }).catch(function () {
      setCourseStatus('복사에 실패했습니다.');
    });
  });

  els.generateCourseBtn.addEventListener('click', function () {
    if (!guardCourseInput()) return;
    saveCoursePlace();
    var apiSettings = apiSettingsOrWarn(setCourseStatus);
    if (!apiSettings) return;
    els.generateCourseBtn.disabled = true;
    els.generateCourseBtn.textContent = '만드는 중…';
    setCourseStatus('');
    core.callApi(apiSettings, currentCoursePrompt()).then(function (text) {
      renderCourse(core.parseCourseResponse(text));
      setCourseStatus('데이트 코스를 만들었습니다. 지도 링크로 영업 여부를 확인하세요.', true);
    }).catch(function (err) {
      setCourseStatus((err && err.message ? err.message : '호출에 실패했습니다.') + ' 프롬프트 복사로 대신할 수 있습니다.');
    }).finally(function () {
      els.generateCourseBtn.disabled = false;
      els.generateCourseBtn.textContent = '데이트 코스 만들기';
    });
  });

  // --- 방문 기록 ---
  var FOOD_PLACE_RE = /식사|식당|맛집|음식|카페|디저트|술|바|레스토랑|이자카야|고기|국밥|냉면|한정식|중식|마라|딤섬|이탈리안|스테이크|브런치|스시|오마카세|라멘|우동|태국|베트남|인도|멕시칸|해산물|분식|비건|베이커리|커피/;

  function isFoodPlace(place) {
    return Boolean(place.menus && place.menus.length) ||
      FOOD_PLACE_RE.test((place.type || '') + ' ' + (place.name || ''));
  }

  function todayString() {
    var now = new Date();
    var month = String(now.getMonth() + 1).padStart(2, '0');
    var day = String(now.getDate()).padStart(2, '0');
    return now.getFullYear() + '-' + month + '-' + day;
  }

  function fillFoodSelect(select, emptyLabel) {
    select.innerHTML = '';
    var empty = document.createElement('option');
    empty.value = '';
    empty.textContent = emptyLabel;
    select.appendChild(empty);
    core.FOOD_GROUPS.forEach(function (group) {
      var category = document.createElement('option');
      category.value = group.category;
      category.textContent = group.category;
      select.appendChild(category);
      group.items.forEach(function (item) {
        var option = document.createElement('option');
        option.value = group.category + ' ' + item;
        option.textContent = group.category + ' · ' + item;
        select.appendChild(option);
      });
    });
  }

  function syncStarButtons() {
    document.querySelectorAll('.star-btn').forEach(function (btn) {
      var rating = Number(btn.getAttribute('data-rating'));
      btn.classList.toggle('active', rating <= visitRating);
      btn.setAttribute('aria-pressed', rating === visitRating ? 'true' : 'false');
    });
    els.visitRatingText.textContent = visitRating + '점';
  }

  document.querySelectorAll('.star-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      visitRating = Number(btn.getAttribute('data-rating')) || 5;
      syncStarButtons();
    });
  });

  function resetVisitForm() {
    editingVisitId = '';
    visitRating = 5;
    els.visitNameInput.value = '';
    els.visitAreaInput.value = '';
    els.visitDateInput.value = todayString();
    els.visitFoodSelect.value = '';
    els.visitMenusInput.value = '';
    els.visitMemoInput.value = '';
    els.visitSaveBtn.textContent = '기록 저장';
    syncStarButtons();
  }

  // 코스 결과의 식사 장소를 기록 폼에 미리 채운다.
  // 추천 메뉴는 아직 먹은 게 아니므로 맛있었던 메뉴가 아니라 메모에 넣는다.
  function prefillVisitForm(place, area) {
    resetVisitForm();
    els.visitNameInput.value = place.name || '';
    els.visitAreaInput.value = area || '';
    var guessedFood = '';
    var typeText = (place.type || '') + ' ' + (place.name || '');
    core.FOOD_OPTIONS.forEach(function (option) {
      if (!guessedFood && typeText.indexOf(option) !== -1) guessedFood = option;
    });
    if (!guessedFood && settings.courseFoods.length === 1) {
      guessedFood = settings.courseFoods[0];
    }
    els.visitFoodSelect.value = guessedFood;
    if (place.menus && place.menus.length) {
      els.visitMemoInput.value = '추천 메뉴: ' + place.menus.join(', ');
    }
    setVisitStatus('코스 장소를 채웠습니다. 다녀온 뒤 별점과 맛있었던 메뉴를 적어 저장하세요.', true);
    els.visitSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    els.visitNameInput.focus();
  }

  function starText(rating) {
    return '★'.repeat(rating) + '☆'.repeat(5 - rating);
  }

  function renderVisits() {
    var filtered = core.filterVisits(visits, {
      query: els.visitSearchInput.value,
      food: els.visitFoodFilter.value
    });
    var sorted = core.sortVisits(filtered, els.visitSortSelect.value);
    els.visitList.innerHTML = '';
    els.visitEmpty.hidden = sorted.length > 0;
    els.visitEmpty.textContent = visits.length
      ? '검색·필터에 맞는 기록이 없습니다.'
      : '아직 방문 기록이 없습니다. 다녀온 식당을 기록해보세요.';
    sorted.forEach(function (record) {
      var card = document.createElement('article');
      card.className = 'reply-card visit-card';

      var head = document.createElement('div');
      head.className = 'reply-head';
      var title = document.createElement('span');
      title.className = 'course-title';
      title.textContent = record.name;
      head.appendChild(title);
      var stars = document.createElement('span');
      stars.className = 'visit-stars';
      stars.textContent = starText(record.rating) + ' ' + record.rating + '점';
      head.appendChild(stars);
      card.appendChild(head);

      var meta = [record.area, record.date, record.food].filter(Boolean);
      if (meta.length) {
        var metaEl = document.createElement('p');
        metaEl.className = 'course-meta';
        metaEl.textContent = meta.join(' · ');
        card.appendChild(metaEl);
      }
      if (record.menus.length) {
        var menusEl = document.createElement('p');
        menusEl.className = 'course-menus';
        menusEl.textContent = '맛있었던 메뉴: ' + record.menus.join(' · ');
        card.appendChild(menusEl);
      }
      if (record.memo) {
        var memoEl = document.createElement('p');
        memoEl.className = 'reply-intent';
        memoEl.textContent = record.memo;
        card.appendChild(memoEl);
      }

      var row = document.createElement('div');
      row.className = 'map-links';
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'map-link record-btn';
      editBtn.textContent = '수정';
      editBtn.addEventListener('click', function () {
        editingVisitId = record.id;
        visitRating = record.rating;
        els.visitNameInput.value = record.name;
        els.visitAreaInput.value = record.area;
        els.visitDateInput.value = record.date || todayString();
        els.visitFoodSelect.value = record.food;
        els.visitMenusInput.value = record.menus.join(', ');
        els.visitMemoInput.value = record.memo;
        els.visitSaveBtn.textContent = '수정 저장';
        syncStarButtons();
        setVisitStatus('기록을 수정 중입니다.', true);
        els.visitSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      var deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'map-link record-btn danger';
      deleteBtn.textContent = '삭제';
      deleteBtn.addEventListener('click', function () {
        if (!window.confirm(record.name + ' 기록을 삭제할까요?')) return;
        visits = core.deleteVisit(visits, record.id);
        if (editingVisitId === record.id) resetVisitForm();
        saveVisits();
        renderVisits();
        setVisitStatus('기록을 삭제했습니다.', true);
      });
      row.appendChild(editBtn);
      row.appendChild(deleteBtn);
      card.appendChild(row);
      els.visitList.appendChild(card);
    });
  }

  els.visitSaveBtn.addEventListener('click', function () {
    if (!els.visitNameInput.value.trim()) {
      setVisitStatus('식당명을 먼저 입력하세요.');
      els.visitNameInput.focus();
      return;
    }
    var wasEditing = Boolean(editingVisitId);
    visits = core.upsertVisit(visits, {
      id: editingVisitId,
      name: els.visitNameInput.value,
      area: els.visitAreaInput.value,
      date: els.visitDateInput.value,
      rating: visitRating,
      menus: els.visitMenusInput.value,
      memo: els.visitMemoInput.value,
      food: els.visitFoodSelect.value
    });
    saveVisits();
    resetVisitForm();
    renderVisits();
    setVisitStatus(wasEditing ? '기록을 수정했습니다.' : '방문 기록을 저장했습니다.', true);
  });

  els.visitResetBtn.addEventListener('click', function () {
    resetVisitForm();
    setVisitStatus('');
  });

  els.visitSearchInput.addEventListener('input', renderVisits);
  els.visitFoodFilter.addEventListener('change', renderVisits);
  els.visitSortSelect.addEventListener('change', renderVisits);

  fillFoodSelect(els.visitFoodSelect, '선택 안 함');
  fillFoodSelect(els.visitFoodFilter, '전체');
  resetVisitForm();
  renderVisits();

  els.coursePlaceInput.value = settings.coursePlace || '';
  syncChips();
  syncFoodChips();
  renderRules();
  syncSettingsInputs();
  syncFirstFields();
  renderCaptures();
  renderSignalCaptures();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* 오프라인 캐시 실패 무시 */ });
    });
  }
})();
