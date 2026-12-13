/**
 * realty-pulse — 구글 시트 백엔드 (Google Apps Script)
 * =====================================================
 * 단지 실거래·호가·매도 시나리오를 내 구글 시트에 두고 웹앱이 읽고 쓰게 합니다.
 *
 * 쓰는 법 (한 번만, 약 5분)
 *  1. 이 시트(「[비공개] 내 집 시세 추적기」)에서 확장 프로그램 → Apps Script.
 *  2. 기본 Code.gs 를 모두 지우고 이 파일 내용을 붙여 넣고 저장.
 *  3. 배포 → 새 배포 → 유형(⚙) = 웹 앱
 *       · 다음 사용자로 실행: 나
 *       · 액세스 권한: 모든 사용자      ← 폰 브라우저에서 열려면 반드시 이 값
 *     → 배포 → 권한 허용 → 웹 앱 URL(.../exec) 복사.
 *  4. 앱 ⚙ → '시트 연결'에 붙여 넣고 [연결]. 주소창이 ...#s=<base64> 로 바뀝니다.
 *     그 주소를 홈 화면에 추가하면 다음부터 바로 연결됩니다.
 *
 * 코드를 고친 뒤에는 배포 → 배포 관리 → 수정 → 버전: 새 버전 → 배포.
 *
 * 시트 구성 (없으면 자동으로 만들고, 있으면 그대로 씁니다)
 *  · meta      : 항목 | 값 | 비고        — 단지명·면적·기본 요율 같은 설정
 *  · trades    : 날짜 | 금액 | 층 | 전용면적 | 구분 | 해제 | 거래유형 | 메모 | ID
 *                구분 = 매매 / 전세 (전세는 금액이 보증금)
 *                해제 = Y 면 계약취소(통계에서 빠짐)
 *  · listings  : 확인일 | 호가 | 층 | 향 | 특징 | 중개사 | 출처 | 상태 | ID
 *  · scenarios : 생성일 | 이름 | 예상매도가 | 잔여대출 | 중개보수율 | 기타비용 | 예상순수령액 | 메모 | ID
 *  금액 단위는 모두 만원입니다. ID 는 앱이 만들고, 시트에서 직접 지우면 그 행은 사라집니다.
 *
 * API
 *  GET  ?action=ping                     연결 확인
 *  GET  ?action=load (기본)              { ok, app, version, savedAt, meta:{...}, trades:[], listings:[], scenarios:[] }
 *  GET  ?callback=함수이름               JSONP 로 감싸서 응답
 *  POST JSON {action, kind, item}        add / update / delete → 바뀐 목록을 함께 돌려줍니다
 *
 * 안전장치
 *  · 쓰기 전에 LockService 로 잠급니다(폰·PC 동시 저장 대비).
 *  · 지우기는 ID 가 정확히 맞는 행 하나만 지웁니다.
 *  · 앱 주소(.../exec)를 아는 사람은 이 시트를 읽고 쓸 수 있으니 주소는 비공개로 두세요.
 */

/** 컨테이너 바인딩이면 빈 문자열 그대로 두세요. */
var SHEET_ID = '';

var APP = 'realty-pulse';
var BACKEND_VERSION = '1.0.0';

var TABS = { meta: 'meta', trades: 'trades', listings: 'listings', scenarios: 'scenarios' };

var HEADERS = {
  meta: ['항목', '값', '비고'],
  trades: ['날짜', '금액', '층', '전용면적', '구분', '해제', '거래유형', '메모', 'ID'],
  listings: ['확인일', '호가', '층', '향', '특징', '중개사', '출처', '상태', 'ID'],
  scenarios: ['생성일', '이름', '예상매도가', '잔여대출', '중개보수율', '기타비용', '예상순수령액', '메모', 'ID']
};

/* 필드 ↔ 열 순서. 앱이 보내는 이름과 시트 열을 잇습니다. */
var FIELDS = {
  trades: ['date', 'price', 'floor', 'area', 'kind', 'canceled', 'dealType', 'memo', 'id'],
  listings: ['date', 'price', 'floor', 'direction', 'feature', 'agency', 'source', 'status', 'id'],
  scenarios: ['createdAt', 'name', 'price', 'loan', 'rate', 'other', 'net', 'memo', 'id']
};

var NUMERIC = { price: 1, floor: 1, area: 1, loan: 1, rate: 1, other: 1, net: 1 };

/* ------------------------------------------------------------------ 라우팅 */

function doGet(e) {
  var p = (e && e.parameter) || {};
  var action = p.action || 'load';
  var callback = p.callback || '';
  try {
    if (action === 'ping') {
      return out_({ ok: true, app: APP, version: BACKEND_VERSION, title: sheet_().getName(),
                    now: new Date().toISOString() }, callback);
    }
    return out_(loadAll_(), callback);
  } catch (err) {
    return out_({ ok: false, error: errText_(err) }, callback);
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var body = {};
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    } else if (e && e.parameter) {
      body = e.parameter;
    }
    var action = String(body.action || 'add');
    var kind = String(body.kind || '');
    if (!TABS[kind] || kind === 'meta') throw new Error('kind 는 trades / listings / scenarios 중 하나여야 합니다.');

    var item = body.item || {};
    if (!item.id) item.id = 'X' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

    if (action === 'add') addRow_(kind, item);
    else if (action === 'update') updateRow_(kind, item);
    else if (action === 'delete') deleteRow_(kind, item.id);
    else throw new Error('모르는 action: ' + action);

    var res = loadAll_();
    res.ok = true;
    res.action = action;
    res.kind = kind;
    res.item = item;
    return out_(res, '');
  } catch (err) {
    return out_({ ok: false, error: errText_(err) }, '');
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

/* ------------------------------------------------------------------ 읽기 */

function loadAll_() {
  var meta = readMeta_();
  return {
    ok: true,
    app: APP,
    version: BACKEND_VERSION,
    savedAt: new Date().toISOString(),
    meta: meta,
    trades: readRows_('trades'),
    listings: readRows_('listings'),
    scenarios: readRows_('scenarios')
  };
}

function readMeta_() {
  var sh = tab_('meta');
  var values = sh.getDataRange().getValues();
  var out = {};
  for (var i = 1; i < values.length; i++) {
    var k = String(values[i][0] || '').trim();
    if (!k) continue;
    out[k] = values[i][1];
  }
  return out;
}

function readRows_(kind) {
  var sh = tab_(kind);
  var values = sh.getDataRange().getValues();
  if (values.length < 2) return [];
  var fields = FIELDS[kind];
  var out = [];
  var missing = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (!String(row[0] || '').trim() && !String(row[row.length - 1] || '').trim()) continue;
    var o = {};
    for (var c = 0; c < fields.length; c++) {
      var v = row[c];
      if (v instanceof Date) v = Utilities.formatDate(v, 'Asia/Seoul', 'yyyy-MM-dd');
      if (NUMERIC[fields[c]] && v !== '' && v !== null && !isNaN(Number(v))) v = Number(v);
      o[fields[c]] = (v === null || v === undefined) ? '' : v;
    }
    o.canceled = String(o.canceled || '').toUpperCase() === 'Y' ? 'Y' : 'N';
    if (!String(o.id || '').trim()) {
      // 시트에서 직접 추가한 줄처럼 ID 가 비어 있으면 채워 둡니다(앱에서 고치고 지울 수 있게).
      o.id = 'X' + Date.now().toString(36) + i.toString(36) + Math.random().toString(36).slice(2, 4);
      missing.push([i + 1, o.id]);
    }
    out.push(o);
  }
  for (var m = 0; m < missing.length; m++) {
    try { sh.getRange(missing[m][0], fields.length).setValue(missing[m][1]); } catch (ignore) {}
  }
  return out;
}

/* ------------------------------------------------------------------ 쓰기 */

function addRow_(kind, item) {
  var sh = tab_(kind);
  sh.appendRow(rowFromItem_(kind, item));
}

function updateRow_(kind, item) {
  var sh = tab_(kind);
  var found = findRow_(sh, item.id);
  if (!found) throw new Error('해당 ID 의 행을 찾지 못했습니다: ' + item.id);
  var values = rowFromItem_(kind, item);
  sh.getRange(found, 1, 1, values.length).setValues([values]);
}

function deleteRow_(kind, id) {
  var sh = tab_(kind);
  var found = findRow_(sh, id);
  if (!found) throw new Error('해당 ID 의 행을 찾지 못했습니다: ' + id);
  sh.deleteRow(found);
}

function findRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var ids = sh.getRange(2, FIELDS_ID_COL(sh), last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === String(id).trim()) return i + 2;
  }
  return 0;
}

function FIELDS_ID_COL(sh) {
  var name = sh.getName();
  if (name === TABS.trades) return 9;
  if (name === TABS.listings) return 9;
  return 9;
}

function rowFromItem_(kind, item) {
  var fields = FIELDS[kind];
  var row = [];
  for (var i = 0; i < fields.length; i++) {
    var v = item[fields[i]];
    if (v === undefined || v === null) v = '';
    row.push(v);
  }
  return row;
}

/* ------------------------------------------------------------------ 준비 */

/** 시트에 붙여 넣은 뒤 한 번 실행하면 4개 탭과 머리글을 만듭니다. */
function setupTabs() {
  for (var k in TABS) {
    var sh = tab_(TABS[k]);
    var h = HEADERS[k];
    var cur = sh.getRange(1, 1, 1, h.length).getValues()[0];
    var same = true;
    for (var i = 0; i < h.length; i++) if (String(cur[i]) !== h[i]) same = false;
    if (!same) sh.getRange(1, 1, 1, h.length).setValues([h]);
    if (sh.getLastRow() === 0) sh.appendRow(h);
  }
}

function tab_(name) {
  var ss = sheet_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(HEADERS[name]);
  }
  return sh;
}

function sheet_() {
  return SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

/* ------------------------------------------------------------------ 응답 */

function out_(obj, callback) {
  var text = JSON.stringify(obj);
  if (callback) {
    return ContentService.createTextOutput(callback + '(' + text + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

function errText_(err) {
  return (err && err.message) ? err.message : String(err);
}
