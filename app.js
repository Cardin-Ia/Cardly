/* Cardly · app logic (vanilla JS, no build step) */
(() => {
  "use strict";

  /* ---------- helpers ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ic = (n, cls = "i") => `<svg class="${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const load = (k) => { try { return JSON.parse(localStorage.getItem(k) || "{}") || {}; } catch (e) { return {}; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

  /* ---------- data ---------- */
  const EMBED = (id) => `https://quizlet.com/${id}/flashcards/embed?i=3ps4im&x=1jj1`;
  SUBJECTS.forEach((s, si) => {
    s.hue = s.hue ?? (si * 47 + 205) % 360;
    s.units = s.units.map((u) => {
      const [title, src] = Array.isArray(u) ? u : [u.title, u.embed];
      const id = (String(src).match(/quizlet\.com\/(\d+)/) || String(src).match(/^(\d+)$/) || [])[1];
      return { title: String(title).trim(), embed: /^\d+$/.test(String(src)) ? EMBED(src) : src, page: id ? `https://quizlet.com/${id}/flashcards` : src };
    });
  });
  const CAT_ORDER = CATEGORIES.map((c) => c.id);
  const catOf = (s) => CATEGORIES.find((c) => c.id === s.cat) || { name: "AP", emoji: "📚" };
  const BY_ID = Object.fromEntries(SUBJECTS.map((s) => [s.id, s]));
  const key = (s, i) => s.id + ":" + i;
  const ALL = SUBJECTS.flatMap((s) => s.units.map((u, i) => ({ s, u, i, k: key(s, i) })));
  const BY_KEY = new Map(ALL.map((x) => [x.k, x]));
  const SORTED = [...SUBJECTS].sort((a, b) => CAT_ORDER.indexOf(a.cat) - CAT_ORDER.indexOf(b.cat));

  /* ---------- state (localStorage "cardly:v2", compatible with the old app) ---------- */
  const STORE = "cardly:v2";
  const S = Object.assign({ done: {}, last: null, theme: null, themeName: null, fav: [], recent: [], days: {}, cat: "all", sessions: 0 }, load(STORE));
  if (!S.done || typeof S.done !== "object") S.done = {};
  S.fav = Array.isArray(S.fav) ? S.fav.filter((id) => BY_ID[id]) : [];
  S.recent = Array.isArray(S.recent) ? S.recent.filter((k) => BY_KEY.has(k)) : [];
  if (!S.days || typeof S.days !== "object") S.days = {};
  if (S.cat !== "all" && !CAT_ORDER.includes(S.cat)) S.cat = "all";
  const save = () => store(STORE, S);
  const doneIn = (s) => s.units.reduce((n, _, i) => n + (S.done[key(s, i)] ? 1 : 0), 0);
  const pct = (s) => (s.units.length ? Math.round((doneIn(s) / s.units.length) * 100) : 0);
  const studiedCount = () => Object.keys(S.done).filter((k) => BY_KEY.has(k)).length;

  /* ---------- dates, exams, streaks ---------- */
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const midnight = (str) => new Date(str + "T00:00:00");
  const daysTo = (s) => Math.round((midnight(s.exam) - midnight(ymd(new Date()))) / 864e5);
  const fmtDate = (s, opts = { weekday: "short", month: "short", day: "numeric" }) => midnight(s.exam).toLocaleDateString("en-US", opts);
  const shortDate = (s) => fmtDate(s, { month: "short", day: "numeric" });

  function examChip(s, long) {
    const d = daysTo(s), label = s.examLabel || "Exam";
    const cls = d < 0 ? "past" : d <= 30 ? "soon" : "";
    let txt;
    if (d < 0) txt = long ? `${label} was ${fmtDate(s)}` : "Done";
    else if (d === 0) txt = `${label} today!`;
    else txt = long ? `${label} ${fmtDate(s)} · ${plural(d, "day")}` : `${shortDate(s)} · ${d}d`;
    return `<span class="exam ${cls}" title="${esc(label)}: ${esc(fmtDate(s))}, 2027">${ic("cal")}${esc(txt)}</span>`;
  }
  function markDay() {
    const t = ymd(new Date());
    S.days[t] = (S.days[t] || 0) + 1;
    const ks = Object.keys(S.days).sort();
    while (ks.length > 120) delete S.days[ks.shift()];
  }
  function streak() {
    const d = new Date();
    if (!S.days[ymd(d)]) d.setDate(d.getDate() - 1);
    let n = 0;
    while (S.days[ymd(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  /* ---------- themes ---------- */
  // [bg, card, card-hover, accent, accent2, border, (text, muted) for light themes]
  const THEMES = {
    Midnight: ["#060b18", "#0d1530", "#141f44", "#6ea8ff", "#b18cff", "#1e2a52"],
    Aurora: ["#04110e", "#0b231d", "#11332a", "#5eead4", "#a3e635", "#1c4438"],
    Ember: ["#120807", "#241211", "#331a17", "#fb923c", "#f43f5e", "#4a2420"],
    Orchid: ["#0f0819", "#1f1033", "#2b1747", "#e879f9", "#818cf8", "#3d2660"],
    Ocean: ["#03101a", "#082033", "#0d2d47", "#38bdf8", "#34d399", "#164063"],
    Slate: ["#0c0f14", "#161b24", "#1f2633", "#93c5fd", "#fbbf24", "#2a3343"],
    Paper: ["#eef2fa", "#ffffff", "#e6ecf8", "#2563eb", "#7c3aed", "#d3dcee", "#0f1b33", "#55658a"],
  };
  const root = document.documentElement;
  function applyTheme(a, name) {
    if (!Array.isArray(a) || a.length < 6) a = THEMES.Midnight, name = "Midnight";
    ["--bg", "--card", "--card-hover", "--accent", "--accent2", "--border"].forEach((k, i) => root.style.setProperty(k, a[i]));
    root.style.setProperty("--text", a[6] || "#f3f6ff");
    root.style.setProperty("--muted", a[7] || "#93a3c8");
    root.toggleAttribute("data-light", !!a[6]);
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.content = a[0];
    S.theme = a; S.themeName = name || null; save();
    $$("#swatches .sw").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.theme === S.themeName)));
  }
  function shuffleTheme() {
    const h = (Math.random() * 360) | 0;
    applyTheme([`hsl(${h} 55% 6%)`, `hsl(${h} 48% 12%)`, `hsl(${h} 48% 17%)`, `hsl(${(h + 150) % 360} 90% 68%)`, `hsl(${(h + 60) % 360} 85% 72%)`, `hsl(${h} 40% 24%)`], "Shuffle");
  }
  $("#swatches").innerHTML = Object.entries(THEMES).map(([n, a]) =>
    `<button class="sw" type="button" data-theme="${n}" aria-pressed="false"><i style="background:linear-gradient(135deg,${a[3]} 0 48%,${a[4]} 52%);border-color:${a[0]}"></i>${n}</button>`).join("") +
    `<button class="sw shuffle" type="button" data-theme="Shuffle" aria-pressed="false"><i>${ic("dice")}</i>Shuffle</button>`;
  applyTheme(S.theme || THEMES.Midnight, S.theme ? S.themeName : "Midnight");

  /* ---------- elements ---------- */
  const home = $("#view-home"), sub = $("#view-subject"), modal = $("#quizlet-modal"), frame = $("#quizlet-frame");
  const pal = $("#palette"), palIn = $("#pal-input"), palList = $("#pal-list");
  const themePop = $("#theme-pop"), timerPop = $("#timer-pop"), top = $("#top");
  $("#sp-count").textContent = `${SUBJECTS.length} AP courses`;
  document.body.classList.add("has-bnav");

  /* ---------- toasts + confetti ---------- */
  function toast(msg, ms = 2800) {
    const box = $("#toasts"), t = document.createElement("div");
    t.className = "toast"; t.textContent = msg;
    box.append(t);
    while (box.children.length > 3) box.firstElementChild.remove();
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 320); }, ms);
  }
  const cv = $("#confetti"), cx = cv.getContext("2d");
  let parts = [], raf = 0;
  function confetti(n = 80, x = innerWidth / 2, y = innerHeight / 3) {
    if (reduceMotion.matches) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (!raf) { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    const cs = getComputedStyle(root);
    const colors = [cs.getPropertyValue("--accent"), cs.getPropertyValue("--accent2"), "#fbbf24", "#34d399", "#f472b6"].map((c) => c.trim());
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 3 + Math.random() * 9;
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 7, r: 5 + Math.random() * 6, c: colors[i % colors.length], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.35, life: 0, ttl: 80 + Math.random() * 60, sq: Math.random() < 0.6 });
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function tick() {
    cx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => p.life < p.ttl);
    for (const p of parts) {
      p.life++; p.vy += 0.28; p.vx *= 0.986; p.vy *= 0.986; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      cx.save(); cx.globalAlpha = Math.min(1, 2 * (1 - p.life / p.ttl)); cx.translate(p.x, p.y); cx.rotate(p.rot); cx.fillStyle = p.c;
      if (p.sq) cx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); else { cx.beginPath(); cx.arc(0, 0, p.r / 2.6, 0, 7); cx.fill(); }
      cx.restore();
    }
    raf = parts.length ? requestAnimationFrame(tick) : 0;
    if (!raf) cx.clearRect(0, 0, innerWidth, innerHeight);
  }
  const burstFrom = (el, n) => { const r = el && el.getBoundingClientRect(); r ? confetti(n, r.left + r.width / 2, r.top + r.height / 2) : confetti(n); };

  /* ---------- sample flashcards for the hero ---------- */
  const SAMPLES = [
    ["AP Chemistry", "Le Chatelier's principle", "When a system at equilibrium is stressed, it shifts to counteract the change."],
    ["AP Gov", "Federalism", "Power is divided between the national government and the states."],
    ["AP Macro", "Opportunity cost", "The value of the next-best alternative you give up when you make a choice."],
    ["AP Biology", "Mitochondria", "Organelles where cellular respiration makes most of the cell's ATP."],
    ["APUSH", "Manifest Destiny", "The 19th-century belief that the U.S. was destined to expand across North America."],
    ["AP Calc", "Derivative", "The instantaneous rate of change of a function: the slope of its tangent line."],
    ["AP Psychology", "Neuroplasticity", "The brain's ability to reorganize itself by forming new neural connections."],
    ["AP Lang", "Ethos", "An appeal to the speaker's credibility, character or authority."],
    ["AP Physics 1", "Newton's 2nd law", "Net force equals mass times acceleration: ΣF = ma."],
    ["AP Stats", "p-value", "Probability of a result at least as extreme as the one observed, assuming H₀ is true."],
  ];
  let demoI = (Math.random() * SAMPLES.length) | 0, demoTouched = 0;
  const faceF = () => `<small>${esc(SAMPLES[demoI][0])}</small><strong>${esc(SAMPLES[demoI][1])}</strong><span class="hint">tap to flip ↻</span>`;
  const faceB = () => `<small>Definition</small><p>${esc(SAMPLES[demoI][2])}</p><span class="hint">tap for another →</span>`;
  function flipDemo() {
    const c = $("#demo");
    if (!c) return;
    if (c.classList.toggle("flipped")) return;
    setTimeout(() => { demoI = (demoI + 1) % SAMPLES.length; $(".face.f", c).innerHTML = faceF(); }, 220);
    setTimeout(() => { $(".face.b", c).innerHTML = faceB(); }, 820);
  }
  setInterval(() => {
    if (document.hidden || reduceMotion.matches || Date.now() - demoTouched < 12000 || !modal.hidden) return;
    const c = $("#demo");
    if (c && !c.matches(":hover")) flipDemo();
  }, 3600);

  /* ---------- rendering ---------- */
  function ring(p, big) {
    return `<span class="ring${big ? " big-ring" : ""}${p >= 100 ? " full" : ""}" role="img" aria-label="${p}% studied"><svg viewBox="0 0 36 36" aria-hidden="true"><circle class="trk" cx="18" cy="18" r="15.915"/>${p > 0 ? `<circle class="val" cx="18" cy="18" r="15.915" stroke-dasharray="${p} 100"/>` : ""}</svg><span>${p}%${big ? "<small>studied</small>" : ""}</span></span>`;
  }
  function card(s, i) {
    const n = s.units.length, d = doneIn(s), fav = S.fav.includes(s.id);
    return `<article class="card" style="--h:${s.hue};--i:${i}">
      <div class="card-top"><span class="emoji" aria-hidden="true">${s.emoji}</span>
        <button class="pin" type="button" data-pin="${s.id}" aria-pressed="${fav}" aria-label="${fav ? "Unpin" : "Pin"} ${esc(s.name)}" title="${fav ? "Unpin from" : "Pin to"} My classes">${ic("star")}</button></div>
      <a class="stretch card-title" href="#/subject/${s.id}">${esc(s.name)}</a>
      <small class="card-sub">${plural(n, "deck")}${d ? ` · ${d} studied` : ""}</small>
      <div class="card-foot">${examChip(s)}${ring(pct(s))}</div>
    </article>`;
  }
  function gridHTML() {
    const list = S.cat === "all" ? SORTED : SORTED.filter((s) => s.cat === S.cat);
    return list.map(card).join("") || `<div class="empty"><b>Nothing here yet</b>Try another category.</div>`;
  }
  function chipsHTML() {
    const all = `<button class="chip" type="button" data-cat="all" aria-pressed="${S.cat === "all"}">✨ All <em>${SUBJECTS.length}</em></button>`;
    return all + CATEGORIES.map((c) => {
      const n = SUBJECTS.filter((s) => s.cat === c.id).length;
      return `<button class="chip" type="button" data-cat="${c.id}" aria-pressed="${S.cat === c.id}">${c.emoji} ${esc(c.name)} <em>${n}</em></button>`;
    }).join("");
  }
  function eyebrow() {
    const pinned = S.fav.map((id) => BY_ID[id]).filter((s) => daysTo(s) >= 0).sort((a, b) => a.exam.localeCompare(b.exam))[0];
    if (pinned) { const d = daysTo(pinned); return d === 0 ? `<b>${esc(pinned.name)}</b> ${esc((pinned.examLabel || "exam").toLowerCase())} is today, you've got this!` : `Next up: <b>${esc(pinned.name)}</b> in <b>${plural(d, "day")}</b>`; }
    const first = SUBJECTS.filter((s) => !s.examLabel && daysTo(s) >= 0).sort((a, b) => a.exam.localeCompare(b.exam))[0];
    if (first) { const d = daysTo(first); return d === 0 ? "AP exams start <b>today</b>. Good luck!" : `2027 AP exams start in <b>${plural(d, "day")}</b>`; }
    return "Get a head start on next year's AP exams";
  }

  let firstHome = true;
  function renderHome() {
    const last = S.last && BY_KEY.get(S.last), st = streak();
    const recent = S.recent.map((k) => BY_KEY.get(k)).filter(Boolean).slice(0, 8);
    const favs = S.fav.map((id) => BY_ID[id]).filter(Boolean).sort((a, b) => a.exam.localeCompare(b.exam));
    const orbit = ["🧬", "🏛️", "🧪", "📈"];
    home.innerHTML = `
    <section class="hero">
      <div class="hero-copy">
        <span class="eyebrow"><i class="pulse"></i><span>${eyebrow()}</span></span>
        <h1 class="display">Study smarter.<br><span class="grad-text">Score a 5.</span></h1>
        <p class="lead">Unit-by-unit flashcards for <b>all ${SUBJECTS.length} AP courses</b>, with exam countdowns, progress tracking and an AI tutor that knows what you're studying.</p>
        <div class="cta">
          ${last ? `<button class="btn pri lg" type="button" data-open="${last.k}">${ic("play")}<span>Continue: ${esc(last.s.name)} · ${esc(last.u.title)}</span></button>`
                 : `<button class="btn pri lg" type="button" data-scroll="courses">${ic("layers")}<span>Browse courses</span></button>`}
          <button class="btn lg" type="button" data-act="surprise">${ic("dice")}<span>Surprise me</span></button>
        </div>
        <div class="stats">
          <div class="stat"><b data-count="${SUBJECTS.length}">${SUBJECTS.length}</b><span>AP courses</span></div>
          <div class="stat"><b data-count="${ALL.length}">${ALL.length}</b><span>flashcard decks</span></div>
          <div class="stat"><b data-count="${studiedCount()}">${studiedCount()}</b><span>decks studied</span></div>
          <div class="stat${st ? " hot" : ""}"><b>${ic("flame")}<em data-count="${st}">${st}</em></b><span>day streak</span></div>
        </div>
      </div>
      <div class="hero-art">
        ${orbit.map((e) => `<span class="orbit" aria-hidden="true">${e}</span>`).join("")}
        <div class="stack">
          <div class="fc back2"></div><div class="fc back1"></div>
          <div class="fc front${$("#demo.flipped") ? " flipped" : ""}" id="demo" role="button" tabindex="0" aria-label="Sample flashcard. Press to flip.">
            <div class="face f">${faceF()}</div><div class="face b">${faceB()}</div>
          </div>
        </div>
      </div>
    </section>
    ${recent.length ? `<section class="sec" aria-labelledby="h-recent">
      <div class="sec-head"><div><h2 id="h-recent">Jump back in</h2></div><button class="link-btn" type="button" data-act="clear-recent">Clear</button></div>
      <div class="rail">${recent.map((x) => `<button class="mini" type="button" style="--h:${x.s.hue}" data-open="${x.k}"><span class="em" aria-hidden="true">${x.s.emoji}</span><span><b>${esc(x.u.title)}</b><small>${esc(x.s.name)}${S.done[x.k] ? " · studied ✓" : ""}</small></span></button>`).join("")}</div>
    </section>` : ""}
    ${favs.length ? `<section class="sec" id="mine" aria-labelledby="h-mine">
      <div class="sec-head"><div><h2 id="h-mine">My classes</h2><p>Pinned courses, soonest exam first</p></div></div>
      <div class="grid">${favs.map(card).join("")}</div>
    </section>` : ""}
    <section class="sec" id="courses" aria-labelledby="h-all">
      <div class="sec-head"><div><h2 id="h-all">All AP courses</h2><p>${SUBJECTS.length} courses · ${ALL.length} decks · tap ★ to pin your classes</p></div></div>
      <div class="chips" role="toolbar" aria-label="Filter by category">${chipsHTML()}</div>
      <div class="grid" id="grid">${gridHTML()}</div>
    </section>`;
    if (firstHome) { firstHome = false; countUp(home); }
  }

  function countUp(el) {
    if (reduceMotion.matches) return;
    $$("[data-count]", el).forEach((n) => {
      const to = +n.dataset.count;
      if (!to) return;
      const t0 = performance.now();
      const f = (t) => { const p = Math.min(1, (t - t0) / 1000); n.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(f); };
      requestAnimationFrame(f);
    });
  }

  function renderSubject(s) {
    const n = s.units.length, d = doneIn(s), fav = S.fav.includes(s.id);
    const nextI = s.units.findIndex((_, i) => !S.done[key(s, i)]);
    const c = catOf(s);
    sub.innerHTML = `
    <a class="back" href="#/">${ic("back")} All courses</a>
    <section class="s-hero" style="--h:${s.hue}">
      <span class="emoji" aria-hidden="true">${s.emoji}</span>
      <div class="s-main">
        <h1>${esc(s.name)}</h1>
        <p class="full">${s.full !== s.name ? esc(s.full) + " · " : ""}${c.emoji} ${esc(c.name)}</p>
        <div class="meta">${examChip(s, true)}<span class="exam">${ic("layers")}${plural(n, "deck")}</span>${d === n && n ? `<span class="exam" style="color:#34d399">${ic("trophy")}Complete</span>` : ""}</div>
        <div class="s-actions">
          <button class="btn pri" type="button" data-open="${key(s, nextI < 0 ? 0 : nextI)}">${ic("play")}<span>${nextI < 0 ? "Review from the start" : d ? "Continue studying" : "Start studying"}</span></button>
          <button class="btn ai-btn" type="button" data-ai-plan="${s.id}">${ic("spark")}<span>AI study plan</span></button>
          <button class="btn pin-btn" type="button" data-pin="${s.id}" aria-pressed="${fav}">${ic("star")}<span>${fav ? "Pinned" : "Pin course"}</span></button>
        </div>
      </div>
      ${ring(pct(s), true)}
    </section>
    <div class="decks" style="--h:${s.hue}">
      ${s.units.map((u, i) => {
        const k = key(s, i), done = !!S.done[k], next = i === nextI;
        return `<div class="deck${done ? " done" : ""}${next ? " next" : ""}" style="--i:${i}">
          <button class="deck-open" type="button" data-open="${k}">
            <span class="num">${i + 1}</span>
            <span class="deck-t">${esc(u.title)}${next ? `<span class="tag">Up next</span>` : ""}<small>${done ? "Studied ✓" : "Not studied yet"}</small></span>
            ${ic("right", "i go")}
          </button>
          <button class="deck-check" type="button" data-toggle="${k}" aria-pressed="${done}" aria-label="${esc(u.title)}: mark as ${done ? "not studied" : "studied"}" title="${done ? "Mark as not studied" : "Mark as studied"}"><i>${ic("check")}</i></button>
        </div>`;
      }).join("") || `<div class="empty"><b>No decks yet</b>Check back soon.</div>`}
    </div>
    ${d ? `<p style="text-align:center;margin-top:18px"><button class="link-btn" type="button" data-reset="${s.id}">Reset progress for ${esc(s.name)}</button></p>` : ""}`;
  }

  /* ---------- routing ---------- */
  const BASE_TITLE = "Cardly · AP flashcards for every course";
  let pageTitle = BASE_TITLE;
  const currentSubject = () => { const [, v, id] = location.hash.split("/"); return v === "subject" ? BY_ID[id] || null : null; };
  function view(calm) {
    document.body.classList.toggle("calm", !!calm);
    const s = currentSubject();
    home.hidden = !!s; sub.hidden = !s; $("#ios").hidden = !!s;
    s ? renderSubject(s) : renderHome();
    pageTitle = s ? `${s.name} · Cardly` : BASE_TITLE;
    if (!T.end) document.title = pageTitle;
    $$(".bnav [data-nav]").forEach((b) => b.classList.toggle("on", b.dataset.nav === "home" && !s));
    emitContext();
  }
  const refresh = () => view(true);
  addEventListener("hashchange", () => { view(false); scrollTo({ top: 0, behavior: "instant" }); });

  /* ---------- study modal ---------- */
  let cur = null, lastFocus = null, readyTimer = 0;
  function syncLock() { document.body.classList.toggle("locked", !modal.hidden || !pal.hidden); }
  function openDeck(k) {
    const x = BY_KEY.get(k);
    if (!x) return;
    const wasOpen = !modal.hidden;
    cur = x; S.last = k; S.recent = [k, ...S.recent.filter((r) => r !== k)].slice(0, 10); markDay(); save();
    modal.style.setProperty("--h", x.s.hue);
    $("#st-emoji").textContent = x.s.emoji;
    $("#modal-title").textContent = x.u.title;
    $("#st-sub").textContent = `${x.s.name} · Deck ${x.i + 1} of ${x.s.units.length}`;
    $("#st-open").href = x.u.page;
    $("#prev").disabled = x.i === 0;
    $("#next").disabled = x.i === x.s.units.length - 1;
    updateMark(); track();
    frame.classList.remove("ready");
    frame.src = x.u.embed;
    clearTimeout(readyTimer); readyTimer = setTimeout(() => frame.classList.add("ready"), 6000);
    if (!wasOpen) {
      lastFocus = document.activeElement;
      modal.hidden = false; syncLock();
      $("#close-modal").focus({ preventScroll: true });
    }
    emitContext();
  }
  frame.addEventListener("load", () => { if (frame.getAttribute("src") !== "about:blank") frame.classList.add("ready"); });
  function closeDeck() {
    if (modal.hidden) return;
    modal.hidden = true; frame.src = "about:blank"; frame.classList.remove("ready"); cur = null; syncLock();
    refresh();
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
  }
  function step(d) {
    if (!cur) return;
    const i = cur.i + d;
    if (i >= 0 && i < cur.s.units.length) openDeck(key(cur.s, i));
  }
  function updateMark() {
    const d = !!S.done[cur.k], b = $("#mark");
    b.classList.toggle("pri", !d); b.classList.toggle("done", d);
    b.setAttribute("aria-pressed", String(d));
    $("span", b).textContent = d ? "Studied" : "Mark studied";
  }
  function track() {
    const s = cur.s;
    $("#st-track").innerHTML = s.units.map((u, i) => `<i class="${S.done[key(s, i)] ? "done" : ""}${i === cur.i ? " cur" : ""}" data-open="${key(s, i)}" title="${esc(u.title)}"></i>`).join("");
  }
  function toggleDone(k, src) {
    const x = BY_KEY.get(k);
    if (!x) return;
    if (S.done[k]) delete S.done[k];
    else {
      S.done[k] = 1; markDay();
      const all = x.s.units.every((_, i) => S.done[key(x.s, i)]);
      if (all) { confetti(180); toast(`🏆 ${x.s.name} complete: every deck studied!`); }
      else { burstFrom(src, 45); toast(`✓ ${doneIn(x.s)} of ${x.s.units.length} ${x.s.name} decks studied`); }
    }
    save();
    if (cur) { updateMark(); track(); }
    if (modal.hidden) {
      const y = scrollY; refresh(); scrollTo({ top: y, behavior: "instant" });
      const b = $(`[data-toggle="${k}"]`); if (b) b.focus({ preventScroll: true });
    }
  }

  /* ---------- pins, filters, misc actions ---------- */
  function togglePin(id) {
    const s = BY_ID[id];
    if (!s) return;
    const on = !S.fav.includes(id);
    S.fav = on ? [...S.fav, id] : S.fav.filter((f) => f !== id);
    save();
    const y = scrollY; refresh(); scrollTo({ top: y, behavior: "instant" });
    $$(`[data-pin="${id}"]`).forEach((b) => { b.classList.add("pop-anim"); });
    toast(on ? `★ Pinned ${s.name} to My classes` : `Removed ${s.name} from My classes`);
    emitContext();
  }
  function setCat(c) {
    S.cat = c; save();
    $$(".chips .chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cat === c)));
    document.body.classList.remove("calm");
    $("#grid").innerHTML = gridHTML();
    const sec = $("#courses");
    if (sec && sec.getBoundingClientRect().top < 0) sec.scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth" });
  }
  function surprise() {
    const pool = S.fav.length ? ALL.filter((x) => S.fav.includes(x.s.id)) : ALL;
    const fresh = pool.filter((x) => !S.done[x.k]);
    const list = fresh.length ? fresh : pool;
    openDeck(list[(Math.random() * list.length) | 0].k);
  }
  function scrollToId(id) {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth", block: "start" });
  }
  function goHomeThen(fn) {
    if (currentSubject()) { location.hash = "#/"; setTimeout(fn, 60); } else fn();
  }
  function ai() { return window.CardlyAI; }
  function aiPlan(s) {
    if (!s || !ai()) return;
    const n = s.units.length, d = doneIn(s), left = daysTo(s);
    ai().ask(`Build me a week-by-week study plan for ${s.full}${left > 0 ? ` for the next ${left} days until my ${(s.examLabel || "exam").toLowerCase()} on ${fmtDate(s)}` : ""}. I've studied ${d} of ${n} Cardly decks so far. Prioritize what's left, include review and practice-test weeks, and keep it realistic for a busy student.`);
  }

  /* ---------- command palette ---------- */
  const norm = (t) => String(t).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const DECK_HAY = ALL.map((x) => ({ x, hay: norm(`${x.u.title} ${x.s.name} ${x.s.full}`) }));
  const SUBJ_HAY = SUBJECTS.map((s) => ({ s, hay: norm(`${s.name} ${s.full} ${catOf(s).name}`) }));
  let palItems = [], palSel = 0;
  function hl(text, toks) {
    if (!toks.length) return esc(text);
    const re = new RegExp("(" + toks.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "gi");
    return String(text).split(re).map((p, i) => (i % 2 ? `<mark>${esc(p)}</mark>` : esc(p))).join("");
  }
  function renderPal() {
    const raw = palIn.value.trim(), toks = norm(raw).split(/\s+/).filter(Boolean);
    let html = "";
    palItems = [];
    const group = (label, items) => {
      if (!items.length) return;
      html += `<div class="pal-group">${label}</div>`;
      for (const it of items) {
        const idx = palItems.push(it) - 1;
        html += `<button class="pal-item" type="button" role="option" id="po-${idx}" data-idx="${idx}" aria-selected="false" style="--h:${it.h ?? 225}"><span class="em" aria-hidden="true">${it.em}</span><span><b>${it.t}</b><small>${it.sub}</small></span>${it.right || ""}</button>`;
      }
    };
    const deckItem = (x) => ({ em: x.s.emoji, h: x.s.hue, t: hl(x.u.title, toks), sub: esc(x.s.name), right: S.done[x.k] ? ic("check", "i ok") : "", run: () => openDeck(x.k) });
    const subjItem = (s) => ({ em: s.emoji, h: s.hue, t: hl(s.name, toks), sub: `${hl(s.full, toks)} · ${plural(s.units.length, "deck")}`, run: () => { location.hash = `#/subject/${s.id}`; } });
    if (!toks.length) {
      group("Recent decks", S.recent.map((k) => BY_KEY.get(k)).filter(Boolean).slice(0, 4).map(deckItem));
      group("My classes", S.fav.map((id) => BY_ID[id]).filter(Boolean).map(subjItem));
      group("Quick actions", [
        { em: ic("dice"), t: "Surprise me", sub: "Open a random deck you haven't studied", run: surprise },
        { em: ic("spark"), t: "Ask Cardly AI", sub: "Explanations, quizzes, flashcards, study plans", run: () => ai() && ai().open() },
        { em: ic("timer"), t: "Start a focus session", sub: "25-minute Pomodoro timer", run: () => { if (!T.end) tStart(); togglePop(timerPop, true); } },
        { em: ic("palette"), t: "Change theme", sub: "7 themes plus shuffle", run: () => togglePop(themePop, true) },
      ]);
      group("Browse", SORTED.slice(0, 40).map(subjItem));
    } else {
      group("Courses", SUBJ_HAY.filter((o) => toks.every((t) => o.hay.includes(t))).slice(0, 6).map((o) => subjItem(o.s)));
      group("Decks", DECK_HAY.filter((o) => toks.every((t) => o.hay.includes(t))).slice(0, 50).map((o) => deckItem(o.x)));
    }
    palList.innerHTML = html || `<div class="pal-empty">No matches for “${esc(raw)}”.<br>Try a unit name like “kinetics” or “period 3”.</div>`;
    selPal(0);
  }
  function selPal(i) {
    if (!palItems.length) { palIn.removeAttribute("aria-activedescendant"); return; }
    palSel = (i + palItems.length) % palItems.length;
    $$(".pal-item", palList).forEach((b) => b.setAttribute("aria-selected", String(+b.dataset.idx === palSel)));
    const el = $(`#po-${palSel}`);
    if (el) { el.scrollIntoView({ block: "nearest" }); palIn.setAttribute("aria-activedescendant", el.id); }
  }
  function runPal(i) { const it = palItems[i]; if (!it) return; closePalette(true); it.run(); }
  function openPalette() {
    closePops();
    if (ai() && ai().isOpen()) ai().close();
    pal.hidden = false; syncLock();
    palIn.value = ""; renderPal();
    requestAnimationFrame(() => palIn.focus());
  }
  function closePalette(keepFocus) {
    if (pal.hidden) return;
    pal.hidden = true; syncLock();
    if (!keepFocus) $("#open-search").focus({ preventScroll: true });
  }
  palIn.addEventListener("input", renderPal);
  palIn.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); selPal(palSel + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); selPal(palSel - 1); }
    else if (e.key === "Enter") { e.preventDefault(); runPal(palSel); }
    else if (e.key === "Escape") { e.preventDefault(); closePalette(); }
  });
  palList.addEventListener("click", (e) => { const b = e.target.closest(".pal-item"); if (b) runPal(+b.dataset.idx); });
  palList.addEventListener("mousemove", (e) => { const b = e.target.closest(".pal-item"); if (b && +b.dataset.idx !== palSel) selPal(+b.dataset.idx); });
  $("#open-search").addEventListener("click", openPalette);
  $("#pal-close").addEventListener("click", (e) => { e.preventDefault(); closePalette(); });
  pal.addEventListener("click", (e) => { if (e.target === pal) closePalette(); }); // tap outside the search box

  /* ---------- popovers ---------- */
  function togglePop(p, force) {
    const show = force ?? p.hidden;
    [themePop, timerPop].forEach((x) => { if (x !== p) x.hidden = true; });
    p.hidden = !show;
    $("#theme-btn").setAttribute("aria-expanded", String(!themePop.hidden));
    $("#timer-btn").setAttribute("aria-expanded", String(!timerPop.hidden));
    if (show) tRender();
  }
  const closePops = () => { themePop.hidden = timerPop.hidden = true; $("#theme-btn").setAttribute("aria-expanded", "false"); $("#timer-btn").setAttribute("aria-expanded", "false"); };
  $("#theme-btn").addEventListener("click", () => togglePop(themePop));
  $("#timer-btn").addEventListener("click", () => togglePop(timerPop));
  $$("[data-close-pop]").forEach((b) => b.addEventListener("click", closePops));

  /* ---------- focus timer (Pomodoro) ---------- */
  const T = Object.assign({ min: 25, mode: "Focus session", end: 0, left: 25 * 60 }, load("cardly:timer"));
  const C = 2 * Math.PI * 52;
  const remaining = () => (T.end ? Math.max(0, Math.round((T.end - Date.now()) / 1000)) : T.left);
  const mmss = (s) => `${String((s / 60) | 0).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  let audio = null;
  function chime() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      [660, 880, 1320].forEach((f, i) => {
        const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.18;
        o.type = "sine"; o.frequency.value = f; o.connect(g); g.connect(audio.destination);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
        o.start(t); o.stop(t + 0.65);
      });
    } catch (e) {}
  }
  function tStart() {
    if (T.end) { T.left = remaining(); T.end = 0; }
    else {
      if (T.left <= 0) T.left = T.min * 60;
      T.end = Date.now() + T.left * 1000;
      try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch (e) {}
    }
    store("cardly:timer", T); tRender();
  }
  function tReset() { T.end = 0; T.left = T.min * 60; store("cardly:timer", T); tRender(); }
  function tPreset(min, mode) { T.min = min; T.mode = mode; T.end = 0; T.left = min * 60; store("cardly:timer", T); tRender(); }
  function tFinish() {
    const wasBreak = T.min <= 10;
    T.end = 0; T.left = 0;
    chime(); confetti(wasBreak ? 40 : 120);
    if (!wasBreak) { S.sessions = (S.sessions || 0) + 1; markDay(); save(); }
    toast(wasBreak ? "☕ Break's over. Back to it!" : `🎉 Focus session done (${plural(S.sessions, "session")} total). Take 5!`, 5000);
    wasBreak ? tPreset(25, "Focus session") : tPreset(5, "Short break");
  }
  function tRender() {
    const r = remaining(), running = !!T.end, total = T.min * 60, partial = !running && r < total && r > 0;
    $("#tm-time").textContent = mmss(r);
    $("#tm-mode").textContent = running ? T.mode : partial ? "Paused" : T.mode;
    $("#tm-ring").style.strokeDashoffset = String(C * (1 - r / total));
    $("#tm-ring").style.strokeDasharray = String(C);
    const sb = $("#tm-start");
    $("use", sb).setAttribute("href", running ? "#i-pause" : "#i-play");
    $("span", sb).textContent = running ? "Pause" : partial ? "Resume" : "Start";
    $$("#tm-presets button").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.min === T.min)));
    const label = running || partial ? mmss(r) : "Focus";
    $("#timer-label").textContent = label;
    $("#bnav-timer").textContent = label;
    $("#timer-btn").classList.toggle("running", running);
    const bt = $('.bnav [data-nav="timer"]'); if (bt) bt.classList.toggle("running", running);
    document.title = running ? `${mmss(r)} · ${T.mode} · Cardly` : pageTitle;
  }
  $("#tm-start").addEventListener("click", tStart);
  $("#tm-reset").addEventListener("click", tReset);
  $("#tm-presets").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) tPreset(+b.dataset.min, b.dataset.mode); });
  setInterval(() => { if (T.end) { if (remaining() <= 0) tFinish(); else tRender(); } }, 500);

  /* ---------- AI context bridge (used by gemini-chat.js) ---------- */
  function context() {
    const s = (cur && cur.s) || currentSubject();
    return {
      subject: s ? {
        name: s.name, full: s.full, category: catOf(s).name,
        examLabel: s.examLabel || "AP Exam", examDate: fmtDate(s, { weekday: "long", month: "long", day: "numeric", year: "numeric" }), daysLeft: daysTo(s),
        decks: s.units.map((u, i) => ({ title: u.title, studied: !!S.done[key(s, i)] })),
      } : null,
      deck: cur ? { title: cur.u.title, number: cur.i + 1, url: cur.u.page } : null,
      pinned: S.fav.map((id) => BY_ID[id] && `${BY_ID[id].name} (${fmtDate(BY_ID[id])})`).filter(Boolean),
      studied: studiedCount(), streak: streak(),
      courses: SUBJECTS.map((x) => x.full),
    };
  }
  function emitContext() { window.dispatchEvent(new CustomEvent("cardly:context")); }
  window.Cardly = { context, openDeck, toast, confetti, subjects: SUBJECTS };

  /* ---------- global events ---------- */
  document.addEventListener("click", (e) => {
    const t = e.target, at = (s) => t.closest(s);
    if (!at(".pop, #theme-btn, #timer-btn, [data-nav='timer']")) closePops();
    let x;
    if ((x = at("[data-pin]"))) { e.preventDefault(); return togglePin(x.dataset.pin); }
    if ((x = at("[data-toggle]"))) return toggleDone(x.dataset.toggle, x);
    if ((x = at("[data-open]"))) return openDeck(x.dataset.open);
    if ((x = at("[data-cat]"))) return setCat(x.dataset.cat);
    if ((x = at("[data-theme]"))) return x.dataset.theme === "Shuffle" ? shuffleTheme() : applyTheme(THEMES[x.dataset.theme], x.dataset.theme);
    if ((x = at("[data-scroll]"))) return scrollToId(x.dataset.scroll);
    if ((x = at("[data-ai-plan]"))) return aiPlan(BY_ID[x.dataset.aiPlan]);
    if ((x = at("[data-reset]"))) {
      const s = BY_ID[x.dataset.reset];
      if (s && confirm(`Reset your progress for ${s.name}?`)) { s.units.forEach((_, i) => delete S.done[key(s, i)]); save(); refresh(); toast(`Progress reset for ${s.name}`); }
      return;
    }
    if ((x = at("[data-act]"))) {
      if (x.dataset.act === "surprise") surprise();
      if (x.dataset.act === "clear-recent") { S.recent = []; save(); refresh(); }
      return;
    }
    if ((x = at("#demo"))) { demoTouched = Date.now(); return flipDemo(); }
    if ((x = at("[data-nav]"))) {
      const n = x.dataset.nav;
      if (n === "home" && !currentSubject()) { e.preventDefault(); scrollTo({ top: 0, behavior: reduceMotion.matches ? "auto" : "smooth" }); }
      if (n === "search") openPalette();
      if (n === "timer") togglePop(timerPop);
      if (n === "mine") goHomeThen(() => { if (S.fav.length) scrollToId("mine"); else { scrollToId("courses"); toast("Tap ★ on any course to pin it to My classes"); } });
      if (n === "ai" && ai()) ai().toggle();
      return;
    }
    if ((x = at("[data-ai]"))) return ai() && ai().open();
    if (t === modal) closeDeck();
    if (t === pal) closePalette();
  });
  $("#close-modal").addEventListener("click", closeDeck);
  $("#prev").addEventListener("click", () => step(-1));
  $("#next").addEventListener("click", () => step(1));
  $("#mark").addEventListener("click", (e) => cur && toggleDone(cur.k, e.currentTarget));

  document.addEventListener("keydown", (e) => {
    const a = document.activeElement, typing = a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable);
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); return pal.hidden ? openPalette() : closePalette(); }
    if (!pal.hidden) return;
    if (ai() && ai().isOpen()) return; // the chat handles its own keys (Esc closes it)
    if (e.key === "Escape") { if (!themePop.hidden || !timerPop.hidden) return closePops(); return closeDeck(); }
    if (typing) return;
    if (!modal.hidden) {
      if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
      else if (e.key.toLowerCase() === "m" && !e.metaKey && !e.ctrlKey) toggleDone(cur.k, $("#mark"));
      return;
    }
    if (e.key === "/") { e.preventDefault(); openPalette(); }
    else if ((e.key === "Enter" || e.key === " ") && a && a.id === "demo") { e.preventDefault(); demoTouched = Date.now(); flipDemo(); }
  });

  // spotlight that follows the pointer on course cards
  document.addEventListener("pointermove", (e) => {
    const c = e.pointerType === "mouse" && e.target.closest && e.target.closest(".card");
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty("--mx", `${e.clientX - r.left}px`);
    c.style.setProperty("--my", `${e.clientY - r.top}px`);
  }, { passive: true });

  // glassy header once you scroll, and keep sticky chips just under it
  const onScroll = () => top.classList.toggle("scrolled", scrollY > 8);
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  if ("ResizeObserver" in window) new ResizeObserver(() => root.style.setProperty("--top-h", top.offsetHeight + "px")).observe(top);

  // keep countdowns fresh if the tab stays open past midnight
  let today = ymd(new Date());
  setInterval(() => { const t = ymd(new Date()); if (t !== today) { today = t; if (modal.hidden) refresh(); } }, 60000);

  view(false);
  tRender();
})();
