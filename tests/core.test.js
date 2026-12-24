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
    assert.strictEqual(RULES.length, 6);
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
      ['budget', 'laugh', 'length', 'mood', 'provider', 'purpose', 'stage', 'tone']);
    assert.strictEqual(groups.filter(g => g === 'stage').length, 2, 'stage 칩은 두 탭에 있어야 한다');
    assert(app.includes("chip.addEventListener('click'"), '칩 클릭 리스너 없음');
    const chipValues = [...html.matchAll(/class="chip" data-value="([^"]+)"/g)].map(m => m[1]);
    [...core.STAGES, ...core.PURPOSES, ...core.TONES, ...core.LAUGH_LEVELS, ...core.LENGTHS,
     ...core.PROVIDERS, ...core.BUDGETS, ...core.MOODS]
      .forEach(v => assert(chipValues.includes(v), '칩 누락: ' + v));
  });

  await ok('버전 일치: 표시 v1 = 자산 ?v=1 = 캐시 some-reply-v1', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
    assert(html.includes('썸답장 <span class="version">v1</span>'));
    assert(html.includes('썸답장 v1'));
    ['styles.css?v=1', 'rules.js?v=1', 'core.js?v=1', 'app.js?v=1'].forEach(a => assert(html.includes(a), a));
    assert(sw.includes("some-reply-v1"));
    assert.strictEqual(core.VERSION, 'v1');
  });

  await ok('메시지·맥락·캡처·취향은 localStorage에 저장되지 않는다 (코드 감사)', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    const setItemLines = app.split('\n').filter(l => l.includes('setItem'));
    assert.strictEqual(setItemLines.length, 1);
    assert(setItemLines[0].includes('settings'));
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

  await ok('탭·캡처·코스 UI 배선 감사', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    // 탭 버튼과 패널
    ['tabReplyBtn', 'tabCourseBtn', 'replyTab', 'courseTab'].forEach(id =>
      assert(html.includes('id="' + id + '"'), 'html 누락: ' + id));
    assert(app.includes("els.tabReplyBtn.addEventListener('click'"));
    assert(app.includes("els.tabCourseBtn.addEventListener('click'"));
    assert(app.includes('els.replyTab.hidden') && app.includes('els.courseTab.hidden'));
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

  console.log('\n' + passed + '/' + passed + ' tests passed');
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
