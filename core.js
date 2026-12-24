// 썸답장 코어 로직: 프롬프트 빌더 / 응답 파싱 / API 호출
// 브라우저와 Node 테스트에서 함께 쓴다. DOM·localStorage에 의존하지 않는다.
(function (global) {
  'use strict';

  var VERSION = 'v1';

  // 기본 모델 (2026-12 검색 확인, 설정 화면에서 편집 가능)
  var DEFAULT_MODELS = {
    claude: 'claude-haiku-5-5',
    openai: 'gpt-6-luna',
    custom: ''
  };

  var STAGES = ['처음', '썸 초반', '썸 후반'];
  var PURPOSES = ['대화 이어가기', '약속 잡기', '호감 표현', '선 긋기', '수습'];
  var TONES = ['존댓말', '반말'];
  var LAUGH_LEVELS = ['없음', '가끔', '자주'];
  var LENGTHS = ['짧게', '보통', '길게'];
  var PROVIDERS = ['claude', 'openai', 'custom'];
  var BUDGETS = ['3만원 이하', '3~5만원', '5~10만원', '10만원 이상'];
  var MOODS = ['가볍게', '로맨틱', '액티비티', '맛집 중심', '조용히 대화'];

  // 캡처 기본값: 최대 3장, 긴 변 1568px로 줄여 JPEG로 전송한다.
  var MAX_CAPTURES = 3;
  var MAX_IMAGE_EDGE = 1568;
  var IMAGE_JPEG_QUALITY = 0.85;

  function laughGuide(level) {
    if (level === '없음') return 'ㅋㅋ와 이모티콘을 쓰지 않는다';
    if (level === '자주') return 'ㅋㅋ나 이모티콘을 자주 써서 가볍고 친근하게';
    return 'ㅋㅋ나 이모티콘은 가끔만 자연스럽게';
  }

  function lengthGuide(length) {
    if (length === '짧게') return '한 문장, 짧게';
    if (length === '길게') return '두세 문장, 조금 길게';
    return '한두 문장, 보통 길이로';
  }

  // 답장 생성 가능 여부: 텍스트 메시지와 캡처 중 하나는 있어야 한다.
  function hasReplyInput(message, captureCount) {
    return Boolean(String(message || '').trim()) || Number(captureCount || 0) > 0;
  }

  // 긴 변이 maxEdge를 넘으면 비율을 유지해 줄인 크기를 돌려준다.
  function resizeDimensions(width, height, maxEdge) {
    var w = Number(width) || 0;
    var h = Number(height) || 0;
    var limit = Number(maxEdge) || MAX_IMAGE_EDGE;
    if (!w || !h) return { width: w, height: h };
    var longest = Math.max(w, h);
    if (longest <= limit) return { width: w, height: h };
    var scale = limit / longest;
    return {
      width: Math.max(1, Math.round(w * scale)),
      height: Math.max(1, Math.round(h * scale))
    };
  }

  // input: { message, context, stage, purpose, captureCount }
  // style: { tone, laugh, length }
  // rules: 문자열 배열 (rules.js의 RULES)
  function buildPrompt(input, style, rules) {
    input = input || {};
    style = style || {};
    rules = rules || [];
    var captureCount = Number(input.captureCount || 0);
    var message = String(input.message || '').trim();
    var lines = [];
    lines.push('너는 썸 타는 상대에게 보낼 답장을 대신 써주는 도우미다.');
    lines.push('아래 정보를 보고 답장 3안을 만들어라.');
    if (captureCount > 0) {
      lines.push('');
      lines.push('[대화 캡처]');
      lines.push('첨부한 캡처 ' + captureCount + '장을 보고 답장을 만들어라. 캡처에서 누가 어떤 말을 했는지, 마지막 상대 메시지가 무엇인지, 대화 온도가 어떤지 먼저 읽어라.');
      lines.push('캡처 속 이름·프로필 사진 등 개인정보는 답장에 쓰지 마라. 상대 이름으로 부르지 말고, 캡처에서 읽은 사실을 아는 척 과하게 드러내지 마라.');
    }
    if (message) {
      lines.push('');
      lines.push('[상대 메시지]');
      lines.push(message);
    }
    if (input.context && String(input.context).trim()) {
      lines.push('');
      lines.push('[최근 대화 맥락]');
      lines.push(String(input.context).trim());
    }
    lines.push('');
    lines.push('[상황]');
    lines.push('- 관계 단계: ' + (input.stage || '썸 초반'));
    lines.push('- 목적: ' + (input.purpose || '대화 이어가기'));
    lines.push('');
    lines.push('[내 말투]');
    lines.push('- ' + (style.tone || '존댓말') + '로 쓴다');
    lines.push('- ' + laughGuide(style.laugh));
    lines.push('- 길이는 ' + lengthGuide(style.length));
    lines.push('');
    lines.push('[규칙]');
    rules.forEach(function (rule, i) {
      lines.push((i + 1) + '. ' + rule);
    });
    lines.push('');
    lines.push('[출력 형식]');
    lines.push('설명 없이 아래 JSON만 출력해라. 코드 블록 표시도 붙이지 마라.');
    lines.push('{"replies":[{"tone":"담백","text":"답장 본문","intent":"이 답장의 의도 한 줄"},{"tone":"다정","text":"답장 본문","intent":"이 답장의 의도 한 줄"},{"tone":"플러팅","text":"답장 본문","intent":"이 답장의 의도 한 줄"}]}');
    lines.push('text에는 실제로 보낼 답장만 넣고, intent는 왜 이렇게 쓰는지 한 줄로 설명한다.');
    return lines.join('\n');
  }

  // input: { place, when, stage, budget, mood, preference }
  // style: { tone, laugh, length } — 제안 멘트 말투에 쓴다.
  function buildCoursePrompt(input, style) {
    input = input || {};
    style = style || {};
    var lines = [];
    lines.push('너는 썸 타는 상대와의 데이트 코스를 짜주는 도우미다.');
    lines.push('아래 조건으로 시간순 데이트 코스를 만들어라.');
    lines.push('');
    lines.push('[조건]');
    lines.push('- 장소·지역: ' + String(input.place || '').trim());
    if (input.when && String(input.when).trim()) {
      lines.push('- 날짜·시간대: ' + String(input.when).trim());
    }
    lines.push('- 관계 단계: ' + (input.stage || '썸 초반'));
    lines.push('- 예산대 (2인 기준): ' + (input.budget || '3~5만원'));
    lines.push('- 분위기·목적: ' + (input.mood || '가볍게'));
    if (input.preference && String(input.preference).trim()) {
      lines.push('- 상대 취향·제약: ' + String(input.preference).trim());
    }
    lines.push('');
    lines.push('[코스 규칙]');
    lines.push('1. 이동 동선이 짧아지도록 한 지역 안에서 순서대로 이어지게 짜라. 장소 사이 이동 방법(도보·지하철 등)과 대략의 이동 시간을 적어라.');
    lines.push('2. 각 장소마다 예상 소요 시간과, 왜 이 순서에 넣었는지 한 줄로 설명해라.');
    lines.push('3. 실재가 확실하지 않은 상호는 단정하지 마라. 확실하지 않으면 상호 대신 장소 유형(예: "조용한 카페")으로 적고, 후보 이름은 예시임을 알 수 있게 써라. 폐업했을 수 있는 가게를 확정적으로 추천하지 마라.');
    lines.push('4. 관계 단계에 맞게 부담 없는 코스로 짜라. 처음 만나는 단계면 짧고 가볍게, 썸 후반이면 조금 더 길고 로맨틱하게.');
    lines.push('5. 예산대를 넘지 않게 구성해라.');
    lines.push('6. 비가 오거나 예약에 실패했을 때의 대안을 한 줄로 넣어라.');
    lines.push('7. 상대에게 보낼 제안 멘트를 1개 만들어라. 말투는 ' + (style.tone || '존댓말') + ', ' + laughGuide(style.laugh) + ', 길이는 ' + lengthGuide(style.length) + '. 부담 주지 말고 선택지를 주는 식으로 써라.');
    lines.push('');
    lines.push('[출력 형식]');
    lines.push('설명 없이 아래 JSON만 출력해라. 코드 블록 표시도 붙이지 마라.');
    lines.push('{"course":[{"order":1,"name":"장소 후보 이름 또는 유형","type":"장소 유형","duration":"예상 소요 시간","move":"다음 장소까지 이동 방법","why":"왜 이 순서인지 한 줄"}],"backup":"비·예약 실패 시 대안 한 줄","proposal":"상대에게 보낼 제안 멘트"}');
    lines.push('course는 3~5곳으로 구성한다. 마지막 장소의 move는 비워도 된다.');
    return lines.join('\n');
  }

  // JSON 후보들을 순서대로 파싱 시도하는 공통 헬퍼.
  function jsonCandidates(text) {
    var cleaned = String(text == null ? '' : text).replace(/```(?:json)?/gi, '').trim();
    var candidates = [cleaned];
    var start = cleaned.indexOf('{');
    var end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) candidates.push(cleaned.slice(start, end + 1));
    var aStart = cleaned.indexOf('[');
    var aEnd = cleaned.lastIndexOf(']');
    if (aStart !== -1 && aEnd > aStart) candidates.push(cleaned.slice(aStart, aEnd + 1));
    return candidates;
  }

  // AI 응답 텍스트에서 3안을 파싱한다. 실패하면 { ok:false, raw } 폴백.
  function parseReplyResponse(text) {
    var raw = String(text == null ? '' : text);
    var candidates = jsonCandidates(raw);
    for (var i = 0; i < candidates.length; i++) {
      try {
        var data = JSON.parse(candidates[i]);
        var list = Array.isArray(data) ? data : data.replies;
        if (Array.isArray(list)) {
          var replies = list
            .filter(function (r) { return r && typeof r.text === 'string' && r.text.trim(); })
            .map(function (r) {
              return {
                tone: typeof r.tone === 'string' && r.tone.trim() ? r.tone.trim() : '답장',
                text: r.text.trim(),
                intent: typeof r.intent === 'string' ? r.intent.trim() : ''
              };
            });
          if (replies.length) return { ok: true, replies: replies, raw: raw };
        }
      } catch (e) { /* 다음 후보 시도 */ }
    }
    return { ok: false, replies: [], raw: raw };
  }

  function str(v) { return typeof v === 'string' ? v.trim() : ''; }

  // AI 응답 텍스트에서 데이트 코스를 파싱한다. 실패하면 { ok:false, raw } 폴백.
  function parseCourseResponse(text) {
    var raw = String(text == null ? '' : text);
    var candidates = jsonCandidates(raw);
    for (var i = 0; i < candidates.length; i++) {
      try {
        var data = JSON.parse(candidates[i]);
        var list = Array.isArray(data) ? data : (data.course || data.places || data.items);
        if (Array.isArray(list)) {
          var course = list
            .filter(function (p) { return p && (str(p.name) || str(p.title) || str(p.place)); })
            .map(function (p, idx) {
              return {
                order: Number(p.order) || idx + 1,
                name: str(p.name) || str(p.title) || str(p.place),
                type: str(p.type) || str(p.category),
                duration: str(p.duration) || str(p.time),
                move: str(p.move) || str(p.transport),
                why: str(p.why) || str(p.reason)
              };
            })
            .sort(function (a, b) { return a.order - b.order; });
          if (course.length) {
            return {
              ok: true,
              course: course,
              backup: str(data.backup) || str(data.alternative),
              proposal: str(data.proposal) || str(data.message),
              raw: raw
            };
          }
        }
      } catch (e) { /* 다음 후보 시도 */ }
    }
    return { ok: false, course: [], backup: '', proposal: '', raw: raw };
  }

  // 지도 검색 링크. 네이버: map.naver.com/p/search/{검색어},
  // 카카오: map.kakao.com/link/search/{검색어} (공식 URL 가이드 형식).
  function mapLinks(query) {
    var q = encodeURIComponent(String(query || '').trim());
    return {
      naver: 'https://map.naver.com/p/search/' + q,
      kakao: 'https://map.kakao.com/link/search/' + q
    };
  }

  function normalizeBaseUrl(baseUrl) {
    return String(baseUrl || '').trim().replace(/\/+$/, '');
  }

  // images: [{ mediaType, data }] — data는 base64 본문(data: 접두사 없음)
  function claudeContent(prompt, images) {
    if (!images || !images.length) return prompt;
    var content = images.map(function (img) {
      return {
        type: 'image',
        source: { type: 'base64', media_type: img.mediaType || 'image/jpeg', data: img.data }
      };
    });
    content.push({ type: 'text', text: prompt });
    return content;
  }

  function openAiContent(prompt, images) {
    if (!images || !images.length) return prompt;
    var content = [{ type: 'text', text: prompt }];
    images.forEach(function (img) {
      content.push({
        type: 'image_url',
        image_url: { url: 'data:' + (img.mediaType || 'image/jpeg') + ';base64,' + img.data }
      });
    });
    return content;
  }

  // settings: { provider, apiKey, model, baseUrl }
  function buildApiRequest(settings, prompt, images) {
    var provider = settings.provider || 'claude';
    var model = String(settings.model || '').trim();
    if (provider === 'claude') {
      return {
        url: 'https://api.anthropic.com/v1/messages',
        options: {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': settings.apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true'
          },
          body: JSON.stringify({
            model: model,
            max_tokens: 1024,
            messages: [{ role: 'user', content: claudeContent(prompt, images) }]
          })
        }
      };
    }
    var base = provider === 'custom'
      ? normalizeBaseUrl(settings.baseUrl)
      : 'https://api.openai.com/v1';
    var url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
    return {
      url: url,
      options: {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'authorization': 'Bearer ' + settings.apiKey
        },
        body: JSON.stringify({
          model: model,
          messages: [{ role: 'user', content: openAiContent(prompt, images) }]
        })
      }
    };
  }

  function extractApiText(provider, data) {
    if (!data) return '';
    if (provider === 'claude') {
      if (Array.isArray(data.content)) {
        return data.content
          .filter(function (c) { return c && c.type === 'text' && typeof c.text === 'string'; })
          .map(function (c) { return c.text; })
          .join('\n');
      }
      return '';
    }
    if (Array.isArray(data.choices) && data.choices[0] && data.choices[0].message) {
      return String(data.choices[0].message.content || '');
    }
    return '';
  }

  var VISION_ERROR_RE = /image|vision|multimodal|media|unsupported|does not support|not support/i;

  // fetchFn 주입 가능 (테스트에서 mock). 성공 시 응답 텍스트, 실패 시 Error throw.
  function callApi(settings, prompt, fetchFn, images) {
    var doFetch = fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
    if (!doFetch) return Promise.reject(new Error('이 환경에서는 API를 호출할 수 없습니다.'));
    var req = buildApiRequest(settings, prompt, images);
    return Promise.resolve(doFetch(req.url, req.options)).then(function (res) {
      return Promise.resolve(res.text()).then(function (bodyText) {
        if (!res.ok) {
          var detail = '';
          try {
            var errData = JSON.parse(bodyText);
            detail = (errData.error && (errData.error.message || errData.error.type)) || '';
          } catch (e) { detail = String(bodyText || '').slice(0, 200); }
          var message = 'API 오류 (' + res.status + ')' + (detail ? ': ' + detail : '');
          if (images && images.length && (res.status === 400 || VISION_ERROR_RE.test(detail))) {
            message += ' — 선택한 모델이 이미지(캡처) 입력을 지원하지 않을 수 있습니다. 비전 지원 모델로 바꾸거나, 캡처를 빼고 텍스트로 시도하세요.';
          }
          throw new Error(message);
        }
        var data;
        try { data = JSON.parse(bodyText); }
        catch (e) { throw new Error('API 응답을 해석하지 못했습니다.'); }
        var text = extractApiText(settings.provider || 'claude', data);
        if (!text.trim()) throw new Error('API 응답이 비어 있습니다.');
        return text;
      });
    });
  }

  var api = {
    VERSION: VERSION,
    DEFAULT_MODELS: DEFAULT_MODELS,
    STAGES: STAGES,
    PURPOSES: PURPOSES,
    TONES: TONES,
    LAUGH_LEVELS: LAUGH_LEVELS,
    LENGTHS: LENGTHS,
    PROVIDERS: PROVIDERS,
    BUDGETS: BUDGETS,
    MOODS: MOODS,
    MAX_CAPTURES: MAX_CAPTURES,
    MAX_IMAGE_EDGE: MAX_IMAGE_EDGE,
    IMAGE_JPEG_QUALITY: IMAGE_JPEG_QUALITY,
    hasReplyInput: hasReplyInput,
    resizeDimensions: resizeDimensions,
    buildPrompt: buildPrompt,
    buildCoursePrompt: buildCoursePrompt,
    parseReplyResponse: parseReplyResponse,
    parseCourseResponse: parseCourseResponse,
    mapLinks: mapLinks,
    buildApiRequest: buildApiRequest,
    extractApiText: extractApiText,
    callApi: callApi
  };

  global.SomeReplyCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
