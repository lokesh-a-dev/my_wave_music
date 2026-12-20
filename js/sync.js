/* Optional cross-device sync via Firebase (enabled when WAVE_CONFIG.firebase is set) */
import { $ } from './util.js';
import { S, CFG, persist } from './state.js';
import { LS } from './util.js';
import { toast, openMenu } from './ui.js';

const Sync = {
  db: null, user: null, unsub: null, timer: null,
  load(src) { return new Promise((res, rej) => { const x = document.createElement('script'); x.src = src; x.onload = res; x.onerror = rej; document.head.appendChild(x); }); },
  async init() {
    if (!CFG.firebase) return;
    const btn = $('#syncbtn'); btn.hidden = false;
    S.hooks.push = now => this.push(now);
    try {
      for (const f of ['app', 'auth', 'firestore']) await this.load(`https://www.gstatic.com/firebasejs/10.12.2/firebase-${f}-compat.js`);
      firebase.initializeApp(CFG.firebase); this.db = firebase.firestore();
      firebase.auth().onAuthStateChanged(u => {
        this.user = u; this.listen(); btn.classList.toggle('on', !!u);
        btn.title = u ? 'Synced as ' + (u.email || 'you') : 'Sign in to sync across devices';
      });
    } catch { btn.title = 'Sync unavailable'; }
  },
  click(btn) {
    if (!window.firebase) return toast('Sync is not available');
    if (!this.user) return firebase.auth().signInWithPopup(new firebase.auth.GoogleAuthProvider()).catch(() => toast('Sign-in failed'));
    openMenu(btn, [{ icon: 'user', label: this.user.email || 'Signed in', fn: () => {} }, { icon: 'close', label: 'Sign out', fn: () => firebase.auth().signOut() }]);
  },
  ref() { return this.db.collection('users').doc(this.user.uid); },
  listen() {
    this.unsub?.(); this.unsub = null; if (!this.user) return;
    this.unsub = this.ref().onSnapshot(snap => {
      if (snap.metadata.hasPendingWrites) return;
      const d = snap.data();
      if (!d) return this.push(true);
      if ((d.updatedAt || 0) > S.updatedAt) {
        S.likes = d.likes || []; S.playlists = JSON.parse(d.playlists || '{}'); S.history = d.history || []; S.recent = d.recent || S.recent; S.later = d.later || S.later;
        S.updatedAt = d.updatedAt; LS.set('updatedAt', S.updatedAt); persist(true); S.hooks.side(); S.hooks.refresh();
      } else if ((d.updatedAt || 0) < S.updatedAt) this.push(true);
    });
  },
  push(now) {
    if (!this.user || !this.db) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.ref().set({ likes: S.likes, playlists: JSON.stringify(S.playlists), history: S.history, recent: S.recent, later: S.later, updatedAt: S.updatedAt }).catch(() => {}), now ? 0 : 800);
  },
};
export default Sync;
