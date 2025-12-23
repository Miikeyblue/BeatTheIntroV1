// Beat The Intro (Family Edition)
// Loads tracks from songs.json and round packs from rounds.json
// Add your audio clips to: assets/tracks/  (filenames in song_filenames.txt)

const $ = (id) => document.getElementById(id);

const state = {
  tracks: [],
  rounds: [],
  introLen: 3,
  scoringMode: "any", // any=1pt, both=2pt
  questionCount: 20,
  pack: null,
  queue: [],
  usedIds: new Set(),
  current: null,
  teams: [],
  scores: {},
  audio: new Audio(),
  timer: null,
  timerStart: 0,
  timerDurMs: 0,
};

// ===== SFX (generated in browser) =====
let audioCtx;
function ensureCtx(){
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}
function beep(f = 880, ms = 120, type = "sine", gain = 0.04) {
  const ctx = ensureCtx();
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = f;
  g.gain.value = gain;
  o.connect(g); g.connect(ctx.destination);
  o.start();
  setTimeout(() => { try{ o.stop(); }catch{} }, ms);
}
function sfxCorrect(){ beep(880, 110); setTimeout(()=>beep(1320, 140), 120); }
function sfxWrong(){ beep(220, 220, "square", 0.05); }
function sfxCountdown(){
  beep(880, 80); setTimeout(()=>beep(880, 80), 250); setTimeout(()=>beep(880, 80), 500);
}
function sfxTime(){
  beep(196, 260, "sawtooth", 0.04); setTimeout(()=>beep(196, 260, "sawtooth", 0.04), 280);
}

// ===== Helpers =====
function shuffle(arr){
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function setSegmentActive(containerId, value, attr){
  const wrap = $(containerId);
  [...wrap.querySelectorAll("button")].forEach(b => {
    b.classList.toggle("active", b.dataset[attr] === value);
  });
}
function show(el){ el.classList.remove("hidden"); }
function hide(el){ el.classList.add("hidden"); }

// ===== Load data =====
async function loadData(){
  const [songsRes, roundsRes] = await Promise.all([
    fetch("songs.json"),
    fetch("rounds.json")
  ]);
  const songsJson = await songsRes.json();
  const roundsJson = await roundsRes.json();
  state.tracks = songsJson.tracks || [];
  state.rounds = roundsJson.rounds || [];
  populateRoundSelect();
}

function populateRoundSelect(){
  const sel = $("roundSelect");
  sel.innerHTML = "";
  state.rounds.forEach(r => {
    const opt = document.createElement("option");
    opt.value = r.id;
    opt.textContent = r.name;
    sel.appendChild(opt);
  });
  // Default to Mixed if present
  const mixed = state.rounds.find(r => r.id === "mixed");
  if (mixed) sel.value = "mixed";
}

// ===== UI Elements =====
const setupCard = $("setupCard");
const gameCard = $("gameCard");
const winnerCard = $("winnerCard");

const teamsInput = $("teamsInput");
const roundSelect = $("roundSelect");

const btnStart = $("btnStart");
const btnFullscreen = $("btnFullscreen");
const btnHelp = $("btnHelp");
const helpModal = $("helpModal");
const btnCloseHelp = $("btnCloseHelp");

const packName = $("packName");
const roundTitle = $("roundTitle");
const trackCounter = $("trackCounter");
const nowPlaying = $("nowPlaying");

const prompt = $("prompt");
const answerBox = $("answerBox");
const ansArtist = $("ansArtist");
const ansSong = $("ansSong");
const badgeDecade = $("badgeDecade");
const badgeCat = $("badgeCat");

const bar = $("bar");

const teamsWrap = $("teams");

const btnPlay = $("btnPlay");
const btnStop = $("btnStop");
const btnReveal = $("btnReveal");
const btnNext = $("btnNext");
const btnSkip = $("btnSkip");
const btnReset = $("btnReset");
const btnEnd = $("btnEnd");
const btnPlayAgain = $("btnPlayAgain");

const winnerName = $("winnerName");
const winnerScores = $("winnerScores");

// ===== Setup controls =====
$("lengthSelector").addEventListener("click", (e) => {
  if (e.target.tagName !== "BUTTON") return;
  state.introLen = Number(e.target.dataset.len);
  setSegmentActive("lengthSelector", String(state.introLen), "len");
});

$("scoringSelector").addEventListener("click", (e) => {
  if (e.target.tagName !== "BUTTON") return;
  state.scoringMode = e.target.dataset.mode;
  setSegmentActive("scoringSelector", state.scoringMode, "mode");
});

$("countSelector").addEventListener("click", (e) => {
  if (e.target.tagName !== "BUTTON") return;
  state.questionCount = Number(e.target.dataset.count);
  setSegmentActive("countSelector", String(state.questionCount), "count");
});

btnFullscreen.addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  } catch {}
});

btnHelp.addEventListener("click", () => show(helpModal));
btnCloseHelp.addEventListener("click", () => hide(helpModal));
helpModal.addEventListener("click", (e) => {
  if (e.target === helpModal) hide(helpModal);
});

// ===== Game flow =====
function resetRuntime(){
  stopAudio();
  clearTimer();
  state.usedIds = new Set();
  state.queue = [];
  state.current = null;
}

function buildPackQueue(pack){
  // pack can be sequence (Decades Showdown) or a single filter
  const byRoundName = (roundName) => state.tracks.filter(t => t.round === roundName);

  let list = [];
  if (pack.sequence && Array.isArray(pack.sequence)) {
    // Take an even-ish slice from each sequence round
    const per = Math.max(1, Math.floor(state.questionCount / pack.sequence.length));
    pack.sequence.forEach(rn => {
      list = list.concat(shuffle(byRoundName(rn)).slice(0, per));
    });
    // Top up if short
    if (list.length < state.questionCount) {
      const remaining = state.tracks.filter(t => !list.some(x => x.id === t.id));
      list = list.concat(shuffle(remaining).slice(0, state.questionCount - list.length));
    }
    list = list.slice(0, state.questionCount);
  } else {
    if (pack.filter?.round === "*" || !pack.filter) {
      list = shuffle(state.tracks).slice(0, state.questionCount);
    } else {
      list = shuffle(state.tracks.filter(t => t.round === pack.filter.round)).slice(0, state.questionCount);
    }
  }
  return list;
}

function initTeams(){
  const raw = teamsInput.value.split(",").map(s => s.trim()).filter(Boolean);
  state.teams = raw.length >= 2 ? raw : ["Team A", "Team B"];
  state.scores = {};
  state.teams.forEach(t => state.scores[t] = 0);
}

function renderTeams(){
  teamsWrap.innerHTML = "";
  state.teams.forEach(name => {
    const div = document.createElement("div");
    div.className = "team";

    const left = document.createElement("div");
    left.innerHTML = `<div class="teamName">${escapeHtml(name)}</div>
                      <div class="muted">+</div>`;

    const right = document.createElement("div");
    right.style.display = "flex";
    right.style.alignItems = "center";
    right.style.gap = "10px";

    const btns = document.createElement("div");
    btns.className = "teamBtns";

    const plus = document.createElement("button");
    plus.className = "smallBtn";
    plus.textContent = "+";
    plus.addEventListener("click", () => award(name, +1));

    const minus = document.createElement("button");
    minus.className = "smallBtn";
    minus.textContent = "−";
    minus.addEventListener("click", () => award(name, -1));

    const wrong = document.createElement("button");
    wrong.className = "smallBtn";
    wrong.textContent = "✖";
    wrong.title = "Buzzer";
    wrong.addEventListener("click", () => sfxWrong());

    btns.appendChild(plus);
    btns.appendChild(minus);
    btns.appendChild(wrong);

    const score = document.createElement("div");
    score.className = "score";
    score.id = `score-${cssSafe(name)}`;
    score.textContent = state.scores[name];

    right.appendChild(btns);
    right.appendChild(score);

    div.appendChild(left);
    div.appendChild(right);
    teamsWrap.appendChild(div);
  });
}

function award(team, delta){
  state.scores[team] = Math.max(0, (state.scores[team] || 0) + delta);
  const el = document.getElementById(`score-${cssSafe(team)}`);
  if (el) el.textContent = state.scores[team];
  if (delta > 0) sfxCorrect();
}

function updateCounter(){
  const total = state.queue.length + state.usedIds.size;
  const done = state.usedIds.size;
  trackCounter.textContent = `${done} / ${total}`;
}

function showCurrentMeta(){
  if (!state.current) return;
  nowPlaying.textContent = `${state.current.round} • ${state.current.category}`;
  roundTitle.textContent = "Guess the intro!";
  prompt.textContent = "Tap Play to start!";
  ansArtist.textContent = "—";
  ansSong.textContent = "—";
  badgeDecade.textContent = state.current.round;
  badgeCat.textContent = state.current.category;
  hide(answerBox);
}

function nextTrack(){
  stopAudio();
  clearTimer();
  bar.style.width = "0%";
  if (!state.queue.length) {
    prompt.textContent = "That’s the lot! 🎉";
    roundTitle.textContent = "Game Over";
    nowPlaying.textContent = "—";
    sfxTime();
    return;
  }
  state.current = state.queue.shift();
  state.usedIds.add(state.current.id);
  updateCounter();
  showCurrentMeta();
}

async function checkTrackExists(track){
  // Attempt to fetch HEAD (some GitHub Pages setups may not allow HEAD)
  // We'll do a lightweight fetch for the first bytes by requesting the file and aborting quickly.
  const url = `assets/tracks/${track.filename}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1500);
  try{
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    return res.ok;
  }catch{
    clearTimeout(timeout);
    return false;
  }
}

function startTimer(seconds){
  clearTimer();
  state.timerStart = performance.now();
  state.timerDurMs = seconds * 1000;
  state.timer = setInterval(() => {
    const t = performance.now() - state.timerStart;
    const pct = Math.min(100, (t / state.timerDurMs) * 100);
    bar.style.width = pct + "%";
    if (t >= state.timerDurMs) clearTimer();
  }, 50);
}
function clearTimer(){
  if (state.timer) { clearInterval(state.timer); state.timer = null; }
}

async function playIntro(){
  if (!state.current) return;

  // Mobile browsers require user gesture to start audio context
  const ctx = ensureCtx();
  if (ctx.state === "suspended") { try{ await ctx.resume(); }catch{} }

  const exists = await checkTrackExists(state.current);
  if (!exists) {
    alert(`Missing audio file:\nassets/tracks/${state.current.filename}\n\nAdd it (see song_filenames.txt) then try again.`);
    // Auto-skip to keep the party moving
    nextTrack();
    return;
  }

  const url = `assets/tracks/${state.current.filename}`;
  state.audio.src = url;
  state.audio.currentTime = 0;

  try{
    await state.audio.play();
    sfxCountdown();
    startTimer(state.introLen);

    // Auto-stop after introLen
    setTimeout(() => {
      stopAudio();
      sfxTime();
    }, state.introLen * 1000);
  }catch(e){
    alert("Audio didn't play. Try tapping Play again. If casting, use phone audio or HDMI from laptop.");
  }
}

function stopAudio(){
  try{ state.audio.pause(); }catch{}
}

function reveal(){
  if (!state.current) return;
  ansArtist.textContent = state.current.artist;
  ansSong.textContent = state.current.title;
  show(answerBox);
}

function hardReset(){
  if (!confirm("Hard reset? This will end the game and return to setup.")) return;
  resetRuntime();
  hide(gameCard);
  hide(winnerCard);
  show(setupCard);
}

function endAndShowWinner(){
  stopAudio();
  clearTimer();
  const entries = Object.entries(state.scores).sort((a,b)=>b[1]-a[1]);
  const top = entries[0];
  winnerName.textContent = top ? `${top[0]} (${top[1]} pts)` : "—";

  winnerScores.innerHTML = "";
  entries.forEach(([name, score]) => {
    const row = document.createElement("div");
    row.className = "winnerRow";
    row.innerHTML = `<div>${escapeHtml(name)}</div><div>${score}</div>`;
    winnerScores.appendChild(row);
  });

  hide(setupCard);
  hide(gameCard);
  show(winnerCard);
}

// ===== Events =====
btnStart.addEventListener("click", async () => {
  if (!state.tracks.length) return;
  resetRuntime();

  initTeams();
  renderTeams();

  const packId = roundSelect.value;
  const pack = state.rounds.find(r => r.id === packId) || state.rounds[0];
  state.pack = pack;

  packName.textContent = pack.name;
  // Create queue without repeats (one session only)
  state.queue = buildPackQueue(pack);

  updateCounter();
  nextTrack();

  hide(setupCard);
  hide(winnerCard);
  show(gameCard);
});

btnPlay.addEventListener("click", playIntro);
btnStop.addEventListener("click", stopAudio);
btnReveal.addEventListener("click", reveal);
btnNext.addEventListener("click", nextTrack);
btnSkip.addEventListener("click", nextTrack);
btnReset.addEventListener("click", hardReset);
btnEnd.addEventListener("click", endAndShowWinner);
btnPlayAgain.addEventListener("click", () => {
  hide(winnerCard);
  show(setupCard);
});

// ===== Utilities =====
function cssSafe(s){ return s.replace(/[^a-z0-9_-]/gi, "_"); }
function escapeHtml(str){
  return String(str).replace(/[&<>"']/g, (m) => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"
  }[m]));
}

// ===== Boot =====
loadData().catch(() => {
  alert("Couldn't load songs.json / rounds.json. If running locally, use a local web server or GitHub Pages.");
});
