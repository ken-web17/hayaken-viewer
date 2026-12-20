/* 本人確認(学生証・シリアルコード・名前の変更)。index.html から読み込まれる。
   使うもの: auth, db, P, PID, $, $v, e, fmt, toast, syncNow(index.html のもの) */
const VF = { mode: 'id', img: null, ocr: null, stream: null, chg: null };
const VF_AR = 85.6 / 54; // カードの縦横比
// 学生証から切り抜く3か所(カード全体を 1 としたときの 左・上・幅・高さ)。サンプルの学生証から測った
// 手ぶれに強いように、少し広めに切り抜く。生年月日(氏名の下)・住所(発行日の上)・印鑑(発行日の右下)には、かからない範囲
const VF_BOX = { sid: [.712, .306, .263, .112], name: [.495, .402, .480, .124], date: [.492, .728, .303, .084] };
const VF_PHOTO = [.045, .333, .284, .567]; // 顔写真の枠(撮るときの目安)
const vfSleep = ms => new Promise(r => setTimeout(r, ms));

let VF_CSS = false;
function vfCss() {
  if (VF_CSS) return; VF_CSS = true;
  const s = document.createElement('style');
  s.textContent = `
#vf{position:fixed;inset:0;z-index:60;background:#f1f5f9;overflow:auto;-webkit-overflow-scrolling:touch}
.vfin{max-width:520px;margin:0 auto;padding:calc(18px + env(safe-area-inset-top,0px)) max(16px,env(safe-area-inset-right,0px)) calc(56px + env(safe-area-inset-bottom,0px)) max(16px,env(safe-area-inset-left,0px))}
.vfin h2{margin:12px 0 6px}
.vfst{display:flex;gap:12px;align-items:flex-start;margin:14px 0}
.vfn{flex:none;width:28px;height:28px;border-radius:50%;background:#1d4ed8;color:#fff;font-weight:800;display:flex;align-items:center;justify-content:center;font-size:14px}
.vfp{display:flex;gap:12px;align-items:flex-start;padding:14px 0;border-bottom:1px solid #e2e8f0}
.vfi{flex:none;width:26px;height:26px;border-radius:50%;border:2px solid #cbd5e1;color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800}
.vfi.doing{border-color:#2563eb;border-top-color:transparent;animation:vfsp .8s linear infinite}
.vfi.done{background:#16a34a;border-color:#16a34a}
@keyframes vfsp{to{transform:rotate(360deg)}}
#vfcam{position:fixed;inset:0;z-index:70;background:#000}
#vfcam video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.vffr{position:absolute;border:3px solid #fff;border-radius:10px;box-shadow:0 0 0 9999px #0008}
.vfph{position:absolute;border:2px dashed #fde047;border-radius:6px}
.vfmsg{position:absolute;left:0;right:0;color:#fff;text-align:center;font-size:14px;padding:0 16px;text-shadow:0 1px 3px #000}
.vfbar{position:absolute;left:0;right:0;bottom:0;padding:16px 16px calc(16px + env(safe-area-inset-bottom));display:flex;gap:10px;align-items:center;justify-content:center}
.vfshot{width:72px;height:72px;border-radius:50%;border:4px solid #fff;background:#1d4ed8;color:#fff;font-weight:800;font-size:15px}
.vfwarn{background:#fff7ed;border:1px solid #fdba74;border-radius:12px;padding:14px;margin:14px 0}
.vfpick{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 16px;cursor:pointer;margin:12px 0}
.vfpick:active{background:#eff6ff}
.vfarr{flex:none;font-size:28px;color:#94a3b8}
`;
  document.head.append(s);
}
function vfBox() {
  vfCss();
  let d = $('#vf');
  if (!d) { d = document.createElement('div'); d.id = 'vf'; document.body.append(d); }
  return d;
}
function vfStop() {
  if (VF.stream) { try { VF.stream.getTracks().forEach(t => t.stop()); } catch (x) { } VF.stream = null; }
}
function vfClose() {
  vfStop(); VF.img = null; VF.ocr = null;
  const d = $('#vf'); if (d) d.remove();
  if (typeof syncNow == 'function') syncNow();
}
function vfOpen() { vfBox(); vfHome(); }

/* ---------- 最初の画面(①か②を、押して選ぶ) ---------- */
async function vfHome() {
  vfStop(); VF.img = null; VF.ocr = null;
  const d = vfBox();
  d.innerHTML = `<div class=vfin><button class="b g" onclick=vfClose()>閉じる</button><h2>本人確認</h2><p class=s>読み込み中…</p></div>`;
  const rq = {};
  try { for (const k of ['id', 'serial']) { const s = await db.doc('vreqs/' + PID + '_' + k).get(); if (s.exists) rq[k] = s.data(); } } catch (x) { }
  if (P.verified !== false) {
    d.innerHTML = `<div class=vfin><button class="b g" onclick=vfClose()>閉じる</button><h2>本人確認</h2>
      <div class=card style="background:#f0fdf4"><b style="color:#166534">本人確認は済んでいます</b></div></div>`;
    return;
  }
  d.innerHTML = `<div class=vfin><button class="b g" onclick=vfClose()>閉じる</button><h2>本人確認</h2>
    <p class=s>本人確認が済むと、「本人確認済の人だけに見せる」教材も見られます。方法を選んでください。</p>
    <div class="card vfpick" onclick="vfPrivacy('id')"><div><b>① 学生証で確認する</b> <span class=chip style="background:#16a34a;margin:0 0 0 6px">おすすめ</span>
      <div class=s style="margin-top:4px">条件がそろえば、その場で完了します。</div>
      ${rq.id ? `<div class=s style="margin-top:6px;color:#b45309">提出ずみ (${fmt(rq.id.at)})。管理者の確認をお待ちください。</div>` : ''}</div><span class=vfarr>›</span></div>
    <div class="card vfpick" onclick="vfSerial()"><div><b>② 本人確認シリアルコード</b>
      <div class=s style="margin-top:4px">管理者からコードを受け取って、確認します。最大3日かかります。</div>
      ${rq.serial ? `<div class=s style="margin-top:6px;color:#b45309">申請ずみ (${fmt(rq.serial.at)})。コードが届くまで、お待ちください。</div>` : ''}</div><span class=vfarr>›</span></div></div>`;
}

/* ---------- ②シリアルコード(申請と入力は、この画面で) ---------- */
async function vfSerial() {
  const d = vfBox();
  d.innerHTML = `<div class=vfin><button class="b g" onclick=vfHome()>戻る</button><h2>本人確認シリアルコード</h2><p class=s>読み込み中…</p></div>`;
  let rq = null; try { const s = await db.doc('vreqs/' + PID + '_serial').get(); if (s.exists) rq = s.data(); } catch (x) { }
  d.innerHTML = `<div class=vfin><button class="b g" onclick=vfHome()>戻る</button><h2>本人確認シリアルコード</h2>
    <div class=vfst><div class=vfn>1</div><div><b>コードを申請する</b><div class=s style="margin-top:2px;font-size:13px">申請は、管理者に届きます。</div></div></div>
    <div class=vfst><div class=vfn>2</div><div><b>管理者から、コードを受け取る</b><div class=s style="margin-top:2px;font-size:13px">最大3日かかります。アプリの外で、直接伝えられます。</div></div></div>
    <div class=vfst><div class=vfn>3</div><div><b>ここにコードを入力して、確認する</b></div></div>
    ${rq ? `<div class=vfwarn>申請ずみ (${fmt(rq.at)})。コードが届くまで、お待ちください。</div>` : `<button class="b big" onclick=vfSerialReq()>コードを申請する</button>`}
    <div class=card><label>コードを受け取ったら、ここに入力</label>
      <input id=vfsc inputmode=numeric maxlength=8 placeholder=8桁の数字><p id=er class=err></p>
      <button class="b big" onclick=vfUseSerial()>コードを確認する</button></div></div>`;
}
async function vfSerialReq() {
  try {
    await db.doc('vreqs/' + PID + '_serial').set({ pid: PID, kind: 'serial', status: 'pending', at: Date.now(), name: P.last + ' ' + P.first, sid: P.sid });
    toast('申請しました');
  } catch (x) { toast('申請できませんでした'); }
  vfSerial();
}
async function vfUseSerial() {
  const sc = $v('#vfsc').trim();
  if (!/^\d{8}$/.test(sc)) return err('コードは8桁の数字です');
  try {
    const b = db.batch();
    b.update(db.doc('serials/' + sc), { usedBy: PID });
    b.update(db.doc('users/' + PID), { serial: sc, verified: true, verifiedVia: 'serial', verifiedAt: Date.now() });
    await b.commit();
  } catch (x) { return err('コードが違うか、すでに使われています'); }
  toast('本人確認が完了しました');
  vfClose();
}

/* ---------- プライバシーの説明(手順・取得するもの・削除)。mode: id=①学生証で本人確認 / name=名前・学籍番号の変更 ---------- */
function vfPrivacy(mode) {
  vfStop(); VF.mode = mode || 'id';
  const st = VF.mode == 'id' ? [
    ['学生証を、枠に合わせて撮ります。', '撮った写真は、端末の中だけで扱います。'],
    ['必要な3か所だけを、端末の中で切り抜きます。', '学籍番号・氏名・発行日だけです。住所・生年月日・顔写真は、切り抜かれず、保存も送信もされません。'],
    ['切り抜いた画像を、文字認識のために送ります。', '認証用のサーバーに送ります。文字の読み取りには、Google の Gemini を使います。管理者には送られません。'],
    ['登録情報と合えば、その場で完了します。', '完了したら、画像はすぐに削除します。サーバーには保存しません。'],
    ['合わなかったときは、選べます。', 'もう一度撮る(画像は削除)か、管理者に提出するかを選べます。提出すると、確認が終わるまで画像が保存され(最大3日)、管理者が確認したあとで削除します。']
  ] : [
    ['学生証を、枠に合わせて撮ります。', '撮った写真は、端末の中だけで扱います。変更後の名前・学籍番号が、学生証に書かれている必要があります。'],
    ['必要な3か所だけを、端末の中で切り抜きます。', '学籍番号・氏名・発行日だけです。住所・生年月日・顔写真は、切り抜かれず、保存も送信もされません。'],
    ['切り抜いた画像を、管理者に提出します。', '確認が終わるまで保存され(最大3日)、管理者が確認したあとで削除します。文字認識のサービスには、送りません。'],
    ['管理者が確認すると、変更されます。', '変更が終わったら、お知らせでお伝えします。']
  ];
  vfBox().innerHTML = `<div class=vfin><button class="b g" onclick=vfBack()>戻る</button><h2>プライバシーについて</h2>
    <p class=s>学生証には、住所などの情報もあります。取るのは、必要なものだけです。</p>
    ${st.map((x, i) => `<div class=vfst><div class=vfn>${i + 1}</div><div><b>${e(x[0])}</b><div class=s style="margin-top:2px;font-size:13px">${e(x[1])}</div></div></div>`).join('')}
    <button class="b big" onclick=vfAgree()>同意して開始</button></div>`;
}
function vfAgree() { VF.mode == 'id' ? vfInfo() : vfCamera(); }
// 「戻る」「やめる」: 名前・学籍番号の変更の途中なら、入力の画面へ。①の途中なら、本人確認の最初の画面へ
function vfBack() { VF.mode == 'name' ? vfNameStart() : vfHome(); }

/* ---------- 登録情報の確認(①の最初)。ここからも、名前・学籍番号の変更に進める ---------- */
function vfInfo() {
  vfBox().innerHTML = `<div class=vfin><button class="b g" onclick="vfPrivacy('id')">戻る</button><h2>登録情報の確認</h2>
    <p>Bribly ID に登録している情報は、正しいですか?</p>
    <div class=card><dl><dt>氏名</dt><dd>${e(P.last + ' ' + P.first)}</dd><dt>学籍番号</dt><dd>${e(P.sid)}</dd></dl></div>
    <button class="b big" onclick=vfCamera()>正しい。撮影へ進む</button>
    <button class="b g big" onclick=vfNameStart()>ちがう。修正したい<small>修正には、学生証での確認が必要です(管理者が確認。最大3日)</small></button></div>`;
}

/* ---------- 名前・学籍番号の変更(マイページと、登録情報の確認から) ---------- */
async function vfNameStart(msg) {
  VF.mode = 'name'; vfStop();
  const d = vfBox();
  d.innerHTML = `<div class=vfin><button class="b g" onclick=vfClose()>閉じる</button><h2>名前・学籍番号の変更</h2><p class=s>読み込み中…</p></div>`;
  let rq = null; try { const s = await db.doc('vreqs/' + PID + '_name').get(); if (s.exists) rq = s.data(); } catch (x) { }
  const c = VF.chg || { last: P.last, first: P.first, sid: P.sid };
  d.innerHTML = `<div class=vfin><button class="b g" onclick=vfClose()>閉じる</button><h2>名前・学籍番号の変更</h2>
    <p class=s>いまの登録: ${e(P.last + ' ' + P.first)} / ${e(P.sid)}</p>
    ${rq ? `<div class=vfwarn>申請ずみ: ${e(rq.newLast + ' ' + rq.newFirst)} / ${e(rq.newSid || P.sid)} (${fmt(rq.at)})。管理者の確認をお待ちください。もう一度申請すると、前の申請は、上書きされます。</div>` : ''}
    <div class=two><div><label>姓</label><input id=nl value="${e(c.last)}"></div><div><label>名</label><input id=nf value="${e(c.first)}"></div></div>
    <label>学籍番号(7桁)</label><input id=ns inputmode=numeric maxlength=7 value="${e(c.sid)}">
    <p class=s>学生証に書かれているとおりに、入力してください。変更には、学生証での本人確認が必要です。管理者が確認します(最大3日)。学籍番号を変えると、ログインIDも変わります。</p>
    <p id=er class=err>${e(msg || '')}</p><button class="b big" onclick=vfNameNext()>次へ</button></div>`;
}
async function vfNameNext() {
  const l = $v('#nl').trim(), f = $v('#nf').trim(), s = $v('#ns').trim();
  if (!l || !f || !s) return err('姓・名・学籍番号を入力してください');
  if (!sidOK(s)) return err('学籍番号が正しくありません(7桁の数字)');
  if (l == P.last && f == P.first && s == P.sid) return err('いまの登録と同じです');
  if (s.toLowerCase() != (P.sidKey || P.sid.toLowerCase())) {
    try { if ((await db.doc('sids/' + s.toLowerCase()).get()).exists) return err('この学籍番号は、すでに登録されています'); } catch (x) { }
  }
  VF.chg = { last: l, first: f, sid: s };
  vfPrivacy('name');
}

/* ---------- カメラ ---------- */
async function vfCamera() {
  vfStop(); VF.img = null;
  const ph = VF_PHOTO.map(x => (x * 100).toFixed(2) + '%');
  vfBox().innerHTML = `<div id=vfcam><div id=vfsafe style="position:absolute;left:0;top:0;width:0;height:0;padding-top:env(safe-area-inset-top,0px);visibility:hidden"></div><video id=vfv autoplay playsinline muted></video>
    <div class=vffr id=vffr><div class=vfph style="left:${ph[0]};top:${ph[1]};width:${ph[2]};height:${ph[3]}"></div></div>
    <div class=vfmsg id=vfm1>白い枠にカードを合わせ、顔写真が黄色い枠に入るようにしてください</div>
    <div class=vfmsg id=vfm2>文字がはっきり読めるように、明るいところで、ピントが合うまで待ってから撮ってください</div>
    <div class=vfbar><button class="b g" onclick=vfBack()>やめる</button><button class=vfshot onclick=vfShot()>撮る</button></div></div>`;
  vfLayout(); addEventListener('resize', vfLayout);
  try {
    VF.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    const v = $('#vfv'); if (v) { v.srcObject = VF.stream; v.play().catch(() => { }); }
  } catch (x) {
    const m = $('#vfm2'); if (m) m.textContent = 'カメラを使えません。ブラウザの設定で、このサイトのカメラを許可してから、もう一度開いてください。';
  }
}
function vfLayout() {
  const fr = $('#vffr'); if (!fr) { removeEventListener('resize', vfLayout); return; }
  const cw = innerWidth, ch = innerHeight;
  const w = Math.min(cw * .94, ch * .5 * VF_AR), h = w / VF_AR;
  const sf = $('#vfsafe'), st = sf ? sf.offsetHeight : 0; // ステータスバーの高さ
  const x = (cw - w) / 2, y = Math.max(90 + st, (ch - h) / 2 - 30);
  fr.style.cssText += `;left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
  const m1 = $('#vfm1'), m2 = $('#vfm2');
  if (m1) m1.style.top = Math.max(12 + st, y - 62) + 'px';
  if (m2) m2.style.top = (y + h + 14) + 'px';
}
function vfShot() {
  const v = $('#vfv'); if (!v || !v.videoWidth) return toast('カメラの準備中です');
  const vr = v.getBoundingClientRect(), fr = $('#vffr').getBoundingClientRect();
  const s = Math.max(vr.width / v.videoWidth, vr.height / v.videoHeight);
  const ox = vr.left + (vr.width - v.videoWidth * s) / 2, oy = vr.top + (vr.height - v.videoHeight * s) / 2;
  const c = document.createElement('canvas'); c.width = 1200; c.height = Math.round(1200 / VF_AR);
  c.getContext('2d').drawImage(v, (fr.left - ox) / s, (fr.top - oy) / s, fr.width / s, fr.height / s, 0, 0, c.width, c.height);
  vfCrop(c);
}
// 3か所だけを切り抜いて、縦に並べた1枚にする(カード全体は、ここで捨てる)
function vfCrop(card) {
  const W = card.width, H = card.height, gap = 12, tw = 520;
  const parts = ['sid', 'name', 'date'].map(k => {
    const [fx, fy, fw, fh] = VF_BOX[k], sw = fw * W, sh = fh * H, sc = tw / sw;
    const c = document.createElement('canvas'); c.width = tw; c.height = Math.round(sh * sc);
    c.getContext('2d').drawImage(card, fx * W, fy * H, sw, sh, 0, 0, c.width, c.height); return c;
  });
  const out = document.createElement('canvas'); out.width = tw + gap * 2; out.height = parts.reduce((a, c) => a + c.height, 0) + gap * (parts.length + 1);
  const x = out.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, out.width, out.height);
  let y = gap; parts.forEach(c => { x.drawImage(c, gap, y); y += c.height + gap; });
  VF.img = out.toDataURL('image/jpeg', .85);
  card.width = card.height = 0; parts.forEach(c => { c.width = c.height = 0; }); out.width = out.height = 0;
  vfStop(); removeEventListener('resize', vfLayout);
  vfReview();
}
function vfReview() {
  vfBox().innerHTML = `<div class=vfin><h2>切り抜きの確認</h2>
    <p>学籍番号・氏名・発行日が、はっきり読めますか?</p>
    <img src="${VF.img}" style="width:100%;border:1px solid #cbd5e1;border-radius:10px;background:#fff">
    <p class=s>これ以外の部分は、切り抜かれていません(保存も送信もしません)。</p>
    <button class="b big" onclick=vfNext()>このまま進む</button>
    <button class="b g big" onclick=vfCamera()>やり直す</button></div>`;
}
function vfNext() { VF.mode == 'name' ? vfSubmit('name') : vfRun(); }

/* ---------- 進み具合の表示(アップ中 → 認証中 → 削除中) ---------- */
const VFROWS = [{ t: '切り抜いた画像をアップ中', s: 'wait', x: '' }, { t: '認証中', s: 'wait', x: '' }, { t: '撮影データを削除中', s: 'wait', x: '' }];
function vfDraw(extra) {
  vfBox().innerHTML = `<div class=vfin><h2>本人確認</h2>${VFROWS.map(p => `<div class=vfp><div class="vfi ${p.s}">${p.s == 'done' ? '✓' : ''}</div><div><b>${e(p.t)}</b><div class=s style="margin-top:2px">${p.x}</div></div></div>`).join('')}<div>${extra || ''}</div></div>`;
}
const vfOcrHtml = o => o ? `学籍番号: ${e(o.sid || '(読めず)')}<br>氏名: ${e(o.name || '(読めず)')}<br>発行年月日: ${e(o.issued || '(読めず)')}` : '';
const VF_PROB = { sid: '学籍番号が、登録情報と合いません。', name: '氏名が、登録情報と合いません。', date: '発行日が、今年度のものではありません(今年度に発行された学生証が必要です)。', read: '文字を、うまく読み取れませんでした。' };

function vfPost() {
  return new Promise(async (ok, ng) => {
    let tok; try { tok = await auth.currentUser.getIdToken(); } catch (x) { return ng(x); }
    const x = new XMLHttpRequest(); x.open('POST', window.VERIFY_API); x.setRequestHeader('Content-Type', 'application/json'); x.timeout = 60000;
    x.upload.onload = () => { VFROWS[0].s = 'done'; VFROWS[1].s = 'doing'; VFROWS[1].x = '文字を読み取っています…'; vfDraw(); };
    x.onload = () => { let j = null; try { j = JSON.parse(x.responseText); } catch (e2) { } if (x.status == 200 && j) ok(j); else ng(Object.assign(new Error('http'), { status: x.status, code: j && j.error, step: j && j.step })); };
    x.onerror = () => ng(new Error('net')); x.ontimeout = () => ng(new Error('timeout'));
    x.send(JSON.stringify({ idToken: tok, img: VF.img }));
  });
}
async function vfRun() {
  VFROWS.forEach(p => { p.s = 'wait'; p.x = ''; }); VF.ocr = null;
  if (!window.VERIFY_API) { vfDraw(); return vfFail(['即日認証は、まだ使えません。管理者に提出してください。']); }
  VFROWS[0].s = 'doing'; vfDraw();
  let j;
  try { j = await vfPost(); }
  catch (x) {
    VFROWS[0].s = 'wait'; VFROWS[1].s = 'wait'; VFROWS[1].x = ''; vfDraw();
    const why = x.status ? '(サーバーのエラー: ' + x.status + (x.code ? ' ' + x.code : '') + (x.step ? ' / ' + x.step : '') + ')' : '(サーバーにつながりませんでした)';
    return vfFail([x.status == 429 ? '今日は、試せる回数の上限に達しました。明日もう一度試すか、管理者に提出してください。' : '認証できませんでした。' + why + ' 電波のよいところで、もう一度試してください。直らないときは、この番号を、管理者に伝えてください。']);
  }
  VF.ocr = j.ocr || null;
  VFROWS[0].s = 'done'; VFROWS[1].s = 'doing'; VFROWS[1].x = vfOcrHtml(j.ocr); vfDraw(); await vfSleep(1000);
  VFROWS[1].s = 'done'; vfDraw();
  if (j.verified) { await vfDelete(); return vfOk(); }
  vfFail((j.problems || []).map(k => VF_PROB[k]).filter(Boolean));
}
async function vfDelete() {
  VFROWS[2].s = 'doing'; VFROWS[2].x = ''; vfDraw();
  VF.img = null; VF.ocr = null; // 撮影データを、端末から捨てる
  await vfSleep(1500); VFROWS[2].s = 'done'; vfDraw(); await vfSleep(500);
}
function vfOk() {
  vfBox().innerHTML = `<div class=vfin style="text-align:center"><h2 style="color:#166534;margin-top:40px">本人確認が完了しました</h2>
    <p class=s>撮影データは、削除しました。</p><button class="b big" onclick=vfClose()>閉じる</button></div>`;
}
function vfFail(msgs) {
  VFROWS[2].x = 'やり直す場合は、すぐに削除します。管理者に提出する場合は、確認が終わるまで残ります。';
  vfDraw(`<div class=vfwarn><b>即時認証ができませんでした</b><ul style="margin:8px 0 0;padding-left:20px;font-size:14px">${msgs.map(m => `<li>${e(m)}</li>`).join('')}</ul></div>
    <button class="b big" onclick=vfRetry()>もう一度、読み直す<small>画像は削除します</small></button>
    <button class="b g big" onclick="vfSubmit()">このまま管理者に提出する<small>最大3日かかります。画像は、確認が終わるまで保存され、管理者が確認したあとで削除されます</small></button>
    <button class="b g big" onclick=vfHome()>あとにする(画像は削除します)</button>`);
}
async function vfRetry() { await vfDelete(); vfCamera(); }

/* ---------- 管理者への提出(id=学生証での本人確認 / name=名前・学籍番号の変更) ---------- */
async function vfSubmit(kind) {
  kind = kind || 'id';
  if (!VF.img) return vfHome();
  const d = { pid: PID, kind, status: 'pending', at: Date.now(), name: P.last + ' ' + P.first, sid: P.sid, img: VF.img };
  if (kind == 'id') d.ocr = VF.ocr || null;
  if (kind == 'name') { d.newLast = VF.chg.last; d.newFirst = VF.chg.first; d.newSid = VF.chg.sid; }
  try { await db.doc('vreqs/' + PID + '_' + kind).set(d); }
  catch (x) { return toast('提出できませんでした。もう一度お試しください'); }
  VF.img = null; VF.ocr = null; VF.chg = null;
  vfBox().innerHTML = `<div class=vfin style="text-align:center"><h2 style="margin-top:40px">提出しました</h2>
    <p>管理者が確認します(最大3日)。確認が済んだら、お知らせでお伝えします。</p>
    <p class=s>画像は、管理者が確認したあとで削除されます。</p><button class="b big" onclick=vfClose()>閉じる</button></div>`;
}
