// 코어 테스트: node tests/core.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const core = require('../core.js');
const RULES = require('../rules.js');

let passed = 0;
function ok(name, fn) {
  return Promise.resolve().then(fn).then(() => { passed++; console.log('ok -', name); });
}

const baseInput = { message: '오늘 뭐 했어요?', context: '어제 카페 얘기함', stage: '썸 초반', purpose: '대화 이어가기' };
const baseStyle = { tone: '존댓말', laugh: '가끔', length: '보통' };

(async () => {
  await ok('프롬프트에 메시지·맥락·단계·목적이 반영된다', () => {
    const p = core.buildPrompt(baseInput, baseStyle, RULES);
    assert(p.includes('오늘 뭐 했어요?'));
    assert(p.includes('어제 카페 얘기함'));
    assert(p.includes('썸 초반'));
    assert(p.includes('대화 이어가기'));
    assert(p.includes('존댓말'));
  });

  await ok('규칙 전부가 프롬프트에 들어간다', () => {
    const p = core.buildPrompt(baseInput, baseStyle, RULES);
    RULES.forEach(r => assert(p.includes(r), '규칙 누락: ' + r));
    assert.strictEqual(RULES.length, 20);
  });

  await ok('설정 극단값 변경 시 프롬프트가 실제로 바뀐다 (말투·ㅋㅋ·길이·목적·단계)', () => {
    const a = core.buildPrompt(baseInput, { tone: '존댓말', laugh: '없음', length: '짧게' }, RULES);
    const b = core.buildPrompt(
      { ...baseInput, stage: '썸 후반', purpose: '약속 잡기' },
      { tone: '반말', laugh: '자주', length: '길게' }, RULES);
    assert.notStrictEqual(a, b);
    assert(a.includes('ㅋㅋ와 이모티콘을 쓰지 않는다'));
    assert(a.includes('한 문장, 짧게'));
    assert(b.includes('반말'));
    assert(b.includes('자주 써서'));
    assert(b.includes('두세 문장'));
    assert(b.includes('약속 잡기'));
    assert(b.includes('썸 후반'));
  });

  await ok('모든 단계·목적·말투·ㅋㅋ·길이 옵션이 프롬프트에 반영된다', () => {
    core.STAGES.forEach(s => assert(core.buildPrompt({ ...baseInput, stage: s }, baseStyle, RULES).includes(s)));
    core.PURPOSES.forEach(s => assert(core.buildPrompt({ ...baseInput, purpose: s }, baseStyle, RULES).includes(s)));
    core.TONES.forEach(s => assert(core.buildPrompt(baseInput, { ...baseStyle, tone: s }, RULES).includes(s)));
    const laughPrompts = core.LAUGH_LEVELS.map(s => core.buildPrompt(baseInput, { ...baseStyle, laugh: s }, RULES));
    assert.strictEqual(new Set(laughPrompts).size, 3);
    const lenPrompts = core.LENGTHS.map(s => core.buildPrompt(baseInput, { ...baseStyle, length: s }, RULES));
    assert.strictEqual(new Set(lenPrompts).size, 3);
  });

  await ok('맥락이 비면 맥락 섹션이 빠진다', () => {
    const p = core.buildPrompt({ ...baseInput, context: '  ' }, baseStyle, RULES);
    assert(!p.includes('[최근 대화 맥락]'));
  });

  await ok('JSON 파싱 성공: 3안 구조', () => {
    const text = JSON.stringify({ replies: [
      { tone: '담백', text: '저는 집에서 쉬었어요. OO님은요?', intent: '질문으로 이어감' },
      { tone: '다정', text: '오늘은 푹 쉬었어요ㅎㅎ 뭐 하셨어요?', intent: '온도 맞춤' },
      { tone: '플러팅', text: 'OO님 생각하면서 쉬었죠. 뭐 했어요?', intent: '호감 표현' }
    ]});
    const r = core.parseReplyResponse(text);
    assert(r.ok);
    assert.strictEqual(r.replies.length, 3);
    assert.strictEqual(r.replies[0].tone, '담백');
    assert(r.replies[2].intent.includes('호감'));
  });

  await ok('JSON 파싱: 코드 블록·앞뒤 설명이 붙어도 파싱된다', () => {
    const text = '여기 3안입니다:\n```json\n{"replies":[{"tone":"담백","text":"네 좋아요","intent":"수락"}]}\n```\n참고하세요';
    const r = core.parseReplyResponse(text);
    assert(r.ok);
    assert.strictEqual(r.replies[0].text, '네 좋아요');
  });

  await ok('JSON 파싱 실패 시 원문 폴백', () => {
    const r = core.parseReplyResponse('그냥 텍스트 응답입니다');
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.raw, '그냥 텍스트 응답입니다');
    const r2 = core.parseReplyResponse('{"replies":[]}');
    assert.strictEqual(r2.ok, false);
  });

  await ok('Claude 요청: URL·헤더·본문', () => {
    const req = core.buildApiRequest({ provider: 'claude', apiKey: 'sk-test', model: 'm1' }, '프롬프트');
    assert.strictEqual(req.url, 'https://api.anthropic.com/v1/messages');
    assert.strictEqual(req.options.headers['x-api-key'], 'sk-test');
    assert.strictEqual(req.options.headers['anthropic-dangerous-direct-browser-access'], 'true');
    const body = JSON.parse(req.options.body);
    assert.strictEqual(body.model, 'm1');
    assert.strictEqual(body.messages[0].content, '프롬프트');
  });

  await ok('OpenAI/커스텀 요청: URL 조립과 Bearer 헤더', () => {
    const o = core.buildApiRequest({ provider: 'openai', apiKey: 'k', model: 'm' }, 'p');
    assert.strictEqual(o.url, 'https://api.openai.com/v1/chat/completions');
    assert.strictEqual(o.options.headers.authorization, 'Bearer k');
    const c1 = core.buildApiRequest({ provider: 'custom', apiKey: 'k', model: 'm', baseUrl: 'https://x.example/v1/' }, 'p');
    assert.strictEqual(c1.url, 'https://x.example/v1/chat/completions');
    const c2 = core.buildApiRequest({ provider: 'custom', apiKey: 'k', model: 'm', baseUrl: 'https://x.example/v1/chat/completions' }, 'p');
    assert.strictEqual(c2.url, 'https://x.example/v1/chat/completions');
  });

  await ok('mock fetch 성공: Claude 응답 텍스트 추출', async () => {
    const mock = async () => ({
      ok: true, status: 200,
      text: async () => JSON.stringify({ content: [{ type: 'text', text: '{"replies":[]}' }] })
    });
    const text = await core.callApi({ provider: 'claude', apiKey: 'k', model: 'm' }, 'p', mock);
    assert.strictEqual(text, '{"replies":[]}');
  });

  await ok('mock fetch 성공: OpenAI 응답 텍스트 추출', async () => {
    const mock = async () => ({
      ok: true, status: 200,
      text: async () => JSON.stringify({ choices: [{ message: { content: '답장' } }] })
    });
    const text = await core.callApi({ provider: 'openai', apiKey: 'k', model: 'm' }, 'p', mock);
    assert.strictEqual(text, '답장');
  });

  await ok('mock fetch 실패: HTTP 오류 메시지에 상태·사유 포함', async () => {
    const mock = async () => ({
      ok: false, status: 401,
      text: async () => JSON.stringify({ error: { message: 'invalid api key' } })
    });
    await assert.rejects(
      core.callApi({ provider: 'claude', apiKey: 'bad', model: 'm' }, 'p', mock),
      /401.*invalid api key/
    );
  });

  await ok('mock fetch 실패: 네트워크 오류 전파, 빈 응답 오류', async () => {
    await assert.rejects(
      core.callApi({ provider: 'openai', apiKey: 'k', model: 'm' }, 'p', async () => { throw new Error('network down'); }),
      /network down/
    );
    const empty = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [] }) });
    await assert.rejects(core.callApi({ provider: 'openai', apiKey: 'k', model: 'm' }, 'p', empty), /비어/);
  });

  await ok('버튼·칩 배선 감사: index.html의 모든 버튼 id가 app.js에 연결됨', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    const buttonIds = [...html.matchAll(/<button[^>]*\bid="([^"]+)"/g)].map(m => m[1]);
    assert(buttonIds.length >= 6, '버튼 수 확인: ' + buttonIds.join(','));
    buttonIds.forEach(id => {
      assert(app.includes("$('" + id + "')"), 'app.js에 없는 버튼 id: ' + id);
    });
    // 정적 버튼은 각각 addEventListener 연결 (els.<name>.addEventListener)
    const listeners = [...app.matchAll(/els\.(\w+)\.addEventListener\('click'/g)].map(m => m[1]);
    assert(listeners.length >= 6, '클릭 리스너 수: ' + listeners.join(','));
    // 칩: 모든 그룹이 있고, 그룹별 옵션 수가 core 상수와 일치, 칩 클릭 리스너 존재
    // stage는 답장/코스 두 탭에 같은 그룹으로 중복 배치된다.
    const groups = [...html.matchAll(/data-group="([^"]+)"/g)].map(m => m[1]);
    assert.deepStrictEqual([...new Set(groups)].sort(),
      ['budget', 'laugh', 'length', 'mood', 'provider', 'purpose', 'situation', 'stage', 'tone']);
    assert.strictEqual(groups.filter(g => g === 'stage').length, 4, 'stage 칩은 네 탭에 있어야 한다');
    assert(app.includes("chip.addEventListener('click'"), '칩 클릭 리스너 없음');
    const chipValues = [...html.matchAll(/class="chip" data-value="([^"]+)"/g)].map(m => m[1]);
    [...core.STAGES, ...core.PURPOSES, ...core.TONES, ...core.LAUGH_LEVELS, ...core.LENGTHS,
     ...core.PROVIDERS, ...core.BUDGETS, ...core.MOODS, ...core.SITUATIONS]
      .forEach(v => assert(chipValues.includes(v), '칩 누락: ' + v));
  });

  await ok('이름·버전 일치: Signal Note v7 = 자산 ?v=7 = 캐시 some-reply-v7, 설정 키는 기존 유지', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8'));
    const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
    const oldName = '썸' + '답장';
    assert(html.includes('<title>Signal Note</title>'));
    assert(html.includes('Signal Note <span class="version">v7</span>'));
    assert(html.includes('Signal Note v7'));
    assert(html.includes('답장·신호 판독·먼저 연락·데이트 코스'));
    assert.strictEqual(manifest.name, 'Signal Note');
    assert.strictEqual(manifest.short_name, 'Signal Note');
    assert(readme.startsWith('# Signal Note (SomeReply)'));
    [html, sw, app, readme, JSON.stringify(manifest)].forEach(t => assert(!t.includes(oldName), '옛 이름 잔존'));
    ['styles.css?v=7', 'rules.js?v=7', 'core.js?v=7', 'app.js?v=7'].forEach(a => assert(html.includes(a), a));
    ['styles.css?v=7', 'rules.js?v=7', 'core.js?v=7', 'app.js?v=7'].forEach(a => assert(sw.includes(a), 'sw ' + a));
    assert(sw.includes("some-reply-v7"));
    assert.strictEqual(core.VERSION, 'v7');
    // 기존 사용자 설정 보존: localStorage 키를 바꾸지 않는다
    assert(app.includes("someReply.settings.v1"), '설정 저장 키가 바뀌면 기존 설정이 사라진다');
  });

  await ok('메시지·맥락·캡처·취향은 localStorage에 저장되지 않는다 (코드 감사)', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    const setItemLines = app.split('\n').filter(l => l.includes('setItem'));
    assert.strictEqual(setItemLines.length, 2, '저장은 설정과 방문 기록뿐이어야 한다: ' + setItemLines.join(' / '));
    assert(setItemLines.some(l => l.includes('STORAGE_KEY') && l.includes('settings')));
    assert(setItemLines.some(l => l.includes('VISITS_KEY') && l.includes('visits')));
    // settings 객체에 message/context/preference/capture 필드가 없어야 한다
    const defaultsBlock = app.split('function loadSettings')[0].split('var defaults')[1];
    assert(!/message\s*:/.test(defaultsBlock));
    assert(!/context\s*:/.test(defaultsBlock));
    assert(!/preference\s*:/.test(defaultsBlock));
    assert(!/capture/i.test(defaultsBlock));
    // 장소·지역은 설정성 값이라 저장된다
    assert(/coursePlace\s*:/.test(defaultsBlock));
  });

  await ok('캡처 가드: 텍스트와 캡처 둘 다 없으면 생성 불가, 하나라도 있으면 가능', () => {
    assert.strictEqual(core.hasReplyInput('', 0), false);
    assert.strictEqual(core.hasReplyInput('   ', 0), false);
    assert.strictEqual(core.hasReplyInput('', 1), true);
    assert.strictEqual(core.hasReplyInput('안녕', 0), true);
    assert.strictEqual(core.hasReplyInput('안녕', 3), true);
    assert.strictEqual(core.MAX_CAPTURES, 3);
  });

  await ok('캡처 프롬프트: 첨부 지시·마지막 메시지·온도·개인정보 금지 포함', () => {
    const p = core.buildPrompt({ ...baseInput, message: '', captureCount: 2 }, baseStyle, RULES);
    assert(p.includes('첨부한 캡처 2장'));
    assert(p.includes('마지막 상대 메시지'));
    assert(p.includes('대화 온도'));
    assert(p.includes('개인정보는 답장에 쓰지 마라'));
    assert(!p.includes('[상대 메시지]'), '메시지가 비면 상대 메시지 섹션 없음');
    const both = core.buildPrompt({ ...baseInput, captureCount: 1 }, baseStyle, RULES);
    assert(both.includes('첨부한 캡처 1장'));
    assert(both.includes('오늘 뭐 했어요?'), '캡처+텍스트 동시 사용');
    const none = core.buildPrompt(baseInput, baseStyle, RULES);
    assert(!none.includes('첨부한 캡처'), '캡처 없으면 캡처 지시 없음');
  });

  await ok('이미지 리사이즈: 긴 변 1568 이하로 비율 유지, 작으면 그대로', () => {
    assert.strictEqual(core.MAX_IMAGE_EDGE, 1568);
    assert.deepStrictEqual(core.resizeDimensions(800, 600), { width: 800, height: 600 });
    const tall = core.resizeDimensions(1170, 2532);
    assert.strictEqual(tall.height, 1568);
    assert(Math.abs(tall.width / tall.height - 1170 / 2532) < 0.01);
    const wide = core.resizeDimensions(4000, 1000);
    assert.strictEqual(wide.width, 1568);
    assert.strictEqual(wide.height, 392);
  });

  await ok('Claude 비전 페이로드: image 블록(base64) + text 블록', () => {
    const images = [{ mediaType: 'image/jpeg', data: 'AAAA' }, { mediaType: 'image/png', data: 'BBBB' }];
    const req = core.buildApiRequest({ provider: 'claude', apiKey: 'k', model: 'm' }, '프롬프트', images);
    const body = JSON.parse(req.options.body);
    const content = body.messages[0].content;
    assert.strictEqual(content.length, 3);
    assert.deepStrictEqual(content[0], { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } });
    assert.strictEqual(content[1].source.media_type, 'image/png');
    assert.deepStrictEqual(content[2], { type: 'text', text: '프롬프트' });
    // 이미지 없으면 기존 문자열 형식 유지
    const plain = JSON.parse(core.buildApiRequest({ provider: 'claude', apiKey: 'k', model: 'm' }, 'p').options.body);
    assert.strictEqual(plain.messages[0].content, 'p');
  });

  await ok('OpenAI/커스텀 비전 페이로드: image_url data URL', () => {
    const images = [{ mediaType: 'image/jpeg', data: 'AAAA' }];
    const o = JSON.parse(core.buildApiRequest({ provider: 'openai', apiKey: 'k', model: 'm' }, 'p', images).options.body);
    assert.deepStrictEqual(o.messages[0].content[0], { type: 'text', text: 'p' });
    assert.deepStrictEqual(o.messages[0].content[1],
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } });
    const c = JSON.parse(core.buildApiRequest(
      { provider: 'custom', apiKey: 'k', model: 'm', baseUrl: 'https://x.example/v1' }, 'p', images).options.body);
    assert.strictEqual(c.messages[0].content[1].type, 'image_url');
    const plain = JSON.parse(core.buildApiRequest({ provider: 'openai', apiKey: 'k', model: 'm' }, 'p').options.body);
    assert.strictEqual(plain.messages[0].content, 'p');
  });

  await ok('mock fetch: 캡처 전송 시 페이로드에 이미지 포함, 비전 미지원 오류 안내', async () => {
    let seenBody = null;
    const okMock = async (url, options) => {
      seenBody = JSON.parse(options.body);
      return { ok: true, status: 200, text: async () => JSON.stringify({ content: [{ type: 'text', text: '답장' }] }) };
    };
    const text = await core.callApi({ provider: 'claude', apiKey: 'k', model: 'm' }, 'p', okMock,
      [{ mediaType: 'image/jpeg', data: 'AAAA' }]);
    assert.strictEqual(text, '답장');
    assert.strictEqual(seenBody.messages[0].content[0].type, 'image');

    const visionErr = async () => ({
      ok: false, status: 400,
      text: async () => JSON.stringify({ error: { message: 'model does not support image input' } })
    });
    await assert.rejects(
      core.callApi({ provider: 'openai', apiKey: 'k', model: 'm' }, 'p', visionErr,
        [{ mediaType: 'image/jpeg', data: 'AAAA' }]),
      /이미지\(캡처\) 입력을 지원하지 않을 수 있습니다/
    );
    // 이미지 없이 난 400에는 비전 안내가 붙지 않는다
    await assert.rejects(
      core.callApi({ provider: 'openai', apiKey: 'k', model: 'm' }, 'p', visionErr),
      e => !/지원하지 않을 수/.test(e.message)
    );
  });

  const baseCourse = { place: '잠실', when: '이번 토요일 오후 2시', stage: '썸 초반', budget: '3~5만원', mood: '가볍게', preference: '매운 거 못 먹음' };

  await ok('코스 프롬프트: 장소·시간·단계·예산·분위기·취향 반영', () => {
    const p = core.buildCoursePrompt(baseCourse, baseStyle);
    ['잠실', '이번 토요일 오후 2시', '썸 초반', '3~5만원', '가볍게', '매운 거 못 먹음', '존댓말']
      .forEach(s => assert(p.includes(s), '누락: ' + s));
    assert(p.includes('실재가 확실하지 않은 상호는 단정하지 마라'));
    assert(p.includes('제안 멘트'));
  });

  await ok('코스 프롬프트 극단값 변경 시 실제로 바뀐다 (장소·예산·분위기·단계)', () => {
    const a = core.buildCoursePrompt(baseCourse, baseStyle);
    const b = core.buildCoursePrompt(
      { place: '성수', when: '', stage: '썸 후반', budget: '10만원 이상', mood: '로맨틱', preference: '' },
      { tone: '반말', laugh: '자주', length: '짧게' });
    assert.notStrictEqual(a, b);
    assert(b.includes('성수') && b.includes('10만원 이상') && b.includes('로맨틱') && b.includes('썸 후반'));
    assert(b.includes('반말'));
    assert(!b.includes('[조건]\n- 날짜'), '시간 비면 날짜 줄 없음');
    assert(!b.includes('상대 취향·제약:'), '취향 비면 취향 줄 없음');
    const budgets = core.BUDGETS.map(v => core.buildCoursePrompt({ ...baseCourse, budget: v }, baseStyle));
    assert.strictEqual(new Set(budgets).size, core.BUDGETS.length);
    const moods = core.MOODS.map(v => core.buildCoursePrompt({ ...baseCourse, mood: v }, baseStyle));
    assert.strictEqual(new Set(moods).size, core.MOODS.length);
  });

  await ok('코스 파싱: 순서 정렬·대안·제안 멘트, 실패 시 원문 폴백', () => {
    const text = JSON.stringify({
      course: [
        { order: 2, name: '석촌호수', type: '산책', duration: '40분', move: '도보 10분', why: '밥 먹고 걷기 좋음' },
        { order: 1, name: '조용한 카페', type: '카페', duration: '1시간', move: '도보 5분', why: '가볍게 시작' }
      ],
      backup: '비 오면 실내 전시로 교체',
      proposal: '토요일에 잠실 쪽에서 커피 어때요?'
    });
    const r = core.parseCourseResponse(text);
    assert(r.ok);
    assert.strictEqual(r.course[0].name, '조용한 카페');
    assert.strictEqual(r.course[1].order, 2);
    assert(r.backup.includes('실내 전시'));
    assert(r.proposal.includes('잠실'));
    const bad = core.parseCourseResponse('그냥 텍스트');
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.raw, '그냥 텍스트');
  });

  await ok('지도 링크: 네이버/카카오 검색 URL과 인코딩', () => {
    const links = core.mapLinks('잠실 조용한 카페');
    assert.strictEqual(links.naver, 'https://map.naver.com/p/search/' + encodeURIComponent('잠실 조용한 카페'));
    assert.strictEqual(links.kakao, 'https://map.kakao.com/link/search/' + encodeURIComponent('잠실 조용한 카페'));
    assert(!links.naver.includes(' '), '공백이 인코딩돼야 한다');
  });

  await ok('음식 종류 분류: 대분류 6개·세부 22개, 한식·중식·양식이 보인다', () => {
    assert.deepStrictEqual(core.FOOD_GROUPS.map(g => g.category),
      ['한식', '중식', '양식', '일식', '아시안', '기타']);
    assert.strictEqual(core.FOOD_GROUPS.reduce((n, g) => n + g.items.length, 0), 22);
    assert.strictEqual(core.FOOD_OPTIONS.length, 28);
    ['한식', '중식', '양식', '한식 고기·구이', '중식 마라·훠궈', '양식 이탈리안',
     '일식 스시·오마카세', '아시안 태국', '기타 카페·디저트 중심']
      .forEach(v => assert(core.FOOD_OPTIONS.includes(v), '음식 옵션 누락: ' + v));
  });

  await ok('음식 선택 토글: 복수 선택, 대분류↔세부 상호 정리, 해제', () => {
    let sel = [];
    sel = core.toggleFoodSelection(sel, '한식 고기·구이');
    sel = core.toggleFoodSelection(sel, '양식 이탈리안');
    assert.deepStrictEqual(sel, ['한식 고기·구이', '양식 이탈리안'], '복수 선택');
    // 대분류를 고르면 같은 그룹 세부 선택은 정리된다
    sel = core.toggleFoodSelection(sel, '한식');
    assert.deepStrictEqual(sel, ['한식', '양식 이탈리안']);
    // 세부를 고르면 대분류 선택이 해제된다
    sel = core.toggleFoodSelection(sel, '한식 냉면·면');
    assert.deepStrictEqual(sel, ['한식 냉면·면', '양식 이탈리안']);
    // 다시 누르면 해제
    sel = core.toggleFoodSelection(sel, '양식 이탈리안');
    assert.deepStrictEqual(sel, ['한식 냉면·면']);
    // 모르는 값은 무시, 중복·무효값 정규화
    assert.deepStrictEqual(core.toggleFoodSelection(sel, '없는음식'), sel);
    assert.deepStrictEqual(
      core.normalizeFoodSelection(['양식', '양식 스테이크', '양식', '없는값', '중식 딤섬']),
      ['중식 딤섬', '양식']);
    assert.deepStrictEqual(core.normalizeFoodSelection(null), []);
    assert.deepStrictEqual(core.normalizeFoodSelection('한식'), []);
  });

  await ok('코스 프롬프트 음식 반영: 선택·복수·미선택(상관없음), 변경 시 프롬프트 변경', () => {
    const none = core.buildCoursePrompt(baseCourse, baseStyle);
    assert(none.includes('- 음식 종류: 상관없음'));
    assert(none.includes('음식 종류는 상관없다'));
    const one = core.buildCoursePrompt({ ...baseCourse, foods: ['한식 고기·구이'] }, baseStyle);
    assert(one.includes('- 음식 종류: 한식 고기·구이'));
    assert(one.includes('메인 식사 장소는 선택한 음식 종류(한식 고기·구이) 중 하나로 정해라'));
    assert(one.includes('선택하지 않은 음식 종류를 메인 식사로 넣지 마라'));
    assert(one.includes('나머지 장소(카페·산책·전시 등)는 그 식사와 어울리게'));
    const many = core.buildCoursePrompt(
      { ...baseCourse, foods: ['중식', '일식 라멘·우동'] }, baseStyle);
    assert(many.includes('- 음식 종류: 중식, 일식 라멘·우동'));
    assert(many.includes('복수 선택이면 그중 하나로 메인 식사를 정하거나'));
    assert.strictEqual(new Set([none, one, many]).size, 3, '음식 선택 변경 시 프롬프트가 달라야 한다');
    // 무효값만 있으면 상관없음으로 동작
    const invalid = core.buildCoursePrompt({ ...baseCourse, foods: ['없는음식'] }, baseStyle);
    assert(invalid.includes('- 음식 종류: 상관없음'));
  });

  await ok('음식 칩 UI 배선·저장·복원 감사와 좁은 폭 CSS', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
    assert(html.includes('음식 종류 (복수 선택, 안 고르면 상관없음)'));
    const foodValues = [...html.matchAll(/data-food-value="([^"]+)"/g)].map(m => m[1]);
    assert.deepStrictEqual(foodValues, core.FOOD_OPTIONS, 'HTML 음식 칩이 core 분류와 일치해야 한다');
    // 대분류 칩이 세부보다 먼저, 한식·중식·양식이 한눈에 보인다
    assert(foodValues.indexOf('한식') < foodValues.indexOf('한식 고기·구이'));
    assert(foodValues.indexOf('양식') < foodValues.indexOf('일식'));
    // 토글·동기화·저장·복원·프롬프트 연결
    assert(app.includes("querySelectorAll('[data-food-value]')"), '음식 칩 선택자 없음');
    assert(app.includes('core.toggleFoodSelection'), '음식 토글 연결 없음');
    assert(app.includes('syncFoodChips();'), '음식 칩 초기 동기화 없음');
    assert(app.includes('foods: settings.courseFoods'), '코스 프롬프트에 음식 선택 전달 없음');
    const defaultsBlock = app.split('function loadSettings')[0].split('var defaults')[1];
    assert(/courseFoods\s*:\s*\[\]/.test(defaultsBlock), '기본값은 미선택(상관없음)');
    assert(app.includes('core.normalizeFoodSelection(saved.courseFoods)'), '저장값 복원·정규화 없음');
    // 단일 선택 칩 로직이 음식 칩(data-group 없음)을 건드리지 않는다
    assert(app.includes("querySelectorAll('.chips[data-group]')"), '단일 선택 칩 범위 제한 없음');
    assert(!app.includes("querySelectorAll('.chips')"), '음식 칩까지 단일 선택으로 처리하면 안 된다');
    // 좁은 폭: 칩 줄바꿈 + 최대 폭 제한
    assert(/\.food-chips \{[^}]*gap: 6px/.test(css));
    assert(/\.food-chips \.chip \{[^}]*max-width: 100%/.test(css));
    assert(/\.chips \{[^}]*flex-wrap: wrap/.test(css), '칩 줄바꿈 없음');
  });

  await ok('탭·캡처·코스 UI 배선 감사', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    // 탭 버튼과 패널
    ['tabReplyBtn', 'tabSignalBtn', 'tabFirstBtn', 'tabCourseBtn', 'tabRulesBtn',
     'replyTab', 'signalTab', 'firstTab', 'courseTab', 'rulesTab'].forEach(id =>
      assert(html.includes('id="' + id + '"'), 'html 누락: ' + id));
    ['tabReplyBtn', 'tabSignalBtn', 'tabFirstBtn', 'tabCourseBtn', 'tabRulesBtn'].forEach(id =>
      assert(app.includes('els.' + id + ".addEventListener('click'"), '탭 리스너 누락: ' + id));
    assert(app.includes('els[tab.panel].hidden'), '탭 패널 토글 없음');
    ['>답장<', '>신호 판독<', '>먼저 연락<', '>데이트 코스<', '>노트<'].forEach(label =>
      assert(html.includes(label), '탭 라벨 누락: ' + label));
    // 캡처 입력: 이미지 전용, 다중 선택, 미리보기·삭제·리사이즈 연결
    assert(/id="captureInput" type="file" accept="image\/\*" multiple/.test(html));
    assert(app.includes("els.captureAddBtn.addEventListener('click'"));
    assert(app.includes("els.captureInput.addEventListener('change'"));
    assert(app.includes('core.MAX_CAPTURES') && app.includes('core.resizeDimensions'));
    assert(app.includes('capture-remove'), '캡처 삭제 버튼 없음');
    assert(html.includes('캡처를 AI 채팅에 직접 첨부'), '프롬프트 복사 시 첨부 안내 없음');
    // 코스: 생성·프롬프트 복사·제안 복사·원문 복사 리스너와 영업 확인 안내
    ['generateCourseBtn', 'copyCoursePromptBtn', 'copyProposalBtn', 'copyCourseRawBtn'].forEach(id =>
      assert(app.includes('els.' + id + ".addEventListener('click'"), '리스너 누락: ' + id));
    assert(html.includes('지도 링크로 영업 여부를 먼저 확인'), '영업시간 확인 안내 없음');
    assert(app.includes('core.mapLinks'), '지도 링크 생성 연결 없음');
    // 정적 버튼 전부 리스너 보유 (동적 복사/삭제 버튼은 생성 시 연결)
    const buttonIds = [...html.matchAll(/<button[^>]*\bid="([^"]+)"/g)].map(m => m[1]);
    buttonIds.forEach(id => {
      assert(app.includes('els.' + id + ".addEventListener('click'"), '클릭 리스너 없는 버튼: ' + id);
    });
  });


  await ok('승인 규칙 1~10 핵심 문구가 프롬프트에 포함되고 옛 규칙은 사라졌다', () => {
    const p = core.buildPrompt(baseInput, baseStyle, RULES);
    [
      '정보나 자기 이야기를 하나만 덧붙인다',          // 1 대답+정보 하나
      '먼저 반응한 뒤에 이어간다',                      // 2 반응 먼저
      '질문은 한 번에 최대 하나만',                     // 3 질문 최대 하나
      '매 답장마다 질문을 붙이지는 않는다',             // 3 완화
      '눈치 주는 말투를 쓰지 않는다',                   // 4
      '연속 메시지와 추궁을 하지 않는다',               // 5
      '새 소재로 한 번만',                              // 5 재연락
      '맞춤법을 틀리지 않고',                           // 6 기본기
      '공감과 상황 확인을 먼저',                        // 7 공감 먼저
      '억지 칭찬, 억지 개그',                           // 8
      '자기 생각이나 취향, 경험을 한 문장',             // 9
      '첫 연락은 뻔하게 시작한다',                      // 10
      '답장을 일부러 늦추지 않는다',                    // 속도: 권승현 채택
      '거짓 명분 연락, 안달나게 하기',                  // 부적합 전술 금지
      '성별 본성 단정, MBTI 유형별 공략'               // 부적합 전술 금지
    ].forEach(s => assert(p.includes(s), '규칙 누락: ' + s));
    assert(!p.includes('질문 하나로 끝내'), '옛 "질문 하나로 끝내기" 규칙이 남아 있다');
    assert(!RULES.join(' ').includes('질문 하나로 끝내'));
  });

  await ok('위아맨 규칙 1~14 핵심 문구가 병합됐고 금지 전술 지시는 없다', () => {
    const p = core.buildPrompt(baseInput, baseStyle, RULES);
    [
      '묻지 않은 일상을 실시간으로 중계하지 않는다',        // 위아맨 1
      '한 가지로 정리한다',                                // 위아맨 1
      '기분이 안 좋아 보이면 한 번만 가볍게 확인',          // 위아맨 2
      '취향이 갈리면 전부 양보하지 말고',                    // 위아맨 3
      '내 후보를 하나 제시한 뒤 상대 의견',                  // 위아맨 3
      '거절해도 된다는 출구를 함께 제시',                    // 위아맨 4
      '다른 수단(인스타 등)으로 연락처를 다시 요구하지',     // 위아맨 4
      '취했거나 피곤해 보이거나 반응이 없으면 제안을 하지 않고', // 위아맨 5
      '새 주제를 두 개 이상 열지 않는다',                    // 위아맨 6
      '신상 질문은 몰아서 하지 말고',                        // 위아맨 6
      '장난을 쓸 때는 호감이나 관심을 함께',                 // 위아맨 7
      '성적 농담과 외모 비하 장난은 쓰지 않는다',            // 위아맨 7
      '서운함을 전할 때는 추궁하거나 논리로 따지지 말고',     // 위아맨 8
      '다시 얘기할 시점을 함께 알린다',                      // 위아맨 8
      '생색내거나 대가를 기대하는 표현을 붙이지 않으며',      // 위아맨 9
      '도움은 구체적인 제안 하나로',                         // 위아맨 9
      '오프라인 만남 직후 첫 연락은 그날 나눈 소재 하나만',   // 위아맨 10
      '고백과 약속 제안을 한 번에 넣지 않는다',              // 위아맨 10
      '소개팅 앱 첫 메시지는 인사와 상대 프로필 소재 하나',   // 위아맨 11
      '처음부터 연락처를 요구하지 않는다',                   // 위아맨 11
      '선호를 속뜻으로 단정하거나 부정하지 않고',            // 위아맨 12
      '간접 신호 하나로 호감·이별을 단정하지 않는다',        // 위아맨 12
      '대안 없이 반복 거절되면 더 제안하지 않는다',          // 위아맨 13
      '정정하거나 사과하는 후속 메시지도 연달아 보내지 않는다' // 위아맨 14
    ].forEach(t => assert(p.includes(t), '위아맨 규칙 누락: ' + t));
    // 채택하지 않은 전술은 지시 형태로 들어가면 안 된다
    ['칼답 말고', '텀을 두', '60~70%', '미스터리', '일부만 줘', '거리 두어 기다리게']
      .forEach(t => assert(!p.includes(t), '금지 전술 지시가 들어갔다: ' + t));
    assert(p.includes('답장을 일부러 늦추지 않는다'), '기존 규칙 12와 충돌하면 안 된다');
    assert(p.includes('감춰 궁금하게 만드는 방식도 쓰지 않는다'));
  });

  await ok('위아맨 규칙이 쓰이는 탭 프롬프트에 반영된다', () => {
    const signal = core.buildSignalPrompt({ conversation: '상대: ㅇㅇ', stage: '썸 초반' }, RULES);
    assert(signal.includes('속뜻으로 단정하거나 부정하지 마라'), '판독: 위아맨 12');
    assert(signal.includes('제안 중단을 권해라'), '판독: 위아맨 5');
    assert(signal.includes('추가 제안을 멈추라고 권해라'), '판독: 위아맨 13');
    const first = core.buildFirstContactPrompt(
      { situation: '첫 연락', stage: '처음', route: '소개팅 앱' }, baseStyle, RULES);
    assert(first.includes('소개팅 앱 첫 메시지라면'), '먼저 연락: 위아맨 11');
    assert(first.includes('프로필 소재 하나로 짧게 열어라'));
    const re = core.buildFirstContactPrompt(
      { situation: '재연락', stage: '썸 초반', elapsed: '어제 만남' }, baseStyle, RULES);
    assert(re.includes('오프라인 만남 직후 첫 연락이라면'), '먼저 연락: 위아맨 10');
    assert(re.includes('고백과 다음 약속 제안을 한 번에 넣지 마라'));
    const appt = core.buildFirstContactPrompt(
      { situation: '약속 제안', stage: '썸 초반', placeActivity: '카페', dateOptions: '토 2시' }, baseStyle, RULES);
    assert(appt.includes('거절해도 된다는 출구를 함께 제시해라'), '약속: 위아맨 4');
    assert(appt.includes('다른 수단으로 연락처를 다시 요구하는 문장은 만들지 마라'));
    assert(appt.includes('반복 거절된 정황이면 더 제안하지 말고'), '약속: 위아맨 13');
  });

  await ok('신호 판독 프롬프트: 대화·단계·캡처·단정 금지·퍼센트 금지 반영', () => {
    const p = core.buildSignalPrompt(
      { conversation: '상대: ㅋㅋ 재밌네요\n나: 주말에 뭐 해요?', stage: '썸 후반', captureCount: 2 }, RULES);
    assert(p.includes('ㅋㅋ 재밌네요'));
    assert(p.includes('썸 후반'));
    assert(p.includes('첨부한 캡처 2장'));
    assert(p.includes('단정하지 마라'));
    assert(p.includes('퍼센트나 점수'));
    assert(p.includes('반대 근거'));
    assert(p.includes('다음 행동'));
    assert(p.includes('하지 말 것'));
    core.VERDICTS.forEach(v => assert(p.includes(v), '판정 단계 누락: ' + v));
    RULES.forEach(r => assert(p.includes(r), '규칙 누락: ' + r));
    const noCap = core.buildSignalPrompt({ conversation: '안녕', stage: '처음' }, RULES);
    assert(!noCap.includes('첨부한 캡처'));
    assert(noCap.includes('처음'));
    assert.notStrictEqual(p, noCap);
  });

  await ok('신호 판독 파싱: 판정 정규화·근거·반대·다음 행동·금지, 실패 시 폴백', () => {
    const r = core.parseSignalResponse(JSON.stringify({
      verdict: '관심 있음 가능성',
      evidence: ['먼저 질문을 함', '답장이 길어짐'],
      counter: ['단답도 두 번 있음'],
      nextAction: '가볍게 약속을 제안한다',
      avoid: ['추궁', '연속 메시지']
    }));
    assert(r.ok);
    assert.strictEqual(r.verdict, '관심 있음 가능성');
    assert.strictEqual(r.evidence.length, 2);
    assert.strictEqual(r.counter.length, 1);
    assert(r.nextAction.includes('약속'));
    assert.strictEqual(r.avoid.length, 2);
    // 판정 문구가 조금 달라도 세 단계 중 하나로 정규화
    assert.strictEqual(core.parseSignalResponse('{"verdict":"관심 없음","evidence":["단답"]}').verdict, '관심 없음 가능성');
    assert.strictEqual(core.parseSignalResponse('{"verdict":"모르겠음","evidence":["x"]}').verdict, '애매함');
    const bad = core.parseSignalResponse('그냥 텍스트');
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.raw, '그냥 텍스트');
  });

  await ok('먼저 연락 프롬프트: 첫 연락 입력·뻔하게·거짓 명분 금지 반영', () => {
    const p = core.buildFirstContactPrompt(
      { situation: '첫 연락', stage: '처음', route: '소개팅', common: '둘 다 전시 좋아함' },
      baseStyle, RULES);
    assert(p.includes('첫 연락'));
    assert(p.includes('소개팅'));
    assert(p.includes('둘 다 전시 좋아함'));
    assert(p.includes('뻔하게 시작해라'));
    assert(p.includes('거짓 명분을 만들지 마라'));
    assert(p.includes('존댓말'));
    assert(!p.includes('followUp'), '첫 연락에는 후속 문장 없음');
    RULES.forEach(r => assert(p.includes(r), '규칙 누락: ' + r));
  });

  await ok('먼저 연락 프롬프트: 재연락 입력·새 소재 1회·추궁 금지, 극단값 변경', () => {
    const a = core.buildFirstContactPrompt(
      { situation: '재연락', stage: '썸 초반', elapsed: '3일', lastSituation: '읽씹', newTopic: '전시가 열림' },
      baseStyle, RULES);
    assert(a.includes('3일') && a.includes('읽씹') && a.includes('전시가 열림'));
    assert(a.includes('새 소재로 한 번만'));
    assert(a.includes('추궁하지 마라'));
    const b = core.buildFirstContactPrompt(
      { situation: '재연락', stage: '썸 후반', elapsed: '2주', lastSituation: '약속 미뤄짐', newTopic: '' },
      { tone: '반말', laugh: '자주', length: '짧게' }, RULES);
    assert.notStrictEqual(a, b);
    assert(b.includes('2주') && b.includes('반말') && b.includes('한 문장, 짧게'));
  });

  await ok('먼저 연락 프롬프트: 약속 제안 선택지·후속 문장·코스 중복 방지', () => {
    const p = core.buildFirstContactPrompt(
      { situation: '약속 제안', stage: '썸 초반', placeActivity: '잠실 카페', dateOptions: '토요일 2시 / 일요일 3시' },
      baseStyle, RULES);
    assert(p.includes('잠실 카페'));
    assert(p.includes('토요일 2시 / 일요일 3시'));
    assert(p.includes('구체적인 선택지를 제시'));
    assert(p.includes('거절하거나 미룰 때 쓸 후속 문장'));
    assert(p.includes('followUp'));
    assert(p.includes('데이트 코스 전체를 설명하지 마라'));
  });

  await ok('먼저 연락 파싱: 3안+후속 문장, 실패 시 원문 폴백', () => {
    const r = core.parseFirstContactResponse(JSON.stringify({
      messages: [
        { tone: '담백', text: '토요일 2시나 일요일 3시 중 편한 때 있을까요?', intent: '선택지 제시' },
        { tone: '다정', text: '주말에 잠실 카페 어때요?', intent: '가볍게' }
      ],
      followUp: '괜찮아요, 다음에 편할 때 봐요'
    }));
    assert(r.ok);
    assert.strictEqual(r.messages.length, 2);
    assert(r.followUp.includes('다음에'));
    const noFollow = core.parseFirstContactResponse('{"messages":[{"tone":"담백","text":"안녕하세요","intent":"인사"}]}');
    assert(noFollow.ok && noFollow.followUp === '');
    const bad = core.parseFirstContactResponse('텍스트만');
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.raw, '텍스트만');
  });

  await ok('새 탭 UI 배선 감사: 신호 판독·먼저 연락 전 버튼·입력·상황 전환', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    // 신호 판독
    assert(/id="signalCaptureInput" type="file" accept="image\/\*" multiple/.test(html));
    ['generateSignalBtn', 'copySignalPromptBtn', 'copySignalRawBtn', 'signalCaptureAddBtn'].forEach(id =>
      assert(app.includes('els.' + id + ".addEventListener('click'"), '리스너 누락: ' + id));
    assert(app.includes("els.signalCaptureInput.addEventListener('change'"));
    assert(html.includes('판독은 단정이 아닙니다'), '단정 금지 UI 문구 없음');
    assert(html.includes('단정이 아니라 가능성입니다'), '결과 단정 금지 문구 없음');
    assert(app.includes('core.buildSignalPrompt') && app.includes('core.parseSignalResponse'));
    // 먼저 연락
    ['generateFirstBtn', 'copyFirstPromptBtn', 'copyFollowUpBtn', 'copyFirstRawBtn'].forEach(id =>
      assert(app.includes('els.' + id + ".addEventListener('click'"), '리스너 누락: ' + id));
    assert(app.includes('core.buildFirstContactPrompt') && app.includes('core.parseFirstContactResponse'));
    assert(app.includes('syncFirstFields'), '상황별 입력 전환 없음');
    ['firstContactFields', 'reconnectFields', 'meetFields'].forEach(id =>
      assert(html.includes('id="' + id + '"'), '입력 묶음 누락: ' + id));
    // 정적 버튼 전부 클릭 리스너 보유
    const buttonIds = [...html.matchAll(/<button[^>]*\bid="([^"]+)"/g)].map(m => m[1]);
    buttonIds.forEach(id => {
      assert(app.includes('els.' + id + ".addEventListener('click'"), '클릭 리스너 없는 버튼: ' + id);
    });
    // 새 입력값은 settings에 저장되지 않는다 (situation 선택만 저장)
    const defaultsBlock = app.split('function loadSettings')[0].split('var defaults')[1];
    assert(/situation\s*:/.test(defaultsBlock));
    assert(!/conversation\s*:/.test(defaultsBlock));
    assert(!/route\s*:/.test(defaultsBlock));
    assert(!/common\s*:/.test(defaultsBlock));
  });

  await ok('탭 5개 좁은 폭: 라벨 길이에 비례한 폭으로 320px 화면에 들어간다 (CSS 감사)', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
    const tabRule = css.split('.tab {').pop();
    assert(/font-size: 12px/.test(tabRule), '탭 폰트가 12px가 아님');
    assert(/min-width: 0/.test(css), '탭 min-width 해제 없음');
    assert(/white-space: nowrap/.test(css), '탭 라벨 줄바꿈 방지 없음');
    // 대략 계산: 본문 320 - 좌우 패딩 32 = 288, 탭 패딩 10 + 간격 16 제외 시 262px를
    // flex 비율 0.7/1.1/1.1/1.35/0.7 (합 4.95)로 나눈다.
    const ratios = [0.7, 1.1, 1.1, 1.35, 0.7];
    ratios.forEach((r, i) => {
      assert(css.includes('.tab:nth-child(' + (i + 1) + ') { flex: ' + r + '; }'),
        '탭 ' + (i + 1) + ' 비율 없음');
    });
    const unit = (320 - 32 - 10 - 16) / 4.95;
    // 가장 긴 라벨 "데이트 코스" 12px 기준 약 63px, 배정 폭은 약 71px
    assert(unit * 1.35 >= 66, '데이트 코스 탭 폭 부족: ' + unit * 1.35);
    // "신호 판독"/"먼저 연락" 약 51px, 배정 폭 약 58px
    assert(unit * 1.1 >= 54, '중간 라벨 탭 폭 부족: ' + unit * 1.1);
    // "답장"/"규칙" 약 24px, 배정 폭 약 37px
    assert(unit * 0.7 >= 30, '짧은 라벨 탭 폭 부족: ' + unit * 0.7);
  });

  await ok('방문 기록 정규화: 별점 범위·메뉴 복수·음식 종류·날짜 검증', () => {
    const r = core.normalizeVisitRecord({
      id: 'a1', name: ' 잠실 고깃집 ', area: '잠실', date: '2026-12-20', rating: 9,
      menus: '삼겹살, 된장찌개\n삼겹살', memo: '조용함', food: '한식 고기·구이'
    });
    assert.strictEqual(r.name, '잠실 고깃집');
    assert.strictEqual(r.rating, 5, '별점은 5 이하로 제한');
    assert.deepStrictEqual(r.menus, ['삼겹살', '된장찌개'], '메뉴 복수 입력·중복 제거');
    assert.strictEqual(r.food, '한식 고기·구이');
    assert.strictEqual(core.normalizeVisitRecord({ name: 'x', rating: 0 }).rating, 5);
    assert.strictEqual(core.normalizeVisitRecord({ name: 'x', rating: -3 }).rating, 1);
    assert.strictEqual(core.normalizeVisitRecord({ name: '  ' }), null, '식당명 없으면 기록 불가');
    assert.strictEqual(core.normalizeVisitRecord({ name: 'x', date: '어제' }).date, '');
    assert.strictEqual(core.normalizeVisitRecord({ name: 'x', food: '없는음식' }).food, '');
    assert.deepStrictEqual(core.parseMenuList(['a', ' a ', '', 'b']), ['a', 'b']);
    // 저장 복원: JSON 왕복 후에도 그대로, 중복 id·무효 기록 제거
    const restored = core.normalizeVisits(JSON.parse(JSON.stringify([r, r, { name: '' }, null])));
    assert.strictEqual(restored.length, 1);
    assert.deepStrictEqual(restored[0], r);
  });

  await ok('방문 기록 CRUD·정렬·필터·검색', () => {
    let visits = [];
    visits = core.upsertVisit(visits, { id: 'a', name: '고깃집', area: '잠실', date: '2026-12-20', rating: 5, menus: ['삼겹살'], food: '한식 고기·구이' });
    visits = core.upsertVisit(visits, { id: 'b', name: '라멘집', area: '성수', date: '2026-12-24', rating: 2, menus: ['돈코츠'], food: '일식 라멘·우동', memo: '짰음' });
    visits = core.upsertVisit(visits, { id: 'c', name: '카페', area: '잠실', date: '2026-12-24', rating: 4, menus: ['바스크 치즈케이크'], food: '기타 카페·디저트 중심' });
    assert.strictEqual(visits.length, 3);
    // 수정: 같은 id면 교체되고 개수는 그대로
    visits = core.upsertVisit(visits, { id: 'b', name: '라멘집', area: '성수', date: '2026-12-24', rating: 3, menus: ['돈코츠', '교자'], food: '일식 라멘·우동' });
    assert.strictEqual(visits.length, 3);
    assert.strictEqual(visits.find(v => v.id === 'b').rating, 3);
    // 정렬
    assert.deepStrictEqual(core.sortVisits(visits, 'recent').map(v => v.id), ['c', 'b', 'a'], '최신순, 같은 날은 별점순');
    assert.deepStrictEqual(core.sortVisits(visits, 'rating').map(v => v.id), ['a', 'c', 'b'], '별점순');
    // 음식 필터: 대분류는 그룹 전체, 세부는 정확히 일치
    assert.deepStrictEqual(core.filterVisits(visits, { food: '한식' }).map(v => v.id), ['a']);
    assert.deepStrictEqual(core.filterVisits(visits, { food: '일식 라멘·우동' }).map(v => v.id), ['b']);
    assert.strictEqual(core.filterVisits(visits, { food: '일식 스시·오마카세' }).length, 0);
    // 검색: 식당명·지역·메뉴·메모
    assert.deepStrictEqual(core.filterVisits(visits, { query: '잠실' }).map(v => v.id).sort(), ['a', 'c']);
    assert.deepStrictEqual(core.filterVisits(visits, { query: '치즈케이크' }).map(v => v.id), ['c']);
    assert.deepStrictEqual(core.filterVisits(visits, { query: '교자' }).map(v => v.id), ['b']);
    assert.strictEqual(core.filterVisits(visits, { query: '없는것' }).length, 0);
    assert.strictEqual(core.filterVisits(visits, {}).length, 3);
    // 삭제
    visits = core.deleteVisit(visits, 'b');
    assert.deepStrictEqual(visits.map(v => v.id), ['a', 'c']);
    assert.strictEqual(core.deleteVisit(visits, '없는id').length, 2);
  });

  await ok('코스 프롬프트 방문 기록 반영: 높은 별점 후보·낮은 별점 제외·기록 없음', () => {
    const visits = [
      { id: 'a', name: '잠실 고깃집', area: '잠실', date: '2026-12-20', rating: 5, menus: ['삼겹살'], food: '한식 고기·구이' },
      { id: 'b', name: '성수 라멘집', area: '성수', date: '2026-12-21', rating: 1, menus: [], food: '일식 라멘·우동' },
      { id: 'c', name: '보통 식당', area: '잠실', date: '2026-12-22', rating: 3, menus: [], food: '양식' }
    ];
    const p = core.buildCoursePrompt({ ...baseCourse, visits }, baseStyle);
    assert(p.includes('[방문 기록]'));
    assert(p.includes('별점 높은 방문 기록 (재방문 후보)'));
    assert(p.includes('잠실 고깃집 (잠실, 한식 고기·구이, 별점 5점, 맛있었던 메뉴: 삼겹살)'));
    assert(p.includes('조건에 맞을 때만 재방문 후보로 고려해라'));
    assert(p.includes('별점 낮은 방문 기록 (제외)'));
    assert(p.includes('성수 라멘집'));
    assert(p.includes('위 기록의 식당은 코스에 넣지 마라'));
    assert(!p.includes('보통 식당'), '별점 3점은 후보도 제외도 아니다');
    // 기록이 없으면 기존 동작 그대로
    const none = core.buildCoursePrompt(baseCourse, baseStyle);
    assert(!none.includes('[방문 기록]'));
    assert.strictEqual(core.buildCoursePrompt({ ...baseCourse, visits: [] }, baseStyle), none);
    assert.notStrictEqual(p, none, '기록이 있으면 프롬프트가 달라야 한다');
  });

  await ok('코스 프롬프트 대표 메뉴 지시와 메뉴 필드 파싱·폴백', () => {
    const p = core.buildCoursePrompt(baseCourse, baseStyle);
    assert(p.includes('먹어봐야 할 대표 메뉴를 menus에 2~3개 넣어라'));
    assert(p.includes('카페·디저트 장소는 대표 음료·디저트'));
    assert(p.includes('먹는 장소가 아니면 menus는 빈 배열'));
    assert(p.includes('가격은 쓰지 마라'), '가격 단정 금지');
    assert(p.includes('"menus":["먹어봐야 할 메뉴 1"'), '출력 형식에 menus 필드');
    const r = core.parseCourseResponse(JSON.stringify({
      course: [
        { order: 1, name: '고깃집', type: '한식 고기·구이', menus: ['삼겹살', '목살', '된장찌개', '냉면'] },
        { order: 2, name: '석촌호수', type: '산책', menus: [] },
        { order: 3, name: '카페', type: '카페', menus: '아메리카노, 바스크 치즈케이크' }
      ],
      backup: '대안', proposal: '제안'
    }));
    assert(r.ok);
    assert.deepStrictEqual(r.course[0].menus, ['삼겹살', '목살', '된장찌개'], '메뉴는 최대 3개');
    assert.deepStrictEqual(r.course[1].menus, [], '비식음 장소는 빈 메뉴');
    assert.deepStrictEqual(r.course[2].menus, ['아메리카노', '바스크 치즈케이크'], '문자열 메뉴도 파싱');
    const noMenus = core.parseCourseResponse('{"course":[{"order":1,"name":"카페","type":"카페"}]}');
    assert(noMenus.ok && noMenus.course[0].menus.length === 0, '메뉴 없는 옛 응답도 파싱');
    const bad = core.parseCourseResponse('그냥 텍스트');
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.raw, '그냥 텍스트', '파싱 실패 시 원문 폴백 유지');
  });

  await ok('방문 기록·메뉴 UI 배선 감사와 좁은 폭 CSS', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
    // 방문 기록 섹션과 입력
    assert(html.includes('id="visitSection"') && html.includes('>방문 기록<'));
    ['visitNameInput', 'visitAreaInput', 'visitDateInput', 'visitFoodSelect',
     'visitMenusInput', 'visitMemoInput', 'visitSaveBtn', 'visitResetBtn',
     'visitSearchInput', 'visitFoodFilter', 'visitSortSelect', 'visitList'].forEach(id =>
      assert(html.includes('id="' + id + '"'), 'html 누락: ' + id));
    assert(/id="visitDateInput" type="date"/.test(html));
    assert.strictEqual([...html.matchAll(/class="star-btn" data-rating="(\d)"/g)].length, 5, '별점 버튼 5개');
    assert(html.includes('맛있었던 메뉴 (쉼표로 구분)'));
    assert(html.includes('별점 높은 곳은 재방문 후보로, 낮은 곳은 제외'));
    assert(html.includes('기록은 이 기기에만 저장됩니다'));
    // 정렬 옵션
    assert(html.includes('<option value="recent">최신순</option>'));
    assert(html.includes('<option value="rating">별점순</option>'));
    // 저장·복원·CRUD·필터 연결, 설정 키와 분리
    assert(app.includes("someReply.visits.v1"), '방문 기록 저장 키 없음');
    assert(app.includes("someReply.settings.v1"), '기존 설정 키 유지');
    ['core.normalizeVisits', 'core.upsertVisit', 'core.deleteVisit',
     'core.sortVisits', 'core.filterVisits'].forEach(fn =>
      assert(app.includes(fn), '연결 누락: ' + fn));
    assert(app.includes('visits: visits'), '코스 프롬프트에 방문 기록 전달 없음');
    assert(app.includes("els.visitSaveBtn.addEventListener('click'"));
    assert(app.includes("els.visitResetBtn.addEventListener('click'"));
    assert(app.includes("els.visitSearchInput.addEventListener('input'"));
    assert(app.includes("els.visitFoodFilter.addEventListener('change'"));
    assert(app.includes("els.visitSortSelect.addEventListener('change'"));
    assert(app.includes("querySelectorAll('.star-btn')"), '별점 버튼 연결 없음');
    assert(app.includes('fillFoodSelect(els.visitFoodSelect'), '음식 종류 선택 채우기 없음');
    assert(app.includes('fillFoodSelect(els.visitFoodFilter'), '음식 필터 채우기 없음');
    // 코스 결과 메뉴 표시 + 확인 안내 + 기록하기 미리 채우기
    assert(html.includes('메뉴는 방문 전 지도·후기로 확인하세요'), '메뉴 확인 안내 없음');
    assert(app.includes('먹어봐야 할 메뉴: '), '메뉴 표시 없음');
    assert(app.includes("'기록하기'"), '기록하기 버튼 없음');
    assert(app.includes('prefillVisitForm(place, area)'), '기록하기 미리 채우기 연결 없음');
    assert(app.includes('추천 메뉴: '), '추천 메뉴는 메모에 미리 채워야 한다');
    // 정적 버튼 전부 클릭 리스너 보유
    const buttonIds = [...html.matchAll(/<button[^>]*\bid="([^"]+)"/g)].map(m => m[1]);
    buttonIds.forEach(id => {
      assert(app.includes('els.' + id + ".addEventListener('click'"), '클릭 리스너 없는 버튼: ' + id);
    });
    // 좁은 폭: 폼 행·별점·선택 상자가 넘치지 않는다
    assert(/\.visit-form-row \{[^}]*display: flex/.test(css));
    assert(/\.visit-form-row \.field \{[^}]*min-width: 0/.test(css));
    assert(/\.star-row \{[^}]*flex-wrap: wrap/.test(css));
    assert(/select \{[^}]*max-width: 100%/.test(css));
    assert(/\.course-menus \{[^}]*word-break: break-word/.test(css));
  });

  await ok('노트 탭: 데이트 코스 우측 순서, RULES 20개 전부 단일 출처 렌더링', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
    // 탭 순서: 답장 < 신호 판독 < 먼저 연락 < 데이트 코스 < 규칙
    const order = ['tabReplyBtn', 'tabSignalBtn', 'tabFirstBtn', 'tabCourseBtn', 'tabRulesBtn']
      .map(id => html.indexOf('id="' + id + '"'));
    order.forEach((pos, i) => {
      assert(pos !== -1, '탭 버튼 누락');
      if (i > 0) assert(pos > order[i - 1], '탭 순서가 잘못됨');
    });
    assert(html.includes('id="rulesTab" hidden'), '노트 패널은 처음에 숨겨져 있어야 한다');
    assert(html.includes('>노트</button>'), '탭 라벨이 노트가 아님');
    assert(html.includes('<h2>노트</h2>'), '탭 제목이 노트가 아님');
    assert(html.includes('id="rulesList"'), '규칙 목록 컨테이너 없음');
    assert(html.includes('권승현·피기너스·위아맨 분석에서 승인된 규칙입니다'), '출처 한 줄 없음');
    // 단일 출처: HTML에 규칙 문구를 복사해 박지 않고 RULES 배열을 렌더링한다
    RULES.forEach(r => assert(!html.includes(r), '규칙 문구가 HTML에 복사돼 있다: ' + r.slice(0, 20)));
    assert.strictEqual(RULES.length, 20);
    assert(app.includes('RULES.forEach(function (rule, index)'), 'RULES 렌더링 없음');
    assert(app.includes('text.textContent = rule'), '규칙 문구를 textContent로 넣어야 한다');
    assert(app.includes('num.textContent = String(index + 1)'), '규칙 번호 표시 없음');
    assert(app.includes('renderRules();'), '초기 렌더링 호출 없음');
    assert(app.includes("{ btn: 'tabRulesBtn', panel: 'rulesTab' }"), '탭 전환 목록에 규칙 탭 없음');
    // 읽기 전용: 규칙 탭으로 가면 열려 있던 API 설정 패널을 닫는다
    assert(app.includes("panelId === 'rulesTab'"), '규칙 탭 API 설정 처리 없음');
    assert(/\.rules-list li \{[^}]*display: flex/.test(css), '규칙 목록 레이아웃 없음');
    assert(/\.rule-text \{[^}]*word-break: break-word/.test(css), '규칙 문구 줄바꿈 없음');
    // 실제 렌더링 실행: renderRules를 꺼내 DOM 스텁으로 돌려 개수·번호·문구가 RULES와 일치하는지 본다.
    // 규칙이 추가·수정돼도 노트가 자동 반영됨을 보장하는 검사다.
    const renderSrc = app.match(/function renderRules\(\) \{[\s\S]*?\n  \}/)[0];
    const makeEl = () => ({
      children: [], className: '', textContent: '',
      set innerHTML(v) { if (v === '') this.children = []; },
      appendChild(c) { this.children.push(c); }
    });
    const els = { rulesList: makeEl() };
    const documentStub = { createElement: () => makeEl() };
    const renderRules = new Function('els', 'document', 'RULES',
      renderSrc + '\nreturn renderRules;')(els, documentStub, RULES);
    renderRules();
    assert.strictEqual(els.rulesList.children.length, RULES.length,
      '노트 렌더링 개수가 RULES 길이와 다름');
    els.rulesList.children.forEach((li, i) => {
      assert.strictEqual(li.children[0].textContent, String(i + 1), '노트 번호 불일치: ' + i);
      assert.strictEqual(li.children[1].textContent, RULES[i], '노트 문구가 RULES와 다름: ' + i);
    });
    // 규칙이 바뀌면 노트도 바뀐다: 가짜 규칙 배열로 다시 렌더링해 확인
    const fake = ['새 규칙 하나', '수정된 규칙 둘'];
    const els2 = { rulesList: makeEl() };
    new Function('els', 'document', 'RULES', renderSrc + '\nreturn renderRules;')(
      els2, documentStub, fake)();
    assert.strictEqual(els2.rulesList.children.length, 2);
    assert.strictEqual(els2.rulesList.children[1].children[1].textContent, '수정된 규칙 둘');
  });

  console.log('\n' + passed + '/' + passed + ' tests passed');
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
