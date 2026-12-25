// Signal Note 코어 로직: 프롬프트 빌더 / 응답 파싱 / API 호출
// 브라우저와 Node 테스트에서 함께 쓴다. DOM·localStorage에 의존하지 않는다.
(function (global) {
  'use strict';

  var VERSION = 'v7';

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
  var SITUATIONS = ['첫 연락', '재연락', '약속 제안'];
  var VERDICTS = ['관심 있음 가능성', '애매함', '관심 없음 가능성'];

  // 데이트 코스 음식 종류: 대분류만 골라도 되고, 세부 종류를 복수 선택해도 된다.
  // 저장값은 대분류는 '한식', 세부는 '한식 고기·구이' 형태다.
  var FOOD_GROUPS = [
    { category: '한식', items: ['고기·구이', '국밥·찌개', '냉면·면', '한정식'] },
    { category: '중식', items: ['중식당', '마라·훠궈', '딤섬'] },
    { category: '양식', items: ['이탈리안', '스테이크', '프렌치·브런치'] },
    { category: '일식', items: ['스시·오마카세', '라멘·우동', '이자카야'] },
    { category: '아시안', items: ['태국', '베트남', '인도'] },
    { category: '기타', items: ['멕시칸', '해산물', '분식', '비건·건강식', '카페·디저트 중심', '술·바 중심'] }
  ];
  var FOOD_OPTIONS = [];
  FOOD_GROUPS.forEach(function (group) {
    FOOD_OPTIONS.push(group.category);
    group.items.forEach(function (item) { FOOD_OPTIONS.push(group.category + ' ' + item); });
  });

  // 유효한 음식 선택만 남기고 그룹 순서대로 정렬한다.
  // 대분류가 선택돼 있으면 같은 그룹의 세부 선택은 중복이라 제거한다.
  function normalizeFoodSelection(values) {
    var picked = {};
    (Array.isArray(values) ? values : []).forEach(function (v) {
      if (FOOD_OPTIONS.indexOf(v) !== -1) picked[v] = true;
    });
    return FOOD_OPTIONS.filter(function (option) {
      if (!picked[option]) return false;
      var space = option.indexOf(' ');
      if (space !== -1 && picked[option.slice(0, space)]) return false;
      return true;
    });
  }

  // 음식 칩 토글: 대분류를 고르면 그 그룹 세부를 비우고,
  // 세부를 고르면 대분류 선택을 해제한다.
  function toggleFoodSelection(values, value) {
    var current = normalizeFoodSelection(values);
    if (FOOD_OPTIONS.indexOf(value) === -1) return current;
    if (current.indexOf(value) !== -1) {
      return current.filter(function (v) { return v !== value; });
    }
    var category = value.split(' ')[0];
    var isCategory = value.indexOf(' ') === -1;
    var next = current.filter(function (v) {
      return isCategory ? v.split(' ')[0] !== category : v !== category;
    });
    next.push(value);
    return normalizeFoodSelection(next);
  }

  // --- 방문 식당 기록 ---
  // 기록 형태: { id, name, area, date, rating(1~5), menus[], memo, food }
  // food는 FOOD_OPTIONS 중 하나(대분류 또는 세부) 또는 ''(선택 안 함).
  // 상대 정보는 기록에 넣지 않는다.
  function parseMenuList(value) {
    var list = Array.isArray(value) ? value : String(value || '').split(/[,\n]/);
    var seen = {};
    var out = [];
    list.forEach(function (item) {
      var menu = String(item || '').trim();
      if (menu && !seen[menu]) { seen[menu] = true; out.push(menu); }
    });
    return out;
  }

  function normalizeVisitRecord(record) {
    if (!record || typeof record !== 'object') return null;
    var name = String(record.name || '').trim();
    if (!name) return null;
    var rating = Math.round(Number(record.rating) || 0);
    rating = Math.max(1, Math.min(5, rating || 5));
    var date = String(record.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = '';
    return {
      id: String(record.id || '').trim() || ('v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)),
      name: name,
      area: String(record.area || '').trim(),
      date: date,
      rating: rating,
      menus: parseMenuList(record.menus),
      memo: String(record.memo || '').trim(),
      food: FOOD_OPTIONS.indexOf(record.food) !== -1 ? record.food : ''
    };
  }

  function normalizeVisits(values) {
    var seen = {};
    return (Array.isArray(values) ? values : [])
      .map(normalizeVisitRecord)
      .filter(function (record) {
        if (!record || seen[record.id]) return false;
        seen[record.id] = true;
        return true;
      });
  }

  // 같은 id면 교체(수정), 없으면 추가. 원본 배열은 바꾸지 않는다.
  function upsertVisit(visits, record) {
    var normalized = normalizeVisitRecord(record);
    var list = normalizeVisits(visits);
    if (!normalized) return list;
    var index = -1;
    list.forEach(function (item, i) { if (item.id === normalized.id) index = i; });
    if (index === -1) list.push(normalized);
    else list[index] = normalized;
    return list;
  }

  function deleteVisit(visits, id) {
    return normalizeVisits(visits).filter(function (item) { return item.id !== id; });
  }

  // sort: 'recent'(최신순, 기본) 또는 'rating'(별점순, 같으면 최신순)
  function sortVisits(visits, sort) {
    return normalizeVisits(visits).sort(function (a, b) {
      if (sort === 'rating' && b.rating !== a.rating) return b.rating - a.rating;
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return b.rating - a.rating;
    });
  }

  // options: { query, food } — 검색은 식당명·지역·메뉴·메모, 음식 필터는
  // 대분류면 그 그룹 전체, 세부면 정확히 일치하는 기록만 남긴다.
  function filterVisits(visits, options) {
    options = options || {};
    var query = String(options.query || '').trim().toLowerCase();
    var food = FOOD_OPTIONS.indexOf(options.food) !== -1 ? options.food : '';
    return normalizeVisits(visits).filter(function (record) {
      if (food) {
        var matchesFood = food.indexOf(' ') === -1
          ? record.food === food || record.food.indexOf(food + ' ') === 0
          : record.food === food;
        if (!matchesFood) return false;
      }
      if (!query) return true;
      var haystack = [record.name, record.area, record.food, record.memo]
        .concat(record.menus).join(' ').toLowerCase();
      return haystack.indexOf(query) !== -1;
    });
  }

  function visitLine(record) {
    var parts = [record.name];
    var detail = [];
    if (record.area) detail.push(record.area);
    if (record.food) detail.push(record.food);
    detail.push('별점 ' + record.rating + '점');
    if (record.menus.length) detail.push('맛있었던 메뉴: ' + record.menus.join(', '));
    return '- ' + parts.join('') + ' (' + detail.join(', ') + ')';
  }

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

  // input: { place, when, stage, budget, mood, foods, preference, visits }
  // style: { tone, laugh, length } — 제안 멘트 말투에 쓴다.
  function buildCoursePrompt(input, style) {
    input = input || {};
    style = style || {};
    var foods = normalizeFoodSelection(input.foods);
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
    lines.push('- 음식 종류: ' + (foods.length ? foods.join(', ') : '상관없음'));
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
    if (foods.length) {
      lines.push('6. 메인 식사 장소는 선택한 음식 종류(' + foods.join(', ') + ') 중 하나로 정해라. 복수 선택이면 그중 하나로 메인 식사를 정하거나 식사와 후식 등으로 나눠 반영하고, 선택하지 않은 음식 종류를 메인 식사로 넣지 마라. 나머지 장소(카페·산책·전시 등)는 그 식사와 어울리게 구성해라.');
    } else {
      lines.push('6. 음식 종류는 상관없다. 지역·예산·분위기에 맞는 메인 식사를 골라라.');
    }
    lines.push('7. 비가 오거나 예약에 실패했을 때의 대안을 한 줄로 넣어라.');
    lines.push('8. 상대에게 보낼 제안 멘트를 1개 만들어라. 말투는 ' + (style.tone || '존댓말') + ', ' + laughGuide(style.laugh) + ', 길이는 ' + lengthGuide(style.length) + '. 부담 주지 말고 선택지를 주는 식으로 써라.');
    lines.push('9. 식사·카페·디저트·술 장소마다 그곳에서 먹어봐야 할 대표 메뉴를 menus에 2~3개 넣어라. 카페·디저트 장소는 대표 음료·디저트를 넣어라. 산책·전시처럼 먹는 장소가 아니면 menus는 빈 배열로 둬라. 실제 메뉴가 확실하지 않으면 단정하지 말고 그 음식 종류의 대표 메뉴로 적고, 가격은 쓰지 마라.');
    var visits = normalizeVisits(input.visits);
    var highVisits = sortVisits(visits.filter(function (v) { return v.rating >= 4; }), 'rating').slice(0, 10);
    var lowVisits = sortVisits(visits.filter(function (v) { return v.rating <= 2; }), 'recent').slice(0, 10);
    if (highVisits.length || lowVisits.length) {
      lines.push('');
      lines.push('[방문 기록]');
      if (highVisits.length) {
        lines.push('별점 높은 방문 기록 (재방문 후보):');
        highVisits.forEach(function (v) { lines.push(visitLine(v)); });
        lines.push('위 기록은 지역·음식 종류·예산 조건에 맞을 때만 재방문 후보로 고려해라. 조건에 안 맞으면 억지로 넣지 말고, 새 장소와 섞어 구성해도 된다. 재방문 후보를 넣을 때는 맛있었던 메뉴를 menus에 우선 넣어라.');
      }
      if (lowVisits.length) {
        lines.push('별점 낮은 방문 기록 (제외):');
        lowVisits.forEach(function (v) { lines.push(visitLine(v)); });
        lines.push('위 기록의 식당은 코스에 넣지 마라.');
      }
    }
    lines.push('');
    lines.push('[출력 형식]');
    lines.push('설명 없이 아래 JSON만 출력해라. 코드 블록 표시도 붙이지 마라.');
    lines.push('{"course":[{"order":1,"name":"장소 후보 이름 또는 유형","type":"장소 유형","duration":"예상 소요 시간","move":"다음 장소까지 이동 방법","why":"왜 이 순서인지 한 줄","menus":["먹어봐야 할 메뉴 1","먹어봐야 할 메뉴 2"]}],"backup":"비·예약 실패 시 대안 한 줄","proposal":"상대에게 보낼 제안 멘트"}');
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
                why: str(p.why) || str(p.reason),
                menus: parseMenuList(p.menus || p.recommendedMenus || p.menu || p.signatureMenus).slice(0, 3)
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


  function styleLines(style) {
    return [
      '- ' + (style.tone || '존댓말') + '로 쓴다',
      '- ' + laughGuide(style.laugh),
      '- 길이는 ' + lengthGuide(style.length)
    ];
  }

  function ruleLines(rules) {
    var lines = ['', '[규칙]'];
    (rules || []).forEach(function (rule, i) { lines.push((i + 1) + '. ' + rule); });
    return lines;
  }

  // input: { conversation, stage, captureCount }
  // 호감/관심 없음 신호 판독. 단정과 가짜 정밀도를 금지한다.
  function buildSignalPrompt(input, rules) {
    input = input || {};
    var captureCount = Number(input.captureCount || 0);
    var conversation = String(input.conversation || '').trim();
    var lines = [];
    lines.push('너는 썸 타는 상대의 대화에서 호감 신호를 읽어주는 도우미다.');
    lines.push('아래 대화를 보고 상대의 관심 정도를 판독해라.');
    if (captureCount > 0) {
      lines.push('');
      lines.push('[대화 캡처]');
      lines.push('첨부한 캡처 ' + captureCount + '장을 보고 판독해라. 캡처에서 누가 어떤 말을 했는지, 답장 길이·속도·질문 여부·먼저 연락하는 쪽이 누구인지 읽어라.');
      lines.push('캡처 속 이름·프로필 사진 등 개인정보는 판독 결과에 쓰지 마라.');
    }
    if (conversation) {
      lines.push('');
      lines.push('[대화 내용]');
      lines.push(conversation);
    }
    lines.push('');
    lines.push('[상황]');
    lines.push('- 관계 단계: ' + (input.stage || '썸 초반'));
    lines.push('');
    lines.push('[판독 규칙]');
    lines.push('1. 단정하지 마라. 판정은 "관심 있음 가능성", "애매함", "관심 없음 가능성" 중 하나로만 하고, 퍼센트나 점수 같은 숫자로 정밀한 척하지 마라.');
    lines.push('2. 근거는 상대의 실제 행동을 인용해서 적어라. 대화에 없는 사실을 지어내지 마라.');
    lines.push('3. 반대 근거와 주의도 함께 적어라. 단답 한두 번, 답장이 늦은 것 하나로 관심 없다고 단정하지 마라. 바쁜 일정 같은 다른 설명이 가능한지 따져라.');
    lines.push('4. 성별 본성, MBTI 유형, 잠재의식 같은 일반화로 판독하지 마라. 이 대화에서 드러난 행동만으로 판단해라.');
    lines.push('5. 다음 행동은 한 가지만 구체적으로 추천해라. 안달나게 하기, 질투 유발, 일부러 답장 늦추기, 거짓 명분 같은 조작 전술은 추천하지 마라.');
    lines.push('6. 하지 말 것도 적어라. 연속 메시지, 추궁, 눈치 주는 말투처럼 관계를 해치는 행동을 짚어라.');
    lines.push('7. 상대가 말한 선호를 속뜻으로 단정하거나 부정하지 마라. 옷 링크·선물 같은 간접 신호 하나로 호감·이별을 단정하지 마라.');
    lines.push('8. 상대가 취했거나 피곤해 보이거나 무반응 신호가 있으면 다음 행동으로 제안 중단을 권해라. 약속 제안이 대안 없이 반복 거절된 정황이 보이면 추가 제안을 멈추라고 권해라.');
    lines = lines.concat(ruleLines(rules));
    lines.push('');
    lines.push('[출력 형식]');
    lines.push('설명 없이 아래 JSON만 출력해라. 코드 블록 표시도 붙이지 마라.');
    lines.push('{"verdict":"관심 있음 가능성|애매함|관심 없음 가능성 중 하나","evidence":["근거 1 (상대 행동 인용)","근거 2"],"counter":["반대 근거·주의 1"],"nextAction":"다음 행동 추천 한 가지","avoid":["하지 말 것 1","하지 말 것 2"]}');
    return lines.join('\n');
  }

  // input: { situation, stage, route, common, elapsed, lastSituation, newTopic, placeActivity, dateOptions }
  // style: { tone, laugh, length }
  function buildFirstContactPrompt(input, style, rules) {
    input = input || {};
    style = style || {};
    var situation = input.situation || '첫 연락';
    var lines = [];
    lines.push('너는 썸 타는 상대에게 먼저 보낼 문장을 대신 써주는 도우미다.');
    lines.push('아래 정보를 보고 "' + situation + '" 문장 3안을 만들어라.');
    lines.push('');
    lines.push('[상황]');
    lines.push('- 상황: ' + situation);
    lines.push('- 관계 단계: ' + (input.stage || '썸 초반'));
    if (situation === '첫 연락') {
      if (String(input.route || '').trim()) lines.push('- 알게 된 경로: ' + String(input.route).trim());
      if (String(input.common || '').trim()) lines.push('- 공통점·상대 정보: ' + String(input.common).trim());
      lines.push('');
      lines.push('[첫 연락 규칙]');
      lines.push('1. 뻔하게 시작해라. 누구인지 밝히고 가볍게 인사하는 정도면 충분하다. 특별 멘트 강박을 버려라.');
      lines.push('2. 거짓 명분을 만들지 마라. 닮은 사람 봤다, 꿈에 나왔다 같은 사실이 아닌 핑계는 금지한다.');
      lines.push('3. 질문은 최대 하나, 답하기 쉬운 것만 묻는다. 호구조사를 하지 않는다.');
      lines.push('4. 소개팅 앱 첫 메시지라면 인사와 상대 프로필 소재 하나로 짧게 열어라. 자기소개를 나열하거나 처음부터 연락처를 요구하지 마라.');
    } else if (situation === '재연락') {
      if (String(input.elapsed || '').trim()) lines.push('- 마지막 대화 후 경과: ' + String(input.elapsed).trim());
      if (String(input.lastSituation || '').trim()) lines.push('- 마지막 상황: ' + String(input.lastSituation).trim());
      if (String(input.newTopic || '').trim()) lines.push('- 새 소재: ' + String(input.newTopic).trim());
      lines.push('');
      lines.push('[재연락 규칙]');
      lines.push('1. 이전 대화와 연결된 새 소재로 한 번만 연락하는 문장으로 써라. 새 소재가 주어지지 않았으면 마지막 상황에서 자연스럽게 이어지는 가벼운 소재를 제안해라.');
      lines.push('2. 답장이 없었던 이유를 묻거나 추궁하지 마라. 눈치 주는 말투("바쁘신가 봐요" 등)도 금지한다.');
      lines.push('3. 거짓 명분을 만들지 마라. 상대가 답하지 않아도 부담이 남지 않게 가볍게 끝내라.');
      lines.push('4. 오프라인 만남 직후 첫 연락이라면 그날 나눈 소재 하나만 언급해라. 고백과 다음 약속 제안을 한 번에 넣지 마라.');
    } else {
      if (String(input.placeActivity || '').trim()) lines.push('- 희망 장소·활동: ' + String(input.placeActivity).trim());
      if (String(input.dateOptions || '').trim()) lines.push('- 날짜·시간 선택지: ' + String(input.dateOptions).trim());
      lines.push('');
      lines.push('[약속 제안 규칙]');
      lines.push('1. 막연하게 묻지 말고 날짜·시간·장소 중 구체적인 선택지를 제시해라. 상대가 고르기 쉽게 두 가지 안팎으로 좁혀라.');
      lines.push('2. 부담을 주지 마라. 제안은 한 번만 하고 거절해도 된다는 출구를 함께 제시해라. 거절·망설임 뒤에 재설득하거나 다른 수단으로 연락처를 다시 요구하는 문장은 만들지 마라.');
      lines.push('2-1. 상대가 취했거나 피곤해 보이거나 무반응인 정황이 입력에 있으면 제안 문장 대신 가볍게 마무리하는 문장으로 바꿔라. 약속이 대안 없이 반복 거절된 정황이면 더 제안하지 말고 물러나는 문장으로 써라.');
      lines.push('3. 데이트 코스 전체를 설명하지 마라. 약속을 잡는 문장 자체에만 집중해라.');
      lines.push('4. 상대가 거절하거나 미룰 때 쓸 후속 문장을 1개 만들어라. 아쉬움을 드러내거나 재촉하지 말고 가볍게 물러나는 문장으로 써라.');
    }
    lines.push('');
    lines.push('[내 말투]');
    lines = lines.concat(styleLines(style));
    lines = lines.concat(ruleLines(rules));
    lines.push('');
    lines.push('[출력 형식]');
    lines.push('설명 없이 아래 JSON만 출력해라. 코드 블록 표시도 붙이지 마라.');
    if (situation === '약속 제안') {
      lines.push('{"messages":[{"tone":"담백","text":"제안 문장","intent":"의도 한 줄"},{"tone":"다정","text":"제안 문장","intent":"의도 한 줄"},{"tone":"플러팅","text":"제안 문장","intent":"의도 한 줄"}],"followUp":"거절·미루기 시 후속 문장"}');
    } else {
      lines.push('{"messages":[{"tone":"담백","text":"보낼 문장","intent":"의도 한 줄"},{"tone":"다정","text":"보낼 문장","intent":"의도 한 줄"},{"tone":"플러팅","text":"보낼 문장","intent":"의도 한 줄"}]}');
    }
    lines.push('text에는 실제로 보낼 문장만 넣고, intent는 왜 이렇게 쓰는지 한 줄로 설명한다.');
    return lines.join('\n');
  }

  function strList(v) {
    if (Array.isArray(v)) return v.map(str).filter(Boolean);
    var one = str(v);
    return one ? [one] : [];
  }

  // 신호 판독 응답 파싱. 실패하면 { ok:false, raw } 폴백.
  function parseSignalResponse(text) {
    var raw = String(text == null ? '' : text);
    var candidates = jsonCandidates(raw);
    for (var i = 0; i < candidates.length; i++) {
      try {
        var data = JSON.parse(candidates[i]);
        if (data && !Array.isArray(data) && (str(data.verdict) || strList(data.evidence).length)) {
          var verdict = str(data.verdict);
          if (VERDICTS.indexOf(verdict) === -1) {
            verdict = VERDICTS.filter(function (v) { return verdict.indexOf(v.replace(' 가능성', '')) !== -1; })[0] || '애매함';
          }
          return {
            ok: true,
            verdict: verdict,
            evidence: strList(data.evidence),
            counter: strList(data.counter || data.caution || data.counterEvidence),
            nextAction: str(data.nextAction) || str(data.next),
            avoid: strList(data.avoid || data.dont),
            raw: raw
          };
        }
      } catch (e) { /* 다음 후보 시도 */ }
    }
    return { ok: false, verdict: '', evidence: [], counter: [], nextAction: '', avoid: [], raw: raw };
  }

  // 먼저 연락 응답 파싱. messages 3안 + followUp(선택). 실패하면 원문 폴백.
  function parseFirstContactResponse(text) {
    var raw = String(text == null ? '' : text);
    var candidates = jsonCandidates(raw);
    for (var i = 0; i < candidates.length; i++) {
      try {
        var data = JSON.parse(candidates[i]);
        var list = Array.isArray(data) ? data : (data.messages || data.replies);
        if (Array.isArray(list)) {
          var messages = list
            .filter(function (r) { return r && typeof r.text === 'string' && r.text.trim(); })
            .map(function (r) {
              return {
                tone: typeof r.tone === 'string' && r.tone.trim() ? r.tone.trim() : '문장',
                text: r.text.trim(),
                intent: typeof r.intent === 'string' ? r.intent.trim() : ''
              };
            });
          if (messages.length) {
            return {
              ok: true,
              messages: messages,
              followUp: Array.isArray(data) ? '' : (str(data.followUp) || str(data.followup)),
              raw: raw
            };
          }
        }
      } catch (e) { /* 다음 후보 시도 */ }
    }
    return { ok: false, messages: [], followUp: '', raw: raw };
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
    SITUATIONS: SITUATIONS,
    VERDICTS: VERDICTS,
    FOOD_GROUPS: FOOD_GROUPS,
    FOOD_OPTIONS: FOOD_OPTIONS,
    normalizeFoodSelection: normalizeFoodSelection,
    toggleFoodSelection: toggleFoodSelection,
    parseMenuList: parseMenuList,
    normalizeVisitRecord: normalizeVisitRecord,
    normalizeVisits: normalizeVisits,
    upsertVisit: upsertVisit,
    deleteVisit: deleteVisit,
    sortVisits: sortVisits,
    filterVisits: filterVisits,
    MAX_CAPTURES: MAX_CAPTURES,
    MAX_IMAGE_EDGE: MAX_IMAGE_EDGE,
    IMAGE_JPEG_QUALITY: IMAGE_JPEG_QUALITY,
    hasReplyInput: hasReplyInput,
    resizeDimensions: resizeDimensions,
    buildPrompt: buildPrompt,
    buildCoursePrompt: buildCoursePrompt,
    buildSignalPrompt: buildSignalPrompt,
    buildFirstContactPrompt: buildFirstContactPrompt,
    parseReplyResponse: parseReplyResponse,
    parseCourseResponse: parseCourseResponse,
    parseSignalResponse: parseSignalResponse,
    parseFirstContactResponse: parseFirstContactResponse,
    mapLinks: mapLinks,
    buildApiRequest: buildApiRequest,
    extractApiText: extractApiText,
    callApi: callApi
  };

  global.SomeReplyCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
