let heroesData = [];

fetch('./heroes.json')
  .then(res => res.json())
  .then(data => {
    heroesData = data;
    console.log('Berhasil load hero:', heroesData.length);
  })
  .catch(err => console.error('Gagal load heroes.json:', err));
/* Urutan: util, akun, karier, jadwal & klasemen, tampilan, match, event */
const $ = (s) => document.querySelector(s);
const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const NAV = { home: "Home", squad: "Skuad & Lineup", market: "Bursa Transfer", calendar: "Kalender & Jadwal", table: "Klasemen Liga", match: "Simulasi Match", finance: "Keuangan" };

let user = null, S = null, page = "home";
let coachPick = null, calMonth = 0, draft = null, timer = null;
const filter = { role: "", sort: "az" };
let heroCat = "Semua";
const HERO_CATS = ["Semua", "Tank", "Fighter", "Assassin", "Mage", "Marksman", "Support"];

/* ---------- Util ---------- */
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const rupiah = (juta) => "Rp " + juta.toLocaleString("id-ID") + " jt";
const fmtDate = (d) => new Date(d + "T00:00").toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
const rand = (list) => list[Math.floor(Math.random() * list.length)];
const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const store = (key, value) => localStorage.setItem(key, JSON.stringify(value));
let activeSlot = 1;
const slotKey = (slot = activeSlot) => `mplfm_save_${user}_${slot}`;
const activeSlotKey = () => `mplfm_active_slot_${user}`;

function parseCsvLine(line) {
  const out = [];
  let cur = "", inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function canAutoRefreshPage(targetOnly = null) {
  if (typeof S === "undefined" || !S || typeof page === "undefined" || !page) return false;
  if (liveSim) return false;
  if (targetOnly && page !== targetOnly) return false;
  if (page === "match" && draft) return false;
  if (document.activeElement?.matches?.("[data-mk-search]")) return false;
  if (document.querySelector("#lod-modal-root .lm-overlay")) return false;
  return true;
}

function migrateLegacySave() {
  if (!user) return;
  const legacyKey = "mplfm_save_" + user;
  const legacy = load(legacyKey, null);
  if (legacy && !load(slotKey(1), null)) {
    store(slotKey(1), legacy);
  }
  if (legacy && load(slotKey(1), null)) {
    localStorage.removeItem(legacyKey);
  }
}

function showSaveToast(text, isErr = false) {
  let el = document.getElementById("save-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "save-toast";
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.className = `save-toast show ${isErr ? "is-err" : ""}`;
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), 2200);
}

function updateSaveStatus(flash = false) {
  const el = document.getElementById("save-status");
  if (!el) return;
  const t = S?.savedAt ? new Date(S.savedAt) : null;
  const jam = t && !Number.isNaN(t.getTime())
    ? t.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
    : "";
  el.textContent = jam ? `Slot ${activeSlot} • Tersimpan ${jam}` : `Slot ${activeSlot}`;
  if (flash) {
    el.classList.add("is-flash");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("is-flash"), 1600);
  }
}

function save(showNotice = false) {
  if (!user || !S) return false;
  if (![1, 2, 3].includes(Number(activeSlot))) activeSlot = 1;
  activeSlot = Number(activeSlot);
  try {
    S.savedAt = new Date().toISOString();
    store(slotKey(activeSlot), S);
    store(activeSlotKey(), activeSlot);
    updateSaveStatus(showNotice);
    if (showNotice) showSaveToast(`Slot ${activeSlot} berhasil disimpan!`);
    return true;
  } catch (err) {
    console.error("Gagal menyimpan:", err);
    if (showNotice) showSaveToast("Gagal menyimpan (penyimpanan browser penuh).", true);
    return false;
  }
}

function ensureFinanceState() {
  if (!S) return;
  if (!Array.isArray(S.ledger)) S.ledger = [];
  if (!S.finFlags || typeof S.finFlags !== "object") S.finFlags = {};
}

function recordTx(type, category, label, amount, opts = {}) {
  if (!S) return null;
  ensureFinanceState();

  const team = me();
  const cleanAmount = Math.round(Number(amount) || 0);
  if (!team || cleanAmount <= 0) return null;

  if (opts.onceKey) {
    if (S.finFlags[opts.onceKey]) return null;
    S.finFlags[opts.onceKey] = true;
  }

  const deltaJt = Number((cleanAmount / 1e6).toFixed(2));
  const signedDelta = type === "income" ? deltaJt : -deltaJt;
  team.budget = Number(((Number(team.budget) || 0) + signedDelta).toFixed(2));

  const entry = {
    id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    date: opts.date || S.date || "2027-01-01",
    type: type === "income" ? "income" : "expense",
    category: category || "ops",
    label: String(label || "Transaksi Klub"),
    amount: cleanAmount,
  };

  S.ledger.unshift(entry);
  if (S.ledger.length > 300) S.ledger.length = 300;
  return entry;
}

function applyMatchdayFinance(fixture) {
  if (!fixture || !Array.isArray(fixture.score)) return;
  const myId = S.team;
  if (fixture.a !== myId && fixture.b !== myId) return;

  const isHome = fixture.a === myId;
  const oppId = isHome ? fixture.b : fixture.a;
  const opp = team(oppId);
  const myScore = isHome ? fixture.score[0] : fixture.score[1];
  const oppScore = isHome ? fixture.score[1] : fixture.score[0];
  const keyBase = `${fixture.date}_${myId}_vs_${oppId}`;

  if (isHome) {
    recordTx(
      "income",
      "ticket",
      `Tiket & Merch vs ${opp ? opp.short : oppId}`,
      45000000,
      { date: fixture.date, onceKey: `tix_${keyBase}` }
    );
  }

  recordTx(
    "expense",
    "ops",
    `Operasional Matchday vs ${opp ? opp.short : oppId}`,
    15000000,
    { date: fixture.date, onceKey: `ops_${keyBase}` }
  );

  if (myScore > oppScore) {
    recordTx(
      "income",
      "bonus",
      `Bonus Kemenangan vs ${opp ? opp.short : oppId}`,
      30000000,
      { date: fixture.date, onceKey: `win_${keyBase}` }
    );
  } else if (myScore === oppScore) {
    recordTx(
      "income",
      "bonus",
      `Bonus Imbang vs ${opp ? opp.short : oppId}`,
      10000000,
      { date: fixture.date, onceKey: `draw_${keyBase}` }
    );
  }
}

function ensurePlayerContract(p) {
  if (!p) return null;
  if (!Number.isFinite(Number(p.salary)) || Number(p.salary) <= 0) {
    // Hitung gaji bulanan otomatis dari OVR/rating (atau default 15 jt/bln)
    const ovr = Number(p.ovr ?? p.rating ?? 75);
    const baseJt = Math.max(8, Math.round((ovr - 55) * 0.9));
    p.salary = baseJt * 1000000; // Rupiah penuh (sesuai format recordTx & ledger)
  }
  if (!Number.isFinite(Number(p.contractSeasons)) || Number(p.contractSeasons) <= 0) {
    p.contractSeasons = 2; // default 2 musim
  }
  return p;
}

function getTeamMonthlySalary(t) {
  if (!t || !Array.isArray(t.players)) return 0;
  return t.players.reduce((sum, p) => {
    ensurePlayerContract(p);
    return sum + (Number(p.salary) || 0);
  }, 0);
}

function applyMonthlySalary() {
  const myTeam = me();
  if (!myTeam || !S.date) return null;
  const ym = S.date.slice(0, 7); // contoh: "2027-01"
  const total = getTeamMonthlySalary(myTeam);
  if (total <= 0) return null;

  return recordTx(
    "expense",
    "salary",
    `Gaji Bulanan Skuad (${myTeam.players.length} pemain) - ${ym}`,
    total,
    { date: S.date, onceKey: `salary_${S.team}_${ym}` }
  );
}

function getExpectedSalary(p) {
  ensurePlayerContract(p);
  return Number(p.salary) || 15000000; // Rupiah penuh per bulan
}

function evaluateSalaryOffer(player, offerJt, seasons = 2) {
  const expectedJt = getExpectedSalary(player) / 1e6;
  const offer = Number(offerJt) || 0;
  const ratio = expectedJt > 0 ? offer / expectedJt : 1;

  // Semakin lama kontrak, pemain biasanya minta sedikit premi (atau diskon kecil kalau di bawah ekspektasi)
  const seasonFactor = seasons >= 3 ? 1.05 : seasons === 1 ? 0.96 : 1;
  const adjRatio = ratio / seasonFactor;

  if (adjRatio >= 1.0) return { accepted: true, chance: 100, reason: "Sesuai ekspektasi" };
  if (adjRatio >= 0.9) return { accepted: false, chance: 80, reason: "Masuk akal" };
  if (adjRatio >= 0.8) return { accepted: false, chance: 40, reason: "Terlalu rendah, agen ragu" };
  return { accepted: false, chance: 10, reason: "Ditolak mentah-mentah" };
}

function avatar(name, src, big) {
  const initials = name.replace(/^Coach /, "").split(" ").map((w) => w[0]).join("").slice(0, 3).toUpperCase();
  return `<span class="av ${big ? "big" : ""}">${initials}<img src="${src}" alt="" onerror="this.remove()"></span>`;
}

function screen(id) {
  clearInterval(timer);
  liveSim = null;
  document.querySelectorAll(".screen").forEach((el) => (el.hidden = el.id !== id));
}

/* ---------- Akun (catatan: password tersimpan polos, hanya untuk game lokal) ---------- */
function auth(isNew) {
  const name = $(isNew ? "#reg-user" : "#user").value.trim();
  const pass = $(isNew ? "#reg-pass" : "#pass").value;
  const users = load("mplfm_users", {});
  const msgEl = $(isNew ? "#reg-msg" : "#msg");
  const fail = (text) => { msgEl.style.color = "#f87171"; msgEl.textContent = text; };

  if (!name || !pass) return fail("Isi username dan password.");
  const exists = Object.hasOwn(users, name);

  if (isNew) {
    const pass2 = $("#reg-pass2").value;
    if (pass !== pass2) return fail("Konfirmasi password tidak sama.");
    if (exists) return fail("Username sudah dipakai.");
    users[name] = pass;
    store("mplfm_users", users);
    msgEl.style.color = "#4ade80";
    msgEl.textContent = "Akun berhasil dibuat! Silakan masuk.";
    $("#reg-user").value = "";
    $("#reg-pass").value = "";
    $("#reg-pass2").value = "";
    return;
  } else if (!exists || users[name] !== pass) {
    return fail("Username atau password salah.");
  }

  user = name;
  store("mplfm_session", user);
  $("#pass").value = "";
  msgEl.textContent = "";
  showMode();
}

// Tombol pindah antara form Login dan Register
$("#to-register").addEventListener("click", (e) => {
  e.preventDefault();
  $("#form-login").classList.add("hidden");
  $("#form-register").classList.remove("hidden");
  $("#msg").textContent = "";
});

$("#to-login").addEventListener("click", (e) => {
  e.preventDefault();
  $("#form-register").classList.add("hidden");
  $("#form-login").classList.remove("hidden");
  $("#reg-msg").textContent = "";
});

/* ---------- Setup karier ---------- */
function setup(html) { screen("setup"); $("#setup").innerHTML = `<div class="wide">${html}</div>`; }

const TEAM_ACCENT = {
  RRQ: "#d99a2b",
  ONIC: "#e5b80b",
  EVOS: "#2f7ae5",
  BTR: "#d93838",
  TLID: "#2a7ab0",
  GEEK: "#d64545",
  AE: "#e05a2b",
  DEWA: "#c89b3c",
  NAVI: "#e5c100",
};

const getTeamAccent = (t) => {
  const key = String(t?.short || t?.id || "").trim().toUpperCase();
  return TEAM_ACCENT[key] || "#d99a2b";
};

const getAccentFg = (hex) => {
  const clean = String(hex || "").replace("#", "");
  if (clean.length !== 6) return "#0e0f12";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.55 ? "#0e0f12" : "#f2f2f3";
};

function applyTeamAccent(t) {
  const dashEl = document.getElementById("dash");
  if (!dashEl || !t) return;
  const accent = getTeamAccent(t);
  dashEl.style.setProperty("--accent", accent);
  dashEl.style.setProperty("--accent-fg", getAccentFg(accent));
}

function showMode() {
  migrateLegacySave();
  S = null;
  const initial = esc(String(user || "C").trim().charAt(0).toUpperCase());
  let filledCount = 0;

  const slotsHtml = [1, 2, 3].map((slot) => {
    const data = load(slotKey(slot), null);
    const t = data && data.teams ? data.teams.find((x) => x.id === data.team) : null;

    if (t) {
      filledCount += 1;
      const coachObj = COACHES.find((c) => c.id === data.coach);
      const coachName = coachObj ? coachObj.name : (typeof data.coach === "string" ? data.coach : "Coach");
      const dateText = data.date ? fmtDate(data.date) : "";
      const savedTime = data.savedAt
        ? new Date(data.savedAt).toLocaleString("id-ID", {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })
        : "";

      const metaLine = [
        coachName,
        dateText,
        rupiah(t.budget),
        savedTime ? `Save ${savedTime}` : "",
      ]
        .filter(Boolean)
        .map(esc)
        .join(" · ");

      return `
        <div class="mode-save-slot is-filled" style="--slot-accent: ${getTeamAccent(t)};">
          <div class="mode-save-main">
            <span class="mode-slot-num">SLOT ${slot}</span>
            <div class="mode-save-logo">${avatar(t.short, t.logo)}</div>
            <div class="mode-save-info">
              <strong class="mode-team-name">${esc(t.name)}</strong>
              <span class="mode-meta">${metaLine}</span>
            </div>
          </div>
          <div class="mode-slot-actions">
            <button class="mode-btn-primary" data-act="continue" data-id="${slot}">Lanjutkan</button>
            <button class="mode-btn-del" data-act="del-slot" data-id="${slot}" title="Hapus Slot ${slot}">Hapus</button>
          </div>
        </div>`;
    }

    return `
      <div class="mode-save-slot is-empty">
        <div class="mode-save-main">
          <span class="mode-slot-num">SLOT ${slot}</span>
          <div class="mode-plus" aria-hidden="true">+</div>
          <div class="mode-save-info">
            <strong class="mode-empty-title">Slot ${slot} Kosong</strong>
            <span class="mode-meta is-dim">Belum ada data karier</span>
          </div>
        </div>
        <div class="mode-slot-actions">
          <button class="mode-btn-outline" data-act="new-slot" data-id="${slot}">Mulai Karier</button>
        </div>
      </div>`;
  }).join("");

  setup(`
    <div class="mode-hub">
      <div class="auth-topbar">
        <span>LOD Manager</span>
        <span>Local Save</span>
      </div>

      <div class="mode-main">
        <div class="mode-panel">
          <div class="mode-top">
            <div class="mode-user">
              <div class="mode-avatar">${initial}</div>
              <div class="mode-user-text">
                <h1 class="mode-greeting">Halo, ${esc(user)}</h1>
                <span class="mode-role-text">Coach / Manager Career</span>
              </div>
            </div>
            <button class="mode-btn-logout" data-act="logout">Keluar</button>
          </div>

          <div class="mode-subhead">
            <span>Slot Karier</span>
            <span>${filledCount} / 3 Terisi</span>
          </div>

          <div class="mode-slots">${slotsHtml}</div>
        </div>
      </div>
    </div>
  `);
}

function showCoaches() {
  const cards = COACHES.map((c) => {
    const team = TEAMS.find((t) => t.id === c.team);
    const accent = getTeamAccent(team);
    const teamLabel = team ? team.short : c.team;
    return `
      <div class="pick-cell is-coach" style="--cell-accent: ${accent};">
        <div class="pick-avatar">${avatar(c.name, c.foto)}</div>
        <div class="pick-cell-info">
          <strong class="pick-name">${esc(c.name)}</strong>
          <span class="pick-meta">Tim asal: ${esc(teamLabel)}</span>
        </div>
        <button class="pick-btn-action" data-act="coach" data-id="${esc(c.id)}">Pilih</button>
      </div>`;
  }).join("");

  setup(`
    <div class="pick-hub">
      <div class="auth-topbar">
        <span>LOD Manager</span>
        <span>Local Save</span>
      </div>

      <div class="pick-main">
        <div class="pick-panel">
          <div class="pick-head">
            <div class="pick-head-left">
              <button class="pick-btn-back" data-act="back-mode">← Kembali</button>
              <div class="pick-head-text">
                <h1 class="pick-title">Pilih Coach</h1>
                <p class="pick-subtitle">Tentukan pelatih untuk memulai karier baru</p>
              </div>
            </div>
            <span class="pick-step">Langkah 01 / 02</span>
          </div>

          <div class="pick-subbar">
            <span class="pick-sublabel">Daftar Pelatih</span>
            <span class="pick-count">${COACHES.length} Coach Tersedia</span>
          </div>

          <div class="pick-grid is-coaches">${cards}</div>
        </div>
      </div>
    </div>
  `);
}

function showTeams(showAll) {
  const home = TEAMS.find((t) => t.id === coachPick.team);
  const list = showAll ? TEAMS.filter((t) => t !== home) : [home];

  const cards = list.map((t) => {
    const accent = getTeamAccent(t);
    const statsHtml = `
      <div class="pick-team-stats">
        <span class="pick-stat-lbl">Budget</span>
        <span class="pick-stat-val">${esc(rupiah(t.budget))}</span>
        <span class="pick-stat-dot">·</span>
        <span class="pick-stat-lbl">OVR</span>
        <span class="pick-stat-val">${avgOvr(t.players)}</span>
      </div>`;

    if (!showAll) {
      return `
        <div class="pick-cell is-team is-single-row" style="--cell-accent: ${accent};">
          <div class="pick-team-top">
            <div class="pick-avatar is-logo">${avatar(t.short, t.logo)}</div>
            <div class="pick-cell-info">
              <strong class="pick-name">${esc(t.name)}</strong>
              ${statsHtml}
            </div>
          </div>
          <button class="pick-btn-action" data-act="team" data-id="${esc(t.id)}">Latih ${esc(t.short)}</button>
        </div>`;
    }

    return `
      <div class="pick-cell is-team" style="--cell-accent: ${accent};">
        <div class="pick-team-top">
          <div class="pick-avatar is-logo">${avatar(t.short, t.logo)}</div>
          <strong class="pick-name">${esc(t.name)}</strong>
        </div>
        ${statsHtml}
        <button class="pick-btn-action" data-act="team" data-id="${esc(t.id)}">Latih ${esc(t.short)}</button>
      </div>`;
  }).join("");

  setup(`
    <div class="pick-hub">
      <div class="auth-topbar">
        <span>LOD Manager</span>
        <span>Local Save</span>
      </div>

      <div class="pick-main">
        <div class="pick-panel">
          <div class="pick-head">
            <div class="pick-head-left">
              <button class="pick-btn-back" data-act="coaches">← Kembali</button>
              <div class="pick-head-text">
                <h1 class="pick-title">Pilih Tim</h1>
                <p class="pick-subtitle">Tim untuk ${esc(coachPick.name)}</p>
              </div>
            </div>
            <span class="pick-step">Langkah 02 / 02</span>
          </div>

          <div class="pick-subbar">
            <div class="pick-tabs">
              <button class="pick-tab ${showAll ? "" : "is-active"}" data-act="stay">Tetap di tim asli (${esc(home.short)})</button>
              <button class="pick-tab ${showAll ? "is-active" : ""}" data-act="move">Pindah ke tim lain</button>
            </div>
            <span class="pick-count">${list.length} Tim Tersedia</span>
          </div>

          <div class="pick-grid ${showAll ? "is-teams" : "is-single"}">${cards}</div>
        </div>
      </div>
    </div>
  `);
}

async function newCareer(teamId) {
  if (load(slotKey(activeSlot), null)) {
    const ok = await uiConfirm({
      title: "TIMPA SLOT KARIER",
      headline: `Timpa data karier di Slot ${activeSlot}?`,
      detail: "Progres lama di slot ini akan digantikan oleh karier baru.",
      confirmText: "YA, TIMPA",
      cancelText: "BATAL",
      danger: true,
    });
    if (!ok) return;
  }
  const teams = structuredClone(TEAMS);
  teams.forEach((t) => (t.lineup = t.players.slice(0, 5).map((p) => p.name)));
  Object.assign(RULES, BASE_RULES);
  S = { coach: coachPick.id, team: teamId, date: RULES.start, teams, free: structuredClone(FREE_AGENTS), fixtures: makeFixtures(teams), live: null, neg: {} };
  S.season = 1;
  S.rules = { ...BASE_RULES };
  S.history = [];
  save();
  openDash();
  updateSaveStatus(false);
}

/* ---------- Jadwal, lineup, klasemen ---------- */
function addDays(date, n) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Double round-robin (circle method) -> dijadwalkan Jum (2), Sab (3), Min (3).
const WEEKEND_SLOTS = [
  { offset: 0, times: ["15:00", "18:00"] },          // Jumat: 2 match
  { offset: 1, times: ["14:00", "17:00", "20:00"] }, // Sabtu: 3 match
  { offset: 2, times: ["14:00", "17:00", "20:00"] }, // Minggu: 3 match
];

function nextFriday(iso) {
  const dow = new Date(iso + "T00:00:00Z").getUTCDay(); // 0=Min ... 5=Jum, 6=Sab
  return addDays(iso, (5 - dow + 7) % 7);
}

function packWeekend(pairs, caps) {
  const days = caps.map(() => []);
  const used = caps.map(() => new Set());
  const dfs = (idx) => {
    if (idx === pairs.length) return true;
    const [a, b] = pairs[idx];
    for (let d = 0; d < caps.length; d++) {
      if (days[d].length >= caps[d] || used[d].has(a) || used[d].has(b)) continue;
      days[d].push(pairs[idx]);
      used[d].add(a);
      used[d].add(b);
      if (dfs(idx + 1)) return true;
      days[d].pop();
      used[d].delete(a);
      used[d].delete(b);
    }
    return false;
  };
  if (dfs(0)) return days;

  // Fallback jika jumlah tim sangat sedikit
  const fallback = caps.map(() => []);
  let p = 0;
  for (let d = 0; d < caps.length; d++) {
    while (fallback[d].length < caps[d] && p < pairs.length) fallback[d].push(pairs[p++]);
  }
  return fallback;
}

function makeFixtures(teams) {
  const ids = teams.map((t) => t.id);
  if (ids.length % 2) ids.push(null);
  const rounds = ids.length - 1;
  const fixtures = [];
  const caps = WEEKEND_SLOTS.map((s) => s.times.length); // [2, 3, 3]
  const perWeek = caps.reduce((s, n) => s + n, 0);       // 8 match/minggu

  [RULES.leg1Start, RULES.leg2Start].forEach((from, leg) => {
    const ring = [...ids];
    const legPairs = [];
    for (let r = 0; r < rounds; r++) {
      for (let i = 0; i < ring.length / 2; i++) {
        let pair = [ring[i], ring[ring.length - 1 - i]];
        if (leg) pair.reverse();
        if (pair[0] && pair[1]) legPairs.push(pair);
      }
      ring.splice(1, 0, ring.pop());
    }

    let weekFri = nextFriday(from);
    for (let w = 0; w < legPairs.length; w += perWeek) {
      const chunk = legPairs.slice(w, w + perWeek);
      const packed = packWeekend(chunk, caps);
      packed.forEach((dayPairs, d) => {
        const date = addDays(weekFri, WEEKEND_SLOTS[d].offset);
        dayPairs.forEach((pair, k) => {
          fixtures.push({
            leg: leg + 1,
            date,
            time: WEEKEND_SLOTS[d].times[k],
            a: pair[0],
            b: pair[1],
            score: null,
          });
        });
      });
      weekFri = addDays(weekFri, 7);
    }
  });
  return fixtures;
}

const team = (id) => S.teams.find((t) => t.id === id);
const me = () => team(S.team);
const mine = (f) => f.a === S.team || f.b === S.team;
const nextMatch = () => S.fixtures.find((f) => mine(f) && !f.score);
const phase = () => seasonPhase();
const marketOpen = () => S.date < RULES.leg2Start;
const avgOvr = (players) => Math.round(players.slice(0, 5).reduce((s, p) => s + p.ovr, 0) / 5);

const ROLE_ORDER = ["EXP Laner", "Jungler", "Mid Laner", "Gold Laner", "Roamer"];

function fixLineupOrder(t) {
  const prev = Array.isArray(t.lineup) ? t.lineup : [];
  const used = new Set();
  const next = Array(ROLE_ORDER.length).fill(null);

  // 1. Pertahankan pemain lama yang masih ada & cocok role-nya
  ROLE_ORDER.forEach((r, i) => {
    const cur = t.players.find(
      (p) => p.name === prev[i] && !used.has(p.name) && normRole(p.role) === normRole(r)
    );
    if (cur) {
      next[i] = cur.name;
      used.add(cur.name);
    }
  });

  // 2. Isi slot kosong dengan pemain yang cocok role-nya
  ROLE_ORDER.forEach((r, i) => {
    if (next[i]) return;
    const match = t.players.find(
      (p) => !used.has(p.name) && normRole(p.role) === normRole(r)
    );
    if (match) {
      next[i] = match.name;
      used.add(match.name);
    }
  });

  // 3. Jika masih ada role kosong, isi dengan pemain lain yang belum terpakai
  ROLE_ORDER.forEach((_, i) => {
    if (next[i]) return;
    const prevValid = t.players.find((p) => p.name === prev[i] && !used.has(p.name));
    const fallback = prevValid || t.players.find((p) => !used.has(p.name));
    if (fallback) {
      next[i] = fallback.name;
      used.add(fallback.name);
    }
  });

  t.lineup = next.filter(Boolean);
}

function starters(t) {
  fixLineupOrder(t);
  return t.lineup.map((n) => t.players.find((p) => p.name === n)).filter(Boolean);
}

// Penalti -5 jika pemain dipasang di luar role-nya
const power = (t) => starters(t).reduce((s, p, i) => s + p.ovr - (normRole(p.role) === normRole(ROLE_ORDER[i]) ? 0 : 5), 0) / 5;
function isSignatureHero(player, heroName) {
  if (!player || !Array.isArray(player.signature) || !heroName) return false;
  const target = String(heroName).trim().toLowerCase();
  return player.signature.some((h) => String(h).trim().toLowerCase() === target);
}

function teamGamePower(t, pickedHeroes = []) {
  const line = starters(t);
  let total = 0;
  let sigBonusSum = 0;

  line.forEach((p, i) => {
    const offRolePen = normRole(p.role) === normRole(ROLE_ORDER[i]) ? 0 : 5;
    const sigBonus = isSignatureHero(p, pickedHeroes[i]) ? 0.8 : 0; // halus: +0.8/pemain
    sigBonusSum += sigBonus;
    total += p.ovr - offRolePen + sigBonus;
  });

  // Cap total bonus tim biar tidak menumpuk berlebihan (maks +3.0 poin total -> +0.6 avg)
  const cappedBonus = Math.min(sigBonusSum, 3.0);
  const baseAvg = line.reduce((s, p, i) => s + p.ovr - (normRole(p.role) === normRole(ROLE_ORDER[i]) ? 0 : 5), 0) / 5;
  return baseAvg + (cappedBonus - (sigBonusSum - Math.min(sigBonusSum, 3.0))) / 5;
}
const winGame = (a, b) => Math.random() < 1 / (1 + 10 ** ((b - a) / 20));

// Helper format seri & bracket Playoff
const seriesTarget = (f) => Math.ceil((f?.bo || 3) / 2);
const matchWinner = (f) => (f?.score ? (f.score[0] > f.score[1] ? f.a : f.b) : null);
const matchLoser = (f) => (f?.score ? (f.score[0] > f.score[1] ? f.b : f.a) : null);

function nextWednesday(iso) {
  const dow = new Date(iso + "T00:00:00Z").getUTCDay(); // 0=Min ... 3=Rab
  return addDays(iso, (3 - dow + 7) % 7);
}

function syncPlayoffBracket() {
  const byCode = {};
  S.fixtures.forEach((f) => {
    if (f.playoff) byCode[f.playoff] = f;
  });
  if (!byCode.M1) return false;

  const links = [
    ["M3", "b", matchWinner(byCode.M1)],
    ["M4", "b", matchWinner(byCode.M2)],
    ["M5", "a", matchLoser(byCode.M3)],
    ["M5", "b", matchLoser(byCode.M4)],
    ["M6", "a", matchWinner(byCode.M3)],
    ["M6", "b", matchWinner(byCode.M4)],
    ["M7", "a", matchLoser(byCode.M6)],
    ["M7", "b", matchWinner(byCode.M5)],
    ["M8", "a", matchWinner(byCode.M6)],
    ["M8", "b", matchWinner(byCode.M7)],
  ];

  let updated = false;
  links.forEach(([code, slot, id]) => {
    const m = byCode[code];
    if (m && id && m[slot] !== id) {
      m[slot] = id;
      updated = true;
    }
  });
  return updated;
}

function ensurePlayoffs() {
  if (S.fixtures.some((f) => f.playoff)) return false;
  const reg = S.fixtures.filter((f) => !f.playoff);
  if (!reg.length || reg.some((f) => !f.score)) return false;

  const top6 = standings().slice(0, 6).map((r) => r.t.id);
  if (top6.length < 6) return false;

  const lastRegDate = reg.map((f) => f.date).sort().pop();
  const start = nextWednesday(addDays(lastRegDate, 14)); // jeda 2 minggu -> mulai Rab, 26 Mei 2027

  // Sesuai gambar bracket: M3 = Rank 2 vs W(M1), M4 = Rank 1 vs W(M2).
  // Jika ingin Rank 1 ketemu W(M1), cukup tukar top6[1] dan top6[0] di baris M3 & M4.
  const bracket = [
    { playoff: "M1", label: "Play-ins 1",   date: addDays(start, 0), time: "14:30", bo: 5, a: top6[2], b: top6[5] }, // Rank 3 vs 6
    { playoff: "M2", label: "Play-ins 2",   date: addDays(start, 0), time: "19:15", bo: 5, a: top6[3], b: top6[4] }, // Rank 4 vs 5
    { playoff: "M3", label: "Upper Semi 1", date: addDays(start, 1), time: "14:30", bo: 5, a: top6[1], b: null },    // Rank 2 vs W(M1)
    { playoff: "M4", label: "Upper Semi 2", date: addDays(start, 1), time: "19:15", bo: 5, a: top6[0], b: null },    // Rank 1 vs W(M2)
    { playoff: "M5", label: "Lower Semi",   date: addDays(start, 2), time: "14:30", bo: 5, a: null,    b: null },    // L(M3) vs L(M4)
    { playoff: "M6", label: "Final Upper",  date: addDays(start, 2), time: "19:15", bo: 5, a: null,    b: null },    // W(M3) vs W(M4)
    { playoff: "M7", label: "Final Lower",  date: addDays(start, 3), time: "17:30", bo: 7, a: null,    b: null },    // L(M6) vs W(M5)
    { playoff: "M8", label: "Grand Final",  date: addDays(start, 4), time: "17:30", bo: 7, a: null,    b: null },    // W(M6) vs W(M7)
  ];

  bracket.forEach((m) => S.fixtures.push({ ...m, leg: 3, score: null }));
  return true;
}

const BASE_RULES = { ...RULES };

function syncSeasonRules() {
  if (S && S.rules) Object.assign(RULES, S.rules);
  else Object.assign(RULES, BASE_RULES);
}

function seasonPhase() {
  const pf = (S.fixtures || []).filter((f) => f.playoff);
  if (pf.length) {
    if (pf.every((f) => Array.isArray(f.score))) return "Musim Selesai";
    const firstPf = pf.map((f) => f.date).sort()[0];
    return S.date < firstPf ? "Jeda Playoffs" : "Playoffs";
  }
  const reg = (S.fixtures || []).filter((f) => !f.playoff);
  if (reg.length && reg.every((f) => Array.isArray(f.score))) return "Jeda Playoffs";
  if (RULES.leg1Start && S.date < RULES.leg1Start) return "Pra-Musim";
  return S.date < RULES.leg2Start ? "Leg 1" : "Leg 2";
}

function getSeasonFinish(tid, pfByCode, regRows) {
  const gf = pfByCode.M8;
  if (tid === matchWinner(gf)) return { label: "Juara", prize: 500000000 };
  if (tid === matchLoser(gf)) return { label: "Runner-up", prize: 300000000 };
  if (tid === matchLoser(pfByCode.M7)) return { label: "Peringkat 3", prize: 200000000 };
  if (tid === matchLoser(pfByCode.M5)) return { label: "Peringkat 4", prize: 120000000 };
  if (tid === matchLoser(pfByCode.M1) || tid === matchLoser(pfByCode.M2)) {
    return { label: "Top 6 (Play-ins)", prize: 75000000 };
  }
  const idx = regRows.findIndex((r) => r.t.id === tid);
  return { label: idx >= 0 ? `Peringkat ${idx + 1}` : "Peserta", prize: 40000000 };
}

async function startNewSeason() {
  if (!S || seasonPhase() !== "Musim Selesai") return;

  const pfByCode = {};
  (S.fixtures || []).forEach((f) => { if (f.playoff) pfByCode[f.playoff] = f; });
  const regRows = standings();
  const seasonNum = S.season || 1;
  const champId = matchWinner(pfByCode.M8);
  const runnerUpId = matchLoser(pfByCode.M8);
  const champTeam = champId ? team(champId) : null;
  const myFinish = getSeasonFinish(S.team, pfByCode, regRows);
  const myReg = regRows.find((r) => r.t.id === S.team);
  const myRegIdx = regRows.findIndex((r) => r.t.id === S.team);

  // Jika musim berakhir <= Juni -> Pra-Musim 1 Juni tahun ini, jika > Juni -> tahun depan
  const curYear = Number(S.date.slice(0, 4));
  const curMonth = Number(S.date.slice(5, 7));
  const nextYear = curMonth <= 6 ? curYear : curYear + 1;
  const newStart = `${nextYear}-06-01`;
  const newLeg1 = nextFriday(`${nextYear}-08-01`);
  const pairCount = (S.teams.length * (S.teams.length - 1)) / 2;
  const perWeek = WEEKEND_SLOTS.reduce((s, w) => s + w.times.length, 0);
  const legWeeks = Math.ceil(pairCount / perWeek);
  const newLeg2 = addDays(newLeg1, legWeeks * 7 - 4);

  const prevRules = { ...RULES };
  Object.assign(RULES, {
    start: newStart,
    leg1Start: newLeg1,
    leg2Start: newLeg2,
    end: addDays(newLeg2, 180),
  });
  const newFixtures = makeFixtures(S.teams);
  const lastReg = newFixtures.map((f) => f.date).sort().pop();
  const pfStart = nextWednesday(addDays(lastReg, 14));
  const newRules = {
    start: newStart,
    leg1Start: newLeg1,
    leg2Start: newLeg2,
    end: addDays(pfStart, 5),
  };

  const ok = await uiConfirm({
    title: `AKHIR MUSIM ${seasonNum}`,
    headline: `Juara: ${champTeam ? champTeam.name : "-"} · Mulai Musim ${seasonNum + 1}?`,
    detail: `Finis ${me().short}: ${myFinish.label} · Hadiah: ${rupiah(myFinish.prize / 1e6)}. Pra-Musim dimulai ${fmtDate(newStart)} dan Leg 1 dimulai ${fmtDate(newLeg1)}.`,
    confirmText: `MULAI MUSIM ${seasonNum + 1}`,
    cancelText: "BATAL",
  });
  if (!ok) {
    Object.assign(RULES, prevRules);
    return;
  }

  // Hadiah akhir musim (tim kamu masuk lewat recordTx agar tercatat di Keuangan)
  recordTx("income", "bonus", `Hadiah Akhir Musim ${seasonNum} (${myFinish.label})`, myFinish.prize, {
    date: S.date,
    onceKey: `season_prize_${seasonNum}_${S.team}`,
  });
  S.teams.forEach((t) => {
    if (t.id === S.team) return;
    const fin = getSeasonFinish(t.id, pfByCode, regRows);
    t.budget = Number(((Number(t.budget) || 0) + fin.prize / 1e6).toFixed(2));
  });

  // Arsip musim
  if (!Array.isArray(S.history)) S.history = [];
  S.history.push({
    season: seasonNum,
    year: curYear,
    champion: champId,
    runnerUp: runnerUpId,
    myRank: myRegIdx >= 0 ? myRegIdx + 1 : null,
    myFinish: myFinish.label,
    myRecord: myReg ? `${myReg.win}-${myReg.lose}` : "0-0",
    prizeJt: myFinish.prize / 1e6,
    top6: regRows.slice(0, 6).map((r) => ({ id: r.t.id, short: r.t.short, win: r.win, lose: r.lose })),
  });

  // Umur pemain naik +1
  S.teams.forEach((t) => (t.players || []).forEach((p) => {
    const a = Number(p.age);
    if (a > 0) p.age = a + 1;
  }));
  (S.free || []).forEach((p) => {
    const a = Number(p.age);
    if (a > 0) p.age = a + 1;
  });

  // Reset state ke Musim Baru
  S.season = seasonNum + 1;
  S.rules = newRules;
  Object.assign(RULES, newRules);
  S.date = newRules.start;
  S.fixtures = newFixtures;
  S.live = null;
  draft = null;
  tableTab = "regular";
  calMonth = Number(S.date.slice(5, 7)) - 1;

  save();
  go("home");
  if (typeof dayBarUpdate === "function") dayBarUpdate();
}

function standings() {
  const rows = S.teams.map((t) => ({ t, play: 0, win: 0, lose: 0, gw: 0, gl: 0 }));
  const row = (id) => rows.find((r) => r.t.id === id);
  S.fixtures.filter((f) => f.score && !f.playoff).forEach((f) => {
    [[f.a, f.score[0], f.score[1]], [f.b, f.score[1], f.score[0]]].forEach(([id, w, l]) => {
      const r = row(id);
      r.play++; r.gw += w; r.gl += l;
      w > l ? r.win++ : r.lose++;
    });
  });
  return rows.sort((x, y) => y.win - x.win || (y.gw - y.gl) - (x.gw - x.gl) || y.gw - x.gw);
}

function advance() {
  ensurePlayoffs();

  // Jika tim kamu sudah selesai Regular Season tapi AI masih ada laga tersisa, selesaikan dulu
  if (!nextMatch() && S.fixtures.some((x) => !x.playoff && !x.score)) {
    const lastReg = S.fixtures.filter((x) => !x.playoff).map((x) => x.date).sort().pop();
    if (typeof simDueAiMatches === "function") simDueAiMatches(lastReg);
    ensurePlayoffs();
  }

  const f = nextMatch();
  if (!f) {
    if (seasonPhase() === "Musim Selesai") return startNewSeason();
    // Tidak lolos Top 6 atau sudah gugur -> selesaikan sisa Playoff sampai M8
    const pfLast = S.fixtures.filter((x) => x.playoff).map((x) => x.date).sort().pop();
    const endTarget = pfLast && (!RULES.end || pfLast > RULES.end) ? addDays(pfLast, 1) : RULES.end;
    S.date = endTarget;
    if (typeof simDueAiMatches === "function") simDueAiMatches(endTarget);
  } else if (S.date < f.date) {
    S.date = f.date;
    if (typeof simDueAiMatches === "function") simDueAiMatches();
  } else {
    return go("match");
  }
  calMonth = Number(S.date.slice(5, 7)) - 1;
  save();
  go(page);
}

/* ---------- Tampilan ---------- */
function openDash() {
  syncSeasonRules();
  screen("dash");
  calMonth = Number(S.date.slice(5, 7)) - 1;
  draft = null;
  go("home");
  if (typeof dayBarUpdate === "function") dayBarUpdate();
}

function go(target) {
  store("mplfm_last_page", target);
  clearInterval(timer);
  liveSim = null;
  page = target;
  $("#nav").innerHTML = Object.entries(NAV)
    .map(([k, v]) => `<button data-act="nav" data-id="${k}" class="${k === page ? "on" : ""}">${v}</button>`)
    .join("");
  const coach = COACHES.find((c) => c.id === S.coach),
    t = me(),
    [y, m, d] = S.date.split("-").map(Number);
  applyTeamAccent(t);
  $("#top").innerHTML = `
    <div class="top-left">
      <div class="top-logo">${avatar(t.short, t.logo)}</div>
      <div class="top-info">
        <strong class="top-team">${esc(t.name)}</strong>
        <span class="top-meta">${esc(coach ? coach.name : "Coach")} · ${["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"][new Date(y, m - 1, d).getDay()]}, ${d} ${esc(MONTHS[m - 1])} ${y} · ${esc(phase())}</span>
      </div>
    </div>
    <div class="top-budget">
      <span class="top-budget-lbl">Budget</span>
      <strong class="top-budget-val">${esc(rupiah(t.budget))}</strong>
    </div>`;
  $("#view").innerHTML = VIEWS[page]();
}

const nextButton = () => {
  const done = seasonPhase() === "Musim Selesai";
  return `<button data-act="advance" ${!done && S.date >= RULES.end ? "disabled" : ""}>${done ? "Mulai Musim Baru" : "Lanjut ke Matchday Berikutnya"}</button>`;
};

function normRole(r) {
  const s = String(r || "").toLowerCase();
  if (s.includes("exp")) return "EXP";
  if (s.includes("jung")) return "Jungle";
  if (s.includes("mid")) return "Mid";
  if (s.includes("gold") || s.includes("marks")) return "Gold";
  if (s.includes("roam")) return "Roam";
  return String(r || "");
}

let tableTab = "regular";

document.addEventListener("click", (e) => {
  const tabBtn = e.target.closest("[data-tb-tab]");
  if (tabBtn) {
    tableTab = tabBtn.dataset.tbTab;
    go("table");
    return;
  }
  if (e.target.closest("[data-new-season]")) {
    startNewSeason();
  }
});

const VIEWS = {
  home() {
    const f = nextMatch();
    const myTeam = me();
    const opp = f ? team(f.a === S.team ? f.b : f.a) : null;
    const rows = standings();
    const rank = rows.findIndex((r) => r.t.id === S.team) + 1;
    const oppRank = opp ? rows.findIndex((r) => r.t.id === opp.id) + 1 : 0;
    const avg = Math.round(power(myTeam));
    const top5 = rows.slice(0, 5);
    const trio = starters(myTeam).slice(0, 3);

    applyTeamAccent(myTeam);

    const isMarketOpen = marketOpen();
    const fixtures = S.fixtures || [];
    const allPlayed = fixtures
      .filter((m) => Array.isArray(m.score) && (m.a === S.team || m.b === S.team))
      .sort((a, b) => a.date.localeCompare(b.date));
    const upcoming = fixtures
      .filter((m) => !Array.isArray(m.score) && (m.a === S.team || m.b === S.team))
      .sort((a, b) => a.date.localeCompare(b.date));
    const nextMd = allPlayed.length + 1;

    // 1. Banner Matchday horizontal
    const hero = f ? `
      <div class="home-panel home-hero">
        <div class="home-subbar">
          <span>Pertandingan Berikutnya</span>
          <span>${esc(fmtDate(f.date))} · Leg ${esc(f.leg)}</span>
        </div>
        <div class="home-hero-body">
          <div class="home-matchup">
            <div class="home-side">
              <span class="home-rank">#${rank}</span>
              <div class="home-logo">${avatar(myTeam.short, myTeam.logo)}</div>
              <strong class="home-team-label">${esc(myTeam.name)}</strong>
            </div>
            <span class="home-vs">VS</span>
            <div class="home-side is-away">
              <span class="home-rank">#${oppRank}</span>
              <div class="home-logo">${avatar(opp.short, opp.logo)}</div>
              <strong class="home-team-label">${esc(opp.name)}</strong>
            </div>
          </div>
          <button class="home-btn-play" data-act="advance">${S.date < f.date ? "Lanjut ke Matchday" : "Simulasi Match"}</button>
        </div>
      </div>` : `
      <div class="home-panel home-hero">
        <div class="home-subbar">
          <span>Musim Selesai</span>
          <span>Peringkat Akhir #${rank}</span>
        </div>
        <div class="home-hero-body">
          <div class="home-matchup">
            <div class="home-side">
              <span class="home-rank">#${rank}</span>
              <div class="home-logo">${avatar(myTeam.short, myTeam.logo)}</div>
              <strong class="home-team-label">${esc(myTeam.name)}</strong>
            </div>
            <span class="home-vs">Semua pertandingan musim ini telah dimainkan</span>
          </div>
        </div>
      </div>`;

    // 2. Klasemen Mini (Top 5) — hitung M-K & Game langsung dari S.fixtures
    const calcRec = (tid) => {
      let w = 0, l = 0, gw = 0, gl = 0;
      fixtures.forEach((m) => {
        if (!Array.isArray(m.score) || (m.a !== tid && m.b !== tid)) return;
        const isA = m.a === tid;
        const ms = isA ? m.score[0] : m.score[1];
        const os = isA ? m.score[1] : m.score[0];
        gw += ms;
        gl += os;
        if (ms > os) w += 1;
        else l += 1;
      });
      return { w, l, gw, gl };
    };

    const miniRows = top5.map((r, i) => {
      const rec = calcRec(r.t.id);
      return `
        <tr class="${r.t.id === S.team ? "is-me" : ""}">
          <td class="is-pos">${i + 1}</td>
          <td>
            <div class="home-table-team">
              <div class="home-mini-logo">${avatar(r.t.short, r.t.logo)}</div>
              <span>${esc(r.t.name)}</span>
            </div>
          </td>
          <td class="is-num">${rec.w}-${rec.l}</td>
          <td class="is-num">${rec.gw}-${rec.gl}</td>
          <td class="is-num">${r.win}</td>
        </tr>`;
    }).join("");

    // 3. Berita Tim & Strip Metrik
    const newsPhotos = trio
      .map((p) => `<div class="home-news-photo">${avatar(p.name, p.foto)}</div>`)
      .join("");
    const newsKicker = f ? "Pratinjau Pertandingan" : "Ringkasan Musim";
    const newsTitle = f
      ? `${esc(myTeam.name)} vs ${esc(opp.name)}`
      : `${esc(myTeam.name)} Finish #${rank} dari ${S.teams.length} Tim`;
    const newsDesc = f
      ? `Jadwal ${esc(fmtDate(f.date))} · Leg ${esc(f.leg)} · Peringkat #${rank} menghadapi #${oppRank}.`
      : `Seluruh pertandingan reguler telah selesai dimainkan.`;

    // 4. Performa 5 Pertandingan Terakhir (urut kronologis + isi slot jadwal)
    const lastPlayed = allPlayed.slice(-5);
    const startMd = allPlayed.length - lastPlayed.length;
    const formItems = lastPlayed.map((m, idx) => {
      const isA = m.a === S.team;
      const enemy = team(isA ? m.b : m.a);
      const myScore = isA ? m.score[0] : m.score[1];
      const oppScore = isA ? m.score[1] : m.score[0];
      const win = myScore > oppScore;
      return {
        md: `MD ${String(startMd + idx + 1).padStart(2, "0")}`,
        opp: `vs ${enemy ? enemy.short : "-"}`,
        res: `${win ? "M" : "K"} ${myScore}-${oppScore}`,
        cls: win ? "is-win" : "is-loss",
      };
    });

    let upIdx = 0;
    while (formItems.length < 5) {
      const mdNum = startMd + formItems.length + 1;
      const um = upcoming[upIdx++];
      if (um) {
        const enemy = team(um.a === S.team ? um.b : um.a);
        const isNext = (f && um.date === f.date && um.a === f.a && um.b === f.b) || upIdx === 1;
        formItems.push({
          md: `MD ${String(mdNum).padStart(2, "0")}`,
          opp: `vs ${enemy ? enemy.short : "-"}`,
          res: isNext ? "Terjadwal" : "Menunggu",
          cls: isNext ? "is-next" : "",
        });
      } else {
        formItems.push({
          md: `MD ${String(mdNum).padStart(2, "0")}`,
          opp: "—",
          res: "Menunggu",
          cls: "",
        });
      }
    }

    const formBoxes = formItems
      .map((it) => `
        <div class="home-form-cell ${it.cls}">
          <span class="home-form-md">${esc(it.md)}</span>
          <strong class="home-form-opp">${esc(it.opp)}</strong>
          <span class="home-form-res">${esc(it.res)}</span>
        </div>`)
      .join("");

    return `
      <div class="home-board">
        <div class="home-head">
          <h1 class="home-title">Home</h1>
          <span class="home-head-meta">${f ? `Matchday ${nextMd}` : "Musim Selesai"} · Transfer ${isMarketOpen ? "Terbuka" : "Ditutup"}</span>
        </div>

        ${hero}

        <div class="home-grid">
          <div class="home-panel is-clickable" data-act="nav" data-id="table">
            <div class="home-subbar">
              <span>Klasemen Sementara</span>
              <span>Top 5</span>
            </div>
            <table class="home-table">
              <thead>
                <tr>
                  <th class="is-pos">#</th>
                  <th>Tim</th>
                  <th class="is-num">M-K</th>
                  <th class="is-num">Game</th>
                  <th class="is-num">PTS</th>
                </tr>
              </thead>
              <tbody>${miniRows}</tbody>
            </table>
          </div>

          <div class="home-panel home-news-panel is-clickable" data-act="nav" data-id="squad">
            <div class="home-subbar">
              <span>Berita Tim</span>
              <span>${f ? `MD ${String(nextMd).padStart(2, "0")}` : "Final"}</span>
            </div>
            <div class="home-metrics">
              <div class="home-metric">
                <span class="home-metric-lbl">Peringkat</span>
                <strong class="home-metric-val">#${rank} / ${S.teams.length}</strong>
              </div>
              <div class="home-metric">
                <span class="home-metric-lbl">OVR Inti</span>
                <strong class="home-metric-val">${avg}</strong>
              </div>
              <div class="home-metric">
                <span class="home-metric-lbl">Transfer</span>
                <strong class="home-metric-val">${isMarketOpen ? "Terbuka" : "Ditutup"}</strong>
              </div>
            </div>
            <div class="home-news-banner">${newsPhotos}</div>
            <div class="home-news-copy">
              <span class="home-news-kicker">${newsKicker}</span>
              <h3 class="home-news-title">${newsTitle}</h3>
              <p class="home-news-desc">${newsDesc}</p>
            </div>
          </div>
        </div>

        <div class="home-panel">
          <div class="home-subbar">
            <span>5 Pertandingan Terakhir</span>
            <span>Form</span>
          </div>
          <div class="home-form-grid">${formBoxes}</div>
        </div>
      </div>`;
  },
  squad() {
    const t = me();
    const prevLineup = JSON.stringify(t.lineup || []);
    const hadMissingContract = t.players.some(
      (p) =>
        !Number.isFinite(Number(p.salary)) ||
        Number(p.salary) <= 0 ||
        !Number.isFinite(Number(p.contractSeasons)) ||
        Number(p.contractSeasons) <= 0
    );

    fixLineupOrder(t);
    applyTeamAccent(t);
    const monthlySalary = getTeamMonthlySalary(t);
    if (hadMissingContract || JSON.stringify(t.lineup || []) !== prevLineup) {
      save();
    }
    const monthlySalaryJt = Number((monthlySalary / 1e6).toFixed(2));

    // Peta pencocokan nama role singkat (ROLES) dengan nama role di Google Sheets
    const roleMap = {
      EXP: "EXP Laner",
      Jungle: "Jungler",
      Mid: "Mid Laner",
      Gold: "Gold Laner",
      Roam: "Roamer",
    };

    const starters = t.lineup
      .map((name) => t.players.find((p) => p.name === name))
      .filter(Boolean);
    const avg = starters.length
      ? avgOvr(starters)
      : (t.players.length ? avgOvr(t.players) : 0);

    const slotsHtml = ROLES.map((role, i) => {
      const matching = t.players.filter(
        (p) => normRole(p.role) === normRole(role)
      );
      const active =
        t.players.find((p) => p.name === t.lineup[i]) || matching[0];
      const options = matching
        .map(
          (p) =>
            `<option value="${esc(p.name)}" ${t.lineup[i] === p.name ? "selected" : ""}>${esc(p.name)} · ${p.ovr}</option>`
        )
        .join("");

      return `
        <div class="sq-slot">
          <span class="sq-role-lbl">${esc(role)}</span>
          <div class="sq-portrait">${active ? avatar(active.name, active.foto) : ""}</div>
          <strong class="sq-slot-name">${active ? esc(active.name) : "—"}</strong>
          <select class="sq-select" data-slot="${i}">${options}</select>
        </div>`;
    }).join("");

    const rowsHtml = [...t.players]
      .sort((a, b) => {
        const aInti = t.lineup.includes(a.name) ? 1 : 0;
        const bInti = t.lineup.includes(b.name) ? 1 : 0;
        return (bInti - aInti) || (b.ovr - a.ovr) || a.name.localeCompare(b.name);
      })
      .map((p) => {
        const isInti = t.lineup.includes(p.name);
        ensurePlayerContract(p);
        const gajiJt = (Number(p.salary || 0) / 1e6).toFixed(1);
        const kontrakMusim = p.contractSeasons || 2;
        return `
          <tr>
            <td>
              <div class="sq-player-cell">
                <div class="sq-row-av">${avatar(p.name, p.foto)}</div>
                <span class="sq-player-name">${esc(p.name)}</span>
              </div>
            </td>
            <td class="sq-muted">${esc(p.role)}</td>
            <td class="is-num"><strong>${p.ovr}</strong></td>
            <td class="is-num">${p.age}</td>
            <td class="is-num">Rp ${gajiJt} jt</td>
            <td class="sq-muted">${kontrakMusim} thn</td>
            <td>
              <span class="sq-status ${isInti ? "is-inti" : ""}">${isInti ? "Inti" : "Cadangan"}</span>
              ${p.onTransferList ? `<span class="sq-status is-tlist">LIST</span>` : ""}
            </td>
            <td class="is-act">
              ${(() => {
                const cur = p.transferStatus || (p.onTransferList ? "transfer" : "avail");
                return `
                  <select class="sq-status-select" data-sq-status="${esc(p.name)}">
                    <option value="avail" ${cur === "avail" ? "selected" : ""}>Tersedia</option>
                    <option value="transfer" ${cur === "transfer" ? "selected" : ""}>Transfer List</option>
                    <option value="locked" ${cur === "locked" ? "selected" : ""}>Tidak Dijual</option>
                    <option value="release">Free Agent (Keluarkan)</option>
                  </select>
                `;
              })()}
            </td>
          </tr>`;
      })
      .join("");

    return `
      <div class="sq-board">
        <div class="sq-head">
          <h1 class="sq-title">Skuad &amp; Lineup</h1>
          <span class="sq-head-meta">${starters.length} Pemain Inti · OVR Rata-Rata ${avg}</span>
        </div>

        <div class="sq-panel is-accent">
          <div class="sq-subbar">
            <span>Lima Inti</span>
            <span>Pilih Berdasarkan Role</span>
          </div>
          <div class="sq-lineup-grid">${slotsHtml}</div>
        </div>

        <div class="sq-panel is-grow">
          <div class="sq-subbar">
            <span>Daftar Skuad</span>
            <span>${esc(rupiah(monthlySalaryJt))}/bln · ${t.players.length} Pemain</span>
          </div>
          <div class="sq-table-wrap">
            <table class="sq-table">
              <thead>
                <tr>
                  <th>Pemain</th>
                  <th>Role</th>
                  <th class="is-num">OVR</th>
                  <th class="is-num">Umur</th>
                  <th>GAJI/BLN</th>
                  <th>KONTRAK</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>
      </div>`;
  },
  market() {
    const myTeam = me();
    applyTeamAccent(myTeam);
    const isOpen = marketOpen();
    const inSeries = Boolean(S.live);
    const statusFilter = filter.status || "";

    const pool = S.free.map((p) => ({ p, from: null }));
    S.teams
      .forEach((t) => t.players.forEach((p) => pool.push({ p, from: t })));

    const sorts = {
      az: ["Nama A-Z", (a, b) => a.p.name.localeCompare(b.p.name)],
      za: ["Nama Z-A", (a, b) => b.p.name.localeCompare(a.p.name)],
      ovr: ["OVR tertinggi", (a, b) => b.p.ovr - a.p.ovr],
      young: ["Umur termuda", (a, b) => a.p.age - b.p.age],
      old: ["Umur tertua", (a, b) => b.p.age - a.p.age],
      high: ["Market Value tertinggi", (a, b) => mkToJuta(b.p.price) - mkToJuta(a.p.price)],
      low: ["Market Value terendah", (a, b) => mkToJuta(a.p.price) - mkToJuta(b.p.price)],
    };
    const activeSort = sorts[filter.sort] ? filter.sort : "az";

    const option = (value, label, current) =>
      `<option value="${esc(value)}" ${value === current ? "selected" : ""}>${esc(label)}</option>`;

    const teamFilter = filter.team || "";
    const searchQuery = (filter.search || "").trim().toLowerCase();
    const otherTeams = [...S.teams]
      .sort((a, b) => (a.name || a.short).localeCompare(b.name || b.short, "id"));
    const mkTeamLabel = (t) =>
      t.name && t.name !== t.short ? `${t.name} (${t.short})` : t.short;

    const enriched = pool.map((item) => ({
      ...item,
      st: mkPlayerStatus(item.p, item.from),
      neg: mkNegState(item.p.name),
    }));

    const list = enriched
      .filter(
        (x) =>
          (!filter.role || normRole(x.p.role) === normRole(filter.role)) &&
          (!statusFilter || x.st.key === statusFilter) &&
          (!teamFilter || (x.from && String(x.from.id) === String(teamFilter)))
      )
      .sort(sorts[activeSort][1]);

    const visibleCount = list.filter(
      (x) => !searchQuery || x.p.name.toLowerCase().includes(searchQuery)
    ).length;

    const rowsHtml = list.length
      ? list
          .map(({ p, from, st, neg }) => {
            const isMine = Boolean(from && from.id === S.team);
            const minSquad = Boolean(from && from.players.length <= 5);
            const noBudget = myTeam.budget <= 0;
            const onCooldown = neg && neg.status === "cooldown";
            const isBlocked = neg && neg.status === "blocked";
            const isOpenNeg = neg && neg.status === "open" && neg.stage === "offer";
            const isPending = neg && neg.status === "pending";
            const pendingDays = isPending ? mkDaysLeft(neg.replyDate) : 0;

            const blocked = !isOpen || inSeries || minSquad || noBudget || onCooldown || isBlocked || isPending;
            const daysLeft = onCooldown ? mkDaysLeft(neg.until) : 0;

            const reason = !isOpen
              ? "Transfer ditutup"
              : inSeries
              ? `Selesaikan seri BO${nextMatch()?.bo || 3} dulu`
              : isBlocked
              ? "Menolak bernegosiasi lagi musim ini"
              : isPending
              ? `Menunggu jawaban (${fmtDate(neg.replyDate)})`
              : onCooldown
              ? `Bisa negosiasi lagi ${fmtDate(neg.until)}`
              : minSquad
              ? "Tim asal minimal 5 pemain"
              : noBudget
              ? "Budget habis"
              : "";

            const btnLabel = isBlocked
              ? "Ditolak"
              : isPending
              ? (pendingDays > 0 ? `Menunggu ${pendingDays}h` : "Diproses")
              : onCooldown
              ? `Tunggu ${daysLeft}h`
              : isOpenNeg
              ? "Lanjut Tawar"
              : "Rekrut";

            const btnCls = `mk-btn-buy${isOpenNeg && !blocked ? " is-active-neg" : ""}${isBlocked ? " is-blocked" : ""}${isPending ? " is-pending" : ""}`;

            return `
              <tr data-mk-row data-mk-name="${esc(p.name.toLowerCase())}" ${!searchQuery || p.name.toLowerCase().includes(searchQuery) ? "" : "hidden"}>
                <td>
                  <div class="mk-player-cell">
                    <div class="mk-row-av">${avatar(p.name, p.foto)}</div>
                    <span class="mk-player-name">${esc(p.name)}</span>
                  </div>
                </td>
                <td class="sq-muted">${esc(p.role)}</td>
                <td class="is-num"><strong>${p.ovr}</strong></td>
                <td class="is-num">${p.age}</td>
                <td>
                  ${from
                    ? `<div class="mk-team-cell">
                        <strong class="mk-team-short">${esc(from.short)}</strong>
                        ${from.name && from.name !== from.short ? `<span class="mk-team-full">${esc(from.name)}</span>` : ""}
                      </div>`
                    : `<div class="mk-team-cell">
                        <strong class="mk-team-short">FREE AGENT</strong>
                        <span class="mk-team-full">Tanpa Klub</span>
                      </div>`}
                </td>
                <td>
                  ${isMine
                    ? (() => {
                        const cur = p.transferStatus || (p.onTransferList ? "transfer" : "avail");
                        if (cur === "transfer") return `<span class="mk-status-tag is-list">Transfer List</span>`;
                        if (cur === "locked") return `<span class="mk-status-tag is-locked">Tidak Dijual</span>`;
                        return `<span class="mk-status-tag is-mine">Tersedia</span>`;
                      })()
                    : `<span class="mk-status-tag ${st.cls}">${esc(st.label)}</span>`}
                </td>
                <td class="is-price">${esc(mkFormatJt(mkToJuta(p.price)))}</td>
                <td class="is-act">
                  ${isMine
                    ? `<button type="button" class="sq-btn-list ${p.onTransferList ? "is-listed" : ""}" data-sq-tlist="${esc(p.name)}">${p.onTransferList ? "Cabut List" : "+ Transfer List"}</button>`
                    : `<button class="${btnCls}" data-act="buy" data-id="${esc(p.name)}" ${blocked ? `disabled title="${esc(reason)}"` : ""}>${btnLabel}</button>`}
                </td>
              </tr>`;
          })
          .join("")
      : `<tr><td colspan="8" class="mk-empty">Tidak ada pemain yang sesuai filter.</td></tr>`;

    const lockBanner = !isOpen
      ? `<div class="mk-closed-bar">Transfer Ditutup – Sudah Memasuki Leg 2</div>`
      : inSeries
      ? `<div class="mk-closed-bar">Transfer Dikunci – Selesaikan Seri BO${nextMatch()?.bo || 3} yang Sedang Berjalan</div>`
      : "";
    const aiPanelsHtml = aiRenderMarketPanels();

    return `
      <div class="mk-board">
        <div class="mk-head">
          <h1 class="mk-title">Bursa Transfer</h1>
          <span class="mk-head-meta">${!isOpen ? "Jendela Transfer Ditutup" : inSeries ? `Terkunci Saat BO${nextMatch()?.bo || 3}` : "Jendela Transfer Terbuka"}</span>
        </div>

        ${lockBanner}
        ${aiPanelsHtml}

        <div class="mk-panel is-accent is-grow">
          <div class="mk-filter-bar">
            <div class="mk-filters">
            <input
              type="text"
              class="mk-search"
              data-mk-search
              placeholder="Cari nama pemain..."
              value="${esc(filter.search || "")}"
              autocomplete="off"
            />
              <select class="mk-select" data-filter="role">
                ${option("", "Semua Role", filter.role)}
                ${ROLES.map((r) => option(r, r, filter.role)).join("")}
              </select>
              <select class="mk-select" data-filter="status">
                ${option("", "Semua Status", statusFilter)}
                ${option("list", "Transfer List", statusFilter)}
                ${option("free", "Free Agent", statusFilter)}
                ${option("avail", "Tersedia", statusFilter)}
                ${option("locked", "Tidak Dijual", statusFilter)}
              </select>
              <select class="mk-select" data-filter="team">
                ${option("", "Semua Tim", teamFilter)}
                ${otherTeams.map((t) => option(String(t.id), mkTeamLabel(t), teamFilter)).join("")}
              </select>
              <select class="mk-select" data-filter="sort">
                ${Object.entries(sorts)
                  .map(([k, v]) => option(k, v[0], activeSort))
                  .join("")}
              </select>
            </div>
            <div class="mk-budget">
              <span class="mk-budget-lbl">Budget</span>
              <strong class="mk-budget-val">${esc(rupiah(myTeam.budget))}</strong>
            </div>
          </div>

          <div class="mk-table-wrap">
            <table class="mk-table">
              <thead>
                <tr>
                  <th>Pemain</th>
                  <th>Role</th>
                  <th class="is-num">OVR</th>
                  <th class="is-num">Umur</th>
                  <th>Tim</th>
                  <th>Status</th>
                  <th class="is-price">Market Value</th>
                  <th class="is-act">Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
                <tr class="mk-empty-row" data-mk-empty ${!list.length || visibleCount > 0 ? "hidden" : ""}>
                  <td colspan="8">Tidak ada pemain yang cocok dengan pencarian atau filter.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>`;
  },
  calendar() {
    const myTeam = me();
    applyTeamAccent(myTeam);

    const year = Number(RULES.start.slice(0, 4));
    const month = `${year}-${String(calMonth + 1).padStart(2, "0")}`;
    const offset = (new Date(year, calMonth, 1).getDay() + 6) % 7; // Senin = 0
    const total = new Date(year, calMonth + 1, 0).getDate();
    const rem = (offset + total) % 7;
    const trailing = rem === 0 ? 0 : 7 - rem;

    const monthStart = `${month}-01`;
    const monthEnd = `${month}-${String(total).padStart(2, "0")}`;
    const legLabel =
      RULES.leg1Start && monthEnd < RULES.leg1Start
        ? "Pra-Musim"
        : RULES.leg1Start && monthStart < RULES.leg1Start && monthEnd < RULES.leg2Start
        ? "Pra-Musim / Leg 1"
        : monthEnd < RULES.leg2Start
        ? "Leg 1"
        : monthStart >= RULES.leg2Start
        ? "Leg 2"
        : "Leg 1 / Leg 2";

    const weekdays = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"]
      .map((d) => `<div class="cal-dow">${d}</div>`)
      .join("");

    let dayCells = `<div class="cal-cell is-empty"></div>`.repeat(offset);
    for (let d = 1; d <= total; d++) {
      const date = `${month}-${String(d).padStart(2, "0")}`;
      const legCls = RULES.leg1Start && date < RULES.leg1Start ? "" : date < RULES.leg2Start ? "is-l1" : "is-l2";
      const f = S.fixtures.find((x) => mine(x) && x.date === date);
      const opp = f && team(f.a === S.team ? f.b : f.a);
      const isNow = date === S.date;
      const isPlayed = f && Array.isArray(f.score);

      let tagHtml = "";
      if (opp) {
        if (isPlayed) {
          const isA = f.a === S.team;
          const myScore = isA ? f.score[0] : f.score[1];
          const oppScore = isA ? f.score[1] : f.score[0];
          const isWin = myScore > oppScore;
          const resCls = isWin ? "is-win" : "is-loss";
          const resText = `${isWin ? "WIN" : "LOSE"} ${myScore}-${oppScore}`;
          tagHtml = `
            <span class="cal-match-lbl is-done" title="vs ${esc(opp.name)} (${resText})">vs ${esc(opp.short)}</span>
            <span class="cal-match-res ${resCls}">${resText}</span>`;
        } else {
          tagHtml = `
            <span class="cal-vs-row">
              <span class="cal-match-lbl ${isNow ? "is-now" : ""}" title="vs ${esc(opp.name)}">vs ${esc(opp.short)}</span>
              <span class="cal-vs-logo">${avatar(opp.short, opp.logo)}</span>
            </span>`;
        }
      }

      dayCells += `
        <div class="cal-cell ${legCls} ${f ? "has-match" : ""} ${isNow ? "is-now" : ""}">
          <span class="cal-day-num">${d}</span>
          ${tagHtml}
        </div>`;
    }
    dayCells += `<div class="cal-cell is-empty"></div>`.repeat(trailing);

    const next = nextMatch();
    const fixtures = [...(S.fixtures || [])].sort((a, b) =>
      a.date.localeCompare(b.date)
    );

    const fixtureRows = fixtures
      .map((f) => {
        const tA = team(f.a);
        const tB = team(f.b);
        const isMine = mine(f);
        const isPlayed = Array.isArray(f.score);
        const isNext =
          Boolean(next) &&
          f.date === next.date &&
          f.a === next.a &&
          f.b === next.b;

        let scoreHtml = "";
        if (isPlayed) {
          if (isMine) {
            const isA = f.a === S.team;
            const myScore = isA ? f.score[0] : f.score[1];
            const oppScore = isA ? f.score[1] : f.score[0];
            const isWin = myScore > oppScore;
            scoreHtml = `<span class="cal-score ${isWin ? "is-win" : "is-loss"}">${isWin ? "WIN" : "LOSE"} ${myScore}-${oppScore}</span>`;
          } else {
            scoreHtml = `<span class="cal-score">${f.score[0]} - ${f.score[1]}</span>`;
          }
        } else if (isNext) {
          scoreHtml = `<span class="cal-score is-next">Terjadwal</span>`;
        } else {
          scoreHtml = `<span class="cal-score is-wait">Menunggu</span>`;
        }

        return `
          <tr class="${isMine ? "is-me" : ""} ${isNext ? "is-next" : ""}">
            <td class="cal-col-date">${esc(fmtDate(f.date))}</td>
            <td class="cal-col-leg">Leg ${esc(f.leg)}</td>
            <td>${esc(tA ? tA.name : f.a)} <span class="cal-vs-sep">vs</span> ${esc(tB ? tB.name : f.b)}</td>
            <td class="cal-col-score">${scoreHtml}</td>
          </tr>`;
      })
      .join("");

    return `
      <div class="cal-board">
        <div class="cal-head">
          <h1 class="cal-title">Kalender &amp; Jadwal</h1>
          <span class="cal-head-meta">${esc(MONTHS[calMonth])} ${year} · ${legLabel}</span>
        </div>

        <div class="cal-panel is-accent">
          <div class="cal-subbar">
            <div class="cal-nav">
              <button class="cal-nav-btn" data-act="month" data-id="-1" ${calMonth <= 0 ? "disabled" : ""}>Sebelumnya</button>
              <strong class="cal-month-label">${esc(MONTHS[calMonth])} ${year}</strong>
              <button class="cal-nav-btn" data-act="month" data-id="1" ${calMonth >= 11 ? "disabled" : ""}>Berikutnya</button>
            </div>
            <div class="cal-legend">
              <span class="cal-leg-item"><i class="cal-dot is-l1"></i>Leg 1</span>
              <span class="cal-leg-item"><i class="cal-dot is-l2"></i>Leg 2</span>
              <span class="cal-leg-item"><i class="cal-dot is-now"></i>Hari Ini</span>
            </div>
          </div>
          <div class="cal-grid">
            ${weekdays}
            ${dayCells}
          </div>
        </div>

        <div class="cal-panel is-grow">
          <div class="cal-subbar">
            <span>Jadwal Pertandingan</span>
            <span>${fixtures.length} Pertandingan</span>
          </div>
          <div class="cal-table-wrap">
            <table class="cal-table">
              <thead>
                <tr>
                  <th class="cal-col-date">Tanggal</th>
                  <th class="cal-col-leg">Leg</th>
                  <th>Pertandingan</th>
                  <th class="cal-col-score">Skor</th>
                </tr>
              </thead>
              <tbody>${fixtureRows}</tbody>
            </table>
          </div>
        </div>
      </div>`;
  },
  finance() {
    ensureFinanceState();
    const myTeam = me();
    const ledger = Array.isArray(S.ledger) ? S.ledger : [];

    // Helper format: karena rupiah(x) di game pakai satuan juta, konversi Rupiah penuh -> juta
    const fmtJt = (val) => rupiah(Number((Number(val || 0) / 1e6).toFixed(2)));

    const totalIncome = ledger
      .filter((tx) => tx.type === "income")
      .reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);

    const totalExpense = ledger
      .filter((tx) => tx.type === "expense")
      .reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);

    const netBalance = totalIncome - totalExpense;

    const cats = [
      { key: "sponsor", label: "Sponsor & Hak Siar", side: "income" },
      { key: "ticket", label: "Tiket & Merch", side: "income" },
      { key: "transfer", label: "Transfer Pemain", side: "both" },
      { key: "salary", label: "Gaji & Kontrak", side: "expense" },
      { key: "ops", label: "Operasional & Fasilitas", side: "expense" },
      { key: "bonus", label: "Bonus Match", side: "income" },
    ];

    const catTotals = cats.map((c) => {
      const sum = ledger
        .filter((tx) => tx.category === c.key)
        .reduce((acc, tx) => acc + (tx.type === "income" ? tx.amount : -tx.amount), 0);
      return { ...c, sum };
    });

    const maxAbsCat = Math.max(1, ...catTotals.map((c) => Math.abs(c.sum)));

    // Grafik tren kumulatif dari seluruh riwayat, lalu tampilkan 12 titik terakhir
    let running = 0;
    const allPoints = [...ledger]
      .reverse()
      .map((tx, i) => {
        running += tx.type === "income" ? (Number(tx.amount) || 0) : -(Number(tx.amount) || 0);
        return { i, val: running, label: tx.date };
      });

    const points = allPoints.slice(-12);
    if (allPoints.length > 0 && allPoints.length <= 12) {
      points.unshift({ i: -1, val: 0, label: "Awal" });
    }

    const vals = points.map((p) => p.val);
    let minV = Math.min(0, ...(vals.length ? vals : [0]));
    let maxV = Math.max(0, ...(vals.length ? vals : [0]));
    if (minV === maxV) {
      minV -= 1;
      maxV += 1;
    }
    const spanV = maxV - minV;
    const toY = (v) => 170 - ((v - minV) / spanV) * 140;
    const zeroY = toY(0);

    const svgCoords = points.length
      ? points
          .map((p, idx) => {
            const x = (idx / (points.length - 1)) * 700 + 20;
            const y = toY(p.val);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(" ")
      : `20,${zeroY.toFixed(1)} 720,${zeroY.toFixed(1)}`;

    const areaCoords = points.length
      ? `20,${zeroY.toFixed(1)} ${svgCoords} 720,${zeroY.toFixed(1)}`
      : "";

    const catLabels = Object.fromEntries(cats.map((c) => [c.key, c.label]));
    const fmtTxDate = (d) =>
      d
        ? new Date(d + "T00:00").toLocaleDateString("id-ID", {
            day: "numeric",
            month: "short",
            year: "numeric",
          })
        : "-";

    const rowsHtml = ledger.length
      ? ledger
          .slice(0, 25)
          .map((tx) => {
            const isInc = tx.type === "income";
            const sign = isInc ? "+" : "-";
            const cls = isInc ? "is-pos" : "is-neg";
            return `
              <tr>
                <td>${esc(fmtTxDate(tx.date))}</td>
                <td>${esc(catLabels[tx.category] || tx.category || "-")}</td>
                <td>${esc(tx.label || "-")}</td>
                <td class="fin-amt ${cls}">${sign}${esc(fmtJt(tx.amount))}</td>
              </tr>`;
          })
          .join("")
      : `<tr><td colspan="4" class="mk-empty">Belum ada transaksi tercatat. Mainkan matchday atau lakukan transfer untuk mulai mengisi ledger.</td></tr>`;

    return `
      <div class="fin-wrap">
        <div class="fin-head">
          <div>
            <h1 class="fin-title">KEUANGAN KLUB</h1>
            <div class="fin-sub">Ikhtisar, grafik tren & laporan finansial (${esc(myTeam ? myTeam.name : "Klub")})</div>
          </div>
        </div>

        <div class="fin-kpis">
          <div class="fin-kpi">
            <span class="fin-kpi-lbl">TOTAL ANGGARAN</span>
            <strong class="fin-kpi-val">${esc(rupiah(myTeam ? myTeam.budget : 0))}</strong>
          </div>
          <div class="fin-kpi">
            <span class="fin-kpi-lbl">TOTAL PENDAPATAN</span>
            <strong class="fin-kpi-val is-pos">${esc(fmtJt(totalIncome))}</strong>
          </div>
          <div class="fin-kpi">
            <span class="fin-kpi-lbl">TOTAL PENGELUARAN</span>
            <strong class="fin-kpi-val is-neg">${esc(fmtJt(totalExpense))}</strong>
          </div>
          <div class="fin-kpi">
            <span class="fin-kpi-lbl">SALDO BERSIH (NET)</span>
            <strong class="fin-kpi-val ${netBalance >= 0 ? "is-pos" : "is-neg"}">${netBalance >= 0 ? "+" : "-"}${esc(fmtJt(Math.abs(netBalance)))}</strong>
          </div>
        </div>

        <div class="fin-panel">
          <div class="fin-panel-title" style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
            <span>GRAFIK TREN SALDO KUMULATIF (LEDGER)</span>
            <span style="font-size:11px;font-weight:500;opacity:0.75;">${
              allPoints.length
                ? `Tertinggi ${esc(fmtJt(Math.max(0, ...vals)))} · Nol Rp 0 jt · Terendah ${esc(fmtJt(Math.min(0, ...vals)))}`
                : "Belum ada transaksi"
            }</span>
          </div>
          <svg class="fin-chart" viewBox="0 0 740 200" preserveAspectRatio="none">
            <line x1="20" y1="${zeroY.toFixed(1)}" x2="720" y2="${zeroY.toFixed(1)}" class="fin-axis" />
            ${areaCoords ? `<polygon fill="var(--accent, #d99a2b)" opacity="0.14" points="${areaCoords}" />` : ""}
            <polyline fill="none" stroke="var(--accent, #d99a2b)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="${svgCoords}" />
          </svg>
        </div>

        <div class="fin-grid-2">
          <div class="fin-panel">
            <div class="fin-panel-title">RINCIAN KATEGORI</div>
            <div class="fin-bars">
              ${catTotals
                .map((c) => {
                  const pct = Math.round((Math.abs(c.sum) / maxAbsCat) * 100);
                  const cls = c.sum > 0 ? "is-pos" : c.sum < 0 ? "is-neg" : "";
                  const sign = c.sum > 0 ? "+" : c.sum < 0 ? "-" : "";
                  return `
                    <div class="fin-bar-row">
                      <div class="fin-bar-meta">
                        <span>${esc(c.label)}</span>
                        <span class="${cls}">${sign}${esc(fmtJt(Math.abs(c.sum)))}</span>
                      </div>
                      <div class="fin-bar-track">
                        <div class="fin-bar-fill ${cls}" style="width:${pct}%"></div>
                      </div>
                    </div>`;
                })
                .join("")}
            </div>
          </div>

          <div class="fin-panel">
            <div class="fin-panel-title">TRANSAKSI TERBARU (LEDGER)</div>
            <div class="card scroll">
              <table>
                <thead>
                  <tr>
                    <th>Tanggal</th>
                    <th>Kategori</th>
                    <th>Deskripsi</th>
                    <th style="text-align:right">Nominal</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
          </div>
        </div>
      </div>`;
  },
  table() {
    const myTeam = me();
    applyTeamAccent(myTeam);

    const calcRec = (tid) => {
      let play = 0, win = 0, lose = 0, gw = 0, gl = 0;
      (S.fixtures || []).forEach((m) => {
        if (m.playoff || !Array.isArray(m.score) || (m.a !== tid && m.b !== tid)) return;
        play += 1;
        const isA = m.a === tid;
        const ms = isA ? m.score[0] : m.score[1];
        const os = isA ? m.score[1] : m.score[0];
        gw += ms;
        gl += os;
        if (ms > os) win += 1;
        else lose += 1;
      });
      return { play, win, lose, gw, gl };
    };

    const rows = standings();
    const myIdx = rows.findIndex((r) => r.t.id === S.team);
    const myRank = myIdx >= 0 ? myIdx + 1 : "-";
    const myRec = calcRec(S.team);

    const pfMatches = (S.fixtures || []).filter((m) => m.playoff);
    const hasPf = pfMatches.length > 0;
    const curLeg = seasonPhase();

    const tabsHtml = `
      <div class="tb-tabs">
        <button type="button" class="tb-tab ${tableTab === "regular" ? "is-active" : ""}" data-tb-tab="regular">Regular Season</button>
        <button type="button" class="tb-tab ${tableTab === "playoffs" ? "is-active" : ""}" data-tb-tab="playoffs">Playoffs</button>
      </div>
    `;
    const doneBar = seasonPhase() === "Musim Selesai"
      ? `<div class="pf-season-done">
          <span>Musim ${S.season || 1} selesai. Lanjut ke Pra-Musim 1 Juni (Leg 1 mulai Agustus).</span>
          <button type="button" class="pf-new-season-btn" data-new-season="1">Mulai Musim Baru</button>
        </div>`
      : "";

    // ---------- TAB 1: REGULAR SEASON ----------
    if (tableTab !== "playoffs") {
      const rowsHtml = rows
        .map((r, i) => {
          const rec = calcRec(r.t.id);
          const isMe = r.t.id === S.team;
          return `
            <tr class="${isMe ? "is-me" : ""}">
              <td class="is-pos">${i + 1}</td>
              <td>
                <div class="tb-team-cell">
                  <div class="tb-logo">${avatar(r.t.short, r.t.logo)}</div>
                  <span class="tb-team-name">${esc(r.t.name)}</span>
                </div>
              </td>
              <td class="is-num">${rec.play}</td>
              <td class="is-num">${rec.win}</td>
              <td class="is-num">${rec.lose}</td>
              <td class="is-num">${rec.gw}-${rec.gl}</td>
              <td class="is-num is-pts"><strong>${r.win}</strong></td>
            </tr>`;
        })
        .join("");

      return `
        <div class="tb-board">
          <div class="tb-head">
            <h1 class="tb-title">Klasemen Liga</h1>
            <span class="tb-head-meta">Musim Reguler · ${rows.length} Tim · ${curLeg}</span>
          </div>

          ${tabsHtml}
          ${doneBar}

          <div class="tb-panel is-accent">
            <div class="tb-summary">
              <div class="tb-stat">
                <span class="tb-stat-lbl">Posisi ${esc(myTeam.short)}</span>
                <strong class="tb-stat-val">#${myRank} / ${rows.length}</strong>
              </div>
              <div class="tb-stat">
                <span class="tb-stat-lbl">Rekor M-K</span>
                <strong class="tb-stat-val">${myRec.win} - ${myRec.lose}</strong>
              </div>
              <div class="tb-stat">
                <span class="tb-stat-lbl">Selisih Game</span>
                <strong class="tb-stat-val">${myRec.gw} - ${myRec.gl}</strong>
              </div>
            </div>
          </div>

          <div class="tb-panel is-grow">
            <div class="tb-subbar">
              <span>Tabel Klasemen</span>
              <span>Format BO3</span>
            </div>
            <div class="tb-table-wrap">
              <table class="tb-table">
                <thead>
                  <tr>
                    <th class="is-pos">#</th>
                    <th>Tim</th>
                    <th class="is-num">Main</th>
                    <th class="is-num">Menang</th>
                    <th class="is-num">Kalah</th>
                    <th class="is-num">Game</th>
                    <th class="is-num is-pts">Poin</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
          </div>
        </div>`;
    }

    // ---------- TAB 2: PLAYOFFS BRACKET ----------
    const byCode = {};
    pfMatches.forEach((m) => { byCode[m.playoff] = m; });

    const monthsShort = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agt", "Sep", "Okt", "Nov", "Des"];
    const shortDate = (iso) => {
      if (!iso) return "TBD";
      const [, mo, d] = iso.split("-").map(Number);
      return `${d} ${monthsShort[mo - 1] || ""}`;
    };

    const renderTeamRow = (tid, fallback, scoreVal, isWin, isLose) => {
      const t = tid ? team(tid) : null;
      const isMe = Boolean(tid && tid === S.team);
      const cls = [
        "pf-team",
        isWin ? "is-win" : "",
        isLose ? "is-lose" : "",
        isMe ? "is-me" : "",
        !t ? "is-tbd" : "",
      ].filter(Boolean).join(" ");

      return `
        <div class="${cls}">
          <div class="pf-team-info">
            ${t ? `<div class="pf-logo">${avatar(t.short, t.logo)}</div>` : `<span class="pf-logo-empty">-</span>`}
            <span class="pf-team-name">${t ? esc(t.short) : esc(fallback)}</span>
          </div>
          <span class="pf-score">${scoreVal !== null ? scoreVal : "-"}</span>
        </div>`;
    };

    const pfCard = (code, subLabel, defaultBo, fbA, fbB, extraCls = "") => {
      const m = byCode[code];
      const played = Boolean(m && Array.isArray(m.score));
      const bo = m?.bo || defaultBo;
      const winA = played && m.score[0] > m.score[1];
      const winB = played && m.score[1] > m.score[0];
      const meta = m ? `${shortDate(m.date)} · ${m.time || ""}` : subLabel;

      return `
        <div class="pf-card ${extraCls} ${played ? "is-played" : ""}">
          <div class="pf-card-head">
            <span class="pf-code">${code} · BO${bo}</span>
            <span class="pf-meta">${esc(meta)}</span>
          </div>
          ${renderTeamRow(m?.a, fbA, played ? m.score[0] : null, winA, winB)}
          ${renderTeamRow(m?.b, fbB, played ? m.score[1] : null, winB, winA)}
        </div>`;
    };

    const gf = byCode.M8;
    const champId = gf ? matchWinner(gf) : null;
    const champTeam = champId ? team(champId) : null;
    const champBadge = champTeam
      ? `<div class="pf-champ">JUARA · ${esc(champTeam.short)}</div>`
      : "";

    const top6Html = rows
      .slice(0, 6)
      .map((r, i) => `
        <tr class="${r.t.id === S.team ? "is-me" : ""}">
          <td class="is-pos">${i + 1}</td>
          <td>
            <div class="tb-team-cell">
              <div class="tb-logo">${avatar(r.t.short, r.t.logo)}</div>
              <span class="tb-team-name">${esc(r.t.short)}</span>
            </div>
          </td>
          <td class="is-num">${r.win} - ${r.lose}</td>
        </tr>`)
      .join("");

    const pfRange = hasPf && byCode.M1 && byCode.M8
      ? `${shortDate(byCode.M1.date)} – ${shortDate(byCode.M8.date)}`
      : "Menunggu Akhir Regular Season";

    return `
      <div class="tb-board">
        <div class="tb-head">
          <h1 class="tb-title">Klasemen Liga</h1>
          <span class="tb-head-meta">Playoffs Top 6 · Double Elimination · ${pfRange}</span>
        </div>

        ${tabsHtml}
        ${doneBar}

        ${!hasPf ? `<div class="pf-notice">Playoffs belum dimulai. Bracket M1–M8 otomatis terisi setelah seluruh laga Regular Season selesai.</div>` : ""}

        <div class="pf-layout">
          <div class="tb-panel is-accent pf-bracket-panel">
            <div class="tb-subbar">
              <span>Playoffs Bracket</span>
              <span>M1–M6 BO5 · M7–M8 BO7</span>
            </div>
            <div class="pf-bracket-scroll">
              <div class="pf-grid">
                <div class="pf-col-lbl" style="grid-column:1">Play-ins</div>
                <div class="pf-col-lbl" style="grid-column:3">Upper / Lower Semi</div>
                <div class="pf-col-lbl" style="grid-column:5">Bracket Finals</div>
                <div class="pf-col-lbl" style="grid-column:7">Grand Final</div>

                <div class="pf-slot" style="grid-column:1;grid-row:2">${pfCard("M1", "Play-ins 1", 5, "Rank 3", "Rank 6")}</div>
                <div class="pf-slot" style="grid-column:1;grid-row:3">${pfCard("M2", "Play-ins 2", 5, "Rank 4", "Rank 5")}</div>

                <div class="pf-conn" style="grid-column:2;grid-row:2 / 5">
                  <span class="pf-h" style="top:72px;left:0;width:100%"></span>
                  <span class="pf-h" style="top:244px;left:0;width:100%"></span>
                </div>

                <div class="pf-slot" style="grid-column:3;grid-row:2">${pfCard("M3", "Upper Semi 1", 5, "Rank 2", "Menang M1")}</div>
                <div class="pf-slot" style="grid-column:3;grid-row:3">${pfCard("M4", "Upper Semi 2", 5, "Rank 1", "Menang M2")}</div>
                <div class="pf-slot" style="grid-column:3;grid-row:4">
                  <span class="pf-zone-tag">Lower Bracket</span>
                  ${pfCard("M5", "Lower Semi", 5, "Kalah M3", "Kalah M4")}
                </div>

                <div class="pf-conn" style="grid-column:4;grid-row:2 / 5">
                  <span class="pf-h" style="top:72px;left:0;width:50%"></span>
                  <span class="pf-h" style="top:244px;left:0;width:50%"></span>
                  <span class="pf-v" style="top:72px;height:172px;left:50%"></span>
                  <span class="pf-h" style="top:158px;left:50%;width:50%"></span>
                  <span class="pf-h" style="top:416px;left:0;width:100%"></span>
                </div>

                <div class="pf-slot" style="grid-column:5;grid-row:2 / 4">
                  <span class="pf-zone-tag">Final Upper</span>
                  ${pfCard("M6", "Final Upper", 5, "Menang M3", "Menang M4")}
                </div>
                <div class="pf-slot" style="grid-column:5;grid-row:4">
                  <span class="pf-zone-tag">Final Lower</span>
                  ${pfCard("M7", "Final Lower", 7, "Kalah M6", "Menang M5")}
                </div>

                <div class="pf-conn" style="grid-column:6;grid-row:2 / 5">
                  <span class="pf-h" style="top:158px;left:0;width:50%"></span>
                  <span class="pf-h" style="top:416px;left:0;width:50%"></span>
                  <span class="pf-v" style="top:158px;height:258px;left:50%"></span>
                  <span class="pf-h" style="top:244px;left:50%;width:50%"></span>
                </div>

                <div class="pf-slot pf-gf-slot" style="grid-column:7;grid-row:2 / 5">
                  ${pfCard("M8", "Grand Final", 7, "Menang M6", "Menang M7", "is-gf")}
                  ${champBadge}
                </div>
              </div>
            </div>
          </div>

          <div class="tb-panel pf-rank-panel">
            <div class="tb-subbar">
              <span>Peringkat Regular Season</span>
              <span>Top 6</span>
            </div>
            <div class="tb-table-wrap">
              <table class="tb-table pf-rank-table">
                <thead>
                  <tr>
                    <th class="is-pos">#</th>
                    <th>Tim</th>
                    <th class="is-num">W-L</th>
                  </tr>
                </thead>
                <tbody>${top6Html}</tbody>
              </table>
            </div>
            <div class="pf-rank-note">Top 6 lolos Playoffs · Rank 1–2 langsung di Upper Bracket.</div>
          </div>
        </div>
      </div>`;
  },
  match() {
    const f = nextMatch();
    const myTeam = me();
    applyTeamAccent(myTeam);

    if (!f) {
      return `
        <div class="dp-wrap">
          <div class="dp-page-head">
            <h1 class="dp-page-title">Simulasi Match</h1>
            <span class="dp-page-meta">Musim Selesai</span>
          </div>
          <div class="dp-preview-panel">
            <div class="dp-empty-msg">Semua pertandingan musim ini telah dimainkan.</div>
          </div>
        </div>`;
    }

    if (S.date < f.date) {
      const homePreview = team(f.a);
      const awayPreview = team(f.b);
      return `
        <div class="dp-wrap">
          <div class="dp-page-head">
            <h1 class="dp-page-title">Simulasi Match</h1>
            <span class="dp-page-meta">${esc(fmtDate(f.date))} · Leg ${esc(f.leg)}</span>
          </div>
          <div class="dp-preview-panel">
            <div class="dp-subbar">
              <span>Matchday Berikutnya</span>
              <span>${esc(fmtDate(f.date))} · Leg ${esc(f.leg)}</span>
            </div>
            <div class="dp-preview-body">
              <div class="dp-preview-matchup">
                <div class="dp-preview-side">
                  <div class="dp-logo-box">${avatar(homePreview.short, homePreview.logo)}</div>
                  <strong class="dp-preview-team">${esc(homePreview.name)}</strong>
                </div>
                <span class="dp-vs">VS</span>
                <div class="dp-preview-side is-away">
                  <div class="dp-logo-box">${avatar(awayPreview.short, awayPreview.logo)}</div>
                  <strong class="dp-preview-team">${esc(awayPreview.name)}</strong>
                </div>
              </div>
              ${nextButton()}
            </div>
          </div>
        </div>`;
    }

    const homeTeam = team(f.a),
      awayTeam = team(f.b);
    const score = S.live || [0, 0];
    const key = `${f.date}_${f.a}_${f.b}`;

    if (!draft || draft.key !== key) {
      draft = newDraft(f, key);
      runAiTurns();
    }
    if (draft.swapFrom === undefined) draft.swapFrom = null;

    const homeScore = draft.userSide === "A" ? score[1] : score[0];
    const awayScore = draft.userSide === "A" ? score[0] : score[1];
    const done = draft.step >= DRAFT_ORDER.length;
    const turn = done ? null : DRAFT_ORDER[draft.step];
    const banning = turn && turn.type === "ban";
    const phaseLabel = draft.step < 12 ? "FASE 1" : "FASE 2";
    const badgeText = done ? "ATUR POSISI" : `${banning ? "BAN" : "PICK"} ${phaseLabel}`;
    const gameNum = score[0] + score[1] + 1;

    const coachObj = COACHES.find((c) => c.id === S.coach);
    const myCoach = coachObj
      ? coachObj.name
      : typeof S.coach === "string"
      ? S.coach
      : S.coach?.name || myTeam.coach || "Coach";

    // Render panel 1 tim (kiri = Home, kanan = Away)
    const renderTeamPanel = (t, sideKey, bans, picks, isUser) => {
      const players = starters(t);
      const coachLabel = isUser ? myCoach : t.coach || `Coach ${t.short}`;
      const teamAccent = getTeamAccent(t);

      const banBoxes = [0, 1, 2, 3, 4]
        .map((i) => {
          const h = bans[i];
          const activeBan = banning && turn.side === sideKey && i === bans.length;
          if (h) {
            return `
              <div class="dp-ban-wrap" title="${esc(h)}">
                <div class="dp-ban is-filled">${draftImg(h, heroImg(h), "is-gray")}</div>
                <span class="dp-ban-name">${esc(h)}</span>
              </div>`;
          }
          return `
            <div class="dp-ban-wrap">
              <div class="dp-ban is-empty ${activeBan ? "is-active" : ""}">-</div>
              <span class="dp-ban-name is-empty">&nbsp;</span>
            </div>`;
        })
        .join("");

      const slots = players
        .map((p, i) => {
          const hero = picks[i];
          const role = ROLES[i];
          const isPicking =
            turn &&
            turn.type === "pick" &&
            turn.side === sideKey &&
            i === draft.mine.length &&
            isUser;
          const isSelected = done && isUser && draft.swapFrom === i;
          const isTarget =
            done && isUser && draft.swapFrom !== null && draft.swapFrom !== i;

          const cls = [
            "dp-slot",
            hero ? "has-hero" : "",
            isPicking ? "is-picking" : "",
            isSelected ? "is-selected" : "",
            isTarget ? "is-swap-target" : "",
            done && isUser ? "is-clickable" : "",
          ]
            .filter(Boolean)
            .join(" ");

          const topFlag = isPicking
            ? `<span class="dp-slot-flag">Picking</span>`
            : isSelected
            ? `<span class="dp-slot-flag">Dipilih</span>`
            : isTarget
            ? `<span class="dp-slot-flag is-outline">Tukar</span>`
            : "";

          const swapMark = done && isUser ? `<span class="dp-swap-mark">⇄</span>` : "";
          const subText = hero ? esc(hero) : isPicking ? "Pilih Hero" : "Upcoming";
          const subCls = hero ? "is-picked" : isPicking ? "is-active" : "";
          const attrs = done && isUser ? `data-act="swap-slot" data-id="${i}"` : "";
          const media = hero
            ? draftImg(hero, heroImg(hero), "is-hero")
            : draftImg(p.name, p.foto, "is-player");

          return `
            <div class="${cls}" ${attrs}>
              ${topFlag}
              ${swapMark}
              <div class="dp-slot-media">${media}</div>
              <div class="dp-slot-info">
                <span class="dp-role">${ROLE_ICONS[role] || ""}${esc(role)}</span>
                <strong class="dp-player">${esc(p.name)}</strong>
                <span class="dp-hero-lbl ${subCls}">${subText}</span>
              </div>
            </div>`;
        })
        .join("");

      return `
        <div class="dp-team-panel ${sideKey === "H" ? "is-home" : "is-away"}" style="--team-accent: ${teamAccent};">
          <div class="dp-panel-head">
            <div class="dp-team-id">
              <strong class="dp-team-name" title="${esc(t.name)}">${esc(t.name)} (${sideKey === "H" ? "Home" : "Away"})</strong>
              <span class="dp-team-coach">${esc(coachLabel)}</span>
            </div>
            <div class="dp-bans">${banBoxes}</div>
          </div>
          <div class="dp-slots">${slots}</div>
        </div>`;
    };

    const assignedMine = draft.assign || draft.mine;
    const homePicks =
      draft.userSide === "H"
        ? done
          ? assignedMine
          : draft.mine
        : draft.theirSlots;
    const awayPicks =
      draft.userSide === "A"
        ? done
          ? assignedMine
          : draft.mine
        : draft.theirSlots;

    const board = `
      <div class="dp-board">
        ${renderTeamPanel(homeTeam, "H", draft.homeBan, homePicks, draft.userSide === "H")}
        <div class="dp-center">
          <div class="dp-center-head">Game ${gameNum} · BO${f?.bo || 3}</div>
          <div class="dp-center-body">
            <div class="dp-logos">
              <div class="dp-logo-box">${avatar(homeTeam.short, homeTeam.logo)}</div>
              <div class="dp-logo-box">${avatar(awayTeam.short, awayTeam.logo)}</div>
            </div>
            <p class="dp-score">${homeScore} - ${awayScore}</p>
            <span class="dp-vs">VS</span>
            <p class="dp-date">${esc(fmtDate(f.date))}<br>Leg ${esc(f.leg)}</p>
            <span class="dp-phase-tag ${done ? "is-done" : ""}">${badgeText}</span>
          </div>
        </div>
        ${renderTeamPanel(awayTeam, "A", draft.awayBan, awayPicks, draft.userSide === "A")}
      </div>`;

    // Bagian bawah: Grid Hero saat Ban/Pick, atau Panel Atur & Tukar Posisi saat selesai
    let bottom = "";
    if (!done) {
      const bannedSet = new Set([...draft.homeBan, ...draft.awayBan]);
      const pickedSet = new Set([...draft.mine, ...draft.theirs]);
      const filtered = allHeroes().filter((h) => {
        if (heroCat === "Semua") return true;
        const meta = HERO_META[h];
        return (
          meta &&
          meta.category &&
          meta.category
            .split("/")
            .map((c) => c.trim())
            .includes(heroCat)
        );
      });

      const myBans = draft.userSide === "H" ? draft.homeBan : draft.awayBan;
      const hint = banning
        ? `Ban ${phaseLabel === "FASE 1" ? "Fase 1" : "Fase 2"} (${myBans.length + 1}/5) — Pilih hero untuk di-ban`
        : `Pick ${phaseLabel === "FASE 1" ? "Fase 1" : "Fase 2"} (${draft.mine.length + 1}/5) — Pilih hero bebas`;

      const catTabs = HERO_CATS.map(
        (c) =>
          `<button class="${heroCat === c ? "is-active" : ""}" data-act="hero-cat" data-id="${esc(c)}">${esc(c)}</button>`
      ).join("");

      const heroCards = filtered
        .map((h) => {
          const isBan = bannedSet.has(h);
          const isPick = pickedSet.has(h);
          const statusCls = isBan ? "is-banned" : isPick ? "is-picked" : "";
          const overlay = isBan
            ? `<span class="dp-hc-status">Banned</span>`
            : isPick
            ? `<span class="dp-hc-status">Picked</span>`
            : "";
          return `
            <button class="dp-hero-card ${statusCls}" data-act="hero" data-id="${esc(h)}" ${isBan || isPick ? "disabled" : ""}>
              <div class="dp-hc-img">${draftImg(h, heroImg(h))}${overlay}</div>
              <span class="dp-hc-name">${esc(h)}</span>
            </button>`;
        })
        .join("");

      bottom = `
        <div class="dp-pool-panel">
          <div class="dp-pool-bar">
            <div class="dp-cat-tabs">${catTabs}</div>
            <span class="dp-hint">${esc(hint)}</span>
          </div>
          <div class="dp-hero-grid">${heroCards}</div>
        </div>`;
    } else {
      const players = starters(myTeam);
      const boxes = players
        .map((p, i) => {
          const chosen = assignedMine[i];
          const isHi = draft.swapFrom === i;
          const opts = draft.mine
            .map((h) => {
              const lane = HERO_META[h]?.lane ? ` (${HERO_META[h].lane})` : "";
              return `<option value="${esc(h)}" ${chosen === h ? "selected" : ""}>${esc(h)}${esc(lane)}</option>`;
            })
            .join("");
          return `
            <div class="dp-assign-box ${isHi ? "is-selected" : ""}">
              <div class="dp-assign-player">
                <div class="dp-assign-av">${avatar(p.name, p.foto)}</div>
                <div class="dp-assign-meta">
                  <span class="dp-assign-role">${esc(ROLES[i])}</span>
                  <strong class="dp-assign-name">${esc(p.name)}</strong>
                </div>
              </div>
              <div class="dp-assign-control">
                <div class="dp-assign-thumb">${draftImg(chosen, heroImg(chosen), "is-thumb")}</div>
                <select class="dp-select" data-assign="${i}">${opts}</select>
              </div>
            </div>`;
        })
        .join("");

      bottom = `
        <div class="dp-assign-panel">
          <div class="dp-subbar">
            <span>Atur &amp; Tukar Hero Pemain</span>
            <span>Klik 2 slot di papan atas atau ubah via dropdown</span>
          </div>
          <div class="dp-assign-grid">${boxes}</div>
          <div class="dp-assign-actions">
            <button class="dp-btn-reset" data-act="reset-assign">Reset Posisi</button>
            <button class="dp-btn-play" data-act="play">Mainkan Game</button>
          </div>
        </div>`;
    }

    return `
      <div class="dp-wrap">
        <div class="dp-page-head">
          <h1 class="dp-page-title">Simulasi Match</h1>
          <span class="dp-page-meta">BO${f?.bo || 3} · Game ${gameNum} · ${esc(fmtDate(f.date))} · Leg ${esc(f.leg)}</span>
        </div>
        ${board}
        ${bottom}
      </div>`;
  },
};

// Simpan info kategori tiap hero biar gampang dipakai di draft/match engine
const HERO_META = {};

/* ---------- Helper Foto Hero & Ikon Role ---------- */
// Sesuaikan folder / ekstensi foto hero jika berbeda
function heroImg(name) {
  const meta = HERO_META[name];
  if (meta && (meta.img || meta.image || meta.foto)) {
    return meta.img || meta.image || meta.foto;
  }
  const slug = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `assets/heroes/${slug}.png`;
}

const ROLE_ICONS = {
  EXP: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L4 7v2l8 5 8-5V7l-8-5zm0 9L4 16v2l8 4 8-4v-2l-8 5z"/></svg>`,
  Jungle: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M17 3c-4 1-7 4-9 8L3 16l2 2 3-3 1 1-3 3 2 2 5-5c4-2 7-5 8-9l-4-4z"/></svg>`,
  Mid: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 3L3 19l2 2L21 5l-2-2zM7 5L5 7l2 2 2-2-2-2zm10 10l-2 2 2 2 2-2-2-2z"/></svg>`,
  Gold: `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.2"/><text x="12" y="16" font-size="11" font-weight="bold" text-anchor="middle" fill="currentColor">$</text></svg>`,
  Roam: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L4 5v6c0 5.5 3.4 10.6 8 12 4.6-1.4 8-6.5 8-12V5l-8-3z"/></svg>`,
};

function draftImg(name, src, cls = "") {
  const init = String(name || "?").slice(0, 2).toUpperCase();
  return `<div class="dp-img ${cls}">${init}<img src="${src}" alt="" onerror="this.remove()"></div>`;
}

/* ---------- Draft & simulasi ---------- */
const DRAFT_ORDER = [
  // Fase 1 Ban (6 ban: 3 per tim, mulai dari Home)
  { type: "ban", side: "H" }, { type: "ban", side: "A" },
  { type: "ban", side: "H" }, { type: "ban", side: "A" },
  { type: "ban", side: "H" }, { type: "ban", side: "A" },
  // Fase 1 Pick (6 pick: 1-2-2-1, mulai dari Home)
  { type: "pick", side: "H" },
  { type: "pick", side: "A" }, { type: "pick", side: "A" },
  { type: "pick", side: "H" }, { type: "pick", side: "H" },
  { type: "pick", side: "A" },
  // Fase 2 Ban (4 ban: 2 per tim, mulai dari Away)
  { type: "ban", side: "A" }, { type: "ban", side: "H" },
  { type: "ban", side: "A" }, { type: "ban", side: "H" },
  // Fase 2 Pick (4 pick: 1-2-1, mulai dari Away)
  { type: "pick", side: "A" },
  { type: "pick", side: "H" }, { type: "pick", side: "H" },
  { type: "pick", side: "A" },
];

const allHeroes = () => [...new Set(Object.values(HEROES).flat())];
const usedHeroes = () => [
  ...draft.homeBan,
  ...draft.awayBan,
  ...draft.mine,
  ...draft.theirs,
];

function newDraft(f, key) {
  return {
    key,
    step: 0,
    homeId: f.a,
    awayId: f.b,
    userSide: f.a === S.team ? "H" : "A",
    homeBan: [],
    awayBan: [],
    mine: [],
    theirs: [],
    theirSlots: ["", "", "", "", ""],
    assign: null,
    swapFrom: null,
  };
}

function getDraftTeams(sideKey) {
  const aiId = sideKey === "H" ? draft?.homeId : draft?.awayId;
  const enemyId = sideKey === "H" ? draft?.awayId : draft?.homeId;
  return {
    aiTeam: aiId ? team(aiId) : null,
    enemyTeam: enemyId ? team(enemyId) : null,
  };
}

function normHeroKey(h) {
  return String(h || "").trim().toLowerCase();
}

function getHeroMeta(name) {
  return Array.isArray(heroesData) ? heroesData.find(h => h.name === name) : null;
}

function weightedPickFromList(list, weightFn) {
  if (!list.length) return null;
  const weights = list.map(item => Math.max(0.01, weightFn(item)));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < list.length; i++) {
    r -= weights[i];
    if (r <= 0) return list[i];
  }
  return list[list.length - 1];
}

function aiBanOne(used, sideKey = "A") {
  const pool = allHeroes().filter((h) => !used.includes(h));
  if (!pool.length) return null;

  const { enemyTeam } = getDraftTeams(sideKey);
  const enemySigScore = new Map();

  if (enemyTeam) {
    starters(enemyTeam).forEach((p, idx) => {
      const roleWeight = idx === 1 || idx === 2 || idx === 3 ? 1.35 : 1.0; // Jungler/Mid/Gold lebih prioritas di-respect ban
      const ovrWeight = Math.max(0.7, (Number(p.ovr) || 75) / 80);
      (p.signature || []).forEach((h, rank) => {
        const key = normHeroKey(h);
        const rankBonus = Math.max(1, 3.5 - rank * 0.6);
        enemySigScore.set(key, (enemySigScore.get(key) || 0) + rankBonus * roleWeight * ovrWeight);
      });
    });
  }

  const ranked = pool
    .map((name) => {
      const meta = getHeroMeta(name);
      const baseBan = (meta?.ban_weight ?? 0.5) * 12;
      const respect = (enemySigScore.get(normHeroKey(name)) || 0) * 10;
      return { name, score: baseBan + respect };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);

  const chosen = weightedPickFromList(ranked, (x) => x.score + 1);
  return chosen ? chosen.name : rand(pool);
}

function aiPickOne(used, openRoles, sideKey = "A") {
  const pool = allHeroes().filter((h) => !used.includes(h));
  if (!pool.length) return null;

  const { aiTeam } = getDraftTeams(sideKey);
  const aiStarters = aiTeam ? starters(aiTeam) : [];

  const enemyPicks = draft?.userSide === sideKey ? (draft?.theirs || []) : (draft?.mine || []);
  const counterSet = new Set();
  for (const enemyName of enemyPicks) {
    const enemyMeta = getHeroMeta(enemyName);
    enemyMeta?.counters?.forEach((c) => counterSet.add(normHeroKey(c)));
  }

  const scoreHeroForRole = (name, roleName) => {
    const m = getHeroMeta(name);
    const metaScore = m ? (m.meta_priority * 0.55 + m.power_rating * 0.35) : 50;
    const counterBonus = counterSet.has(normHeroKey(name)) ? 22 : 0;

    const slotIdx = ROLES.indexOf(roleName);
    const player = slotIdx >= 0 ? aiStarters[slotIdx] : null;
    const sigList = (player?.signature || []).map(normHeroKey);
    const sigIdx = sigList.indexOf(normHeroKey(name));

    // Bonus comfort pick: signature hero di urutan awal dapat bobot paling besar
    const sigBonus = sigIdx === 0 ? 42 : sigIdx === 1 ? 34 : sigIdx === 2 ? 28 : sigIdx >= 0 ? 22 : 0;
    const offMetaPenalty = (!m || (m.meta_priority ?? 50) < 35) && sigIdx < 0 ? -25 : 0;

    return metaScore + counterBonus + sigBonus + offMetaPenalty + Math.random() * 5;
  };

  if (openRoles.length) {
    // Pilih slot role yang punya kandidat signature terbaik dulu
    let bestChoice = null;
    for (const r of openRoles) {
      const lanePool = (HEROES[r] || []).filter((h) => !used.includes(h));
      const candidates = lanePool.length ? lanePool : pool;
      const ranked = [...candidates].sort((a, b) => scoreHeroForRole(b, r) - scoreHeroForRole(a, r));
      const topHero = ranked[0];
      const topScore = scoreHeroForRole(topHero, r);
      if (!bestChoice || topScore > bestChoice.score) {
        bestChoice = { hero: topHero, role: r, score: topScore };
      }
    }
    return { hero: bestChoice.hero, role: bestChoice.role };
  }

  const fallback = [...pool].sort((a, b) => scoreHeroForRole(b, "") - scoreHeroForRole(a, ""));
  return { hero: fallback[0], role: null };
}

function runAiTurns() {
  while (draft && draft.step < DRAFT_ORDER.length) {
    const turn = DRAFT_ORDER[draft.step];
    if (turn.side === draft.userSide) break;

    const used = usedHeroes();
    if (turn.type === "ban") {
      const h = aiBanOne(used, turn.side);
      if (h) (turn.side === "H" ? draft.homeBan : draft.awayBan).push(h);
    } else {
      const openRoles = ROLES.filter((_, i) => !draft.theirSlots[i]);
      const res = aiPickOne(used, openRoles, turn.side);
      if (res) {
        draft.theirs.push(res.hero);
        const idx = res.role ? ROLES.indexOf(res.role) : draft.theirSlots.indexOf("");
        if (idx >= 0) draft.theirSlots[idx] = res.hero;
      }
    }
    draft.step++;
  }
  if (draft && draft.step >= DRAFT_ORDER.length && !draft.assign) {
    draft.assign = [...draft.mine];
  }
}

function pickHero(hero) {
  if (!draft || draft.step >= DRAFT_ORDER.length) return;
  const turn = DRAFT_ORDER[draft.step];
  if (turn.side !== draft.userSide) return;
  if (usedHeroes().includes(hero)) return;

  if (turn.type === "ban") {
    (turn.side === "H" ? draft.homeBan : draft.awayBan).push(hero);
  } else {
    draft.mine.push(hero);
  }
  draft.step++;
  runAiTurns();
  go("match");
}

/* ---------- Engine Simulasi Live ---------- */
let liveSim = null;

const FARM_RATE = [7.6, 8.6, 8.1, 9.0, 6.2]; // EXP, Jungle, Mid, Gold, Roam
const rInt = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;

function fmtClock(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function makeKills(side, count, forcedKiller) {
  const list = [];
  for (let i = 0; i < count; i++) {
    const killer = (i === 0 && forcedKiller !== undefined)
      ? forcedKiller
      : rand([0, 1, 1, 2, 3, 3, 4]);
    const victim = rInt(0, 4);
    const pool = [0, 1, 2, 3, 4].filter((x) => x !== killer);
    const assists = [];
    const nA = rInt(1, 2);
    while (assists.length < nA && pool.length) {
      assists.push(pool.splice(rInt(0, pool.length - 1), 1)[0]);
    }
    list.push({ side, killer, victim, assists });
  }
  return list;
}

function createLiveSim(f, my, opp, myHeroes, oppHeroes, win, over, series) {
  const teams = [my, opp];
  const heroes = [myHeroes, oppHeroes];
  const sigCount = [0, 1].map((s) =>
    starters(teams[s]).reduce(
      (sum, p, i) => sum + (isSignatureHero(p, heroes[s][i]) ? 1 : 0),
      0
    )
  );
  const winIdx = win ? 0 : 1;
  const loseIdx = 1 - winIdx;
  const who = (s, i) => `${starters(teams[s])[i].name} (${heroes[s][i]})`;

  const players = [0, 1].map((s) =>
    starters(teams[s]).map((p, i) => ({
      name: p.name,
      foto: p.foto,
      hero: heroes[s][i],
      role: ROLES[i],
      k: 0, d: 0, a: 0,
      gold: 300,
    }))
  );

  // Daftar kejadian satu game (berurutan waktunya)
  let t = 0;
  const fbSide = Math.random() < 0.6 ? winIdx : loseIdx;
  const fbKills = makeKills(fbSide, 1, rand([1, 2, 4]));
  const tur1Side = Math.random() < 0.6 ? winIdx : loseIdx;
  const tur2Side = Math.random() < 0.65 ? winIdx : loseIdx;
  const gankSide = Math.random() < 0.55 ? loseIdx : winIdx;

  const events = [];
  events.push({
    t: 0, kind: "start",
    text: "Game dimulai di Land of Dawn!",
    focus: { x: 50, y: 50, label: "Semua tim menuju lane masing-masing" },
  });

  t += rInt(50, 70);
  events.push({
    t, kind: "buff",
    text: `${who(0, 1)} dan ${who(1, 1)} berebut buff pertama.`,
    focus: { x: 42, y: 58, label: "Perebutan jungle & buff awal" },
  });

  t += rInt(65, 100);
  events.push({
    t, kind: "firstblood",
    text: `First blood! ${who(fbSide, fbKills[0].killer)} membuka keunggulan!`,
    kills: fbKills,
    focus: { x: 50, y: 50, label: `${teams[fbSide].short} dapat First Blood` },
  });

  t += rInt(75, 110);
  events.push({
    t, kind: "turtle",
    text: `Turtle pertama diamankan ${teams[tur1Side].short}.`,
    kills: makeKills(tur1Side, 1),
    turtle: tur1Side,
    focus: { x: 64, y: 66, label: `${teams[tur1Side].short} amankan Turtle` },
  });

  t += rInt(90, 125);
  events.push({
    t, kind: "kill",
    text: `${who(gankSide, 2)} memberi tekanan lewat rotasi cepat.`,
    kills: makeKills(gankSide, rInt(1, 2), 2),
    turret: { side: gankSide, lane: "top", count: 1 },
    focus: { x: 20, y: 20, label: `${teams[gankSide].short} menekan top lane` },
  });

  t += rInt(85, 115);
  events.push({
    t, kind: "turtle",
    text: `Turtle kedua jatuh ke tangan ${teams[tur2Side].short}!`,
    kills: makeKills(tur2Side, 1),
    turtle: tur2Side,
    focus: { x: 36, y: 34, label: `${teams[tur2Side].short} kontrol objektif` },
  });

  t += rInt(95, 130);
  events.push({
    t, kind: "item",
    text: `${who(winIdx, 3)} makin kaya, item inti sudah jadi!`,
    kills: makeKills(winIdx, 1, 3),
    turret: { side: winIdx, lane: "bot", count: 1 },
    focus: { x: 80, y: 80, label: `${teams[winIdx].short} menekan bottom lane` },
  });

  t += rInt(90, 120);
  events.push({
    t, kind: "kill",
    text: `Teamfight pecah di mid lane! ${teams[winIdx].short} unggul pertukaran.`,
    kills: [...makeKills(winIdx, rInt(2, 3)), ...makeKills(loseIdx, 1)],
    turret: { side: winIdx, lane: "mid", count: 1 },
    focus: { x: 50, y: 50, label: `Teamfight besar di mid lane` },
  });

  t += rInt(100, 130);
  events.push({
    t, kind: "lord",
    text: `LORD untuk ${teams[winIdx].short}!`,
    kills: makeKills(winIdx, rInt(1, 2)),
    lord: winIdx,
    turret: { side: winIdx, lane: "mid", count: 1 },
    focus: { x: 36, y: 34, label: `${teams[winIdx].short} amankan Lord` },
  });

  t += rInt(80, 110);
  events.push({
    t, kind: "turret",
    text: `${teams[winIdx].short} meruntuhkan pertahanan base ${teams[loseIdx].short}.`,
    kills: makeKills(winIdx, 1),
    turret: { side: winIdx, lane: "bot", count: 2 },
    focus: { x: winIdx === 0 ? 80 : 20, y: winIdx === 0 ? 20 : 80, label: `${teams[winIdx].short} push base lawan` },
  });

  t += rInt(65, 95);
  const tally = [0, 0, 0, 0, 0];
  events.forEach((ev) => {
    (ev.kills || []).forEach((k) => {
      if (k.side === winIdx) tally[k.killer] += 1;
    });
  });
  const maxK = Math.max(...tally);
  const topKillers = tally
    .map((cnt, idx) => ({ cnt, idx }))
    .filter((x) => x.cnt === maxK)
    .map((x) => x.idx);
  const woKiller = maxK > 0 ? rand(topKillers) : rand([1, 2, 3]);
  const woKills = makeKills(winIdx, 3, woKiller);
  events.push({
    t, kind: "wipeout",
    text: `WIPE OUT! ${who(winIdx, woKills[0].killer)} tak terbendung!`,
    kills: woKills,
    turret: { side: winIdx, lane: "top", count: 1 },
    focus: { x: winIdx === 0 ? 84 : 16, y: winIdx === 0 ? 16 : 84, label: `Wipe Out! Peluang end game` },
  });

  t += rInt(25, 40);
  events.push({
    t, kind: "base",
    text: `${teams[winIdx].short} menghancurkan base ${teams[loseIdx].short}!`,
    focus: { x: winIdx === 0 ? 84 : 16, y: winIdx === 0 ? 16 : 84, label: `${teams[winIdx].short} memenangkan game` },
  });

  events.push({
    t, kind: "end",
    text: over
      ? `Seri selesai: ${my.short} ${series[0]} - ${series[1]} ${opp.short}.`
      : `Skor sementara: ${my.short} ${series[0]} - ${series[1]} ${opp.short}.`,
    focus: { x: winIdx === 0 ? 84 : 16, y: winIdx === 0 ? 16 : 84, label: "Pertandingan selesai" },
  });

  return {
    f, teams, winIdx, loseIdx, over, series,
    homeIsMe: f.a === S.team,
    sigCount,
    players,
    kills: [0, 0],
    gold: [1500, 1500],
    turrets: [0, 0],
    turtle: [0, 0],
    lord: [0, 0],
    turretAlive: [Array(9).fill(true), Array(9).fill(true)], // top(0-2), mid(3-5), bot(6-8)
    goldHistory: [{ t: 0, diff: 0 }],
    focus: { x: 50, y: 50, label: "Memulai pertandingan..." },
    events,
    feed: [],
    idx: 0,
    time: 0,
    speed: 1, // 0 = Pause, 1 = 1x, 2 = 2x
    done: false,
    mvp: null,
  };
}

function applyLiveEvent(sim, ev) {
  const dt = Math.max(0, ev.t - sim.time);
  sim.time = ev.t;

  // Gold pasif per detik selama jeda waktu
  if (dt > 0) {
    [0, 1].forEach((s) => {
      const baseMult = s === sim.winIdx ? 1.04 : 0.96;
      const sigMult = 1 + (sim.sigCount?.[s] || 0) * 0.01; // maks +5% kalau 5 inti pakai signature
      const mult = baseMult * sigMult;
      sim.players[s].forEach((p, i) => {
        p.gold += Math.round(dt * FARM_RATE[i] * mult);
      });
    });
  }

  // Update kill, death, assist, dan bonus gold
  (ev.kills || []).forEach((k) => {
    const def = 1 - k.side;
    sim.kills[k.side]++;
    sim.players[k.side][k.killer].k++;
    sim.players[k.side][k.killer].gold += 350;
    sim.players[def][k.victim].d++;
    k.assists.forEach((a) => {
      sim.players[k.side][a].a++;
      sim.players[k.side][a].gold += 140;
    });
  });

  if (ev.turtle !== undefined) {
    sim.turtle[ev.turtle]++;
    sim.players[ev.turtle].forEach((p) => { p.gold += 220; });
  }
  if (ev.lord !== undefined) {
    sim.lord[ev.lord]++;
    sim.players[ev.lord].forEach((p) => { p.gold += 320; });
  }
  if (ev.turret) {
    const atk = ev.turret.side, def = 1 - atk;
    const order = ev.turret.lane === "top" ? [0, 1, 2, 3, 4, 5, 6, 7, 8]
      : ev.turret.lane === "bot" ? [6, 7, 8, 3, 4, 5, 0, 1, 2]
      : [3, 4, 5, 0, 1, 2, 6, 7, 8];
    let left = ev.turret.count || 1;
    for (const ti of order) {
      if (left <= 0) break;
      if (sim.turretAlive[def][ti]) {
        sim.turretAlive[def][ti] = false;
        sim.turrets[atk]++;
        sim.players[atk].forEach((p) => { p.gold += 160; });
        left--;
      }
    }
  }

  sim.gold[0] = sim.players[0].reduce((a, p) => a + p.gold, 0);
  sim.gold[1] = sim.players[1].reduce((a, p) => a + p.gold, 0);
  sim.goldHistory.push({ t: sim.time, diff: sim.gold[0] - sim.gold[1] });
  if (ev.focus) sim.focus = ev.focus;
  sim.feed.push(ev);
}

function calcMvp(sim) {
  const s = sim.winIdx;
  let bestIdx = 0, bestVal = -999;
  sim.players[s].forEach((p, i) => {
    const val = p.k * 3 + p.a * 1.5 - p.d * 2 + p.gold / 4000;
    if (val > bestVal) {
      bestVal = val;
      bestIdx = i;
    }
  });
  return { side: s, idx: bestIdx };
}

function startLiveTimer() {
  clearInterval(timer);
  if (!liveSim || liveSim.done || liveSim.speed === 0) return;
  const ms = liveSim.speed === 2 ? 450 : 1100;
  timer = setInterval(stepLive, ms);
}

function stepLive() {
  if (!liveSim || liveSim.done) {
    clearInterval(timer);
    return;
  }
  const ev = liveSim.events[liveSim.idx++];
  if (ev) applyLiveEvent(liveSim, ev);
  if (liveSim.idx >= liveSim.events.length) {
    liveSim.done = true;
    liveSim.mvp = calcMvp(liveSim);
    clearInterval(timer);
  }
  renderLive();
}

function setLiveSpeed(speed) {
  if (!liveSim || liveSim.done) return;
  liveSim.speed = speed;
  startLiveTimer();
  renderLive();
}

function skipLive() {
  if (!liveSim || liveSim.done) return;
  clearInterval(timer);
  while (liveSim.idx < liveSim.events.length) {
    applyLiveEvent(liveSim, liveSim.events[liveSim.idx++]);
  }
  liveSim.done = true;
  liveSim.mvp = calcMvp(liveSim);
  renderLive();
}

const LS_ICONS = {
  kill: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.7 4.3a1 1 0 0 0-1.4 0L12 10.6 9.4 8 8 9.4l2.6 2.6-5.3 5.3L4 20l2.7-1.3 5.3-5.3 2.6 2.6 1.4-1.4-2.6-2.6 6.3-6.3a1 1 0 0 0 0-1.4z"/></svg>`,
  gold: `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="5" fill="none" stroke="#141928" stroke-width="1.8"/></svg>`,
  turret: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 4h3v3h2V4h4v3h2V4h3v6l-2 2v8H7v-8L5 10V4zm5 12h4v4h-4v-4z"/></svg>`,
  turtle: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 6c-4 0-7 2.5-7 6h14c0-3.5-3-6-7-6zM4 13l-2 3 2 1 1.5-2h13l1.5 2 2-1-2-3H4zm5 4l-1 3h2l1-3H9zm5 0l1 3h2l-1-3h-2z"/></svg>`,
  lord: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 18l2-10 4.5 4L12 6l2.5 6L19 8l2 10H3zm1 2h16v2H4v-2z"/></svg>`,
};
const EV_ICON = {
  start: `<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="6,4 20,12 6,20"/></svg>`,
  buff: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6L12 2z"/></svg>`,
  firstblood: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C9 7 5 10.2 5 14.5a7 7 0 0 0 14 0C19 10.2 15 7 12 2z"/></svg>`,
  turtle: LS_ICONS.turtle,
  kill: LS_ICONS.kill,
  item: LS_ICONS.gold,
  lord: LS_ICONS.lord,
  turret: LS_ICONS.turret,
  wipeout: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 2S15 5.5 13 8c-1.2 1.5-2.5 1.8-3 0-.8 1.5-3 3.5-3 6.5A6 6 0 0 0 19 14c0-4.5-3-7.5-5.5-12z"/></svg>`,
  base: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.1 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8L12 2z"/></svg>`,
  end: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z"/></svg>`,
};

const TURRET_POS = [
  // Tim kita (kiri-bawah): top(0-2), mid(3-5), bot(6-8)
  [[12, 34], [12, 54], [12, 72], [40, 60], [31, 69], [22, 78], [66, 88], [46, 88], [28, 88]],
  // Lawan (kanan-atas): top(0-2), mid(3-5), bot(6-8)
  [[34, 12], [54, 12], [72, 12], [60, 40], [69, 31], [78, 22], [88, 66], [88, 46], [88, 28]],
];

function buildMinimapSvg(sim) {
  const focus = sim.focus || { x: 50, y: 50, label: "" };

  const turretDots = [0, 1].map((s) =>
    TURRET_POS[s].map(([x, y], i) => {
      const alive = sim.turretAlive[s][i];
      if (!alive) {
        return `<circle cx="${x}" cy="${y}" r="2.2" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.22)" stroke-width="0.7"/>`;
      }
      const color = s === 0 ? "#6ea8fe" : "#f05a5a";
      return `<circle cx="${x}" cy="${y}" r="2.6" fill="${color}" stroke="#0d1220" stroke-width="0.8"/>`;
    }).join("")
  ).join("");

  const isLate = sim.time >= 480;
  const clamp = (v) => Math.max(10, Math.min(90, v));

  return `
    <div class="mm-wrap">
      <div class="mm-box">
        <svg viewBox="0 0 100 100">
          <!-- Latar peta & sungai diagonal -->
          <rect x="2" y="2" width="96" height="96" rx="8" fill="#0f1726" stroke="rgba(255,255,255,0.1)" stroke-width="1"/>
          <path d="M16 16 L84 84" stroke="rgba(56,189,248,0.18)" stroke-width="8" stroke-linecap="round"/>

          <!-- 3 Jalur Lane (Top, Mid, Bot) -->
          <path d="M12 88 L12 12 L88 12" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="3.6" stroke-linejoin="round"/>
          <path d="M12 88 L88 12" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="3.2"/>
          <path d="M12 88 L88 88 L88 12" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="3.6" stroke-linejoin="round"/>

          <!-- Area pit Turtle / Lord -->
          <circle cx="64" cy="66" r="5" fill="rgba(56,189,248,0.14)" stroke="rgba(56,189,248,0.45)" stroke-width="0.8"/>
          <circle cx="36" cy="34" r="5.5" fill="${isLate ? "rgba(245,197,66,0.18)" : "rgba(56,189,248,0.14)"}" stroke="${isLate ? "rgba(245,197,66,0.75)" : "rgba(56,189,248,0.45)"}" stroke-width="0.9"/>
          ${isLate ? `<circle cx="36" cy="34" r="2.2" fill="#f5c542"/>` : ""}

          <!-- Base kedua tim -->
          <rect x="7" y="83" width="10" height="10" rx="2.5" fill="#2563eb" stroke="#93c5fd" stroke-width="1"/>
          <rect x="83" y="7" width="10" height="10" rx="2.5" fill="#dc2626" stroke="#fca5a5" stroke-width="1"/>

          <!-- Turret -->
          ${turretDots}

          <!-- Area fokus aksi terakhir -->
          <circle cx="${focus.x}" cy="${focus.y}" r="8" class="mm-pulse"/>
          <circle cx="${clamp(focus.x - 2.6)}" cy="${clamp(focus.y + 2)}" r="2.3" fill="#6ea8fe" stroke="#fff" stroke-width="0.6"/>
          <circle cx="${clamp(focus.x + 2.6)}" cy="${clamp(focus.y - 2)}" r="2.3" fill="#f05a5a" stroke="#fff" stroke-width="0.6"/>
        </svg>
      </div>
      <div class="mm-legend">
        <span><i class="is-home"></i>${esc(sim.teams[0].short)}</span>
        <span><i class="is-away"></i>${esc(sim.teams[1].short)}</span>
        <span><i class="is-obj"></i>${isLate ? "Lord" : "Turtle"}</span>
      </div>
    </div>`;
}

function buildGoldChart(sim) {
  const pts = sim.goldHistory || [{ t: 0, diff: 0 }];
  const last = pts[pts.length - 1];
  const maxT = Math.max(60, last.t || sim.time || 60);
  const maxAbs = Math.max(2000, ...pts.map((p) => Math.abs(p.diff)));
  const W = 420, H = 130, mid = 65, padX = 10, padY = 14;

  const coords = pts.map((p) => {
    const x = padX + (p.t / maxT) * (W - padX * 2);
    const y = mid - (p.diff / maxAbs) * (mid - padY);
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  });

  const lineD = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c[0]},${c[1]}`).join(" ");
  const firstX = coords[0][0];
  const lastC = coords[coords.length - 1];
  const areaD = `${lineD} L${lastC[0]},${mid} L${firstX},${mid} Z`;

  const leadDiff = sim.gold[0] - sim.gold[1];
  const isNeg = leadDiff < 0;
  const stroke = isNeg ? "#f05a5a" : "#f5c542";
  const fill = isNeg ? "rgba(240,90,90,0.22)" : "rgba(245,197,66,0.22)";
  const leadText = leadDiff === 0
    ? "SEIMBANG"
    : `+${(Math.abs(leadDiff) / 1000).toFixed(1)}K ${esc(leadDiff > 0 ? sim.teams[0].short : sim.teams[1].short)}`;

  return `
    <div class="gc-wrap">
      <div class="gc-head">
        <span>KEUNGGULAN GOLD</span>
        <strong class="${isNeg ? "is-away" : "is-home"}">${leadText}</strong>
      </div>
      <div class="gc-chart">
        <svg viewBox="0 0 ${W} ${H}">
          <line x1="0" y1="${mid}" x2="${W}" y2="${mid}" stroke="rgba(255,255,255,0.16)" stroke-dasharray="4 4" stroke-width="1"/>
          <path d="${areaD}" fill="${fill}"/>
          <path d="${lineD}" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
          <circle cx="${lastC[0]}" cy="${lastC[1]}" r="4.2" fill="${stroke}" stroke="#141928" stroke-width="1.6"/>
        </svg>
      </div>
      <div class="gc-axis">
        <span>00:00</span>
        <span>${fmtClock(Math.round(maxT / 2))}</span>
        <span>${fmtClock(Math.round(maxT))}</span>
      </div>
    </div>`;
}

function renderLive() {
  const sim = liveSim;
  if (!sim) return;
  const myT = sim.teams[0], oppT = sim.teams[1];

  // Hitung skor seri sebelum game ini selesai (biar pemenang tidak bocor duluan)
  const preSeries = [
    sim.series[0] - (sim.winIdx === 0 ? 1 : 0),
    sim.series[1] - (sim.winIdx === 1 ? 1 : 0),
  ];
  const shownSeries = sim.done ? sim.series : preSeries;
  const gameNo = preSeries[0] + preSeries[1] + 1;

  const teamStats = (s) => `
    <div class="ls-stats">
      <div class="ls-stat-row">
        <span class="ls-stat is-kill" title="Kill">${LS_ICONS.kill}<strong>${sim.kills[s]}</strong></span>
        <span class="ls-stat is-gold" title="Total Gold">${LS_ICONS.gold}<strong>${(sim.gold[s] / 1000).toFixed(1)}K</strong></span>
      </div>
      <div class="ls-stat-row is-sub">
        <span class="ls-stat" title="Turret">${LS_ICONS.turret}${sim.turrets[s]}</span>
        <span class="ls-stat" title="Turtle">${LS_ICONS.turtle}${sim.turtle[s]}</span>
        <span class="ls-stat is-gold" title="Lord">${LS_ICONS.lord}${sim.lord[s]}</span>
      </div>
    </div>`;

  const controls = sim.done
    ? `<span class="ls-done-tag">GAME SELESAI</span>`
    : `<div class="ls-controls">
        <button class="ls-ctrl ${sim.speed === 0 ? "is-active" : ""}" data-act="live-speed" data-id="0">❚❚ Pause</button>
        <button class="ls-ctrl ${sim.speed === 1 ? "is-active" : ""}" data-act="live-speed" data-id="1">▶ 1x</button>
        <button class="ls-ctrl ${sim.speed === 2 ? "is-active" : ""}" data-act="live-speed" data-id="2">▶▶ 2x</button>
        <button class="ls-ctrl" data-act="live-skip">▶| Skip</button>
      </div>`;

  const resTag = (s) => {
    if (!sim.done) return "";
    const isWin = sim.winIdx === s;
    return `<span class="ls-result ${isWin ? "is-win" : "is-lose"}">${isWin ? "WIN" : "LOSE"}</span>`;
  };

  const scoreboard = `
    <div class="ls-head">
      <h2>Simulasi Match</h2>
      <span class="ls-badge ${sim.done ? "is-done" : ""}">${sim.done ? "SELESAI" : "LIVE SIMULASI"}</span>
    </div>
    <div class="ls-board">
      <div class="ls-team left">
        <div class="ls-logo">${avatar(myT.short, myT.logo)}</div>
        <div class="ls-team-info">
          <strong class="ls-team-name">${esc(myT.short)}</strong>
          ${teamStats(0)}
        </div>
        ${resTag(0)}
      </div>

      <div class="ls-center">
        <span class="ls-series">BO${nextMatch()?.bo || 3} • GAME ${gameNo} • ${shownSeries[0]} - ${shownSeries[1]}</span>
        <div class="ls-clock">${fmtClock(sim.time)}</div>
        ${controls}
      </div>

      <div class="ls-team right">
        ${resTag(1)}
        <div class="ls-team-info">
          <strong class="ls-team-name">${esc(oppT.short)}</strong>
          ${teamStats(1)}
        </div>
        <div class="ls-logo">${avatar(oppT.short, oppT.logo)}</div>
      </div>
    </div>`;

  const lines = sim.feed.map((ev) => {
    const kind = ev.kind || "start";
    const icon = EV_ICON[kind] || EV_ICON.start;
    return `
      <div class="lc-row is-${kind}">
        <span class="lc-time">${fmtClock(ev.t)}</span>
        <span class="lc-icon">${icon}</span>
        <span class="lc-text">${esc(ev.text)}</span>
      </div>`;
  }).join("");

  const commentary = `
    <div class="lc-card">
      <div class="lc-head">
        <h3>LIVE COMMENTARY</h3>
        <span class="muted">${sim.feed.length} event</span>
      </div>
      <div class="lc-list" id="lc-feed" aria-live="polite">${lines}</div>
    </div>`;

  const renderCell = (s, i) => {
    const p = sim.players[s][i];
    const isMvp = sim.done && sim.mvp && sim.mvp.side === s && sim.mvp.idx === i;
    const dotCls = s === 0 ? "is-home" : "is-away";
    const mvpTag = isMvp ? `<span class="sb5-mvp">MVP</span>` : "";
    return `
      <td class="sb5-player ${isMvp ? "is-mvp-cell" : ""}">
        <span class="sb5-dot ${dotCls}"></span>${esc(p.name)}
      </td>
      <td class="${isMvp ? "is-mvp-cell" : ""}">
        <div class="sb5-hero">
          ${draftImg(p.hero, heroImg(p.hero), "is-thumb")}
          <span>${esc(p.hero)}</span>
        </div>
      </td>
      <td class="sb5-num ${isMvp ? "is-mvp-cell" : ""}">${p.k}/${p.d}/${p.a}</td>
      <td class="sb5-gold ${isMvp ? "is-mvp-cell" : ""}">${mvpTag}${(p.gold / 1000).toFixed(1)}K</td>`;
  };

  const sbRows = [0, 1, 2, 3, 4].map((i) => `
    <tr>
      ${renderCell(0, i)}
      ${renderCell(1, i)}
    </tr>`).join("");

  const scoreboard5v5 = `
    <div class="sb5-card">
      <div class="sb5-head">
        <h3>5v5 LIVE SCOREBOARD</h3>
        <span class="muted">${esc(myT.short)} vs ${esc(oppT.short)}</span>
      </div>
      <div class="sb5-wrap">
        <table class="sb5-table">
          <thead>
            <tr>
              <th>PEMAIN</th>
              <th>HERO</th>
              <th class="sb5-num">K/D/A</th>
              <th class="sb5-gold sb5-split">GOLD</th>
              <th class="sb5-right-start">PEMAIN</th>
              <th>HERO</th>
              <th class="sb5-num">K/D/A</th>
              <th class="sb5-gold">GOLD</th>
            </tr>
          </thead>
          <tbody>${sbRows}</tbody>
        </table>
      </div>
    </div>`;

  // Ringkasan tambahan saat tombol "Detail Statistik" dibuka
  let detailBox = "";
  if (sim.done && sim.showDetail) {
    const mins = Math.max(1, sim.time / 60);
    const mvpP = sim.players[sim.mvp.side][sim.mvp.idx];
    const teamKills = Math.max(1, sim.kills[sim.mvp.side]);
    const kp = Math.min(100, Math.round(((mvpP.k + mvpP.a) / teamKills) * 100));
    const statRow = (label, a, b) => `
      <div class="lsd-row">
        <strong>${a}</strong>
        <span>${label}</span>
        <strong>${b}</strong>
      </div>`;

    detailBox = `
      <div class="lsd-card">
        <div class="lsd-head">
          <h4>DETAIL STATISTIK PERTANDINGAN</h4>
          <span class="lsd-mvp-info">MVP: <strong>${esc(mvpP.name)}</strong> (${esc(mvpP.hero)}) • ${mvpP.k}/${mvpP.d}/${mvpP.a} • KP ${kp}%</span>
        </div>
        <div class="lsd-grid">
          ${statRow("Total Kill", sim.kills[0], sim.kills[1])}
          ${statRow("Total Gold", `${(sim.gold[0] / 1000).toFixed(1)}K`, `${(sim.gold[1] / 1000).toFixed(1)}K`)}
          ${statRow("Gold / Menit", Math.round(sim.gold[0] / mins), Math.round(sim.gold[1] / mins))}
          ${statRow("Turret Hancur", sim.turrets[0], sim.turrets[1])}
          ${statRow("Turtle", sim.turtle[0], sim.turtle[1])}
          ${statRow("Lord", sim.lord[0], sim.lord[1])}
        </div>
      </div>`;
  }

  const after = sim.done ? `
    ${detailBox}
    <div class="ls-actions">
      <button class="ghost" data-act="live-detail">${sim.showDetail ? "Tutup Statistik" : "Detail Statistik"}</button>
      <button class="hero-btn" data-act="nav" data-id="${sim.over ? "home" : "match"}">${sim.over ? "Kembali ke Home" : "Draft game berikutnya"}</button>
    </div>` : "";

  const mapMomentum = `
    <div class="pm-card">
      <div class="pm-head">
        <h3>PETA & MOMENTUM</h3>
        <span class="pm-status"><i class="pm-dot"></i>${esc(sim.focus?.label || "Menunggu...")}</span>
      </div>
      <div class="pm-body">
        ${buildMinimapSvg(sim)}
        ${buildGoldChart(sim)}
      </div>
    </div>`;

  $("#view").innerHTML = `${scoreboard}<div class="ls-mid-grid">${mapMomentum}${commentary}</div>${scoreboard5v5}<div id="after">${after}</div>`;

  const feedEl = $("#lc-feed");
  if (feedEl) feedEl.scrollTop = feedEl.scrollHeight;
}

function isSignatureHero(player, heroName) {
  if (!player || !Array.isArray(player.signature) || !heroName) return false;
  const target = String(heroName).trim().toLowerCase();
  return player.signature.some((h) => String(h).trim().toLowerCase() === target);
}

function teamGamePower(t, pickedHeroes = []) {
  const line = starters(t);
  const baseAvg =
    line.reduce(
      (s, p, i) => s + p.ovr - (normRole(p.role) === normRole(ROLE_ORDER[i]) ? 0 : 5),
      0
    ) / 5;

  let sigBonusSum = 0;
  let offMetaPenSum = 0;

  line.forEach((p, i) => {
    const hero = pickedHeroes[i];
    const isSig = isSignatureHero(p, hero);
    if (isSig) sigBonusSum += 0.8;

    const meta = hero ? getHeroMeta(hero) : null;
    const rank = Number(meta?.rank);
    const wr = Number(meta?.win_rate);

    // Contoh: rank >= 75 (atau wr < 47) dianggap off-meta jika bukan signature
    const isOffMeta =
      hero &&
      !isSig &&
      (!meta || (Number.isFinite(rank) && rank >= 75) || (Number.isFinite(wr) && wr < 47));

    if (isOffMeta) {
      offMetaPenSum += 2.2;
    }
  });

  const cappedBonus = Math.min(sigBonusSum, 3.0);
  const cappedPen = Math.min(offMetaPenSum, 9.0);
  return baseAvg + (cappedBonus - cappedPen) / 5;
}

function playGame() {
  const f = nextMatch(), home = f.a === S.team;
  const my = me(), opp = team(home ? f.b : f.a);

  const myHeroes = [...(draft.assign || draft.mine)];
  const oppHeroes = [...draft.theirs];

  const myPow = teamGamePower(my, myHeroes);
  const oppPow = teamGamePower(opp, oppHeroes);
  const win = winGame(myPow, oppPow);

  const score = S.live || [0, 0];
  score[win ? 0 : 1]++;
  const over = Math.max(...score) === seriesTarget(f);

  if (over) {
    f.score = home ? [...score] : [score[1], score[0]];
    applyMatchdayFinance(f);
    S.fixtures.filter((x) => x.date === f.date && !x.score && x.a && x.b).forEach((x) => {
      const xNeed = seriesTarget(x);
      const s = [0, 0];
      while (Math.max(...s) < xNeed) s[winGame(power(team(x.a)), power(team(x.b))) ? 0 : 1]++;
      x.score = s;
    });
    syncPlayoffBracket();
    ensurePlayoffs();
    S.live = null;
  } else S.live = score;
  save();

  
  liveSim = createLiveSim(f, my, opp, myHeroes, oppHeroes, win, over, [...score]);
  draft = null;

  stepLive();
  startLiveTimer();
}

/* ---------- Modal Datar Serbaguna & Sistem Negosiasi Transfer ---------- */
function mkHash(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mkAvgOvr(list) {
  if (!list || !list.length) return 0;
  return list.reduce((sum, p) => sum + (Number(p.ovr) || 0), 0) / list.length;
}

function mkDaysLeft(untilDate) {
  if (!untilDate || !S?.date) return 0;
  const ms = new Date(untilDate + "T00:00:00Z") - new Date(S.date + "T00:00:00Z");
  return Math.max(0, Math.ceil(ms / 864e5));
}

function mkSeasonKey() {
  return `${String(S?.date || "2026-01-01").slice(0, 4)}-${phase()}`;
}

function mkWeekKey() {
  const d = String(S?.date || "2026-01-01");
  return `${d.slice(0, 7)}-w${Math.floor(Number(d.slice(8, 10)) / 7)}`;
}

// Konversi otomatis (aman baik jika p.price tersimpan dalam juta maupun Rupiah penuh)
function mkToJuta(val) {
  const n = Number(val) || 0;
  return n >= 1000000 ? Math.round(n / 1e6) : Math.round(n);
}

function mkFromJuta(jt, samplePrice) {
  const n = Math.max(0, Math.round(Number(jt) || 0));
  return samplePrice >= 1000000 ? n * 1e6 : n;
}

function mkFormatJt(jt) {
  return `Rp ${Number(jt).toLocaleString("id-ID")} jt`;
}

function mkEnsureNeg() {
  if (!S) return {};
  if (!S.neg || typeof S.neg !== "object") S.neg = {};
  return S.neg;
}

function mkNegState(name) {
  const store = mkEnsureNeg();
  const neg = store[name];
  if (!neg) return null;
  if (neg.status === "cooldown" && neg.until && S.date >= neg.until) {
    delete store[name];
    return null;
  }
  if (neg.status === "blocked" && neg.seasonKey && neg.seasonKey !== mkSeasonKey()) {
    delete store[name];
    return null;
  }
  return neg;
}

// Status dinamis pemain: Transfer List / Free Agent / Tersedia / Tidak Dijual
function mkPlayerStatus(p, from) {
  if (!from) {
    return { key: "free", label: "Free Agent", cls: "is-free" };
  }
  if (from.id === S.team) {
    const cur = p.transferStatus || (p.onTransferList ? "transfer" : "avail");
    if (cur === "transfer") return { key: "list", label: "Transfer List", cls: "is-list" };
    if (cur === "locked") return { key: "locked", label: "Tidak Dijual", cls: "is-locked" };
    return { key: "avail", label: "Tersedia", cls: "is-mine" };
  }
  const lineup = Array.isArray(from.lineup) && from.lineup.length
    ? from.lineup
    : from.players.slice(0, 5).map((x) => x.name);
  const isStarter = lineup.includes(p.name);
  const starters = from.players
    .filter((x) => lineup.includes(x.name))
    .sort((a, b) => b.ovr - a.ovr);
  const bench = from.players
    .filter((x) => !lineup.includes(x.name))
    .sort((a, b) => a.ovr - b.ovr);

  const topTwoNames = starters.slice(0, 2).map((x) => x.name);
  const avgTeam = mkAvgOvr(from.players);
  const sameRoleBest = Math.max(
    0,
    ...from.players
      .filter((x) => x.name !== p.name && normRole(x.role) === normRole(p.role))
      .map((x) => x.ovr)
  );

  // 2 bintang utama di starting lineup dikunci "Tidak Dijual"
  if (isStarter && topTwoNames.includes(p.name)) {
    return { key: "locked", label: "Tidak Dijual", cls: "is-locked" };
  }

  // Pemain cadangan yang surplus/OVR rendah atau cadangan terlemah masuk Transfer List
  const isWeakestBench = bench.length > 0 && bench[0].name === p.name;
  if (!isStarter && (p.ovr <= avgTeam || sameRoleBest >= p.ovr || isWeakestBench)) {
    return { key: "list", label: "Transfer List", cls: "is-list" };
  }

  return { key: "avail", label: "Tersedia", cls: "is-avail" };
}

function mkCalcAskingPrice(p, st) {
  const mvJt = Math.max(10, mkToJuta(p.price));
  const r = (mkHash(`${p.name}|ask|${mkSeasonKey()}`) % 100) / 100;
  let mult = 1.05;
  if (st.key === "free") mult = 0.88 + r * 0.14;
  else if (st.key === "list") mult = 0.82 + r * 0.18;
  else if (st.key === "avail") mult = 1.04 + r * 0.21;
  else if (st.key === "locked") mult = 1.52 + r * 0.33;
  const askJt = Math.max(10, Math.round(mvJt * mult));
  return mkFromJuta(askJt, p.price);
}

function mkEvalApproval(p, from, st) {
  const myTeam = me();
  const myAvg = mkAvgOvr(myTeam.players);
  const week = mkWeekKey();
  const tRoll = mkHash(`${p.name}|team|${week}`) % 100;
  const pRoll = mkHash(`${p.name}|player|${week}`) % 100;

  // Persetujuan tim asal
  let teamOk = true;
  let teamNote = "";
  if (!from) {
    teamOk = true;
    teamNote = "Tanpa klub — langsung masuk negosiasi pemain.";
  } else if (from.players.length <= 5) {
    teamOk = false;
    teamNote = `${from.short} hanya punya 5 pemain (batas minimum skuad).`;
  } else if (st.key === "list") {
    teamOk = true;
    teamNote = `${from.short} bersedia melepas karena masuk Transfer List.`;
  } else if (st.key === "avail") {
    const hasBackup = from.players.some(
      (x) => x.name !== p.name && normRole(x.role) === normRole(p.role)
    );
    const chance = hasBackup ? 88 : 74;
    teamOk = tRoll < chance;
    teamNote = teamOk
      ? `${from.short} terbuka mendengarkan tawaran yang sesuai.`
      : `${from.short} belum ingin melepas pemain rotasi minggu ini.`;
  } else {
    // Tidak Dijual: hanya sangat jarang mau bicara
    const fromAvg = mkAvgOvr(from.players);
    const chance = myAvg >= fromAvg + 2 ? 22 : 10;
    teamOk = tRoll < chance;
    teamNote = teamOk
      ? `${from.short} menolak di awal, namun bersedia bicara jika tawaran sangat tinggi.`
      : `${from.short} menolak melepas pemain bintang mereka.`;
  }

  // Persetujuan pemain
  let playerOk = true;
  let playerNote = "";
  if (!from) {
    playerOk = true;
    playerNote = "Tertarik bergabung dan siap membicarakan kontrak.";
  } else {
    const lineup = Array.isArray(from.lineup) ? from.lineup : [];
    const isStarter = lineup.includes(p.name);
    const fromAvg = mkAvgOvr(from.players);
    const myRoleBest = Math.max(
      0,
      ...myTeam.players
        .filter((x) => normRole(x.role) === normRole(p.role))
        .map((x) => x.ovr)
    );

    if (!isStarter) {
      playerOk = true;
      playerNote = "Pemain ingin mencari menit bermain lebih banyak.";
    } else if (p.ovr >= myRoleBest) {
      const chance = myAvg >= fromAvg - 2 ? 90 : 75;
      playerOk = pRoll < chance;
      playerNote = playerOk
        ? "Tertarik karena berpeluang langsung mengisi tim inti."
        : "Lebih memilih bertahan di tim asalnya untuk saat ini.";
    } else {
      const chance = myAvg > fromAvg + 2 ? 62 : 35;
      playerOk = pRoll < chance;
      playerNote = playerOk
        ? "Tertarik dengan proyek tim meski harus bersaing di posisi inti."
        : "Enggan pindah jika berisiko menjadi pemain cadangan.";
    }
  }

  return { teamOk, teamNote, playerOk, playerNote };
}

/* ---------- Helper Modal Datar ---------- */
let uiActiveEsc = null;

function uiGetAccent() {
  const dash = document.getElementById("dash");
  const cs = dash ? getComputedStyle(dash) : null;
  const accent = (cs?.getPropertyValue("--accent") || "").trim() || "#d99a2b";
  const accentFg = (cs?.getPropertyValue("--accent-fg") || "").trim() || "#0e0f12";
  return { accent, accentFg };
}

function uiEnsureModalRoot() {
  let root = document.getElementById("lod-modal-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "lod-modal-root";
    document.body.appendChild(root);
  }
  return root;
}

function uiCloseModal() {
  const root = document.getElementById("lod-modal-root");
  if (root) root.innerHTML = "";
  if (uiActiveEsc) {
    document.removeEventListener("keydown", uiActiveEsc);
    uiActiveEsc = null;
  }
}

function uiOpenModal({ title = "Konfirmasi", bodyHtml = "", footerHtml = "", danger = false, onClose = null, onMount = null }) {
  uiCloseModal();
  const root = uiEnsureModalRoot();
  const { accent, accentFg } = uiGetAccent();

  const finish = () => {
    uiCloseModal();
    if (typeof onClose === "function") onClose();
  };

  root.innerHTML = `
    <div class="lm-overlay" style="--accent:${esc(accent)}; --accent-fg:${esc(accentFg)};">
      <div class="lm-dialog ${danger ? "is-danger" : ""}" role="dialog" aria-modal="true">
        <div class="lm-head">
          <span class="lm-kicker">${esc(title)}</span>
          <button type="button" class="lm-close" data-lm-close aria-label="Tutup">&times;</button>
        </div>
        <div class="lm-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="lm-foot">${footerHtml}</div>` : ""}
      </div>
    </div>`;

  const overlay = root.querySelector(".lm-overlay");
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay || e.target.closest("[data-lm-close]")) finish();
  });

  uiActiveEsc = (e) => {
    if (e.key === "Escape") finish();
  };
  document.addEventListener("keydown", uiActiveEsc);

  if (typeof onMount === "function") onMount(root.querySelector(".lm-dialog"), finish);
}

function uiConfirm({
  title = "KONFIRMASI",
  headline = "Lanjutkan tindakan ini?",
  detail = "",
  confirmText = "YA, LANJUT",
  cancelText = "BATAL",
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    uiOpenModal({
      title,
      danger,
      bodyHtml: `
        <h3 class="lm-headline">${esc(headline)}</h3>
        ${detail ? `<p class="lm-text">${esc(detail)}</p>` : ""}`,
      footerHtml: `
        ${cancelText ? `<button type="button" class="lm-btn is-ghost" data-lm-cancel>${esc(cancelText)}</button>` : ""}
        <button type="button" class="lm-btn ${danger ? "is-danger" : "is-primary"}" data-lm-ok>${esc(confirmText)}</button>`,
      onClose: () => done(false),
      onMount: (dlg) => {
        dlg.querySelector("[data-lm-cancel]")?.addEventListener("click", () => {
          uiCloseModal();
          done(false);
        });
        dlg.querySelector("[data-lm-ok]")?.addEventListener("click", () => {
          uiCloseModal();
          done(true);
        });
      },
    });
  });
}

function uiAlert(message, title = "INFO") {
  return uiConfirm({
    title,
    headline: message,
    confirmText: "MENGERTI",
    cancelText: "",
  });
}

/* ---------- Alur Rekrut & Negosiasi ---------- */
function mkPlayerCardHtml(p, from, st) {
  return `
    <div class="lm-player-card">
      <div class="lm-player-av">${avatar(p.name, p.foto)}</div>
      <div class="lm-player-meta">
        <strong>${esc(p.name)}</strong>
        <span>${esc(p.role)} · OVR ${p.ovr} · ${from ? esc(from.short) : "Free Agent"}</span>
      </div>
      <span class="mk-status-tag ${st.cls}">${esc(st.label)}</span>
    </div>`;
}

function mkExecuteTransfer(player, from, offerVal) {
  const targetList = from ? from.players : S.free;
  const idx = targetList.indexOf(player);
  if (idx < 0) return;

  targetList.splice(idx, 1);
  me().players.push(player);
  delete player.onTransferList;
  delete player.transferStatus;
  recordTx(
    "expense",
    "transfer",
    from ? `Transfer ${player.name} (${from.short})` : `Rekrut Free Agent ${player.name}`,
    mkToJuta(offerVal) * 1e6
  );

  if (from) {
    from.budget = Number(((Number(from.budget) || 0) + mkToJuta(offerVal)).toFixed(2));
    const slot = Array.isArray(from.lineup) ? from.lineup.indexOf(player.name) : -1;
    if (slot >= 0) {
      const replacement = from.players.find((x) => !from.lineup.includes(x.name));
      if (replacement) from.lineup[slot] = replacement.name;
      else from.lineup.splice(slot, 1);
    }
  }

  delete mkEnsureNeg()[player.name];
  save();
}

/* ---------- Transfer AI & Tawaran Masuk ---------- */
function aiEnsureTransferState() {
  if (!S) return;
  if (!Array.isArray(S.transferLog)) S.transferLog = [];
  if (!Array.isArray(S.incomingOffers)) S.incomingOffers = [];
  if (!S.incomingCooldown || typeof S.incomingCooldown !== "object") S.incomingCooldown = {};
  if (!S.aiLastBuy || typeof S.aiLastBuy !== "object") S.aiLastBuy = {};

  const myTeam = me();
  S.incomingOffers = S.incomingOffers.filter((o) => {
    if (!o || !marketOpen()) return false;
    if (o.expiresDate && S.date > o.expiresDate) {
      S.incomingCooldown[`${o.buyerId}__${o.playerName}`] = addDays(S.date, 14);
      return false;
    }
    const p = myTeam && (myTeam.players || []).find((x) => x.name === o.playerName);
    if (!p || p.transferStatus === "locked") return false;
    return true;
  });
}

function aiMarketValJt(p) {
  const v = Number(mkToJuta(p && p.price));
  if (Number.isFinite(v) && v > 0) return Math.round(v);
  const ovr = Number(p && p.ovr) || 75;
  const age = Number(p && p.age) || 21;
  return Math.max(80, Math.round((ovr - 65) * 45 + Math.max(0, 25 - age) * 18));
}

function aiPushTransferLog(entry) {
  aiEnsureTransferState();
  S.transferLog.unshift({
    id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    date: S.date,
    season: S.season || 1,
    ...entry,
  });
  if (S.transferLog.length > 80) S.transferLog.length = 80;
}

function aiTeamCounts(teamId) {
  const curSeason = S.season || 1;
  let buys = 0;
  let sells = 0;
  let lastBuy = null;
  let lastSell = null;
  (S.transferLog || []).forEach((l) => {
    if (l.season === curSeason) {
      if (l.toId === teamId) buys += 1;
      if (l.fromId === teamId) sells += 1;
    }
    if (l.toId === teamId && (!lastBuy || l.date > lastBuy)) lastBuy = l.date;
    if (l.fromId === teamId && (!lastSell || l.date > lastSell)) lastSell = l.date;
  });
  return { buys, sells, lastBuy, lastSell };
}

function aiIsPlayerLocked(playerName) {
  const curSeason = S.season || 1;
  return (S.transferLog || []).some((l) => {
    if (l.player !== playerName) return false;
    // Pemain yang sudah pindah tidak boleh pindah/dibeli balik lagi di musim yang sama
    if (l.season === curSeason) return true;
    if (l.date && S.date < addDays(l.date, 90)) return true;
    return false;
  });
}

function aiRoleNeeds(t) {
  const roles = ["EXP", "Jungle", "Mid", "Gold", "Roam"];
  const players = t.players || [];
  const starters = [...players]
    .sort((a, b) => (Number(b.ovr) || 0) - (Number(a.ovr) || 0))
    .slice(0, 5);
  const top5Avg = starters.length
    ? starters.reduce((s, p) => s + (Number(p.ovr) || 0), 0) / starters.length
    : 75;

  const needs = [];
  roles.forEach((role) => {
    const inRole = players
      .filter((p) => normRole(p.role) === role)
      .sort((a, b) => (Number(b.ovr) || 0) - (Number(a.ovr) || 0));
    const count = inRole.length;
    const best = inRole.length ? Number(inRole[0].ovr) || 0 : 0;

    if (count === 0) {
      // Prioritas 1: role benar-benar kosong
      needs.push({ role, count, best, priority: 1, type: "empty", minOvr: 0 });
    } else if (best <= 78 || best <= top5Avg - 4) {
      // Prioritas 2: titik lemah jelas (wajib upgrade minimal +3 OVR)
      needs.push({ role, count, best, priority: 2, type: "upgrade", minOvr: best + 3 });
    } else if (count === 1 && players.length < 7) {
      // Prioritas 3: butuh cadangan murah saat skuad masih tipis
      needs.push({
        role,
        count,
        best,
        priority: 3,
        type: "backup",
        minOvr: Math.max(70, best - 6),
        maxOvr: best + 1,
      });
    }
  });

  return needs.sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : a.best - b.best));
}

function aiExecuteAiMove(buyer, player, srcTeam, feeJt) {
  const srcList = srcTeam ? srcTeam.players : S.free;
  const idx = srcList.indexOf(player);
  if (idx < 0) return false;

  srcList.splice(idx, 1);
  buyer.players.push(player);
  delete player.onTransferList;
  delete player.transferStatus;
  if (typeof mkEnsureNeg === "function") delete mkEnsureNeg()[player.name];

  buyer.budget = Number(((Number(buyer.budget) || 0) - feeJt).toFixed(2));
  if (srcTeam) {
    srcTeam.budget = Number(((Number(srcTeam.budget) || 0) + feeJt).toFixed(2));
    if (typeof fixLineupOrder === "function") fixLineupOrder(srcTeam);
  }
  if (typeof fixLineupOrder === "function") fixLineupOrder(buyer);

  S.aiLastBuy[buyer.id] = S.date;
  aiPushTransferLog({
    player: player.name,
    role: player.role,
    ovr: player.ovr,
    fromId: srcTeam ? srcTeam.id : null,
    fromShort: srcTeam ? srcTeam.short : "FREE AGENT",
    toId: buyer.id,
    toShort: buyer.short,
    feeJt: Math.round(feeJt),
    kind: srcTeam ? "ai-ai" : "ai-free",
  });
  return true;
}

function aiTryAiDeal() {
  // Jeda global antar transfer AI minimal 4 hari agar bursa tidak menumpuk
  const lastAiMove = (S.transferLog || []).find(
    (l) => l.kind === "ai-ai" || l.kind === "ai-free"
  );
  if (lastAiMove && S.date < addDays(lastAiMove.date, 4)) return false;

  const buyers = S.teams.filter((t) => {
    if (t.id === S.team) return false;
    if ((t.players || []).length >= 9) return false;
    if ((Number(t.budget) || 0) < 250) return false;
    const stats = aiTeamCounts(t.id);
    if (stats.buys >= 2) return false; // maks 2 pembelian per musim per klub
    if (stats.lastBuy && S.date < addDays(stats.lastBuy, 18)) return false;
    return aiRoleNeeds(t).length > 0;
  });
  if (!buyers.length) return false;

  const shuffled = [...buyers].sort(() => Math.random() - 0.5);
  for (const buyer of shuffled) {
    const needs = aiRoleNeeds(buyer);
    const maxSpendRatio = needs[0].type === "backup" ? 0.4 : 0.6;
    const maxSpendJt = Math.floor((Number(buyer.budget) || 0) * maxSpendRatio);

    for (const targetNeed of needs) {
      const options = [];

      // 1) Free Agent
      (S.free || []).forEach((p) => {
        if (aiIsPlayerLocked(p.name)) return;
        if (targetNeed.type !== "empty" && normRole(p.role) !== targetNeed.role) return;
        const ovr = Number(p.ovr) || 0;
        if (ovr < targetNeed.minOvr) return;
        if (targetNeed.maxOvr && ovr > targetNeed.maxOvr) return;
        const valJt = aiMarketValJt(p);
        if (valJt > maxSpendJt) return;
        options.push({ player: p, src: null, feeJt: valJt });
      });

      // 2) Klub AI lain (untuk backup hanya lirik pemain yang masuk Transfer List)
      S.teams.forEach((src) => {
        if (src.id === buyer.id || src.id === S.team) return;
        const srcStats = aiTeamCounts(src.id);
        if (srcStats.sells >= 2) return; // maks 2 penjualan per musim per klub AI
        if (srcStats.lastSell && S.date < addDays(srcStats.lastSell, 14)) return;

        const teamTopOvr = Math.max(...(src.players || []).map((x) => Number(x.ovr) || 0));

        (src.players || []).forEach((p) => {
          if (p.transferStatus === "locked") return;
          if (aiIsPlayerLocked(p.name)) return;
          if (normRole(p.role) !== targetNeed.role) return;

          const listed = Boolean(p.onTransferList || p.transferStatus === "transfer");
          if (targetNeed.type === "backup" && !listed) return;

          const ovr = Number(p.ovr) || 0;
          const minNeeded = listed && targetNeed.type === "upgrade" ? targetNeed.best + 1 : targetNeed.minOvr;
          if (ovr < minNeeded) return;
          if (targetNeed.maxOvr && ovr > targetNeed.maxOvr) return;

          const inRoleSrc = src.players
            .filter((x) => normRole(x.role) === targetNeed.role)
            .sort((a, b) => (Number(b.ovr) || 0) - (Number(a.ovr) || 0));
          const srcBest = Number(inRoleSrc[0]?.ovr) || 0;
          const srcSecond = Number(inRoleSrc[1]?.ovr) || 0;

          if (!listed) {
            if (src.players.length < 7 || inRoleSrc.length < 2) return;
            // Lindungi bintang utama tim dan starter tanpa pelapis sepadan
            if (ovr >= teamTopOvr) return;
            if (ovr >= srcBest && srcBest - srcSecond > 2) return;
          } else if (src.players.length <= 5) {
            return;
          }

          const valJt = aiMarketValJt(p);
          const mult = listed ? 0.9 + Math.random() * 0.1 : 1.1 + Math.random() * 0.15;
          const feeJt = Math.max(10, Math.round(valJt * mult));
          if (feeJt > maxSpendJt) return;
          options.push({ player: p, src, feeJt });
        });
      });

      if (!options.length) continue;
      options.sort((a, b) => (Number(b.player.ovr) || 0) - (Number(a.player.ovr) || 0));
      const pick = options[Math.floor(Math.random() * Math.min(2, options.length))];
      return aiExecuteAiMove(buyer, pick.player, pick.src, pick.feeJt);
    }
  }
  return false;
}

function aiTryCreateIncomingOffer() {
  const myTeam = me();
  if (!myTeam || (myTeam.players || []).length <= 5) return null;
  if (S.incomingOffers.length >= 2) return null;

  const candidates = (myTeam.players || []).filter(
    (p) => p.transferStatus !== "locked" && !aiIsPlayerLocked(p.name)
  );
  if (!candidates.length) return null;

  const ordered = [
    ...candidates.filter((p) => p.onTransferList || p.transferStatus === "transfer").sort(() => Math.random() - 0.5),
    ...candidates.filter((p) => !p.onTransferList && p.transferStatus !== "transfer").sort(() => Math.random() - 0.5),
  ];

  for (const p of ordered) {
    const listed = Boolean(p.onTransferList || p.transferStatus === "transfer");
    const role = normRole(p.role);
    const valJt = aiMarketValJt(p);
    const ovr = Number(p.ovr) || 0;

    const eligibleBuyers = S.teams.filter((t) => {
      if (t.id === S.team) return false;
      if ((t.players || []).length >= 9) return false;
      const stats = aiTeamCounts(t.id);
      if (stats.buys >= 2) return false;
      if (stats.lastBuy && S.date < addDays(stats.lastBuy, 18)) return false;
      if (S.incomingOffers.some((o) => o.buyerId === t.id && o.playerName === p.name)) return false;
      const cd = S.incomingCooldown[`${t.id}__${p.name}`];
      if (cd && S.date < cd) return false;

      const maxSpendJt = Math.floor((Number(t.budget) || 0) * 0.65);
      if (maxSpendJt < Math.round(valJt * 0.85)) return false;

      const needs = aiRoleNeeds(t).filter((n) => n.role === role);
      if (listed) {
        const inRole = (t.players || []).filter((x) => normRole(x.role) === role);
        const buyerBest = inRole.length ? Math.max(...inRole.map((x) => Number(x.ovr) || 0)) : 0;
        return needs.length > 0 || ovr >= buyerBest - 1;
      }
      // Jika tidak di Transfer List, AI hanya menawar pemain yang sesuai kebutuhan role
      return needs.some((n) => n.type !== "backup" && ovr >= n.minOvr);
    });

    if (!eligibleBuyers.length) continue;
    const buyer = eligibleBuyers[Math.floor(Math.random() * eligibleBuyers.length)];
    const maxSpendJt = Math.floor((Number(buyer.budget) || 0) * 0.65);

    const openRatio = listed ? 0.85 + Math.random() * 0.13 : 0.95 + Math.random() * 0.13;
    const maxRatio = listed ? 1.05 + Math.random() * 0.17 : 1.18 + Math.random() * 0.24;
    const offerJt = Math.max(10, Math.min(maxSpendJt, Math.round(valJt * openRatio)));
    const maxWillingJt = Math.max(offerJt, Math.min(maxSpendJt, Math.round(valJt * maxRatio)));

    const offer = {
      id: `in_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      playerName: p.name,
      role: p.role,
      ovr: p.ovr,
      buyerId: buyer.id,
      buyerShort: buyer.short,
      buyerName: buyer.name || buyer.short,
      offerJt,
      marketValJt: valJt,
      maxWillingJt,
      createdDate: S.date,
      expiresDate: addDays(S.date, 7 + Math.floor(Math.random() * 4)),
      stage: "initial",
      lastCounterJt: null,
    };
    S.incomingOffers.push(offer);
    return offer;
  }
  return null;
}

function aiRunDailyTransfers() {
  if (!S) return null;
  aiEnsureTransferState();
  if (!marketOpen() || S.live) return null;
  if (S.aiTransferDay === S.date) return null;
  S.aiTransferDay = S.date;

  const isPre = Boolean(RULES.leg1Start && S.date < RULES.leg1Start);
  if (Math.random() < (isPre ? 0.10 : 0.04)) aiTryAiDeal();
  if (Math.random() < (isPre ? 0.08 : 0.03)) return aiTryCreateIncomingOffer();
  return null;
}

function aiCloseOffer(offerId, cooldownDays = 21) {
  aiEnsureTransferState();
  const idx = S.incomingOffers.findIndex((o) => o.id === offerId);
  if (idx < 0) return;
  const offer = S.incomingOffers[idx];
  S.incomingOffers.splice(idx, 1);
  S.incomingCooldown[`${offer.buyerId}__${offer.playerName}`] = addDays(S.date, cooldownDays);
  save();
}

function aiCompleteSaleToAi(offer, finalFeeJt) {
  const myTeam = me();
  const buyer = team(offer.buyerId);
  if (!myTeam || !buyer) return false;
  if ((myTeam.players || []).length <= 5) {
    uiAlert("Skuad minimal 5 pemain. Rekrut pengganti dulu sebelum melepas pemain.", "BATAS SKUAD");
    return false;
  }

  const idx = myTeam.players.findIndex((p) => p.name === offer.playerName);
  if (idx < 0) return false;
  const player = myTeam.players[idx];
  const cleanFeeJt = Math.max(1, Math.round(Number(finalFeeJt) || offer.offerJt));

  myTeam.players.splice(idx, 1);
  buyer.players.push(player);
  delete player.onTransferList;
  delete player.transferStatus;
  if (typeof mkEnsureNeg === "function") delete mkEnsureNeg()[player.name];

  recordTx(
    "income",
    "transfer",
    `Penjualan ${player.name} (${buyer.short})`,
    cleanFeeJt * 1e6,
    { date: S.date }
  );
  buyer.budget = Number(((Number(buyer.budget) || 0) - cleanFeeJt).toFixed(2));

  if (typeof fixLineupOrder === "function") {
    fixLineupOrder(myTeam);
    fixLineupOrder(buyer);
  }

  aiPushTransferLog({
    player: player.name,
    role: player.role,
    ovr: player.ovr,
    fromId: myTeam.id,
    fromShort: myTeam.short,
    toId: buyer.id,
    toShort: buyer.short,
    feeJt: cleanFeeJt,
    kind: "sell-to-ai",
  });

  S.incomingOffers = S.incomingOffers.filter((o) => o.id !== offer.id);
  save();
  return true;
}

function aiFinishWithMatchCheck(title, bodyHtml, nextMatchObj = null) {
  const contBtn = nextMatchObj
    ? `<button type="button" class="lm-btn is-primary" data-ait-after-match>Lanjut ke Match</button>`
    : `<button type="button" class="lm-btn is-primary" data-lm-close>Selesai</button>`;
  uiOpenModal({
    title,
    bodyHtml,
    footerHtml: contBtn,
    onMount: (dlg) => {
      dlg.querySelector("[data-ait-after-match]")?.addEventListener("click", () => {
        if (typeof dayShowMatchModal === "function") dayShowMatchModal(nextMatchObj);
      });
    },
  });
}

function aiShowIncomingAlertModal(offer, nextMatchObj = null) {
  const myTeam = me();
  const player = myTeam && myTeam.players.find((p) => p.name === offer.playerName);
  if (!player) return;
  const st = mkPlayerStatus(player, myTeam);
  const laterLabel = nextMatchObj ? "Lanjut ke Match" : "Nanti";

  uiOpenModal({
    title: "TAWARAN TRANSFER MASUK",
    bodyHtml: `
      <h3 class="lm-headline">${esc(offer.buyerName)} tertarik merekrut ${esc(player.name)}</h3>
      ${mkPlayerCardHtml(player, myTeam, st)}
      <div class="lm-kv-list">
        <div class="lm-kv-row"><span>Klub Penawar</span><strong>${esc(offer.buyerShort)}</strong></div>
        <div class="lm-kv-row"><span>Market Value</span><strong>${esc(mkFormatJt(offer.marketValJt))}</strong></div>
        <div class="lm-kv-row"><span>Tawaran Awal</span><strong class="is-accent">${esc(mkFormatJt(offer.offerJt))}</strong></div>
        <div class="lm-kv-row"><span>Batas Waktu</span><strong>${esc(fmtDate(offer.expiresDate))}</strong></div>
      </div>
      <div class="lm-feedback is-neutral">Kamu bisa langsung <strong>Terima</strong>, <strong>Tentukan Harga Sendiri</strong>, atau <strong>Tolak</strong> di menu Bursa Transfer.</div>
    `,
    footerHtml: `
      <button type="button" class="lm-btn is-ghost" data-ait-later>${laterLabel}</button>
      <button type="button" class="lm-btn is-primary" data-ait-review>Tinjau & Nego</button>
    `,
    onMount: (dlg) => {
      dlg.querySelector("[data-ait-later]")?.addEventListener("click", () => {
        if (nextMatchObj && typeof dayShowMatchModal === "function") {
          dayShowMatchModal(nextMatchObj);
        } else {
          dlg.querySelector("[data-lm-close]")?.click();
          document.querySelector(".lm-backdrop")?.remove();
        }
      });
      dlg.querySelector("[data-ait-review]")?.addEventListener("click", () => {
        aiOpenIncomingNegotiation(offer.id, nextMatchObj);
      });
    },
  });
}

function aiOpenIncomingNegotiation(offerId, nextMatchObj = null) {
  aiEnsureTransferState();
  if (!marketOpen()) {
    uiAlert("Jendela transfer sudah ditutup untuk Leg 2.", "TRANSFER DITUTUP");
    return;
  }
  if (S.live) {
    uiAlert(`Selesaikan seri BO${nextMatch()?.bo || 3} dulu sebelum melepas pemain.`, "TRANSFER DIKUNCI");
    return;
  }

  const offer = S.incomingOffers.find((o) => o.id === offerId);
  const myTeam = me();
  const buyer = offer ? team(offer.buyerId) : null;
  const player = offer && myTeam ? myTeam.players.find((p) => p.name === offer.playerName) : null;
  if (!offer || !buyer || !player) {
    uiAlert("Tawaran sudah tidak berlaku.", "INFO");
    if (typeof dayRefreshView === "function") dayRefreshView();
    return;
  }

  const st = mkPlayerStatus(player, myTeam);
  const minSquad = myTeam.players.length <= 5;
  const sameRoleCount = myTeam.players.filter((x) => normRole(x.role) === normRole(player.role)).length;
  const daysLeft = mkDaysLeft(offer.expiresDate);
  const isCountered = offer.stage === "countered";
  const defaultAsk = Math.max(offer.offerJt + 50, Math.round(offer.marketValJt * 1.15));

  const warnHtml = minSquad
    ? `<div class="lm-feedback is-neutral" style="border-color:rgba(239,68,68,.45);color:#fca5a5;">Skuad hanya tersisa 5 pemain. Rekrut pemain baru dulu sebelum menerima penjualan.</div>`
    : sameRoleCount <= 1
    ? `<div class="lm-feedback is-neutral" style="border-color:rgba(234,179,8,.45);color:#fde68a;">Perhatian: tidak ada pelapis role <strong>${esc(player.role)}</strong> di skuadmu.</div>`
    : "";

  const counterInputHtml = !isCountered
    ? `
      <div class="ait-ask-box">
        <label class="ait-ask-label">Tentukan Harga Jualmu (dalam juta Rp)</label>
        <div class="ait-ask-row">
          <input type="number" min="1" step="10" class="ait-ask-input" data-ait-ask value="${defaultAsk}" />
          <button type="button" class="lm-btn is-ghost" data-ait-counter ${minSquad ? "disabled" : ""}>Ajukan Harga</button>
        </div>
      </div>
    `
    : `<div class="lm-feedback is-neutral">Tawaran balasan akhir dari <strong>${esc(buyer.short)}</strong> atas hargamu (${esc(mkFormatJt(offer.lastCounterJt || offer.offerJt))}).</div>`;

  uiOpenModal({
    title: isCountered ? "BALASAN TAWARAN AI" : "NEGOSIASI PENJUALAN",
    bodyHtml: `
      <h3 class="lm-headline">${esc(buyer.name || buyer.short)} menawar ${esc(player.name)}</h3>
      ${mkPlayerCardHtml(player, myTeam, st)}
      <div class="lm-kv-list">
        <div class="lm-kv-row"><span>Market Value</span><strong>${esc(mkFormatJt(offer.marketValJt))}</strong></div>
        <div class="lm-kv-row"><span>Tawaran ${esc(buyer.short)}</span><strong class="is-accent">${esc(mkFormatJt(offer.offerJt))}</strong></div>
        <div class="lm-kv-row"><span>Sisa Waktu</span><strong>${daysLeft > 0 ? `${daysLeft} hari` : "Hari terakhir"} (${esc(fmtDate(offer.expiresDate))})</strong></div>
      </div>
      ${warnHtml}
      ${counterInputHtml}
    `,
    footerHtml: `
      <button type="button" class="lm-btn is-ghost" data-ait-reject>Tolak</button>
      <button type="button" class="lm-btn is-primary" data-ait-accept ${minSquad ? "disabled" : ""}>Terima (${esc(mkFormatJt(offer.offerJt))})</button>
    `,
    onMount: (dlg) => {
      dlg.querySelector("[data-ait-accept]")?.addEventListener("click", () => {
        if (!aiCompleteSaleToAi(offer, offer.offerJt)) return;
        if (typeof dayRefreshView === "function") dayRefreshView();
        aiFinishWithMatchCheck(
          "TRANSFER SELESAI",
          `<h3 class="lm-headline">${esc(player.name)} resmi pindah ke ${esc(buyer.short)}</h3>
           <div class="lm-kv-list">
             <div class="lm-kv-row"><span>Harga Jual</span><strong class="is-accent">${esc(mkFormatJt(offer.offerJt))}</strong></div>
             <div class="lm-kv-row"><span>Budget Baru</span><strong>${esc(rupiah(me().budget))}</strong></div>
           </div>`,
          nextMatchObj
        );
      });

      dlg.querySelector("[data-ait-reject]")?.addEventListener("click", () => {
        aiCloseOffer(offer.id, 21);
        if (typeof dayRefreshView === "function") dayRefreshView();
        aiFinishWithMatchCheck(
          "TAWARAN DITOLAK",
          `<p class="lm-text">Kamu menolak tawaran <strong>${esc(buyer.short)}</strong> untuk <strong>${esc(player.name)}</strong>. Klub tersebut tidak akan menawar pemain ini lagi dalam waktu dekat.</p>`,
          nextMatchObj
        );
      });

      dlg.querySelector("[data-ait-counter]")?.addEventListener("click", () => {
        const raw = Number(dlg.querySelector("[data-ait-ask]")?.value);
        if (!Number.isFinite(raw) || raw <= 0) {
          uiAlert("Masukkan nominal harga yang valid (dalam juta).", "HARGA TIDAK VALID");
          return;
        }
        const askJt = Math.max(offer.offerJt, Math.round(raw));
        const budgetCapJt = Math.floor((Number(buyer.budget) || 0) * 0.85);

        if (askJt > budgetCapJt) {
          aiCloseOffer(offer.id, 14);
          if (typeof dayRefreshView === "function") dayRefreshView();
          aiFinishWithMatchCheck(
            "AI MUNDUR",
            `<p class="lm-text">Harga <strong>${esc(mkFormatJt(askJt))}</strong> melebihi batas anggaran transfer <strong>${esc(buyer.short)}</strong>. Negosiasi dibatalkan.</p>`,
            nextMatchObj
          );
          return;
        }

        if (askJt <= offer.maxWillingJt) {
          if (!aiCompleteSaleToAi(offer, askJt)) return;
          if (typeof dayRefreshView === "function") dayRefreshView();
          aiFinishWithMatchCheck(
            "DEAL! HARGA DISETUJUI",
            `<h3 class="lm-headline">${esc(buyer.short)} sepakat membeli ${esc(player.name)}</h3>
             <div class="lm-kv-list">
               <div class="lm-kv-row"><span>Harga Deal</span><strong class="is-accent">${esc(mkFormatJt(askJt))}</strong></div>
               <div class="lm-kv-row"><span>Budget Baru</span><strong>${esc(rupiah(me().budget))}</strong></div>
             </div>`,
            nextMatchObj
          );
          return;
        }

        if (askJt <= Math.round(offer.maxWillingJt * 1.35)) {
          const counterJt = Math.min(
            offer.maxWillingJt,
            Math.max(offer.offerJt + 20, Math.round((offer.offerJt + offer.maxWillingJt) / 2))
          );
          offer.offerJt = counterJt;
          offer.lastCounterJt = askJt;
          offer.stage = "countered";
          save();
          if (typeof dayRefreshView === "function") dayRefreshView();
          aiOpenIncomingNegotiation(offer.id, nextMatchObj);
          return;
        }

        aiCloseOffer(offer.id, 21);
        if (typeof dayRefreshView === "function") dayRefreshView();
        aiFinishWithMatchCheck(
          "AI MENARIK TAWARAN",
          `<p class="lm-text"><strong>${esc(buyer.short)}</strong> menilai harga <strong>${esc(mkFormatJt(askJt))}</strong> terlalu tinggi dan memilih mundur dari negosiasi.</p>`,
          nextMatchObj
        );
      });
    },
  });
}

function aiRenderMarketPanels() {
  aiEnsureTransferState();
  const offers = marketOpen() ? S.incomingOffers : [];
  const logs = (S.transferLog || []).slice(0, 10);

  const incomingHtml = offers.length
    ? `<div class="ait-panel is-alert">
        <div class="ait-head">
          <strong>Tawaran Masuk (${offers.length})</strong>
          <span>Atur harga jual atau tolak tawaran dari klub lain</span>
        </div>
        <div class="ait-list">
          ${offers
            .map((o) => {
              const left = mkDaysLeft(o.expiresDate);
              return `
                <div class="ait-row">
                  <div class="ait-main">
                    <strong>${esc(o.playerName)}</strong>
                    <span class="ait-muted">${esc(o.role)} · OVR ${o.ovr} · dari <strong>${esc(o.buyerShort)}</strong></span>
                  </div>
                  <div class="ait-meta">
                    <strong class="ait-fee">${esc(mkFormatJt(o.offerJt))}</strong>
                    <span class="ait-muted">MV ${esc(mkFormatJt(o.marketValJt))} · ${left > 0 ? `${left}h` : "Terakhir"}</span>
                  </div>
                  <button type="button" class="ait-btn" data-ai-offer="${esc(o.id)}">${o.stage === "countered" ? "Lihat Balasan" : "Tinjau & Nego"}</button>
                </div>
              `;
            })
            .join("")}
        </div>
      </div>`
    : "";

  const logHtml = `
    <div class="ait-panel">
      <div class="ait-head">
        <strong>Aktivitas Transfer Terbaru</strong>
        <span>Pergerakan bursa AI & penjualan klub musim ini</span>
      </div>
      ${
        logs.length
          ? `<div class="ait-list">
              ${logs
                .map(
                  (l) => `
                  <div class="ait-row is-log">
                    <div class="ait-main">
                      <strong>${esc(l.player)}</strong>
                      <span class="ait-muted">${esc(l.fromShort)} → <strong>${esc(l.toShort)}</strong> · ${esc(l.role)} (${l.ovr})</span>
                    </div>
                    <div class="ait-meta">
                      <strong class="ait-fee">${esc(mkFormatJt(l.feeJt))}</strong>
                      <span class="ait-muted">${esc(fmtDate(l.date))}</span>
                    </div>
                  </div>
                `
                )
                .join("")}
            </div>`
          : `<div class="ait-empty">Belum ada pergerakan transfer AI. Maju beberapa hari saat bursa terbuka.</div>`
      }
    </div>
  `;

  return `<div class="ait-wrap">${incomingHtml}${logHtml}</div>`;
}

document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-ai-offer]");
  if (!btn) return;
  aiOpenIncomingNegotiation(btn.dataset.aiOffer);
});

function openRecruit(name) {
  if (!marketOpen()) {
    uiAlert("Jendela transfer sudah ditutup untuk Leg 2.", "TRANSFER DITUTUP");
    return;
  }
  if (S.live) {
    uiAlert(`Selesaikan seri BO${nextMatch()?.bo || 3} yang sedang berjalan sebelum merekrut pemain.`, "TRANSFER DIKUNCI");
    return;
  }

  const from = S.teams.find((t) => t.id !== S.team && t.players.some((p) => p.name === name)) || null;
  const list = from ? from.players : S.free;
  const player = list.find((p) => p.name === name);
  if (!player) return;

  const st = mkPlayerStatus(player, from);
  const existing = mkNegState(name);

  if (existing && existing.status === "blocked") {
    uiAlert(`${name} / pihak tim menolak bernegosiasi lagi untuk sisa leg ini.`, "NEGOSIASI DITUTUP");
    return;
  }
  if (existing && existing.status === "pending") {
    const sisa = mkDaysLeft(existing.replyDate);
    uiAlert(
      `Permintaan untuk ${name} sedang menunggu jawaban dari ${from ? from.short : "pemain"}. Perkiraan balasan: ${sisa > 0 ? `${sisa} hari lagi (${fmtDate(existing.replyDate)})` : "hari ini"}.`,
      "MENUNGGU JAWABAN"
    );
    return;
  }
  if (existing && existing.status === "cooldown") {
    uiAlert(`Pihak terkait meminta waktu. Coba hubungi kembali ${fmtDate(existing.until)}.`, "COOLDOWN");
    return;
  }
  if (from && from.players.length <= 5) {
    uiAlert(`${from.short} hanya memiliki 5 pemain dan tidak dapat melepas pemain.`, "BATAS SKUAD");
    return;
  }
  if (me().budget <= 0) {
    uiAlert("Budget tim saat ini tidak mencukupi untuk merekrut pemain.", "BUDGET HABIS");
    return;
  }

  const showRequestStage = () => {
    uiOpenModal({
      title: from ? "PERMINTAAN REKRUT" : "PENDEKATAN FREE AGENT",
      bodyHtml: `
        <h3 class="lm-headline">Ajukan Rekrut ${esc(player.name)}?</h3>
        ${mkPlayerCardHtml(player, from, st)}
        <div class="lm-kv-list">
          <div class="lm-kv-row"><span>Market Value</span><strong>${esc(mkFormatJt(mkToJuta(player.price)))}</strong></div>
          <div class="lm-kv-row"><span>Budget Saat Ini</span><strong>${esc(rupiah(me().budget))}</strong></div>
        </div>
        <p class="lm-text">Kirim permintaan resmi terlebih dahulu. ${from ? `Persetujuan dari <strong>${esc(from.short)}</strong> dan pemain dibutuhkan sebelum membuka negosiasi harga.` : "Pemain tanpa klub — permintaan langsung masuk ke tahap kesepakatan kontrak."}</p>`,
      footerHtml: `
        <button type="button" class="lm-btn is-ghost" data-lm-close>Batal</button>
        <button type="button" class="lm-btn is-primary" data-lm-submit-req>Kirim Permintaan</button>`,
      onMount: (dlg) => {
        dlg.querySelector("[data-lm-submit-req]")?.addEventListener("click", () => {
          const delayDays = 1 + Math.floor(Math.random() * 3); // acak 1-3 hari
          const replyDate = addDays(S.date, delayDays);
          const ev = mkEvalApproval(player, from, st);

          mkEnsureNeg()[name] = {
            stage: "request",
            status: "pending",
            sentDate: S.date,
            replyDate,
            delayDays,
            pendingEval: ev,
            seasonKey: mkSeasonKey(),
          };
          save();

          uiOpenModal({
            title: "PERMINTAAN TERKIRIM",
            bodyHtml: `
              <h3 class="lm-headline">Menunggu Jawaban ${from ? esc(from.short) : esc(player.name)}</h3>
              ${mkPlayerCardHtml(player, from, st)}
              <div class="lm-kv-list">
                <div class="lm-kv-row"><span>Tanggal Kirim</span><strong>${esc(fmtDate(S.date))}</strong></div>
                <div class="lm-kv-row"><span>Estimasi Balasan</span><strong class="is-accent">${delayDays} hari (${esc(fmtDate(replyDate))})</strong></div>
              </div>
              <div class="lm-feedback is-neutral">Gunakan kontrol hari di sidebar (<strong>+1 HARI</strong> atau <strong>LANJUT</strong>) untuk memajukan waktu. Tanggal berhenti otomatis saat jawaban tiba atau ada pertandingan.</div>`,
            footerHtml: `<button type="button" class="lm-btn is-primary" data-lm-close>Mengerti</button>`,
            onClose: () => {
              if (typeof dayBarUpdate === "function") dayBarUpdate();
              go("market");
            },
          });
        });
      },
    });
  };

  const showSuccessStage = (offerVal) => {
    uiOpenModal({
      title: "TRANSFER BERHASIL",
      bodyHtml: `
        <h3 class="lm-headline">${esc(player.name)} Resmi Bergabung</h3>
        ${mkPlayerCardHtml(player, from, st)}
        <div class="lm-kv-list">
          <div class="lm-kv-row"><span>Nilai Kesepakatan</span><strong class="is-accent">${esc(mkFormatJt(mkToJuta(offerVal)))}</strong></div>
          <div class="lm-kv-row"><span>Sisa Budget</span><strong>${esc(rupiah(me().budget))}</strong></div>
        </div>
        <div class="lm-feedback is-ok">Pemain sudah masuk ke daftar skuad. Atur lineup inti di menu Skuad & Lineup.</div>`,
      footerHtml: `<button type="button" class="lm-btn is-primary" data-lm-done>Selesai</button>`,
      onClose: () => go("market"),
      onMount: (dlg) => {
        dlg.querySelector("[data-lm-done]")?.addEventListener("click", () => {
          uiCloseModal();
          go("market");
        });
      },
    });
  };

  const showOfferStage = (inlineErr = "") => {
    const neg = mkNegState(name);
    if (!neg || neg.status !== "open") return;

    const mvJt = Math.max(10, mkToJuta(player.price));
    const budgetJt = Math.floor(Math.max(0, Number(me().budget) || 0));
    const defaultJt = Math.min(
      budgetJt,
      Math.max(10, neg.lastOffer ? mkToJuta(neg.lastOffer) : mvJt)
    );
    const defaultSalaryJt = Math.max(
      1,
      Math.round(Number(neg.lastSalaryJt) || getExpectedSalary(player) / 1e6)
    );
    const defaultSeasons = Math.min(
      3,
      Math.max(1, Number(neg.lastSeasons) || player.contractSeasons || 2)
    );
    const patience = Math.max(0, Math.min(100, neg.patience));
    const patCls = patience >= 70 ? "is-ok" : patience >= 40 ? "is-warn" : "is-bad";
    const fbCls = neg.lastTone === "bad" ? "is-bad" : neg.lastTone === "warn" ? "is-warn" : "is-neutral";
    const isOver = neg.status !== "open";
    const counterJt = neg.counterJt ? Math.round(Number(neg.counterJt)) : 0;
    const partyLabel = from ? from.short : "Agen pemain";

    uiOpenModal({
      title: from ? "NEGOSIASI TRANSFER" : "NEGOSIASI KONTRAK",
      danger: patience <= 30,
      bodyHtml: `
        <h3 class="lm-headline">Ajukan Tawaran untuk ${esc(player.name)}</h3>
        ${mkPlayerCardHtml(player, from, st)}

        <div class="lm-patience">
          <div class="lm-patience-top">
            <span class="lm-lbl">Moral / Kesabaran Negosiasi</span>
            <strong class="lm-patience-val ${patCls}">${patience}%</strong>
          </div>
          <div class="lm-bar"><i class="${patCls}" style="width:${patience}%;"></i></div>
        </div>

        <div class="lm-offer-box">
          <label class="lm-lbl" for="lm-offer-input">${from ? "Tawaran Transfer (juta Rupiah)" : "Tawaran Biaya Kontrak (juta Rupiah)"}</label>
          <div class="lm-offer-row">
            <span class="lm-prefix">Rp</span>
            <input id="lm-offer-input" type="number" min="1" step="1" value="${defaultJt}" />
            <span class="lm-suffix">jt</span>
          </div>
          <div class="lm-presets">
            <button type="button" class="lm-chip" data-pct="0.75">-25%</button>
            <button type="button" class="lm-chip" data-pct="0.90">-10%</button>
            <button type="button" class="lm-chip" data-pct="1">Market Value</button>
            <button type="button" class="lm-chip" data-pct="1.15">+15%</button>
            <button type="button" class="lm-chip" data-pct="1.30">+30%</button>
            ${counterJt > 0 ? `<button type="button" class="lm-chip" data-set-jt="${counterJt}" style="border-color:rgba(234,179,8,.55);color:#fde68a;">Ikuti ${esc(mkFormatJt(counterJt))}</button>` : ""}
          </div>
        </div>
        <div class="lm-offer-box" style="margin-top:10px">
          <label class="lm-lbl" for="lm-salary-input">Gaji / Bulan & Durasi Kontrak</label>
          <div class="lm-offer-row">
            <span class="lm-prefix">Rp</span>
            <input id="lm-salary-input" type="number" min="1" step="1" value="${defaultSalaryJt}" />
            <span class="lm-suffix">jt/bln</span>
            <select id="lm-contract-select" style="margin-left:8px">
              <option value="1" ${defaultSeasons === 1 ? "selected" : ""}>1 thn</option>
              <option value="2" ${defaultSeasons === 2 ? "selected" : ""}>2 thn</option>
              <option value="3" ${defaultSeasons === 3 ? "selected" : ""}>3 thn</option>
            </select>
          </div>
          <div class="lm-sub" id="lm-salary-hint">Ekspektasi agen: ~Rp ${Math.round(getExpectedSalary(player) / 1e6)} jt/bln</div>
        </div>
        <div class="lm-kv-list">
          <div class="lm-kv-row"><span>Market Value</span><strong>${esc(mkFormatJt(mvJt))}</strong></div>
          ${counterJt > 0 ? `<div class="lm-kv-row"><span>Permintaan ${esc(partyLabel)}</span><strong style="color:#fde68a;">${esc(mkFormatJt(counterJt))}</strong></div>` : ""}
          <div class="lm-kv-row"><span>Budget Saat Ini</span><strong>${esc(mkFormatJt(budgetJt))}</strong></div>
          <div class="lm-kv-row"><span>Sisa Setelah Deal</span><strong id="lm-after-budget">${esc(mkFormatJt(budgetJt - defaultJt))}</strong></div>
        </div>

        ${inlineErr ? `<div class="lm-feedback is-bad">${esc(inlineErr)}</div>` : neg.lastMsg ? `<div class="lm-feedback ${fbCls}">${esc(neg.lastMsg)}</div>` : ""}`,
      footerHtml: isOver
        ? `<button type="button" class="lm-btn is-ghost" data-lm-close>Tutup</button>`
        : `
          <button type="button" class="lm-btn is-ghost" data-lm-close>Tunda</button>
          <button type="button" class="lm-btn is-primary" data-lm-send-offer>Kirim Tawaran</button>`,
      onMount: (dlg) => {
        const input = dlg.querySelector("#lm-offer-input");
        const afterEl = dlg.querySelector("#lm-after-budget");

        const updatePreview = () => {
          const val = Math.round(Number(input.value) || 0);
          const sisa = budgetJt - val;
          afterEl.textContent = mkFormatJt(sisa);
          afterEl.classList.toggle("is-bad-txt", sisa < 0);
        };

        input?.addEventListener("input", updatePreview);
        dlg.querySelectorAll("[data-pct]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const pct = Number(btn.dataset.pct);
            input.value = Math.max(1, Math.round(mvJt * pct));
            updatePreview();
          });
        });

        const salaryInput = dlg.querySelector("#lm-salary-input");
        const contractSelect = dlg.querySelector("#lm-contract-select");
        const salaryHint = dlg.querySelector("#lm-salary-hint");

        const updateSalaryHint = () => {
          if (!salaryInput || !salaryHint) return;
          const rawSal = String(salaryInput.value ?? "").trim();
          const offerSalJt = Number(rawSal);
          const expJt = Math.round(getExpectedSalary(player) / 1e6);
          if (!rawSal || !Number.isFinite(offerSalJt) || offerSalJt < 1) {
            salaryHint.textContent = `Ekspektasi: ~Rp ${expJt} jt/bln · Masukkan minimal Rp 1 jt/bln`;
            return;
          }
          const seasons = Math.min(5, Math.max(1, Number(contractSelect && contractSelect.value) || 2));
          const check = evaluateSalaryOffer(player, offerSalJt, seasons);
          salaryHint.textContent = `Ekspektasi: ~Rp ${expJt} jt/bln · Peluang ${check.chance}% (${check.reason})`;
        };

        salaryInput?.addEventListener("input", updateSalaryHint);
        contractSelect?.addEventListener("change", updateSalaryHint);
        updateSalaryHint();

        dlg.querySelector("[data-set-jt]")?.addEventListener("click", (e) => {
          const val = Math.round(Number(e.currentTarget.dataset.setJt) || 0);
          if (val > 0) {
            input.value = val;
            updatePreview();
          }
        });

        dlg.querySelector("[data-lm-send-offer]")?.addEventListener("click", () => {
          const offerJt = Math.round(Number(input.value) || 0);
          if (!offerJt || offerJt < 1) {
            showOfferStage("Masukkan nominal tawaran minimal Rp 1 jt.");
            return;
          }
          if (offerJt > budgetJt) {
            showOfferStage(`Tawaran melebihi budget tim (${mkFormatJt(budgetJt)}).`);
            return;
          }
          const rawSal = String(salaryInput?.value ?? "").trim();
          const offerSalaryJt = Number(rawSal);
          if (!rawSal || !Number.isFinite(offerSalaryJt) || offerSalaryJt < 1) {
            showOfferStage("Masukkan tawaran gaji minimal Rp 1 jt/bln.");
            return;
          }
          const contractSeasons = Math.min(5, Math.max(1, Number(contractSelect && contractSelect.value) || 2));
          const sameSalaryTerms =
            neg.salaryAgreed === true &&
            Number(neg.agreedSalaryJt) === offerSalaryJt &&
            Number(neg.agreedSeasons) === contractSeasons;

          neg.lastSalaryJt = offerSalaryJt;
          neg.lastSeasons = contractSeasons;

          const salCheck = evaluateSalaryOffer(player, offerSalaryJt, contractSeasons);
          const dealSalary = sameSalaryTerms || salCheck.accepted || (Math.random() * 100 < salCheck.chance);
          if (!dealSalary) {
            neg.salaryAgreed = false;
            const penalty = salCheck.chance <= 10 ? 25 : 15;
            neg.attempts += 1;
            neg.patience = Math.max(0, neg.patience - penalty);
            if (salCheck.chance <= 10) neg.lowballHits = (neg.lowballHits || 0) + 1;
            neg.lastOffer = mkFromJuta(offerJt, player.price);
            neg.lastTone = "bad";
            neg.lastMsg = `Gaji ditolak agen: ${salCheck.reason}. Kesabaran turun ${penalty}% (coba naikkan tawaran gaji).`;

            if (neg.patience <= 0) {
              const permanent = salCheck.chance <= 10 || neg.lowballHits >= 2;
              neg.status = permanent ? "blocked" : "cooldown";
              neg.until = permanent ? null : addDays(S.date, 7);
              save();
              uiOpenModal({
                title: "NEGOSIASI GAGAL",
                danger: true,
                bodyHtml: `
                  <h3 class="lm-headline">${permanent ? "Negosiasi Ditutup Permanen" : "Pembicaraan Terhenti"}</h3>
                  ${mkPlayerCardHtml(player, from, st)}
                  <div class="lm-feedback is-bad">${
                    permanent
                      ? `Agen ${esc(player.name)} menolak berbicara lagi selama sisa leg ini karena tawaran gaji terlalu rendah.`
                      : `Kesabaran agen ${esc(player.name)} habis. Kamu bisa mencoba bernegosiasi lagi minggu depan (${esc(fmtDate(neg.until))}).`
                  }</div>`,
                footerHtml: `<button type="button" class="lm-btn is-ghost" data-lm-close>Tutup</button>`,
                onClose: () => go("market"),
              });
              return;
            }

            save();
            showOfferStage();
            return;
          }

          neg.salaryAgreed = true;
          neg.agreedSalaryJt = offerSalaryJt;
          neg.agreedSeasons = contractSeasons;

          const offerVal = mkFromJuta(offerJt, player.price);
          const askVal = neg.askingPrice;
          const ratio = offerVal / Math.max(1, askVal);

          neg.attempts += 1;
          neg.lastOffer = offerVal;

          // Deal diterima
          if (offerVal >= askVal) {
            player.salary = Math.round(offerSalaryJt * 1000000);
            player.contractSeasons = contractSeasons;
            mkExecuteTransfer(player, from, offerVal);
            showSuccessStage(offerVal);
            return;
          }

          // Hitung angka permintaan (counter-offer) sedikit di atas batas rahasia (askVal)
        const partyLabel = from ? from.short : "Agen pemain";
        const askJt = Math.max(1, Math.ceil(mkToJuta(askVal)));
        const padPct = ratio < 0.7 ? 0.08 : ratio < 0.9 ? 0.05 : 0.03;
        const minPad = Math.max(1, Math.round(askJt * 0.02));
        let nextCounterJt = Math.max(
          askJt + minPad,
          Math.round((askJt * (1 + padPct)) / 5) * 5
        );
        // Permintaan klub tidak naik lagi saat kamu sudah menaikkan tawaran
        if (neg.counterJt && neg.counterJt > askJt) {
          nextCounterJt = Math.min(neg.counterJt, nextCounterJt);
        }
        neg.counterJt = nextCounterJt;
        const askText = mkFormatJt(nextCounterJt);

        // Evaluasi penurunan moral / kesabaran
        if (ratio < 0.7) {
          neg.patience = Math.max(0, neg.patience - 50);
          neg.lowballHits += 1;
          neg.lastTone = "bad";
          neg.lastMsg = neg.patience > 0
            ? `Tawaran terlalu rendah dan menyinggung ${partyLabel}! Mereka meminta ${askText}. Kesabaran turun 50%.`
            : "Tawaran terlalu rendah berulang kali membuat negosiasi gagal total.";
        } else if (ratio < 0.9) {
          neg.patience = Math.max(0, neg.patience - 30);
          neg.lastTone = "warn";
          neg.lastMsg = `Tawaran masih di bawah ekspektasi ${partyLabel}. Mereka meminta ${askText} — naikkan nominalnya (Kesabaran turun 30%).`;
        } else {
          neg.patience = Math.max(0, neg.patience - 15);
          neg.lastTone = "warn";
          neg.lastMsg = `Hampir sepakat! ${partyLabel} meminta ${askText} — naikkan sedikit lagi atau coba nego tipis di bawah angka itu.`;
        }

          // Jika kesabaran habis -> cooldown minggu depan atau blokir permanen
          if (neg.patience <= 0) {
            const permanent = ratio < 0.7 || neg.lowballHits >= 2;
            neg.status = permanent ? "blocked" : "cooldown";
            neg.until = permanent ? null : addDays(S.date, 7);
            save();
            uiOpenModal({
              title: "NEGOSIASI GAGAL",
              danger: true,
              bodyHtml: `
                <h3 class="lm-headline">${permanent ? "Negosiasi Ditutup Permanen" : "Pembicaraan Terhenti"}</h3>
                ${mkPlayerCardHtml(player, from, st)}
                <div class="lm-feedback is-bad">${
                  permanent
                    ? `Pihak ${from ? esc(from.short) : "pemain"} kecewa akibat tawaran terlalu rendah dan menolak berbicara lagi selama sisa leg ini.`
                    : `Kesabaran pihak ${from ? esc(from.short) : "pemain"} habis. Kamu bisa mencoba bernegosiasi lagi minggu depan (${esc(fmtDate(neg.until))}).`
                }</div>`,
              footerHtml: `<button type="button" class="lm-btn is-ghost" data-lm-close>Tutup</button>`,
              onClose: () => go("market"),
            });
            return;
          }

          save();
          showOfferStage();
        });
        updatePreview();
      },
    });
  };

  if (existing && existing.status === "open" && existing.stage === "offer") {
    showOfferStage();
  } else {
    showRequestStage();
  }
}

// Pertahankan nama buy(name) agar ACTIONS.buy tetap jalan
function buy(name) {
  openRecruit(name);
}

/* ---------- Jawaban Pending & Kontrol Hari ala EA FC ---------- */
let dayAutoTimer = null;

function mkResolvePendingReplies() {
  const store = mkEnsureNeg();
  const accepted = [];
  const rejected = [];
  let changed = false;

  for (const [name, neg] of Object.entries(store)) {
    if (!neg || neg.status !== "pending") continue;
    if (!neg.replyDate || S.date < neg.replyDate) continue;

    const from = S.teams.find((t) => t.id !== S.team && t.players.some((p) => p.name === name)) || null;
    const poolList = from ? from.players : S.free;
    const player = poolList.find((p) => p.name === name);
    if (!player) {
      delete store[name];
      changed = true;
      continue;
    }

    const st = mkPlayerStatus(player, from);
    const ev = neg.pendingEval ? { ...neg.pendingEval } : mkEvalApproval(player, from, st);

    if (!marketOpen()) {
      const closedEv = {
        teamOk: false,
        teamNote: "Jendela transfer sudah ditutup untuk Leg 2.",
        playerOk: ev.playerOk,
        playerNote: ev.playerNote,
      };
      store[name] = {
        stage: "request",
        status: "cooldown",
        until: addDays(S.date, 7),
        replyDate: S.date,
        seasonKey: mkSeasonKey(),
        lastEval: closedEv,
      };
      rejected.push({ name, player, from, st, ev: closedEv });
      changed = true;
      continue;
    }

    if (from && from.players.length <= 5) {
      ev.teamOk = false;
      ev.teamNote = `${from.short} saat ini hanya punya 5 pemain (batas minimum skuad).`;
    }

    if (ev.teamOk && ev.playerOk) {
      store[name] = {
        stage: "offer",
        status: "open",
        askingPrice: mkCalcAskingPrice(player, st),
        patience: 100,
        attempts: 0,
        lowballHits: 0,
        until: null,
        replyDate: S.date,
        seasonKey: mkSeasonKey(),
        lastMsg: from
          ? `${from.short} dan ${player.name} setuju membuka negosiasi harga.`
          : `${player.name} siap membicarakan biaya kontrak.`,
        lastTone: "neutral",
        lastOffer: null,
      };
      accepted.push({ name, player, from, st, ev });
    } else {
      store[name] = {
        stage: "request",
        status: "cooldown",
        until: addDays(S.date, 7),
        replyDate: S.date,
        seasonKey: mkSeasonKey(),
        lastEval: ev,
      };
      rejected.push({ name, player, from, st, ev });
    }
    changed = true;
  }

  if (changed) save();
  return { accepted, rejected };
}

function dayPendingCount() {
  if (!S) return 0;
  return Object.values(mkEnsureNeg()).filter((n) => n && n.status === "pending").length;
}

function dayFormatShort(dateStr) {
  if (!dateStr) return "-";
  const d = new Date(dateStr + "T00:00:00Z");
  return d.toLocaleDateString("id-ID", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function dayRefreshView() {
  if (typeof page !== "undefined" && typeof go === "function") go(page);
  dayBarUpdate();
}

function dayStopAuto() {
  if (dayAutoTimer) {
    clearTimeout(dayAutoTimer);
    dayAutoTimer = null;
  }
  dayBarUpdate();
}

function simDueAiMatches(includeDate = null) {
  let changed = false;
  let progressed = true;
  while (progressed) {
    progressed = false;
    if (syncPlayoffBracket()) changed = true;

    S.fixtures.forEach((x) => {
      if (x.score) return;
      if (!x.a || !x.b) return;
      if (x.a === S.team || x.b === S.team) return;
      const due = includeDate ? x.date <= includeDate : x.date < S.date;
      if (!due) return;

      const need = seriesTarget(x);
      const s = [0, 0];
      while (Math.max(...s) < need) {
        s[winGame(power(team(x.a)), power(team(x.b))) ? 0 : 1]++;
      }
      x.score = s;
      changed = true;
      progressed = true;
    });
  }
  if (syncPlayoffBracket()) changed = true;
  return changed;
}

function quickSimMatch() {
  const f = nextMatch();
  if (!f || S.date < f.date) {
    uiAlert("Belum ada pertandingan yang dijadwalkan hari ini.", "QUICK SIM");
    return;
  }

  const home = f.a === S.team;
  const my = me();
  const opp = team(home ? f.b : f.a);
  const myPow = power(my);
  const oppPow = power(opp);

  if (typeof timer !== "undefined") clearInterval(timer);
  if (typeof draft !== "undefined") draft = null;
  if (typeof liveSim !== "undefined") liveSim = null;

  const initScore = S.live ? [...S.live] : [0, 0];
  const score = [...initScore];
  const games = [];
  const startGame = initScore[0] + initScore[1];

  while (Math.max(...score) < seriesTarget(f)) {
    const win = winGame(myPow, oppPow);
    score[win ? 0 : 1]++;
    games.push({
      num: startGame + games.length + 1,
      win,
      score: [...score],
    });
  }

  // Simpan hasil lebih dulu supaya aman jika tab/modal ditutup
  f.score = home ? [...score] : [score[1], score[0]];
  applyMatchdayFinance(f);
  S.live = null;
  simDueAiMatches(f.date);
  ensurePlayoffs();
  save();

  const wonSeries = score[0] > score[1];
  let qsTimer = null;

  const renderSimBody = (shownCount, finished) => {
    const shownScore = shownCount === 0 ? initScore : games[shownCount - 1].score;
    const rows = games
      .slice(0, shownCount)
      .map(
        (g) => `
        <div class="lm-approval-row">
          <div>
            <span class="lm-lbl">Game ${g.num}</span>
            <small class="lm-note">Skor seri: ${g.score[0]} - ${g.score[1]}</small>
          </div>
          <span class="lm-pill ${g.win ? "is-ok" : "is-no"}">${g.win ? "MENANG" : "KALAH"}</span>
        </div>`
      )
      .join("");

    const statusHtml = finished
      ? `<div class="lm-feedback ${wonSeries ? "is-ok" : "is-bad"}"><strong>${wonSeries ? "MENANG" : "KALAH"} (${score[0]} - ${score[1]})</strong> — Skor dan klasemen liga sudah diperbarui.</div>`
      : `<div class="lm-feedback is-neutral">Menyimulasikan Game ${Math.min(shownCount + 1, startGame + games.length)}...</div>`;

    return `
      <h3 class="lm-headline">${esc(my.short)} vs ${esc(opp.short)}</h3>
      <div class="lm-kv-list">
        <div class="lm-kv-row"><span>Tanggal</span><strong>${esc(dayFormatShort(f.date))} • Leg ${f.leg}</strong></div>
        <div class="lm-kv-row"><span>Skor BO${f?.bo || 3}</span><strong class="is-accent">${shownScore[0]} - ${shownScore[1]}</strong></div>
      </div>
      <div class="lm-approval-list">${rows}</div>
      ${statusHtml}`;
  };

  uiOpenModal({
    title: "QUICK SIM MATCH",
    bodyHtml: renderSimBody(0, false),
    footerHtml: `<button type="button" class="lm-btn is-ghost" data-lm-qs-skip>Lewati Animasi</button>`,
    onMount: (dlg) => {
      const bodyEl = dlg.querySelector("h3")?.parentElement;
      const footerEl = dlg.querySelector("[data-lm-qs-skip]")?.parentElement;
      let shown = 0;

      const finish = () => {
        if (qsTimer) {
          clearTimeout(qsTimer);
          qsTimer = null;
        }
        if (bodyEl) bodyEl.innerHTML = renderSimBody(games.length, true);
        if (footerEl) {
          footerEl.innerHTML = `<button type="button" class="lm-btn is-primary" data-lm-close>Selesai</button>`;
          footerEl.querySelector("[data-lm-close]")?.addEventListener("click", () => uiCloseModal());
        }
        dayRefreshView();
      };

      const step = () => {
        shown += 1;
        if (shown >= games.length) {
          finish();
          return;
        }
        if (bodyEl) bodyEl.innerHTML = renderSimBody(shown, false);
        qsTimer = setTimeout(step, 700);
      };

      footerEl?.querySelector("[data-lm-qs-skip]")?.addEventListener("click", finish);
      qsTimer = setTimeout(step, 650);
    },
    onClose: () => {
      if (qsTimer) {
        clearTimeout(qsTimer);
        qsTimer = null;
      }
      dayRefreshView();
    },
  });
}

function dayShowMatchModal(nm) {
  const oppId = nm.a === S.team ? nm.b : nm.a;
  const opp = team(oppId);
  const myT = me();
  uiOpenModal({
    title: "HARI PERTANDINGAN",
    bodyHtml: `
      <h3 class="lm-headline">${esc(myT.short)} vs ${esc(opp ? opp.short : "Lawan")}</h3>
      <div class="lm-kv-list">
        <div class="lm-kv-row"><span>Tanggal</span><strong class="is-accent">${esc(dayFormatShort(nm.date))}</strong></div>
        <div class="lm-kv-row"><span>Format</span><strong>BO${nm?.bo || 3} • Leg ${nm.leg}</strong></div>
      </div>
      <p class="lm-text">Hari sudah berhenti di jadwal pertandingan timmu. Pilih <strong>Quick Sim</strong> untuk langsung melihat hasil atau <strong>Draft Pick</strong> untuk bermain manual.</p>`,
    footerHtml: `
      <button type="button" class="lm-btn is-ghost" data-lm-close>Nanti</button>
      <button type="button" class="lm-btn is-ghost" data-lm-quick-sim>Quick Sim</button>
      <button type="button" class="lm-btn is-primary" data-lm-go-match>Draft Pick</button>`,
    onMount: (dlg) => {
      dlg.querySelector("[data-lm-quick-sim]")?.addEventListener("click", () => {
        uiCloseModal();
        quickSimMatch();
      });
      dlg.querySelector("[data-lm-go-match]")?.addEventListener("click", () => {
        uiCloseModal();
        go("match");
      });
    },
  });
}

function dayShowRepliesModal(replies, matchToday) {
  const all = [
    ...replies.accepted.map((x) => ({ ...x, ok: true })),
    ...replies.rejected.map((x) => ({ ...x, ok: false })),
  ];

  // Kasus paling sering: tepat 1 permintaan diterima
  if (replies.accepted.length === 1 && replies.rejected.length === 0) {
    const item = replies.accepted[0];
    uiOpenModal({
      title: "PENAWARAN DITERIMA",
      bodyHtml: `
        <h3 class="lm-headline">${esc(item.player.name)} Siap Bernegosiasi</h3>
        ${mkPlayerCardHtml(item.player, item.from, item.st)}
        <div class="lm-approval-list">
          <div class="lm-approval-row">
            <div><span class="lm-lbl">Persetujuan Tim</span><small class="lm-note">${esc(item.ev.teamNote)}</small></div>
            <span class="lm-pill is-ok">SETUJU</span>
          </div>
          <div class="lm-approval-row">
            <div><span class="lm-lbl">Persetujuan Pemain</span><small class="lm-note">${esc(item.ev.playerNote)}</small></div>
            <span class="lm-pill is-ok">SETUJU</span>
          </div>
        </div>
        ${matchToday ? `<div class="lm-feedback is-warn">Hari ini juga ada jadwal pertandingan. Setelah ini kamu bisa langsung lanjut ke Draft Pick.</div>` : ""}`,
      footerHtml: `
        <button type="button" class="lm-btn is-ghost" data-lm-close>Nanti Dulu</button>
        <button type="button" class="lm-btn is-primary" data-lm-open-neg>Buka Negosiasi</button>`,
      onMount: (dlg) => {
        dlg.querySelector("[data-lm-open-neg]")?.addEventListener("click", () => {
          uiCloseModal();
          openRecruit(item.name);
        });
      },
    });
    return;
  }

  // Kasus ditolak atau beberapa jawaban masuk di tanggal yang sama
  const listHtml = all
    .map(
      (item) => `
      <div class="lm-approval-row">
        <div>
          <span class="lm-lbl">${esc(item.player.name)} • ${item.from ? esc(item.from.short) : "Free Agent"}</span>
          <small class="lm-note">${esc(!item.ev.teamOk ? item.ev.teamNote : !item.ev.playerOk ? item.ev.playerNote : "Siap membuka negosiasi harga.")}</small>
        </div>
        ${
          item.ok
            ? `<button type="button" class="lm-btn is-primary lm-btn-sm" data-lm-reply-open="${esc(item.name)}">Tawar</button>`
            : `<span class="lm-pill is-no">DITOLAK</span>`
        }
      </div>`
    )
    .join("");

  uiOpenModal({
    title: "JAWABAN TRANSFER",
    danger: replies.accepted.length === 0,
    bodyHtml: `
      <h3 class="lm-headline">${replies.accepted.length ? "Ada Jawaban Permintaan Rekrut" : "Permintaan Belum Disetujui"}</h3>
      <div class="lm-approval-list">${listHtml}</div>
      ${matchToday ? `<div class="lm-feedback is-warn">Catatan: hari ini juga ada jadwal pertandingan timmu.</div>` : ""}`,
    footerHtml: `<button type="button" class="lm-btn is-ghost" data-lm-close>Tutup</button>`,
    onMount: (dlg) => {
      dlg.querySelectorAll("[data-lm-reply-open]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const target = btn.dataset.lmReplyOpen;
          uiCloseModal();
          openRecruit(target);
        });
      });
    },
  });
}

function dayStepOnce({ silent = false } = {}) {
  const dash = document.getElementById("dash");
  if (!S || !dash || dash.hidden) {
    dayStopAuto();
    return { stopped: true, reason: "hidden" };
  }
  if (S.live) {
    dayStopAuto();
    if (!silent) uiAlert(`Selesaikan seri BO${nextMatch()?.bo || 3} yang sedang berjalan sebelum memajukan hari.`, "HARI DIKUNCI");
    return { stopped: true, reason: "live" };
  }
  if (ensurePlayoffs()) { save(); dayRefreshView(); }
  const nmBefore = nextMatch();
  if (nmBefore && S.date >= nmBefore.date) {
    dayStopAuto();
    if (!silent) dayShowMatchModal(nmBefore);
    return { stopped: true, reason: "match" };
  }

  const pfLast = S.fixtures.filter((x) => x.playoff).map((x) => x.date).sort().pop();
  const seasonEnd = pfLast && (!RULES?.end || pfLast > RULES.end) ? addDays(pfLast, 1) : RULES?.end;
  if (seasonEnd && S.date >= seasonEnd && !nmBefore) {
    dayStopAuto();
    if (simDueAiMatches(S.date)) { save(); dayRefreshView(); }
    if (!silent) {
      const gf = S.fixtures.find((x) => x.playoff === "M8");
      const champId = matchWinner(gf);
      const champ = champId ? team(champId)?.name : null;
      uiAlert(
        champ ? `Musim selesai! Juara Playoff: ${champ}.` : "Musim sudah mencapai tanggal akhir.",
        "AKHIR MUSIM"
      );
    }
    return { stopped: true, reason: "end" };
  }

  // Maju 1 hari
  S.date = addDays(S.date, 1);
  calMonth = Number(S.date.slice(5, 7)) - 1;
  applyMonthlySalary();

  // Simulasi match AI yang sudah jatuh tempo
  if (typeof simDueAiMatches === "function") simDueAiMatches();
  if (ensurePlayoffs()) simDueAiMatches();

  const replies = mkResolvePendingReplies();
  const hasReplies = replies.accepted.length > 0 || replies.rejected.length > 0;
  const newIncoming = aiRunDailyTransfers();
  const nmAfter = nextMatch();
  const isMatchDay = Boolean(nmAfter && S.date >= nmAfter.date);

  save();
  dayRefreshView();

  if (hasReplies) {
    dayStopAuto();
    dayShowRepliesModal(replies, isMatchDay ? nmAfter : null);
    return { stopped: true, reason: "reply" };
  }
  if (newIncoming) {
    dayStopAuto();
    aiShowIncomingAlertModal(newIncoming, isMatchDay ? nmAfter : null);
    return { stopped: true, reason: "incoming" };
  }
  if (isMatchDay) {
    dayStopAuto();
    dayShowMatchModal(nmAfter);
    return { stopped: true, reason: "match" };
  }
  return { stopped: false, reason: "tick" };
}

function dayToggleAuto() {
  if (dayAutoTimer) {
    dayStopAuto();
    return;
  }
  if (!S) return;
  let steps = 0;
  const maxSteps = 60;

  const tick = () => {
    steps += 1;
    const res = dayStepOnce();
    if (res.stopped) return;
    if (steps >= maxSteps) {
      dayStopAuto();
      uiAlert("Berhenti otomatis setelah memajukan 60 hari.", "SIMULASI HARI");
      return;
    }
    dayAutoTimer = setTimeout(tick, 220);
    dayBarUpdate();
  };
  tick();
}

function dayBarEnsure() {
  const aside = document.querySelector("#dash > aside");
  if (!aside) return null;
  let bar = document.getElementById("lod-day-bar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "lod-day-bar";
    bar.innerHTML = `
      <span class="ldb-kicker">KALENDER KARIER</span>
      <strong class="ldb-date"></strong>
      <span class="ldb-info"></span>
      <div class="ldb-actions">
        <button type="button" class="ldb-btn" data-ldb="step">+1 HARI</button>
        <button type="button" class="ldb-btn is-primary" data-ldb="auto">LANJUT</button>
      </div>`;
    const last = aside.lastElementChild;
    if (last && last.tagName !== "NAV") aside.insertBefore(bar, last);
    else aside.appendChild(bar);

    bar.querySelector('[data-ldb="step"]').addEventListener("click", () => {
      dayStopAuto();
      dayStepOnce();
    });
    bar.querySelector('[data-ldb="auto"]').addEventListener("click", dayToggleAuto);
  }
  return bar;
}

function dayBarUpdate() {
  if (!S) return;
  const bar = dayBarEnsure();
  if (!bar) return;

  const nm = nextMatch();
  const pending = dayPendingCount();
  const dateEl = bar.querySelector(".ldb-date");
  const infoEl = bar.querySelector(".ldb-info");
  const stepBtn = bar.querySelector('[data-ldb="step"]');
  const autoBtn = bar.querySelector('[data-ldb="auto"]');

  dateEl.textContent = dayFormatShort(S.date);

  if (S.live) {
    infoEl.textContent = `BO${nm?.bo || 3} sedang berlangsung`;
  } else if (nm) {
    const opp = team(nm.a === S.team ? nm.b : nm.a);
    const diff = mkDaysLeft(nm.date);
    infoEl.textContent = diff > 0
      ? `vs ${opp ? opp.short : "Lawan"} · ${diff}h lagi${pending ? ` · ${pending} tunggu` : ""}`
      : `HARI MATCH: vs ${opp ? opp.short : "Lawan"}`;
  } else {
    infoEl.textContent = pending ? `${pending} permintaan menunggu` : "Tidak ada match tersisa";
  }

  const running = Boolean(dayAutoTimer);
  const locked = Boolean(S.live);
  stepBtn.disabled = running || locked;
  autoBtn.disabled = locked;
  autoBtn.textContent = running ? "STOP" : "LANJUT";
  autoBtn.classList.toggle("is-stop", running);
}

/* ---------- Event ---------- */
const ACTIONS = {
  login: () => auth(false),
  register: () => auth(true),
  logout: () => {
    if (typeof dayStopAuto === "function") dayStopAuto();
    if (user && S) save(false);
    user = S = null;
    activeSlot = 1;
    localStorage.removeItem("mplfm_session");
    localStorage.removeItem("mplfm_last_page");
    screen("login");
  },
  menu: () => {
    if (typeof dayStopAuto === "function") dayStopAuto();
    if (user && S) save(false);
    localStorage.removeItem("mplfm_last_page");
    showMode();
  },
  "save-game": () => save(true),
  continue: (id) => {
    const slot = Number(id) || activeSlot || 1;
    const data = load(slotKey(slot), null);
    if (!data) return showMode();
    activeSlot = slot;
    S = data;
    store(activeSlotKey(), activeSlot);
    openDash();
    updateSaveStatus(false);
  },
  "new-slot": (id) => {
    activeSlot = Number(id) || 1;
    store(activeSlotKey(), activeSlot);
    showCoaches();
  },
  "del-slot": async (id) => {
    const slot = Number(id);
    const data = load(slotKey(slot), null);
    if (!data) return;
    const t = data.teams?.find((x) => x.id === data.team);
    const nama = t ? t.name : `Slot ${slot}`;
    const ok = await uiConfirm({
      title: "HAPUS SLOT KARIER",
      headline: `Hapus save "${nama}" di Slot ${slot}?`,
      detail: "Data tidak bisa dikembalikan.",
      confirmText: "YA, HAPUS",
      cancelText: "BATAL",
      danger: true,
    });
    if (!ok) return;
    localStorage.removeItem(slotKey(slot));
    if (Number(load(activeSlotKey(), 0)) === slot) localStorage.removeItem(activeSlotKey());
    showMode();
  },
  coaches: showCoaches,
  "back-mode": showMode,
  coach: (id) => { coachPick = COACHES.find((c) => c.id === id); showTeams(false); },
  stay: () => showTeams(false),
  move: () => showTeams(true),
  team: newCareer,
  nav: go,
  advance: () => {
    if (typeof dayToggleAuto === "function") dayToggleAuto();
    else advance();
  },
  buy,
  month: (step) => {
    calMonth = Math.max(0, Math.min(11, calMonth + Number(step)));
    go("calendar");
  },
  hero: pickHero,
  "hero-cat": (c) => { heroCat = c; go("match"); },
  "swap-slot": (idx) => {
    if (!draft) return;
    const i = Number(idx);
    if (draft.swapFrom === null) {
      draft.swapFrom = i;
    } else if (draft.swapFrom === i) {
      draft.swapFrom = null;
    } else {
      const tmp = draft.assign[draft.swapFrom];
      draft.assign[draft.swapFrom] = draft.assign[i];
      draft.assign[i] = tmp;
      draft.swapFrom = null;
    }
    go("match");
  },
  "reset-assign": () => {
    if (!draft) return;
    draft.assign = [...draft.mine];
    draft.swapFrom = null;
    go("match");
  },
  "live-speed": (val) => setLiveSpeed(Number(val)),
  "live-skip": () => skipLive(),
  "live-detail": () => {
    if (!liveSim) return;
    liveSim.showDetail = !liveSim.showDetail;
    renderLive();
  },
  play: () => {
    if (draft && draft.assign) draft.mine = [...draft.assign];
    if (draft && draft.theirSlots) draft.theirs = [...draft.theirSlots];
    playGame();
  },
};

document.addEventListener("click", (e) => {
  const button = e.target.closest("[data-act]");
  if (button) ACTIONS[button.dataset.act]?.(button.dataset.id);
});

document.addEventListener("change", (e) => {
  if (e.target.dataset.assign !== undefined) {
    const idx = Number(e.target.dataset.assign);
    const newHero = e.target.value;
    const oldHero = draft.assign[idx];
    const otherIdx = draft.assign.indexOf(newHero);
    if (otherIdx >= 0 && otherIdx !== idx) {
      draft.assign[otherIdx] = oldHero;
    }
    draft.assign[idx] = newHero;
    draft.swapFrom = null;
    go("match");
    return;
  }
  const { slot, filter: key } = e.target.dataset;
  if (key) filter[key] = e.target.value;
  else if (slot !== undefined) {
    if (S.live) {
      uiAlert(`Selesaikan seri BO${nextMatch()?.bo || 3} yang sedang berjalan sebelum mengubah lineup.`);
      go(page);
      return;
    }
    const lineup = me().lineup, other = lineup.indexOf(e.target.value);
    if (other >= 0) lineup[other] = lineup[slot]; // tukar posisi
    lineup[slot] = e.target.value;
    save();
  } else return;
  go(page);
});

$("#pass").addEventListener("keydown", (e) => { if (e.key === "Enter") auth(false); });

/* ---------- Auto-login saat refresh ---------- */
(() => {
  const savedUser = load("mplfm_session", null);
  if (!savedUser) return; // belum login, tetap di halaman login

  user = savedUser;
  migrateLegacySave();
  const savedSlot = Number(load(activeSlotKey(), 0));
  const lastPage = load("mplfm_last_page", null);

  if ([1, 2, 3].includes(savedSlot)) {
    activeSlot = savedSlot;
    S = load(slotKey(activeSlot), null);
  } else {
    S = null;
  }

  if (S) {
    openDash();
    updateSaveStatus(false);
    if (lastPage && Object.hasOwn(VIEWS, lastPage)) go(lastPage); // langsung buka menu terakhir
  } else {
    showMode();
  }
})();

window.addEventListener("beforeunload", () => {
  if (user && S) save(false);
});

/* ---------- Sinkronisasi Otomatis PLAYERS dari Google Sheets ---------- */
const PLAYERS_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQe-aEaE-qsL6xNJ5OvAzz85d_xgiojwUUjh5Olhz5tjpmqnLo4FczynHKMY0x8KK7mJP-imxCfctMJ/pub?gid=1770573440&single=true&output=csv";

async function syncPlayersFromSheet() {
  try {
    const res = await fetch(PLAYERS_CSV_URL);
    if (!res.ok) return;
    const text = await res.text();

    // Pisahkan per baris & buang baris header (baris 1)
    const rows = text.trim().split(/\r?\n/).slice(1);
    const byTeam = {};

    for (const row of rows) {
      // Ambil kolom A-F saja (abaikan kolom G rumus)
      const cols = parseCsvLine(row);
      if (cols.length < 6) continue;

      const team   = cols[0].trim().toLowerCase();
      const name   = cols[1].trim();
      const role   = cols[2].trim();
      const rawAge = cols[3].trim();
      const rawOvr = cols[4].trim();
      const age    = Number(rawAge);
      const ovr    = Number(rawOvr);
      const foto   = cols[5].trim();
      const rawSig = (cols[7] || "").trim();
      const signature = (rawSig && rawSig !== "-")
        ? rawSig.split("/").map(h => h.trim()).filter(Boolean)
        : [];

      if (
        !team || !name ||
        !rawAge || !Number.isFinite(age) || age <= 0 ||
        !rawOvr || !Number.isFinite(ovr) || ovr <= 0
      ) continue;
      if (!byTeam[team]) byTeam[team] = [];
      // Hitung harga otomatis dari OVR kalau di sheet tidak ada kolom price
      const price = Math.round(ovr * ovr * 0.12);
      byTeam[team].push({ name, role, age, ovr, foto, price, signature });
    }

    // Perbarui daftar pemain di TEAMS (data.js)
    TEAMS.forEach((t) => {
      if (byTeam[t.id] && byTeam[t.id].length > 0) {
        t.players = byTeam[t.id];
      }
    });

    // Update save karier aktif tanpa meriset transfer, gaji, dan lineup
    if (typeof S !== "undefined" && S && S.teams) {
      const sheetByName = {};
      Object.values(byTeam).flat().forEach((p) => {
        sheetByName[p.name.toLowerCase()] = p;
      });

      const existingNames = new Set();

      // Update info pemain yang sudah ada di klub mana pun (termasuk yang sudah ditransfer)
      S.teams.forEach((t) => {
        t.players.forEach((p) => {
          const key = p.name.toLowerCase();
          existingNames.add(key);
          const fresh = sheetByName[key];
          if (fresh) {
            p.role = fresh.role;
            p.age = fresh.age;
            p.ovr = fresh.ovr;
            p.foto = fresh.foto;
            p.price = fresh.price;
            p.signature = fresh.signature || [];
          }
        });
      });

      // Update juga kalau ada pemain tersebut yang sedang dilepas ke Free Agent
      (S.free || []).forEach((p) => {
        const key = p.name.toLowerCase();
        existingNames.add(key);
        const fresh = sheetByName[key];
        if (fresh) {
          p.role = fresh.role;
          p.age = fresh.age;
          p.ovr = fresh.ovr;
          p.foto = fresh.foto;
          p.price = fresh.price;
        }
      });

      // Kalau ada pemain benar-benar baru di Google Sheet, masukkan ke tim asalnya
      S.teams.forEach((t) => {
        (byTeam[t.id] || []).forEach((fresh) => {
          const key = fresh.name.toLowerCase();
          if (!existingNames.has(key)) {
            t.players.push(fresh);
            existingNames.add(key);
          }
        });
      });

      if (canAutoRefreshPage()) go(page);
    }

    console.log("Berhasil sinkronisasi PLAYERS dari Google Sheets!");
  } catch (err) {
    console.warn("Gagal ambil data Google Sheets, pakai data lokal.", err);
  }
}

syncPlayersFromSheet();

/* ---------- Sinkronisasi Otomatis FREE AGENTS dari Google Sheets ---------- */
const FREE_AGENTS_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQe-aEaE-qsL6xNJ5OvAzz85d_xgiojwUUjh5Olhz5tjpmqnLo4FczynHKMY0x8KK7mJP-imxCfctMJ/pub?gid=708190963&single=true&output=csv";

async function syncFreeAgentsFromSheet() {
  try {
    const res = await fetch(FREE_AGENTS_CSV_URL);
    if (!res.ok) return;
    const text = await res.text();

    // Pisahkan per baris & buang baris header (baris 1)
    const rows = text.trim().split(/\r?\n/).slice(1);
    const list = [];

    for (const row of rows) {
      // Ambil kolom A-E: name, role, ovr, age, price
      const cols = parseCsvLine(row);
      if (cols.length < 5) continue;

      const name     = cols[0].trim();
      const role     = cols[1].trim();
      const rawOvr   = cols[2].trim();
      const rawAge   = cols[3].trim();
      const rawPrice = cols[4].trim();
      const ovr      = Number(rawOvr);
      const age      = Number(rawAge);
      const price    = Number(rawPrice);

      if (
        !name ||
        !rawOvr || !Number.isFinite(ovr) || ovr <= 0 ||
        !rawAge || !Number.isFinite(age) || age <= 0 ||
        !rawPrice || !Number.isFinite(price) || price < 0
      ) continue;
      list.push({ name, role, ovr, age, price });
    }

    if (list.length > 0) {
      // Perbarui array FREE_AGENTS lokal
      FREE_AGENTS.length = 0;
      FREE_AGENTS.push(...list);

      // Update save karier aktif tanpa menghapus/menduplikasi pemain yang sudah direkrut
      if (typeof S !== "undefined" && S) {
        const faByName = {};
        list.forEach((p) => {
          faByName[p.name.toLowerCase()] = p;
        });

        const existingNames = new Set();

        (S.teams || []).forEach((t) => {
          t.players.forEach((p) => {
            const key = p.name.toLowerCase();
            existingNames.add(key);
            const fresh = faByName[key];
            if (fresh) {
              p.role = fresh.role;
              p.age = fresh.age;
              p.ovr = fresh.ovr;
              p.price = fresh.price;
            }
          });
        });

        S.free = S.free || [];
        S.free.forEach((p) => {
          const key = p.name.toLowerCase();
          existingNames.add(key);
          const fresh = faByName[key];
          if (fresh) {
            p.role = fresh.role;
            p.age = fresh.age;
            p.ovr = fresh.ovr;
            p.price = fresh.price;
          }
        });

        // Tambahkan jika ada Free Agent baru di Google Sheet
        list.forEach((fresh) => {
          const key = fresh.name.toLowerCase();
          if (!existingNames.has(key)) {
            S.free.push(fresh);
            existingNames.add(key);
          }
        });

        if (canAutoRefreshPage("market")) go(page);
      }
      console.log("Berhasil sinkronisasi FREE AGENTS dari Google Sheets!");
    }
  } catch (err) {
    console.warn("Gagal ambil FREE AGENTS dari Google Sheets, pakai data lokal.", err);
  }
}

syncFreeAgentsFromSheet();

/* ---------- Sinkronisasi Otomatis COACHES dari Google Sheets ---------- */
const COACHES_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQe-aEaE-qsL6xNJ5OvAzz85d_xgiojwUUjh5Olhz5tjpmqnLo4FczynHKMY0x8KK7mJP-imxCfctMJ/pub?gid=1638864647&single=true&output=csv";

async function syncCoachesFromSheet() {
  try {
    const res = await fetch(COACHES_CSV_URL);
    if (!res.ok) return;
    const text = await res.text();

    // Pisahkan per baris & buang baris header (baris 1)
    const rows = text.trim().split(/\r?\n/).slice(1);
    const list = [];

    for (const row of rows) {
      // Ambil kolom A-D: id, name, team, foto
      const cols = parseCsvLine(row);
      if (cols.length < 4) continue;

      const id   = cols[0].trim();
      const name = cols[1].trim();
      const team = cols[2].trim().toLowerCase();
      const foto = cols[3].trim();

      if (!id || !name) continue;
      list.push({ id, name, team, foto });
    }

    if (list.length > 0) {
      // Perbarui array COACHES lokal
      COACHES.length = 0;
      COACHES.push(...list);

      // Kalau sedang ada karier aktif & halaman sudah terbuka, ikut perbarui header atas
      if (canAutoRefreshPage()) {
        go(page);
      }
      console.log("Berhasil sinkronisasi COACHES dari Google Sheets!");
    }
  } catch (err) {
    console.warn("Gagal ambil COACHES dari Google Sheets, pakai data lokal.", err);
  }
}

syncCoachesFromSheet();

/* ---------- Sinkronisasi Otomatis HEROES (dengan Kategori) dari Google Sheets ---------- */
const HEROES_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQe-aEaE-qsL6xNJ5OvAzz85d_xgiojwUUjh5Olhz5tjpmqnLo4FczynHKMY0x8KK7mJP-imxCfctMJ/pub?gid=703201703&single=true&output=csv";

async function syncHeroesFromSheet() {
  try {
    const res = await fetch(HEROES_CSV_URL);
    if (!res.ok) return;
    const text = await res.text();

    // Pisahkan per baris & buang baris header (baris 1)
    const rows = text.trim().split(/\r?\n/).slice(1);
    const updated = {};
    const nextMeta = {};

    for (const row of rows) {
      // Ambil kolom A-D: name, lane, category, img
      const cols = parseCsvLine(row);
      if (cols.length < 3) continue;

      const name     = cols[0].trim();
      const laneRaw  = cols[1].trim();
      const category = cols[2].trim();
      const img      = (cols[3] || "").trim();
      if (!name || !laneRaw) continue;

      nextMeta[name] = { category, lane: laneRaw, img };

      // Dukung multi-lane pakai tanda "/" (contoh: "Mid/Gold")
      laneRaw.split("/").forEach((l) => {
        const lane = l.trim();
        if (!lane) return;
        if (!updated[lane]) updated[lane] = [];
        if (!updated[lane].includes(name)) updated[lane].push(name);
      });
    }

    if (Object.keys(updated).length > 0) {
      Object.keys(HERO_META).forEach((k) => delete HERO_META[k]);
      Object.assign(HERO_META, nextMeta);
      Object.keys(HEROES).forEach((lane) => delete HEROES[lane]);
      Object.keys(updated).forEach((lane) => {
        HEROES[lane] = updated[lane];
      });
      const dash = document.getElementById("dash");
      if (
        S &&
        dash &&
        !dash.hidden &&
        page === "match" &&
        !liveSim &&
        !document.querySelector("#lod-modal-root .lm-overlay")
      ) {
        go(page);
      }
      console.log("Berhasil sinkronisasi HEROES & kategori dari Google Sheets!");
    }
  } catch (err) {
    console.warn("Gagal ambil HEROES dari Google Sheets, pakai data lokal.", err);
  }
}

document.addEventListener("input", (e) => {
  if (!e.target.matches("[data-mk-search]")) return;
  filter.search = e.target.value;
  const q = filter.search.trim().toLowerCase();
  const rows = document.querySelectorAll("#dash #view tr[data-mk-row]");
  let shown = 0;

  rows.forEach((row) => {
    const ok = !q || (row.dataset.mkName || "").includes(q);
    row.hidden = !ok;
    if (ok) shown++;
  });

  const emptyRow = document.querySelector("#dash #view tr[data-mk-empty]");
  if (emptyRow) emptyRow.hidden = !rows.length || shown > 0;
});

document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-sq-tlist]");
  if (!btn || !S) return;

  const name = btn.dataset.sqTlist;
  const myTeam = me();
  const p = myTeam && myTeam.players.find((x) => x.name === name);
  if (!p) return;

  p.onTransferList = !p.onTransferList;
  p.transferStatus = p.onTransferList ? "transfer" : "avail";
  save();
  go(page);
});

document.addEventListener("change", async (e) => {
  const sel = e.target.closest("[data-sq-status]");
  if (!sel || !S) return;

  const name = sel.dataset.sqStatus;
  const val = sel.value;
  const myTeam = me();
  const p = myTeam && myTeam.players.find((x) => x.name === name);
  if (!p) return;

  if (val === "release") {
    if (S.live) {
      uiAlert(`Selesaikan seri BO${nextMatch()?.bo || 3} yang sedang berjalan sebelum melepas pemain.`, "SKUAD DIKUNCI");
      go(page);
      return;
    }
    if (myTeam.players.length <= 5) {
      uiAlert("Skuad minimal harus memiliki 5 pemain sebelum melepas pemain ke Free Agent.", "SKUAD TERBATAS");
      go(page);
      return;
    }
    const ok = await uiConfirm({
      title: "LEPAS PEMAIN",
      headline: `Keluarkan ${name} ke Free Agent?`,
      detail: "Pemain akan meninggalkan skuad dan bisa direkrut tim lain.",
      confirmText: "YA, KELUARKAN",
      cancelText: "BATAL",
      danger: true,
    });
    if (!ok) {
      go(page);
      return;
    }
    const idx = myTeam.players.findIndex((x) => x.name === name);
    if (idx !== -1 && myTeam.players.length > 5 && !S.live) {
      const [released] = myTeam.players.splice(idx, 1);
      delete released.onTransferList;
      delete released.transferStatus;
      myTeam.lineup = myTeam.lineup.filter((n) => n !== name);
      S.free = S.free || [];
      if (!S.free.some((x) => x.name === released.name)) {
        S.free.push(released);
      }
      save();
      go(page);
    }
    return;
  }

  p.transferStatus = val;
  p.onTransferList = val === "transfer";
  save();
  go(page);
});

syncHeroesFromSheet();