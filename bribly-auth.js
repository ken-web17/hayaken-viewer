/* Bribly ID ログイン部品 (bribly-auth.js)  v1
   他のアプリに、この1行を入れて、Bribly.start({appId:'アプリ名'}) を呼ぶだけで、Bribly ID(学籍番号+パスワード)でログインできます。
     <script src="https://ken-web17.github.io/hayaken-viewer/bribly-auth.js"></script>
   使い方・データの保存のしかたは、「Bribly ID 連携ガイド」を見てください。
   ■ 本人確認(学生証・シリアルコードで確認した人かどうか)
     ・ログインした人の user.verified が true なら、本人確認ずみです。
     ・Bribly.start({ appId:'...', requireVerified:true }) とすると、本人確認がまだの人は、このアプリに入れません
       (「Briblyで本人確認をしてください」という画面が出て、onLogin は呼ばれません)。
     ・本人確認を済ませて戻ってきた人のために、Bribly.reload() で、もう一度確認できます。 */
(function () {
  'use strict';
  const SELF = (document.currentScript && document.currentScript.src) || '';
  const BASE = SELF ? SELF.replace(/[^/]*$/, '') : 'https://ken-web17.github.io/hayaken-viewer/'; // Briblyのフォルダ
  const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/firebase-';
  const load = src => new Promise((ok, ng) => {
    const s = document.createElement('script'); s.src = src; s.onload = ok;
    s.onerror = () => ng(new Error('読み込めません: ' + src)); document.head.append(s);
  });
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const B = { version: 1, user: null, appId: null, db: null, auth: null, _opt: {} };
  (typeof window !== 'undefined' ? window : globalThis).Bribly = B;

  /* ---------- Firebase の準備(Briblyと同じ設定を読み込む) ---------- */
  async function ensureFirebase() {
    if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) return;
    if (typeof firebase === 'undefined') await load(SDK + 'app-compat.js');
    if (!firebase.auth) await load(SDK + 'auth-compat.js');
    if (!firebase.firestore) await load(SDK + 'firestore-compat.js');
    await load(BASE + 'firebase-config.js'); // この中で firebase.initializeApp(...) が呼ばれる
    if (!firebase.apps.length) throw new Error('Firebaseの設定を読み込めませんでした');
  }

  /* ---------- ログイン ---------- */
  B.login = async function (sid, pw) {
    const k = String(sid || '').trim().toLowerCase();
    if (!/^[a-z0-9]+$/.test(k) || !pw) throw new Error('IDとパスワードを入力してください');
    let email = k + '@hayaken.app';
    try { const s = await B.db.doc('sids/' + k).get(); if (s.exists) email = s.data().email; } catch (e) { /* 古いアカウントは、この形式 */ }
    try { await B.auth.signInWithEmailAndPassword(email, pw); }
    catch (e) { throw new Error('IDまたはパスワードが違います'); }
  };
  B.signOut = () => B.auth.signOut();
  // 本人確認を済ませたあとに、もう一度、ログイン中の人の情報を読み直す(読み直した人の情報を返す)
  B.reload = async function () {
    if (!B.auth || !B.auth.currentUser) return null;
    await handleAuth(B.auth.currentUser);
    return B.user;
  };

  // ログインした人の情報(パスワードやシリアルコードなどは含めない)
  async function profile(u) {
    let pid = u.uid;
    try { const m = await B.db.doc('authmap/' + u.uid).get(); if (m.exists) pid = m.data().pid; } catch (e) { /* 古いアカウント */ }
    let s;
    try { s = await B.db.doc('users/' + pid).get(); } catch (e) { throw new Error('アカウント情報を読めませんでした'); }
    if (!s.exists) throw new Error('このアカウントは利用できません');
    const d = s.data();
    if (d.banned) throw new Error('このアカウントは利用できません');
    return { pid, uid: u.uid, sid: d.sid, last: d.last, first: d.first, name: ((d.last || '') + ' ' + (d.first || '')).trim(), verified: d.verified !== false };
  }

  let settle = null;
  async function handleAuth(u) {
    const o = B._opt;
    if (!u) {
      B.user = null; showLogin(B._msg); B._msg = '';
      if (o.onLogout) o.onLogout();
    } else {
      try {
        B.user = await profile(u); hideLogin();
        if (o.requireVerified && !B.user.verified) { // 本人確認がまだの人は、入れない
          B.pending = B.user; B.user = null; showNeedVerify(B.pending);
        } else {
          B.pending = null; hideNeedVerify();
          if (o.onLogin) o.onLogin(B.user);
        }
      } catch (err) {
        B._msg = err.message; B.user = null; await B.auth.signOut(); return; // サインアウトのあと、もう一度ここに来る
      }
    }
    if (settle) { const r = settle; settle = null; r(B.user); }
  }

  // 開始。最初のログイン状態が決まったら、ログイン中の人(いなければ null)を返す
  B.start = async function (opt) {
    opt = opt || {};
    if (!/^[a-z0-9-]{2,40}$/.test(opt.appId || '')) throw new Error('appId は、半角の小文字・数字・ハイフン(2〜40文字)で指定してください');
    B.appId = opt.appId; B._opt = opt;
    await ensureFirebase();
    B.auth = firebase.auth(); B.db = firebase.firestore();
    const first = new Promise(r => { settle = r; });
    B.auth.onAuthStateChanged(handleAuth);
    return first;
  };

  /* ---------- データの保存(ルールの変更は不要) ----------
     自分だけ  : apps/<appId>/u/<pid>/d/<名前>   (本人と管理者だけが読める)
     みんなが読める自分の記録: apps/<appId>/board/<pid>   (ランキングなど。書けるのは本人だけ)
     管理者が用意した内容 : apps/<appId>/pub/<名前>      (みんなが読める。書けるのは管理者だけ) */
  const need = () => { if (!B.user) throw new Error('ログインしていません'); };
  const nm = n => { if (!/^[A-Za-z0-9_-]{1,60}$/.test(n || '')) throw new Error('名前は、半角の英数字・_・-(60文字まで)にしてください'); return n; };
  const udoc = n => B.db.doc('apps/' + B.appId + '/u/' + B.user.pid + '/d/' + nm(n));
  B.save = async (n, data) => { need(); await udoc(n).set(data, { merge: true }); };   // 書き込み(いまある項目に、つけ足す)
  B.load = async n => { need(); const s = await udoc(n).get(); return s.exists ? s.data() : null; };
  B.remove = async n => { need(); await udoc(n).delete(); };
  B.board = {
    set: async data => { need(); await B.db.doc('apps/' + B.appId + '/board/' + B.user.pid).set(Object.assign({}, data, { pid: B.user.pid, name: B.user.name, at: Date.now() }), { merge: true }); },
    all: async () => { need(); return (await B.db.collection('apps/' + B.appId + '/board').get()).docs.map(d => Object.assign({ id: d.id }, d.data())); }
  };
  B.pub = async n => { need(); const s = await B.db.doc('apps/' + B.appId + '/pub/' + nm(n)).get(); return s.exists ? s.data() : null; };

  /* ---------- 画面(ログインの窓と、名前・ログアウトの表示) ---------- */
  let box = null;
  function showLogin(msg) {
    if (B._opt.ui === false || typeof document === 'undefined') return;
    if (!document.body) { document.addEventListener('DOMContentLoaded', () => showLogin(msg)); return; }
    if (!box) {
      box = document.createElement('div'); box.id = 'bribly-login';
      box.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:linear-gradient(150deg,#1e3a8a,#2563eb 55%,#38bdf8);display:flex;align-items:center;justify-content:center;padding:20px;font-family:system-ui,"Hiragino Sans","Yu Gothic",sans-serif;overflow:auto';
      const inp = 'width:100%;box-sizing:border-box;padding:12px;margin:5px 0 14px;border:2px solid #e2e8f0;border-radius:10px;font-size:16px';
      box.innerHTML = '<form id="bribly-form" style="background:#fff;border-radius:18px;padding:26px 22px;width:100%;max-width:380px;box-shadow:0 24px 60px #0005;color:#0f172a">'
        + '<div style="display:flex;align-items:center;gap:10px;font-size:26px;font-weight:800;color:#1e3a8a"><svg width="40" height="40" viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#1d4ed8"/><path d="M8 12c4-2 8-2 12 1v16c-4-3-8-3-12-1zM32 12c-4-2-8-2-12 1v16c4-3 8-3 12-1z" fill="#fff"/></svg>Bribly ID</div>'
        + '<p style="margin:6px 0 16px;color:#64748b;font-size:13px">' + (B._opt.name ? esc(B._opt.name) + ' を使うには、' : '') + 'Bribly IDでログインしてください</p>'
        + '<label style="font-size:13px;font-weight:700;color:#334155">ログインID(学籍番号)</label><input id="bribly-id" autocomplete="username" style="' + inp + '">'
        + '<label style="font-size:13px;font-weight:700;color:#334155">パスワード</label><input id="bribly-pw" type="password" autocomplete="current-password" style="' + inp + '">'
        + '<p id="bribly-err" style="color:#dc2626;font-size:13px;min-height:18px;margin:0 0 6px"></p>'
        + '<button id="bribly-go" type="submit" style="width:100%;padding:14px;border:0;border-radius:10px;background:#1d4ed8;color:#fff;font-size:16px;font-weight:700">ログイン</button>'
        + '<p style="font-size:12px;color:#64748b;line-height:1.6;margin:14px 0 0">新規登録・パスワードの再設定は、<a href="' + esc(BASE) + '" target="_blank" rel="noopener" style="color:#1d4ed8">Bribly</a>のアプリでします。</p></form>';
      document.body.append(box);
      box.querySelector('#bribly-form').addEventListener('submit', async ev => {
        ev.preventDefault(); const bt = box.querySelector('#bribly-go'), er = box.querySelector('#bribly-err');
        bt.disabled = true; er.textContent = '';
        try { await B.login(box.querySelector('#bribly-id').value, box.querySelector('#bribly-pw').value); box.querySelector('#bribly-pw').value = ''; }
        catch (e) { er.textContent = e.message; }
        bt.disabled = false;
      });
    }
    box.style.display = 'flex';
    const er = box.querySelector('#bribly-err'); if (er) er.textContent = msg || '';
  }
  function hideLogin() { if (box) box.style.display = 'none'; }

  // 本人確認がまだの人に見せる画面(requireVerified:true のとき)
  let vbox = null;
  function showNeedVerify(p) {
    if (B._opt.ui === false || typeof document === 'undefined') return;
    if (!document.body) { document.addEventListener('DOMContentLoaded', () => showNeedVerify(p)); return; }
    if (!vbox) {
      vbox = document.createElement('div'); vbox.id = 'bribly-verify';
      vbox.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:linear-gradient(150deg,#1e3a8a,#2563eb 55%,#38bdf8);display:flex;align-items:center;justify-content:center;padding:20px;font-family:system-ui,"Hiragino Sans","Yu Gothic",sans-serif;overflow:auto';
      const bt = 'display:block;width:100%;box-sizing:border-box;padding:14px;margin:10px 0 0;border:0;border-radius:10px;font-size:16px;font-weight:700;text-align:center;text-decoration:none;cursor:pointer;';
      vbox.innerHTML = '<div style="background:#fff;border-radius:18px;padding:26px 22px;width:100%;max-width:380px;box-shadow:0 24px 60px #0005;color:#0f172a">'
        + '<div style="font-size:22px;font-weight:800;color:#1e3a8a">本人確認が必要です</div>'
        + '<p style="margin:10px 0 4px;font-size:14px;line-height:1.7">' + (B._opt.name ? esc(B._opt.name) + ' は、' : 'このアプリは、') + '本人確認が済んだ人だけが使えます。</p>'
        + '<p style="margin:0;font-size:13px;color:#64748b;line-height:1.7">Bribly を開いて、マイページから本人確認を済ませてください。済んだら、下の「確認が済んだ」を押します。</p>'
        + '<a id="bribly-vopen" target="_blank" rel="noopener" style="' + bt + 'background:#1d4ed8;color:#fff">Bribly を開く</a>'
        + '<button id="bribly-vre" type="button" style="' + bt + 'background:#e2e8f0;color:#0f172a">確認が済んだ</button>'
        + '<p id="bribly-vmsg" style="color:#dc2626;font-size:13px;min-height:18px;margin:10px 0 0"></p>'
        + '<button id="bribly-vout" type="button" style="' + bt + 'background:none;color:#64748b;font-size:14px;padding:6px">ログアウト</button></div>';
      document.body.append(vbox);
      vbox.querySelector('#bribly-vre').onclick = async () => {
        const m = vbox.querySelector('#bribly-vmsg'); m.textContent = '';
        try { const u = await B.reload(); if (!u) m.textContent = 'まだ、本人確認が済んでいません'; } catch (e) { m.textContent = e.message; }
      };
      vbox.querySelector('#bribly-vout').onclick = () => B.signOut();
    }
    vbox.querySelector('#bribly-vopen').href = BASE;
    vbox.style.display = 'flex';
  }
  function hideNeedVerify() { if (vbox) vbox.style.display = 'none'; }

  // 「〇〇さん ログアウト」を、指定した場所に表示する
  B.badge = function (el) {
    if (typeof el === 'string') el = document.querySelector(el);
    if (!el || !B.user) return;
    el.innerHTML = '<span>' + esc(B.user.name) + ' さん</span> <button type="button" style="margin-left:8px;padding:4px 10px">ログアウト</button>';
    el.querySelector('button').onclick = () => B.signOut();
  };
})();
