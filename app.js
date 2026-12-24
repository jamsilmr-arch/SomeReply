// 썸답장 UI 연결. 상대 메시지·대화 맥락·캡처·상대 취향은 저장하지 않고, 설정만 localStorage에 유지한다.
(function () {
  'use strict';
  var core = window.SomeReplyCore;
  var RULES = window.SomeReplyRules || [];
  var STORAGE_KEY = 'someReply.settings.v1';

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
    budget: '3~5만원',
    mood: '가볍게',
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

  function saveSettings() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (e) { /* 저장 실패 무시 */ }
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
    tabCourseBtn: $('tabCourseBtn'),
    replyTab: $('replyTab'),
    courseTab: $('courseTab'),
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
    copyCourseRawBtn: $('copyCourseRawBtn')
  };

  function setStatus(text, ok) {
    els.statusText.textContent = text || '';
    els.statusText.className = 'status' + (ok ? ' ok' : '');
  }

  function setCourseStatus(text, ok) {
    els.courseStatusText.textContent = text || '';
    els.courseStatusText.className = 'status' + (ok ? ' ok' : '');
  }

  // 탭 전환
  function showTab(course) {
    els.replyTab.hidden = course;
    els.courseTab.hidden = !course;
    els.tabReplyBtn.classList.toggle('active', !course);
    els.tabCourseBtn.classList.toggle('active', course);
    els.tabReplyBtn.setAttribute('aria-pressed', course ? 'false' : 'true');
    els.tabCourseBtn.setAttribute('aria-pressed', course ? 'true' : 'false');
  }

  els.tabReplyBtn.addEventListener('click', function () { showTab(false); });
  els.tabCourseBtn.addEventListener('click', function () { showTab(true); });

  // 칩 그룹: 클릭하면 settings에 반영하고 active 표시를 바꾼다.
  // stage처럼 두 탭에 같은 그룹이 있으면 양쪽 모두 함께 동기화된다.
  function syncChips() {
    document.querySelectorAll('.chips').forEach(function (group) {
      var key = group.getAttribute('data-group');
      group.querySelectorAll('.chip').forEach(function (chip) {
        var active = chip.getAttribute('data-value') === settings[key];
        chip.classList.toggle('active', active);
        chip.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    });
  }

  document.querySelectorAll('.chips').forEach(function (group) {
    var key = group.getAttribute('data-group');
    group.querySelectorAll('.chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        settings[key] = chip.getAttribute('data-value');
        if (key === 'provider') syncSettingsInputs();
        syncChips();
        saveSettings();
      });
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
        preference: els.coursePreferenceInput.value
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
  function renderCaptures() {
    els.capturePreview.innerHTML = '';
    captures.forEach(function (cap, index) {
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
        captures.splice(index, 1);
        renderCaptures();
      });
      item.appendChild(img);
      item.appendChild(removeBtn);
      els.capturePreview.appendChild(item);
    });
    els.captureNote.hidden = captures.length === 0;
    els.captureAddBtn.textContent = captures.length >= core.MAX_CAPTURES
      ? '캡처 최대 ' + core.MAX_CAPTURES + '장'
      : '캡처 올리기 (' + captures.length + '/' + core.MAX_CAPTURES + ')';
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

  els.captureAddBtn.addEventListener('click', function () {
    if (captures.length >= core.MAX_CAPTURES) {
      setStatus('캡처는 최대 ' + core.MAX_CAPTURES + '장까지 올릴 수 있습니다.');
      return;
    }
    els.captureInput.click();
  });

  els.captureInput.addEventListener('change', function () {
    var files = Array.prototype.slice.call(els.captureInput.files || [])
      .filter(function (f) { return /^image\//.test(f.type); });
    els.captureInput.value = '';
    if (!files.length) return;
    var room = core.MAX_CAPTURES - captures.length;
    if (files.length > room) {
      setStatus('캡처는 최대 ' + core.MAX_CAPTURES + '장까지라 앞의 ' + room + '장만 올립니다.');
      files = files.slice(0, room);
    }
    Promise.all(files.map(processImageFile)).then(function (processed) {
      captures = captures.concat(processed);
      renderCaptures();
      setStatus('캡처 ' + processed.length + '장을 올렸습니다. 저장되지 않습니다.', true);
    }).catch(function () {
      setStatus('이미지를 처리하지 못했습니다. 다른 캡처로 시도하세요.');
    });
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

        var query = area && place.name.indexOf(area) === -1 ? area + ' ' + place.name : place.name;
        var links = core.mapLinks(query);
        var linkRow = document.createElement('div');
        linkRow.className = 'map-links';
        linkRow.appendChild(mapLink('네이버지도', links.naver));
        linkRow.appendChild(mapLink('카카오맵', links.kakao));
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

  els.coursePlaceInput.value = settings.coursePlace || '';
  syncChips();
  syncSettingsInputs();
  renderCaptures();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* 오프라인 캐시 실패 무시 */ });
    });
  }
})();
