/* ============ DATABASE GAME (data contoh, silakan edit) ============
 TAMBAH TIM    : tambah objek di TEAMS. id harus unik. Jumlah tim bebas, jadwal dibuat otomatis.
 TAMBAH PEMAIN : P("Nama", "Role", OVR, umur, harga_juta) di dalam players / FREE_AGENTS.
                 Nama harus unik (dipakai sebagai ID dan nama file foto).
                 Role: EXP, Jungle, Mid, Gold, Roam.
 TAMBAH COACH  : tambah objek di COACHES, "team" = id tim asal.
 ATURAN LIGA   : ubah RULES. Transfer terbuka selama tanggal < leg2Start.
 ASET          : assets/teams/<id>.png, assets/players/<nama>.png, assets/coaches/<id>.png
 Setelah mengubah data, mulai karier baru agar perubahan roster/budget terpakai.
==================================================================== */
const RULES = {
  start: "2027-01-01",
  leg1Start: "2027-03-05", // Jumat pertama Maret (kickoff langsung)
  leg2Start: "2027-04-05", // Senin setelah Leg 1 selesai -> nextFriday() mulai Jum, 9 Apr
  end: "2027-05-31",       // Sudah cukup menampung Playoff di 26–30 Mei
};
const ROLES = ["EXP", "Jungle", "Mid", "Gold", "Roam"];

const P = (name, role, ovr, age, price) =>
  ({ name, role, ovr, age, price, foto: `assets/players/${name}.png` });

// 5 pemain pertama = inti awal, sisanya cadangan
const TEAMS = [
  {
    id: "rrq", name: "RRQ Hoshi", short: "RRQ", budget: 3500, logo: "assets/teams/rrq.png",
    players: [
      { name: "Arthur", role: "Gold Laner", age: 22, ovr: 87, foto: "assets/players/arthur.png" },
      { name: "Joshuaa", role: "EXP Laner", age: 21, ovr: 82, foto: "assets/players/joshuaa.png" },
      { name: "Hajirin", role: "Mid Laner", age: 20, ovr: 83, foto: "assets/players/hajirin.png" },
      { name: "Faviannn", role: "Jungler", age: 20, ovr: 85, foto: "assets/players/faviannn.png" },
      { name: "Said", role: "Roamer", age: 20, ovr: 82, foto: "assets/players/said.png" },
      { name: "Habil", role: "Gold Laner", age: 18, ovr: 76, foto: "assets/players/habil.png" },
      { name: "Clayy", role: "Mid Laner", age: 18, ovr: 76, foto: "assets/players/clayy.png" },
      { name: "Demonkite", role: "Jungler", age: 18, ovr: 76, foto: "assets/players/demonkite.png" },
      { name: "Excellent99", role: "Roamer", age: 18, ovr: 76, foto: "assets/players/Excellent99.png" }
    ]
  },
  {
    id: "evos", name: "EVOS", short: "EVOS", budget: 3400, logo: "assets/teams/evos.png",
    players: [
      { name: "Erlan", role: "Gold Laner", age: 24, ovr: 84, foto: "assets/players/erlan.png" },
      { name: "Rendyy", role: "EXP Laner", age: 23, ovr: 81, foto: "assets/players/rendyy.png" },
      { name: "Ryzaa", role: "Mid Laner", age: 22, ovr: 82, foto: "assets/players/ryzaa.png" },
      { name: "Alberttt", role: "Jungler", age: 20, ovr: 84, foto: "assets/players/alberttt.png" },
      { name: "Muezza", role: "Roamer", age: 23, ovr: 81, foto: "assets/players/muezza.png" },
      { name: "Vell", role: "EXP Laner", age: 19, ovr: 77, foto: "assets/players/vell.png" },
      { name: "EgaTzy", role: "Roamer", age: 23, ovr: 81, foto: "assets/players/egatzy.png" }
    ]
  },
  {
    id: "onic", name: "ONIC", short: "ONIC", budget: 3600, logo: "assets/teams/onic.png",
    players: [
      { name: "Kelra", role: "Gold Laner", age: 24, ovr: 86, foto: "assets/players/kelra.png" },
      { name: "Lutpiii", role: "EXP Laner", age: 20, ovr: 83, foto: "assets/players/lutpiii.png" },
      { name: "Sanz", role: "Mid Laner", age: 22, ovr: 88, foto: "assets/players/sanz.png" },
      { name: "Kairi", role: "Jungler", age: 19, ovr: 90, foto: "assets/players/kairi.png" },
      { name: "Kiboy", role: "Roamer", age: 22, ovr: 87, foto: "assets/players/kiboy.png" },
      { name: "Killuaa", role: "Mid Laner", age: 21, ovr: 85, foto: "assets/players/killuaa.png" },
      { name: "SamueL", role: "Roamer", age: 22, ovr: 87, foto: "assets/players/samuel.png" }
    ]
  },
  {
    id: "tlid", name: "Team Liquid ID", short: "TLID", budget: 3300, logo: "assets/teams/tlid.png",
    players: [
      { name: "Keven", role: "Gold Laner", age: 20, ovr: 86, foto: "assets/players/keven.png" },
      { name: "Aran", role: "EXP Laner", age: 21, ovr: 84, foto: "assets/players/aran.png" },
      { name: "Drichel", role: "Mid Laner", age: 20, ovr: 83, foto: "assets/players/drichel.png" },
      { name: "Kevin", role: "Jungler", age: 19, ovr: 86, foto: "assets/players/kevin.png" },
      { name: "Lyoni", role: "Roamer", age: 21, ovr: 84, foto: "assets/players/lyoni.png" },
      { name: "Anaver", role: "Mid Laner", age: 22, ovr: 81, foto: "assets/players/anaver.png" }
    ]
  },
  {
    id: "btr", name: "Bigetron By Vitality", short: "BTR", budget: 3100, logo: "assets/teams/btr.png",
    players: [
      { name: "Emann", role: "Gold Laner", age: 22, ovr: 86, foto: "assets/players/emann.png" },
      { name: "Shogun", role: "EXP Laner", age: 21, ovr: 82, foto: "assets/players/shogun.png" },
      { name: "Morenoo", role: "Mid Laner", age: 20, ovr: 83, foto: "assets/players/morenoo.png" },
      { name: "Nnael", role: "Jungler", age: 19, ovr: 84, foto: "assets/players/nnael.png" },
      { name: "Finn", role: "Roamer", age: 20, ovr: 76, foto: "assets/players/finn.png" }
    ]
  },
  {
    id: "geek", name: "Geek Fam ID", short: "GEEK", budget: 2700, logo: "assets/teams/geek.png",
    players: [
      { name: "KennzyySkie", role: "Gold Laner", age: 21, ovr: 81, foto: "assets/players/kennzyyskie.png" },
      { name: "MarceL", role: "EXP Laner", age: 20, ovr: 79, foto: "assets/players/marcel.png" },
      { name: "Aboy", role: "Mid Laner", age: 21, ovr: 82, foto: "assets/players/aboy.png" },
      { name: "Maykids", role: "Jungler", age: 21, ovr: 80, foto: "assets/players/maykids.png" },
      { name: "Frenzyy", role: "Roamer", age: 25, ovr: 85, foto: "assets/players/frenzyy.png" },
      { name: "Febrii", role: "EXP Laner", age: 20, ovr: 75, foto: "assets/players/febrii.png" },
      { name: "Nazara", role: "Jungler", age: 21, ovr: 80, foto: "assets/players/nazara.png" }
    ]
  },
  {
    id: "ae", name: "Alter Ego", short: "AE", budget: 2900, logo: "assets/teams/ae.png",
    players: [
      { name: "Dingarai", role: "Gold Laner", age: 21, ovr: 80, foto: "assets/players/dingarai.png" },
      { name: "Nino", role: "EXP Laner", age: 21, ovr: 83, foto: "assets/players/nino.png" },
      { name: "Dalvin", role: "Mid Laner", age: 20, ovr: 80, foto: "assets/players/dalvin.png" },
      { name: "Affan", role: "Jungler", age: 20, ovr: 81, foto: "assets/players/affan.png" },
      { name: "Alexander", role: "Roamer", age: 21, ovr: 79, foto: "assets/players/alexander.png" },
      { name: "Ivann", role: "Roamer", age: 23, ovr: 78, foto: "assets/players/ivann.png" },
      { name: "Reyy", role: "Jungler", age: 20, ovr: 81, foto: "assets/players/reyy.png" },
      { name: "Halim", role: "Mid Laner", age: 20, ovr: 80, foto: "assets/players/halim.png" }
    ]
  },
  {
    id: "dewa", name: "Dewa United", short: "DEWA", budget: 2600, logo: "assets/teams/dewa.png",
    players: [
      { name: "Maybeee", role: "Gold Laner", age: 26, ovr: 80, foto: "assets/players/maybeee.png" },
      { name: "QINN", role: "EXP Laner", age: 21, ovr: 79, foto: "assets/players/qinn.png" },
      { name: "Octa", role: "Mid Laner", age: 21, ovr: 81, foto: "assets/players/octa.png" },
      { name: "Hazel", role: "Jungler", age: 20, ovr: 80, foto: "assets/players/hazel.png" },
      { name: "Shane", role: "Roamer", age: 22, ovr: 78, foto: "assets/players/shane.png" },
      { name: "Itoshi Kesu", role: "Roamer", age: 19, ovr: 75, foto: "assets/players/kesu.png" }
    ]
  },
  {
    id: "navi", name: "Natus Vincere", short: "NAVI", budget: 2400, logo: "assets/teams/navi.png",
    players: [
      { name: "Zeonn", role: "Gold Laner", age: 22, ovr: 79, foto: "assets/players/zeonn.png" },
      { name: "Karss", role: "EXP Laner", age: 20, ovr: 78, foto: "assets/players/karss.png" },
      { name: "Jiizee", role: "Mid Laner", age: 21, ovr: 79, foto: "assets/players/jiizee.png" },
      { name: "Joshua", role: "Jungler", age: 20, ovr: 78, foto: "assets/players/joshua.png" },
      { name: "Aprho", role: "Roamer", age: 21, ovr: 79, foto: "assets/players/aprho.png" },
      { name: "Febbb", role: "EXP Laner", age: 20, ovr: 78, foto: "assets/players/febbb.png" },
      { name: "Andoryuuu", role: "Jungler", age: 19, ovr: 74, foto: "assets/players/ndoryuuu.png" }
    ]
  }
];

const FREE_AGENTS = [
  P("Rookie Bima", "EXP", 74, 17, 250), P("Rookie Arya", "Jungle", 79, 18, 480),
  P("Veteran Dion", "Mid", 81, 27, 520), P("Rookie Fajar", "Gold", 77, 17, 390),
  P("Veteran Eka", "Roam", 83, 28, 600), P("Import Rafa", "Gold", 90, 23, 1600),
];

const COACHES = [
  { id: "ADI", name: "Coach ADI",    team: "rrq",  foto: "assets/coaches/adi.png" },
  { id: "ALDO",   name: "Coach ALDO",   team: "evos", foto: "assets/coaches/aldo.png" },
  { id: "CW",      name: "Coach CW",         team: "onic", foto: "assets/coaches/cw.png" },
  { id: "HONJAW",    name: "Coach HANJAW",team: "tlid", foto: "assets/coaches/honjaw.png" },
  { id: "KDOT",     name: "Coach KDOT",        team: "btr",  foto: "assets/coaches/kdot.png" },
  { id: "ERPANG",  name: "Coach ERPANG",     team: "geek", foto: "assets/coaches/erpang.png" },
  { id: "XEPHER",   name: "Coach XEPHER",      team: "ae",   foto: "assets/coaches/xepher.png" },
  { id: "RIGHT",    name: "Coach RIGHT",       team: "dewa", foto: "assets/coaches/right.png" },
  { id: "YNOT",      name: "Coach YNOT",        team: "navi",  foto: "assets/coaches/ynot.png" }
];

// Minimal 4 hero per role agar draft + ban tidak kehabisan
const HEROES = {
  EXP: ["Yu Zhong", "Arlott", "Phoveus", "Terizla"],
  Jungle: ["Ling", "Fanny", "Hayabusa", "Fredrinn"],
  Mid: ["Valentina", "Pharsa", "Yve", "Kagura"],
  Gold: ["Beatrix", "Claude", "Brody", "Harith"],
  Roam: ["Chou", "Khufra", "Tigreal", "Mathilda"],
};
