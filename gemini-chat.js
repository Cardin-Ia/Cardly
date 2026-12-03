/* Cardly AI · study chat (vanilla JS)
 * Talks to the Cardly Cloudflare Worker, which forwards Gemini-format requests.
 * Knows what the student is studying via window.Cardly.context() (app.js),
 * renders Markdown, and turns quiz / flashcard replies into interactive widgets.
 * Public API: window.CardlyAI.open() .close() .toggle() .isOpen() .ask(text)
 */
(function () {
  "use strict";
  const API_URL = "https://cardly-gemini.cardin6112008.workers.dev";
  const STORE = "cardly:chat";
  const MAX_SAVED = 60, MAX_SENT = 24, TIMEOUT = 60000;
  const LOGO = "assets/cardlyai.png";

  /* ---------- styles ---------- */
  const style = document.createElement("style");
  style.textContent = `
  @property --gc-a{syntax:"<angle>";inherits:false;initial-value:0deg}
  #gc-toggle{position:fixed;right:22px;bottom:22px;z-index:1900;display:grid;place-items:center;width:66px;height:66px;padding:0;border:0;border-radius:22px;background:linear-gradient(140deg,#101a3a,#231552);cursor:pointer;box-shadow:0 16px 40px -12px color-mix(in srgb,var(--accent,#6ea8ff) 70%,transparent);transition:transform .35s cubic-bezier(.34,1.56,.64,1),box-shadow .3s}
  #gc-toggle::before{content:"";position:absolute;inset:-2px;border-radius:24px;padding:2px;background:conic-gradient(from var(--gc-a),var(--accent,#6ea8ff),var(--accent2,#b18cff),transparent 70%,var(--accent,#6ea8ff));-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;animation:gc-spin 4s linear infinite}
  #gc-toggle:hover{transform:translateY(-3px) scale(1.04)}
  #gc-toggle:active{transform:scale(.95)}
  #gc-toggle img{width:56px;height:56px;object-fit:contain;pointer-events:none;transition:transform .3s,opacity .2s}
  #gc-toggle .gc-x{position:absolute;width:24px;height:24px;color:#fff;opacity:0;transform:rotate(-90deg) scale(.5);transition:all .3s cubic-bezier(.34,1.56,.64,1)}
  #gc-toggle.is-open img{opacity:0;transform:scale(.5)}
  #gc-toggle.is-open .gc-x{opacity:1;transform:none}
  #gc-toggle .gc-tip{position:absolute;right:calc(100% + 12px);top:50%;padding:8px 12px;border-radius:12px;background:var(--card,#0d1530);border:1px solid var(--line-strong,rgba(255,255,255,.15));color:var(--text,#fff);font:700 13px Figtree,system-ui,sans-serif;white-space:nowrap;opacity:0;transform:translate(6px,-50%);pointer-events:none;transition:all .25s}
  #gc-toggle:hover .gc-tip{opacity:1;transform:translate(0,-50%)}
  #gc-toggle.is-open .gc-tip{display:none}
  @keyframes gc-spin{to{--gc-a:360deg}}

  #gc-window{position:fixed;right:22px;bottom:100px;z-index:2000;display:flex;flex-direction:column;width:410px;height:min(680px,calc(100vh - 130px));height:min(680px,calc(100dvh - 130px));border-radius:26px;border:1px solid var(--line-strong,rgba(255,255,255,.15));background:color-mix(in srgb,var(--bg,#060b18) 86%,transparent);-webkit-backdrop-filter:blur(26px) saturate(160%);backdrop-filter:blur(26px) saturate(160%);box-shadow:0 40px 100px -24px rgba(0,0,0,.65);color:var(--text,#fff);font:400 14.5px/1.55 Figtree,system-ui,sans-serif;overflow:hidden;transform-origin:bottom right;opacity:0;visibility:hidden;transform:translateY(16px) scale(.94);pointer-events:none;transition:opacity .22s,transform .4s cubic-bezier(.34,1.56,.64,1),visibility 0s .4s}
  #gc-window.open{opacity:1;visibility:visible;transform:none;pointer-events:auto;transition:opacity .22s,transform .4s cubic-bezier(.34,1.56,.64,1)}
  #gc-window .i{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
  #gc-window button{font:inherit;color:inherit}

  #gc-head{display:flex;align-items:center;gap:12px;padding:14px 12px 14px 16px;border-bottom:1px solid var(--line,rgba(255,255,255,.09))}
  .gc-ava{position:relative;display:grid;place-items:center;width:42px;height:42px;flex:none;border-radius:14px;background:linear-gradient(140deg,#101a3a,#2a1a63);box-shadow:inset 0 0 0 1px rgba(255,255,255,.12)}
  .gc-ava img{width:36px;height:36px;object-fit:contain}
  .gc-ava::after{content:"";position:absolute;right:-2px;bottom:-2px;width:11px;height:11px;border-radius:50%;background:#34d399;border:2px solid var(--bg,#060b18)}
  .gc-title{flex:1;min-width:0}
  .gc-title b{display:block;font:800 16px/1.2 "Bricolage Grotesque",Figtree,sans-serif;letter-spacing:-.01em}
  .gc-title small{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--muted,#93a3c8);font-size:12.5px;font-weight:600}
  .gc-hbtn{display:grid;place-items:center;width:38px;height:38px;flex:none;border:0;border-radius:12px;background:transparent;color:var(--muted,#93a3c8);cursor:pointer;transition:background .2s,color .2s}
  .gc-hbtn:hover{background:color-mix(in srgb,var(--text,#fff) 8%,transparent);color:var(--text,#fff)}

  #gc-messages{flex:1;overflow-y:auto;padding:16px 14px 8px;display:flex;flex-direction:column;gap:12px;overscroll-behavior:contain;scroll-behavior:smooth}
  #gc-messages::-webkit-scrollbar{width:6px}
  #gc-messages::-webkit-scrollbar-thumb{background:var(--line-strong,rgba(255,255,255,.15));border-radius:6px}
  .gc-msg{max-width:88%;padding:10px 14px;border-radius:18px;word-wrap:break-word;overflow-wrap:anywhere;animation:gc-pop .35s cubic-bezier(.34,1.56,.64,1)}
  @keyframes gc-pop{from{opacity:0;transform:translateY(8px) scale(.97)}}
  .gc-msg.user{align-self:flex-end;background:linear-gradient(135deg,var(--accent,#6ea8ff),var(--accent2,#b18cff));color:var(--on-accent,#050a17);font-weight:600;border-bottom-right-radius:6px;white-space:pre-wrap}
  .gc-msg.ai{align-self:flex-start;max-width:96%;background:color-mix(in srgb,var(--card,#0d1530) 80%,transparent);border:1px solid var(--line,rgba(255,255,255,.09));border-bottom-left-radius:6px}
  .gc-msg.err{border-color:color-mix(in srgb,#f87171 55%,transparent);background:color-mix(in srgb,#f87171 10%,var(--card,#0d1530))}
  .gc-reveal>*{animation:gc-in .45s both;animation-delay:calc(var(--d,0) * 70ms)}
  @keyframes gc-in{from{opacity:0;transform:translateY(6px)}}
  .gc-md>:first-child{margin-top:0}.gc-md>:last-child{margin-bottom:0}
  .gc-md p{margin:0 0 8px}
  .gc-md h3,.gc-md h4,.gc-md h5,.gc-md h6{margin:12px 0 6px;font:800 15px/1.3 "Bricolage Grotesque",Figtree,sans-serif}
  .gc-md h3{font-size:16.5px}
  .gc-md ul,.gc-md ol{margin:4px 0 8px;padding-left:22px}
  .gc-md li{margin:3px 0}
  .gc-md li::marker{color:var(--accent,#6ea8ff);font-weight:700}
  .gc-md strong{color:var(--text,#fff);font-weight:800}
  .gc-md a{color:var(--accent,#6ea8ff);font-weight:700}
  .gc-md code{padding:1px 6px;border-radius:6px;background:color-mix(in srgb,var(--text,#fff) 10%,transparent);font:500 .9em ui-monospace,SFMono-Regular,Menlo,monospace}
  .gc-md pre{margin:8px 0;padding:12px;border-radius:12px;background:rgba(0,0,0,.35);overflow-x:auto}
  [data-light] .gc-md pre{background:#eef2fa}
  .gc-md pre code{padding:0;background:none;font-size:12.5px}
  .gc-md blockquote{margin:8px 0;padding:6px 12px;border-left:3px solid var(--accent2,#b18cff);border-radius:4px;background:color-mix(in srgb,var(--accent2,#b18cff) 8%,transparent)}
  .gc-md hr{border:0;border-top:1px solid var(--line-strong,rgba(255,255,255,.15));margin:12px 0}
  .gc-table{overflow-x:auto;margin:8px 0}
  .gc-md table{border-collapse:collapse;font-size:13px;min-width:100%}
  .gc-md th,.gc-md td{padding:6px 9px;border:1px solid var(--line-strong,rgba(255,255,255,.15));text-align:left;vertical-align:top}
  .gc-md th{background:color-mix(in srgb,var(--text,#fff) 6%,transparent)}
  .gc-acts{display:flex;gap:4px;margin:6px 0 -4px -6px}
  .gc-acts button{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 8px;border:0;border-radius:8px;background:none;color:var(--muted,#93a3c8);font-size:12px!important;font-weight:700!important;cursor:pointer;opacity:.75;transition:all .2s}
  .gc-acts button:hover{opacity:1;background:color-mix(in srgb,var(--text,#fff) 8%,transparent);color:var(--text,#fff)}
  .gc-acts .i{width:14px!important;height:14px!important}
  .gc-retry{margin-top:8px;display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:10px;border:1px solid var(--line-strong,rgba(255,255,255,.15));background:var(--card,#0d1530);cursor:pointer;font-weight:700!important;font-size:13px!important}

  .gc-typing{display:flex;align-items:center;gap:10px;color:var(--muted,#93a3c8);font-weight:600;font-size:13px}
  .gc-dots{display:flex;gap:4px}
  .gc-dots i{width:7px;height:7px;border-radius:50%;background:linear-gradient(135deg,var(--accent,#6ea8ff),var(--accent2,#b18cff));animation:gc-bounce 1.2s ease-in-out infinite}
  .gc-dots i:nth-child(2){animation-delay:.15s}.gc-dots i:nth-child(3){animation-delay:.3s}
  @keyframes gc-bounce{0%,60%,100%{transform:translateY(0);opacity:.5}30%{transform:translateY(-6px);opacity:1}}

  .gc-hello{margin:auto 0;padding:8px 4px;text-align:center}
  .gc-hello-art{display:grid;place-items:center;width:84px;height:84px;margin:0 auto 12px;border-radius:26px;background:linear-gradient(140deg,#101a3a,#2a1a63);box-shadow:0 20px 50px -16px color-mix(in srgb,var(--accent2,#b18cff) 80%,transparent);animation:gc-float 5s ease-in-out infinite}
  .gc-hello-art img{width:72px;height:72px;object-fit:contain}
  @keyframes gc-float{50%{transform:translateY(-6px) rotate(-3deg)}}
  .gc-hello h3{margin:0 0 6px;font:800 21px/1.2 "Bricolage Grotesque",Figtree,sans-serif;letter-spacing:-.02em}
  .gc-hello p{margin:0 auto 16px;max-width:300px;color:var(--muted,#93a3c8);font-size:14px}
  .gc-hello p b{color:var(--text,#fff)}
  .gc-suggest{display:grid;grid-template-columns:1fr 1fr;gap:8px;text-align:left}
  .gc-sug{display:flex;flex-direction:column;gap:2px;padding:10px 12px;border-radius:14px;border:1px solid var(--line,rgba(255,255,255,.09));background:color-mix(in srgb,var(--card,#0d1530) 70%,transparent);cursor:pointer;transition:transform .2s,border-color .2s,background .2s}
  .gc-sug:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--accent,#6ea8ff) 55%,transparent);background:var(--card-hover,#141f44)}
  .gc-sug b{font-size:13.5px;font-weight:800}
  .gc-sug small{color:var(--muted,#93a3c8);font-size:12px;line-height:1.35}

  #gc-chips{display:flex;gap:6px;overflow-x:auto;padding:8px 12px 0;scrollbar-width:none}
  #gc-chips::-webkit-scrollbar{display:none}
  #gc-chips:empty{display:none}
  .gc-chip{flex:none;height:32px;padding:0 12px;border-radius:999px;border:1px solid var(--line-strong,rgba(255,255,255,.15));background:color-mix(in srgb,var(--card,#0d1530) 70%,transparent);cursor:pointer;font-size:12.5px!important;font-weight:700!important;white-space:nowrap;transition:all .2s}
  .gc-chip:hover{border-color:color-mix(in srgb,var(--accent,#6ea8ff) 60%,transparent);background:var(--card-hover,#141f44)}

  #gc-form{display:flex;align-items:flex-end;gap:8px;padding:10px 12px 6px}
  #gc-input{flex:1;min-height:46px;max-height:150px;padding:12px 14px;border-radius:16px;border:1px solid var(--line-strong,rgba(255,255,255,.15));background:color-mix(in srgb,var(--card,#0d1530) 85%,transparent);color:var(--text,#fff);font:500 15px/1.4 Figtree,system-ui,sans-serif;resize:none;outline:0;transition:border-color .2s,box-shadow .2s}
  #gc-input:focus{border-color:color-mix(in srgb,var(--accent,#6ea8ff) 70%,transparent);box-shadow:0 0 0 4px color-mix(in srgb,var(--accent,#6ea8ff) 15%,transparent)}
  #gc-input::placeholder{color:var(--muted,#93a3c8)}
  #gc-send{display:grid;place-items:center;width:46px;height:46px;flex:none;border:0;border-radius:16px;background:linear-gradient(135deg,var(--accent,#6ea8ff),var(--accent2,#b18cff));color:var(--on-accent,#050a17);cursor:pointer;transition:transform .2s,opacity .2s}
  #gc-send:hover{transform:translateY(-1px)}
  #gc-send:disabled{opacity:.4;cursor:default;transform:none}
  #gc-send .i{width:20px;height:20px;stroke-width:2.5}
  .gc-note{margin:0;padding:0 14px 10px;text-align:center;color:var(--muted,#93a3c8);font-size:11px;opacity:.8}

  .gc-quiz{margin:8px 0 4px;padding:14px;border-radius:16px;border:1px solid color-mix(in srgb,var(--accent2,#b18cff) 45%,transparent);background:color-mix(in srgb,var(--accent2,#b18cff) 7%,transparent)}
  .gq-top{display:flex;justify-content:space-between;gap:8px;margin-bottom:8px;color:var(--muted,#93a3c8);font-size:12px;font-weight:800;letter-spacing:.04em;text-transform:uppercase}
  .gq-bar{height:4px;margin-bottom:12px;border-radius:4px;background:color-mix(in srgb,var(--text,#fff) 10%,transparent);overflow:hidden}
  .gq-bar i{display:block;height:100%;background:linear-gradient(90deg,var(--accent,#6ea8ff),var(--accent2,#b18cff));transition:width .4s}
  .gq-q{margin:0 0 10px;font-weight:800;font-size:15px;line-height:1.4}
  .gq-choices{display:grid;gap:7px}
  .gq-choices button{display:flex;gap:10px;align-items:flex-start;width:100%;padding:10px 12px;border-radius:12px;border:1px solid var(--line-strong,rgba(255,255,255,.15));background:color-mix(in srgb,var(--card,#0d1530) 80%,transparent);text-align:left;cursor:pointer;font-size:14px!important;line-height:1.4;transition:all .2s}
  .gq-choices button:not(:disabled):hover{border-color:color-mix(in srgb,var(--accent,#6ea8ff) 60%,transparent);transform:translateX(2px)}
  .gq-choices button b{display:grid;place-items:center;width:22px;height:22px;flex:none;border-radius:7px;background:color-mix(in srgb,var(--text,#fff) 10%,transparent);font-size:12px}
  .gq-choices button:disabled{cursor:default}
  .gq-choices .right{border-color:#34d399;background:color-mix(in srgb,#34d399 18%,transparent)}
  .gq-choices .right b{background:#34d399;color:#052e1c}
  .gq-choices .wrong{border-color:#f87171;background:color-mix(in srgb,#f87171 16%,transparent);animation:gc-shake .4s}
  .gq-choices .wrong b{background:#f87171;color:#3b0a0a}
  @keyframes gc-shake{25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}
  .gq-why{margin:10px 0 0;padding:10px 12px;border-radius:12px;background:color-mix(in srgb,var(--text,#fff) 6%,transparent);font-size:13.5px}
  .gq-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
  .gc-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;padding:0 14px;border-radius:11px;border:1px solid var(--line-strong,rgba(255,255,255,.15));background:var(--card,#0d1530);cursor:pointer;font-size:13px!important;font-weight:800!important;transition:all .2s}
  .gc-btn:hover{background:var(--card-hover,#141f44)}
  .gc-btn.pri{border:0;background:linear-gradient(135deg,var(--accent,#6ea8ff),var(--accent2,#b18cff));color:var(--on-accent,#050a17)}
  .gq-done{text-align:center}
  .gq-done strong{display:block;font:800 30px/1.1 "Bricolage Grotesque",Figtree,sans-serif}
  .gq-done .gq-row{justify-content:center}

  .gc-deck{display:flex;align-items:center;gap:12px;margin:8px 0 4px;padding:12px;border-radius:16px;border:1px solid color-mix(in srgb,var(--accent,#6ea8ff) 45%,transparent);background:color-mix(in srgb,var(--accent,#6ea8ff) 8%,transparent)}
  .gc-deck-ic{display:grid;place-items:center;width:44px;height:44px;flex:none;border-radius:13px;background:linear-gradient(135deg,var(--accent,#6ea8ff),var(--accent2,#b18cff));color:var(--on-accent,#050a17)}
  .gc-deck-ic .i{width:22px!important;height:22px!important}
  .gc-deck-t{flex:1;min-width:0}
  .gc-deck-t b{display:block;font-weight:800}
  .gc-deck-t small{color:var(--muted,#93a3c8);font-size:12px}
  .gc-deck .gq-row{margin:8px 0 0}

  #gc-study{position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;background:var(--bg,#060b18);animation:gc-pop .35s cubic-bezier(.34,1.56,.64,1)}
  #gc-study[hidden]{display:none}
  .gs-head{display:flex;align-items:center;gap:8px;padding:12px;padding-top:max(12px,env(safe-area-inset-top));border-bottom:1px solid var(--line,rgba(255,255,255,.09))}
  .gs-head b{flex:1;font:800 16px "Bricolage Grotesque",Figtree,sans-serif}
  .gs-head span{color:var(--muted,#93a3c8);font-weight:700;font-size:13px;font-variant-numeric:tabular-nums}
  .gs-bar{height:4px;background:color-mix(in srgb,var(--text,#fff) 8%,transparent)}
  .gs-bar i{display:block;height:100%;background:linear-gradient(90deg,var(--accent,#6ea8ff),var(--accent2,#b18cff));transition:width .35s}
  .gs-stage{flex:1;display:grid;place-items:center;padding:18px;perspective:1200px}
  .gs-card{position:relative;width:100%;max-width:520px;height:100%;max-height:330px;padding:0;border:0;background:none;cursor:pointer;transform-style:preserve-3d;transition:transform .6s cubic-bezier(.34,1.3,.64,1)}
  .gs-card.flipped{transform:rotateY(180deg)}
  .gs-face{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:22px;border-radius:22px;-webkit-backface-visibility:hidden;backface-visibility:hidden;border:1px solid var(--line-strong,rgba(255,255,255,.15));text-align:center;overflow:auto}
  .gs-face small{color:var(--muted,#93a3c8);font-size:11.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase}
  .gs-front{background:linear-gradient(145deg,color-mix(in srgb,var(--accent,#6ea8ff) 26%,var(--card,#0d1530)),color-mix(in srgb,var(--accent2,#b18cff) 20%,var(--card,#0d1530)))}
  .gs-front div{font:800 clamp(18px,4.6vw,24px)/1.25 "Bricolage Grotesque",Figtree,sans-serif}
  .gs-back{transform:rotateY(180deg);background:var(--card,#0d1530)}
  .gs-back div{font-size:16px;line-height:1.5}
  .gs-ctl{display:flex;align-items:center;justify-content:center;gap:10px;padding:4px 16px}
  .gs-ctl .gc-btn{height:44px;min-width:44px}
  .gs-ctl .gc-btn.pri{flex:1;max-width:200px}
  .gs-hint{margin:0;padding:10px 16px max(14px,env(safe-area-inset-bottom));text-align:center;color:var(--muted,#93a3c8);font-size:12px}

  @media (max-width:720px){
    body.has-bnav #gc-toggle{display:none}
    #gc-toggle{right:16px;bottom:16px;width:58px;height:58px;border-radius:19px}
    #gc-window{left:0;right:0;top:0;bottom:auto;width:100%;height:100vh;height:100dvh;max-height:none;border-radius:0;border:0;background:var(--bg,#060b18);transform-origin:bottom center;transform:translateY(60px)}
    #gc-head{padding-top:max(14px,env(safe-area-inset-top))}
    .gc-note{padding-bottom:max(10px,env(safe-area-inset-bottom))}
    body.gc-open{overflow:hidden}
    .gc-suggest{grid-template-columns:1fr 1fr}
    #gc-input{font-size:16px}
  }
  @media (prefers-reduced-motion:reduce){#gc-toggle::before,.gc-hello-art{animation:none}}
  `;
  document.head.appendChild(style);

  /* ---------- helpers ---------- */
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ic = (n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const ctx = () => { try { return (window.Cardly && window.Cardly.context()) || {}; } catch (e) { return {}; } };
  const mobile = () => matchMedia("(max-width: 720px)").matches;

  /* ---------- DOM ---------- */
  const toggle = document.createElement("button");
  toggle.id = "gc-toggle";
  toggle.type = "button";
  toggle.setAttribute("aria-label", "Open Cardly AI chat");
  toggle.setAttribute("aria-expanded", "false");
  toggle.innerHTML = `<img src="${LOGO}" alt="" /><svg class="gc-x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg><span class="gc-tip">Ask Cardly AI ✨</span>`;

  const win = document.createElement("section");
  win.id = "gc-window";
  win.setAttribute("role", "dialog");
  win.setAttribute("aria-label", "Cardly AI chat");
  win.innerHTML = `
    <header id="gc-head">
      <span class="gc-ava"><img src="${LOGO}" alt="" /></span>
      <div class="gc-title"><b>Cardly AI</b><small id="gc-status">Your AP study buddy</small></div>
      <button class="gc-hbtn" id="gc-new" type="button" aria-label="New chat" title="New chat">${ic("plus")}</button>
      <button class="gc-hbtn" id="gc-close" type="button" aria-label="Close chat" title="Close (Esc)">${ic("x")}</button>
    </header>
    <div id="gc-messages" role="log" aria-live="polite"></div>
    <div id="gc-chips" aria-label="Suggested follow-ups"></div>
    <form id="gc-form" autocomplete="off">
      <textarea id="gc-input" rows="1" maxlength="12000" placeholder="Ask about any AP topic…" aria-label="Message Cardly AI"></textarea>
      <button id="gc-send" type="submit" aria-label="Send">${ic("send")}</button>
    </form>
    <p class="gc-note">Cardly AI can make mistakes, so double-check important facts. Don't share personal info.</p>
    <div id="gc-study" hidden>
      <div class="gs-head">
        <button class="gc-hbtn" id="gs-back" type="button" aria-label="Back to chat">${ic("back")}</button>
        <b>Flashcards</b><span id="gs-count"></span>
        <button class="gc-hbtn" id="gs-shuffle" type="button" aria-label="Shuffle cards" title="Shuffle">${ic("dice")}</button>
      </div>
      <div class="gs-bar"><i id="gs-bar"></i></div>
      <div class="gs-stage"><button class="gs-card" id="gs-card" type="button" aria-live="polite"><div class="gs-face gs-front"><small>Term</small><div id="gs-front"></div></div><div class="gs-face gs-back"><small>Definition</small><div id="gs-backtxt"></div></div></button></div>
      <div class="gs-ctl">
        <button class="gc-btn" id="gs-prev" type="button" aria-label="Previous card">${ic("left")}</button>
        <button class="gc-btn pri" id="gs-flip" type="button">Flip card</button>
        <button class="gc-btn" id="gs-next" type="button" aria-label="Next card">${ic("right")}</button>
      </div>
      <p class="gs-hint">Tap the card or press Space to flip · ← → to move</p>
    </div>`;
  document.body.appendChild(toggle);
  document.body.appendChild(win);

  const msgsEl = win.querySelector("#gc-messages");
  const inputEl = win.querySelector("#gc-input");
  const sendBtn = win.querySelector("#gc-send");
  const chipsEl = win.querySelector("#gc-chips");
  const statusEl = win.querySelector("#gc-status");
  const studyEl = win.querySelector("#gc-study");

  /* ---------- state ---------- */
  let open = false, loading = false, openedAt = 0;
  let msgs = [];
  try { const saved = JSON.parse(localStorage.getItem(STORE) || "[]"); if (Array.isArray(saved)) msgs = saved.filter((m) => m && (m.role === "user" || m.role === "model") && typeof m.text === "string"); } catch (e) {}
  const persist = () => { try { localStorage.setItem(STORE, JSON.stringify(msgs.slice(-MAX_SAVED))); } catch (e) {} };

  /* ---------- prompt building ---------- */
  const FORMATS = {
    quiz: "Reply with one short, upbeat intro sentence, then a ```quiz code block containing ONLY a JSON array of 5 objects shaped {\"q\": question, \"choices\": [4 answer strings], \"answer\": index of the correct choice (0-3), \"why\": one-sentence explanation}. Match AP exam difficulty, use plausible distractors and vary the position of the correct answer.",
    cards: "Reply with one short intro sentence, then a ```cards code block containing ONLY a JSON array of 10 to 16 objects shaped {\"front\": term or question, \"back\": concise definition or answer (25 words max)}. Cover the most testable ideas.",
  };
  function systemText() {
    const c = ctx(), s = c.subject, d = c.deck;
    const today = new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    const lines = [
      "You are Cardly AI, the built-in study buddy on Cardly (cardly.study), a free website with unit-by-unit Quizlet flashcard decks for every AP course. You help high-school students understand AP content and do well on their AP exams.",
      "",
      "How to respond:",
      "- Be warm, encouraging and concise. Use short paragraphs and bullet points, and **bold** key terms. Format with Markdown (headings, lists, tables when they help).",
      "- Never use LaTeX. Write math and science with plain text and Unicode symbols (x², √, π, Δ, ∫, →, ≤, ≈).",
      "- Teach, don't just tell: give a quick example, analogy or memory trick, and end with a short follow-up offer when it helps.",
      "- Stay accurate to the current College Board Course and Exam Description (CED). If you're unsure about something, say so instead of guessing.",
      "- For essays, DBQs, LEQs and FRQs, coach the student and give feedback using the official AP rubric instead of writing graded work for them.",
      "- When the student asks to be quizzed, tested or given practice multiple-choice questions: " + FORMATS.quiz,
      "- When the student asks for flashcards: " + FORMATS.cards,
      "- Cardly turns those code blocks into an interactive quiz or flip cards, so never mention JSON or code blocks to the student.",
      "",
      `App context (today is ${today}):`,
    ];
    if (s) {
      lines.push(`- The student is looking at ${s.full} (${s.category}). ${s.examLabel}: ${s.examDate}${s.daysLeft >= 0 ? ` (${s.daysLeft} days away)` : " (already happened)"}.`);
      if (d) lines.push(`- They have the deck "${d.title}" open right now (deck ${d.number} of ${s.decks.length}). Questions like "this unit" or "quiz me" refer to this deck.`);
      lines.push(`- Decks in this course: ${s.decks.map((x) => `${x.title}${x.studied ? " (studied)" : ""}`).join("; ")}.`);
    } else lines.push("- The student is on the Cardly home page (no course open).");
    if (c.pinned && c.pinned.length) lines.push(`- Their pinned classes (exam dates): ${c.pinned.join(", ")}.`);
    lines.push(`- Progress: ${c.studied || 0} decks marked studied, ${c.streak || 0}-day study streak.`);
    return lines.join("\n");
  }
  function buildContents() {
    const hist = [];
    for (const m of msgs.slice(-MAX_SENT)) {
      if (m.err) continue;
      const text = m.send || m.text;
      const last = hist[hist.length - 1];
      if (last && last.role === m.role) last.parts[0].text += "\n\n" + text; // keep turns alternating
      else hist.push({ role: m.role, parts: [{ text }] });
    }
    while (hist.length && hist[0].role !== "user") hist.shift();
    return [
      { role: "user", parts: [{ text: systemText() }] },
      { role: "model", parts: [{ text: "Got it! I'm Cardly AI and I'll follow these instructions and use this context." }] },
      ...hist,
    ];
  }

  /* ---------- API ---------- */
  async function callAI() {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT);
    let res, data;
    try {
      res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: buildContents(), generationConfig: { temperature: 0.7 } }),
        signal: ctl.signal,
      });
      data = await res.json().catch(() => null);
    } catch (e) {
      throw new Error(e.name === "AbortError" ? "That took too long to answer. Please try again; shorter questions are faster." : "I couldn't reach the Cardly AI server. Check your internet connection and try again.");
    } finally { clearTimeout(timer); }
    if (!res.ok || !data || data.error) {
      const m = (data && data.error && (data.error.message || data.error)) || "";
      if (res.status === 429 || /quota|rate/i.test(m)) throw new Error("I'm getting a lot of questions right now. Give me a few seconds and try again.");
      if (res.status >= 500) throw new Error("The AI service hiccuped. Please try again in a moment.");
      throw new Error(m ? `Something went wrong: ${m}` : `Something went wrong (error ${res.status}).`);
    }
    const cand = data.candidates && data.candidates[0];
    const text = ((cand && cand.content && cand.content.parts) || []).filter((p) => p && p.text && !p.thought).map((p) => p.text).join("").trim()
      || (typeof data.text === "string" && data.text) || (typeof data.reply === "string" && data.reply) || "";
    if (!text) {
      if ((data.promptFeedback && data.promptFeedback.blockReason) || (cand && /SAFETY|BLOCK|PROHIBITED/.test(cand.finishReason || ""))) throw new Error("I can't help with that one. Try asking about your AP coursework instead!");
      throw new Error("I didn't get an answer back. Please try again.");
    }
    return text;
  }

  /* ---------- markdown ---------- */
  function inline(s) { // s is already HTML-escaped
    const codes = [];
    s = s.replace(/`([^`\n]+)`/g, (_, c) => `\u0002${codes.push(c) - 1}\u0002`);
    s = s.replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>")
      .replace(/__([^_\n]+?)__/g, "<strong>$1</strong>")
      .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\w)/g, "$1<em>$2</em>")
      .replace(/(^|[^_\w])_(?!\s)([^_\n]+?)_(?!\w)/g, "$1<em>$2</em>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    return s.replace(/\u0002(\d+)\u0002/g, (_, i) => `<code>${codes[+i]}</code>`);
  }
  function parseJSON(code) {
    const t = code.trim().replace(/,\s*([\]}])/g, "$1");
    try { return JSON.parse(t); } catch (e) {}
    const a = t.indexOf("["), b = t.lastIndexOf("]");
    if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e) {} }
    return null;
  }
  function widgetFrom(lang, code) {
    if (!/^(quiz|cards|flashcards|json|)$/.test(lang)) return null;
    let v = parseJSON(code);
    if (v && !Array.isArray(v)) v = v.questions || v.quiz || v.cards || v.flashcards || null;
    if (!Array.isArray(v) || !v.length) return null;
    const quiz = v.map((o) => o && {
      q: o.q || o.question, choices: o.choices || o.options || o.answers,
      answer: typeof o.answer === "number" ? o.answer : (o.choices || o.options || []).indexOf(o.answer), why: o.why || o.explanation || "",
    }).filter((o) => o && o.q && Array.isArray(o.choices) && o.choices.length >= 2 && o.answer >= 0 && o.answer < o.choices.length);
    if (quiz.length) return { type: "quiz", items: quiz };
    const cards = v.map((o) => o && { front: o.front || o.term || o.q || o.question, back: o.back || o.definition || o.def || o.a || o.answer }).filter((o) => o && o.front && o.back);
    if (cards.length) return { type: "cards", items: cards.map((c) => ({ front: String(c.front), back: String(c.back) })) };
    return null;
  }
  function md(src) {
    const blocks = [], widgets = [];
    src = String(src).replace(/\r/g, "").replace(/```([\w-]*)[^\n]*\n([\s\S]*?)(?:```|$)/g, (_, lang, code) => `\n\u0001${blocks.push({ lang: lang.toLowerCase(), code }) - 1}\u0001\n`);
    const L = esc(src).split("\n");
    const isBlockStart = (l) => /^\s*(#{1,4}\s|[-*+]\s|\d+[.)]\s|&gt;|\|)/.test(l) || /^\u0001\d+\u0001$/.test(l.trim());
    let out = "", i = 0;
    while (i < L.length) {
      const l = L[i], t = l.trim();
      if (!t) { i++; continue; }
      let m;
      if ((m = t.match(/^\u0001(\d+)\u0001$/))) {
        const b = blocks[+m[1]], w = widgetFrom(b.lang, b.code);
        if (w) out += `<div class="gc-w" data-w="${widgets.push(w) - 1}"></div>`;
        else out += `<pre><code>${esc(b.code.replace(/\n$/, ""))}</code></pre>`;
        i++; continue;
      }
      if ((m = l.match(/^\s*(#{1,4})\s+(.*)$/))) { const h = m[1].length + 2; out += `<h${h}>${inline(m[2].replace(/\s*#+\s*$/, ""))}</h${h}>`; i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out += "<hr>"; i++; continue; }
      if (/^\s*&gt;/.test(l)) {
        const q = [];
        while (i < L.length && /^\s*&gt;/.test(L[i])) q.push(inline(L[i++].replace(/^\s*&gt;\s?/, "")));
        out += `<blockquote>${q.join("<br>")}</blockquote>`; continue;
      }
      if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < L.length && /^\s*\|?\s*:?-{2,}/.test(L[i + 1])) {
        const row = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim()));
        const head = row(l); i += 2;
        const rows = [];
        while (i < L.length && /^\s*\|/.test(L[i])) rows.push(row(L[i++]));
        out += `<div class="gc-table"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
        continue;
      }
      if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
        const items = [];
        while (i < L.length) {
          const li = L[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
          if (li) { items.push({ ind: li[1].replace(/\t/g, "    ").length, ord: /\d/.test(li[2]), start: parseInt(li[2], 10), text: li[3] }); i++; continue; }
          if (items.length && L[i].trim() && /^\s{2,}/.test(L[i]) && !isBlockStart(L[i])) { items[items.length - 1].text += "<br>" + L[i].trim(); i++; continue; }
          if (!L[i].trim() && i + 1 < L.length && /^\s*([-*+]|\d+[.)])\s+/.test(L[i + 1])) { i++; continue; }
          break;
        }
        const stack = [];
        for (const it of items) {
          while (stack.length && it.ind < stack[stack.length - 1].ind) out += `</li></${stack.pop().tag}>`;
          const topS = stack[stack.length - 1];
          const tag = it.ord ? "ol" : "ul", openTag = `<${tag}${it.ord && it.start > 1 ? ` start="${it.start}"` : ""}><li>`;
          if (!topS || it.ind > topS.ind) { stack.push({ ind: it.ind, tag }); out += openTag; }
          else if (topS.tag !== tag) { out += `</li></${stack.pop().tag}>`; stack.push({ ind: it.ind, tag }); out += openTag; }
          else out += "</li><li>";
          out += inline(it.text);
        }
        while (stack.length) out += `</li></${stack.pop().tag}>`;
        continue;
      }
      const p = [];
      while (i < L.length && L[i].trim() && !(p.length && isBlockStart(L[i]))) p.push(inline(L[i++].trim()));
      out += `<p>${p.join("<br>")}</p>`;
    }
    return { html: out, widgets };
  }

  /* ---------- widgets ---------- */
  function mountQuiz(el, items) {
    let idx = 0, score = 0;
    const L = "ABCDEFGH";
    const show = () => {
      if (idx >= items.length) {
        const perfect = score === items.length;
        el.innerHTML = `<div class="gc-quiz gq-done"><div class="gq-top"><span>Quiz complete</span><span>${perfect ? "🏆" : score / items.length >= 0.6 ? "🎉" : "💪"}</span></div><strong>${score} / ${items.length}</strong><p class="gq-q" style="font-weight:600;margin-top:6px">${perfect ? "Perfect score. You're ready for this!" : score / items.length >= 0.6 ? "Nice work! Review the ones you missed." : "Good effort. Let's keep practicing."}</p><div class="gq-row"><button class="gc-btn" data-q="again" type="button">${ic("refresh")} Retake</button><button class="gc-btn pri" data-q="more" type="button">${ic("spark")} New questions</button></div></div>`;
        if (perfect && window.Cardly) window.Cardly.confetti(120);
        return;
      }
      const q = items[idx];
      el.innerHTML = `<div class="gc-quiz"><div class="gq-top"><span>Question ${idx + 1} of ${items.length}</span><span>Score ${score}</span></div><div class="gq-bar"><i style="width:${(idx / items.length) * 100}%"></i></div><p class="gq-q">${inline(esc(q.q))}</p><div class="gq-choices">${q.choices.map((c, j) => `<button type="button" data-c="${j}"><b>${L[j]}</b><span>${inline(esc(String(c)))}</span></button>`).join("")}</div><div class="gq-after"></div></div>`;
    };
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.q === "again") { idx = 0; score = 0; return show(); }
      if (b.dataset.q === "more") return send("Quiz me again with 5 new, slightly harder questions on the same topic.", { kind: "quiz" });
      if (b.dataset.q === "next") { idx++; return show(); }
      if (b.dataset.c == null) return;
      const q = items[idx], pick = +b.dataset.c, ok = pick === q.answer;
      if (ok) score++;
      el.querySelectorAll(".gq-choices button").forEach((x) => { x.disabled = true; const j = +x.dataset.c; if (j === q.answer) x.classList.add("right"); else if (j === pick) x.classList.add("wrong"); });
      el.querySelector(".gq-after").innerHTML = `<div class="gq-why">${ok ? "✅ <b>Correct!</b> " : `❌ <b>Not quite.</b> The answer is ${L[q.answer]}. `}${inline(esc(q.why || ""))}</div><div class="gq-row"><button class="gc-btn pri" type="button" data-q="next">${idx + 1 < items.length ? "Next question" : "See my score"} ${ic("right")}</button></div>`;
      el.querySelector(".gq-top span:last-child").textContent = `Score ${score}`;
      el.querySelector(".gq-after").scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    show();
  }
  function mountCards(el, items) {
    el.innerHTML = `<div class="gc-deck"><span class="gc-deck-ic">${ic("cards")}</span><div class="gc-deck-t"><b>${items.length} flashcards ready</b><small>${esc(items.slice(0, 3).map((c) => c.front).join(" · "))}${items.length > 3 ? " …" : ""}</small><div class="gq-row"><button class="gc-btn pri" type="button" data-k="study">${ic("play")} Study now</button><button class="gc-btn" type="button" data-k="copy" title="Paste into Quizlet → Create → Import">${ic("copy")} Copy for Quizlet</button></div></div></div>`;
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.k === "study") openStudy(items);
      if (b.dataset.k === "copy") copy(items.map((c) => `${c.front.replace(/\s+/g, " ")}\t${c.back.replace(/\s+/g, " ")}`).join("\n"), b, "Copied! Paste into Quizlet's Import box");
    });
  }

  /* ---------- flashcard study mode ---------- */
  let deck = [], di = 0;
  const cardEl = win.querySelector("#gs-card");
  function openStudy(items) { deck = items.slice(); di = 0; studyEl.hidden = false; drawCard(); setTimeout(() => cardEl.focus(), 50); }
  function closeStudy() { studyEl.hidden = true; inputEl.focus({ preventScroll: true }); }
  function drawCard() {
    cardEl.classList.remove("flipped");
    const c = deck[di];
    win.querySelector("#gs-front").innerHTML = inline(esc(c.front));
    setTimeout(() => { win.querySelector("#gs-backtxt").innerHTML = inline(esc(c.back)); }, 150);
    win.querySelector("#gs-count").textContent = `${di + 1} / ${deck.length}`;
    win.querySelector("#gs-bar").style.width = `${((di + 1) / deck.length) * 100}%`;
  }
  const flip = () => cardEl.classList.toggle("flipped");
  const move = (d) => { di = (di + d + deck.length) % deck.length; drawCard(); if (di === 0 && d > 0 && window.Cardly) window.Cardly.toast("🔁 Back to the first card"); };
  cardEl.addEventListener("click", flip);
  win.querySelector("#gs-flip").addEventListener("click", flip);
  win.querySelector("#gs-prev").addEventListener("click", () => move(-1));
  win.querySelector("#gs-next").addEventListener("click", () => move(1));
  win.querySelector("#gs-back").addEventListener("click", closeStudy);
  win.querySelector("#gs-shuffle").addEventListener("click", () => { for (let i = deck.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [deck[i], deck[j]] = [deck[j], deck[i]]; } di = 0; drawCard(); });
  let touchX = null;
  cardEl.addEventListener("touchstart", (e) => { touchX = e.touches[0].clientX; }, { passive: true });
  cardEl.addEventListener("touchend", (e) => { if (touchX == null) return; const dx = e.changedTouches[0].clientX - touchX; touchX = null; if (Math.abs(dx) > 50) { e.preventDefault(); move(dx < 0 ? 1 : -1); } });

  /* ---------- rendering ---------- */
  function copy(text, btn, label) {
    const done = () => { const old = btn.innerHTML; btn.innerHTML = `${ic("check")} ${label || "Copied"}`; setTimeout(() => { btn.innerHTML = old; }, 1800); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => {});
    else { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); done(); } catch (e) {} ta.remove(); }
  }
  function msgEl(m, idx, animate) {
    const div = document.createElement("div");
    if (m.role === "user") { div.className = "gc-msg user"; div.textContent = m.text; return div; }
    div.className = "gc-msg ai" + (m.err ? " err" : "");
    if (m.err) {
      div.innerHTML = `<div class="gc-md"><p>${esc(m.text)}</p></div><button class="gc-retry" type="button">${ic("refresh")} Try again</button>`;
      div.querySelector(".gc-retry").addEventListener("click", retry);
      return div;
    }
    const { html, widgets } = md(m.text);
    div.innerHTML = `<div class="gc-md${animate ? " gc-reveal" : ""}">${html}</div><div class="gc-acts"><button type="button" data-a="copy">${ic("copy")} Copy</button>${idx === msgs.length - 1 ? `<button type="button" data-a="regen">${ic("refresh")} Regenerate</button>` : ""}</div>`;
    div.querySelectorAll(".gc-w").forEach((w) => { const d = widgets[+w.dataset.w]; d.type === "quiz" ? mountQuiz(w, d.items) : mountCards(w, d.items); });
    if (animate) [...div.querySelector(".gc-md").children].forEach((c, j) => c.style.setProperty("--d", Math.min(j, 12)));
    div.querySelector(".gc-acts").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.a === "copy") copy(m.text, b);
      if (b.dataset.a === "regen") regenerate();
    });
    return div;
  }
  function welcome() {
    const c = ctx(), s = c.subject;
    const sugs = suggestions();
    return `<div class="gc-hello"><div class="gc-hello-art"><img src="${LOGO}" alt="" /></div><h3>Hey! I'm Cardly AI 👋</h3><p>I can quiz you, explain tricky ideas, make flashcards and plan your studying${s ? ` for <b>${esc(s.name)}</b>` : ""}. What are we working on?</p><div class="gc-suggest">${sugs.map((x, j) => `<button class="gc-sug" type="button" data-s="${j}"><b>${x.label}</b><small>${esc(x.hint)}</small></button>`).join("")}</div></div>`;
  }
  function suggestions() {
    const c = ctx(), s = c.subject, d = c.deck;
    const topic = d ? `"${d.title}" in ${s.full}` : s ? s.full : "";
    if (s) return [
      { label: "🎯 Quiz me", hint: d ? "5 questions on this deck" : `5 questions on ${s.name}`, text: `Quiz me on ${topic}.`, kind: "quiz" },
      { label: "🃏 Flashcards", hint: "Flip cards made for you", text: `Make flashcards for ${topic}.`, kind: "cards" },
      { label: "💡 Explain it", hint: "The big ideas, simply", text: `Explain the most important ideas of ${topic} simply, with a memorable example for each.` },
      { label: "📝 FRQ practice", hint: "Graded with the AP rubric", text: `Give me one AP-style free-response question on ${topic}. Don't show the answer yet. I'll reply with my answer and you grade it using the AP rubric.` },
      { label: "🧠 Mnemonics", hint: "Tricks to remember it", text: `Give me clever mnemonics and memory tricks for the key facts in ${topic}.` },
      { label: "🗓️ Study plan", hint: s.daysLeft > 0 ? `${s.daysLeft} days to go` : "Plan your review", text: `Build me a week-by-week study plan for ${s.full}${s.daysLeft > 0 ? ` for the ${s.daysLeft} days until my exam on ${s.examDate}` : ""}.` },
    ];
    return [
      { label: "🎯 Quiz me", hint: "Pick any AP topic", fill: "Quiz me on " },
      { label: "🃏 Flashcards", hint: "On any topic you want", fill: "Make flashcards about " },
      { label: "💡 Explain a concept", hint: "Clear, simple, with examples", fill: "Explain " },
      { label: "📚 Study smarter", hint: "Science-backed tips", text: "What are the most effective, science-backed ways to study for AP exams with flashcards? Give me a simple routine I can follow." },
      { label: "🗓️ Plan my AP season", hint: c.pinned && c.pinned.length ? "Uses your pinned classes" : "Balance all your classes", text: c.pinned && c.pinned.length ? `Make me a study plan that balances my pinned AP classes until their exams: ${c.pinned.join(", ")}.` : "Help me make a study plan that balances all of my AP classes until the May exams. Ask me which classes I'm taking first." },
      { label: "⏱️ Cram mode", hint: "Exam is soon? Start here", text: "My AP exam is coming up soon. Ask me which class it is, then give me a focused high-yield review checklist." },
    ];
  }
  function followUps() {
    const c = ctx(), s = c.subject, d = c.deck;
    const on = d ? ` on "${d.title}"` : s ? ` on ${s.name}` : " on what we just covered";
    return [
      { label: "🎯 Quiz me", text: `Quiz me${on}.`, kind: "quiz" },
      { label: "🃏 Flashcards", text: `Make flashcards${on === " on what we just covered" ? " for what we just covered" : on.replace(" on", " for")}.`, kind: "cards" },
      { label: "🙃 Simpler", text: "Explain that more simply, like I'm hearing it for the first time." },
      { label: "🔍 Example", text: "Give me a concrete, real-world example of that." },
      { label: "🎓 AP angle", text: "How would the AP exam test this? Show me a sample question and the common mistakes students make." },
    ];
  }
  function renderChips() {
    chipsEl.innerHTML = msgs.length && !loading ? followUps().map((x, j) => `<button class="gc-chip" type="button" data-f="${j}">${x.label}</button>`).join("") : "";
  }
  function renderAll() {
    msgsEl.innerHTML = "";
    if (!msgs.length) msgsEl.innerHTML = welcome();
    else msgs.forEach((m, i) => msgsEl.appendChild(msgEl(m, i, false)));
    renderChips();
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }
  function updateStatus() {
    const c = ctx();
    statusEl.textContent = c.deck ? `Studying ${c.subject.name} · ${c.deck.title}` : c.subject ? `Helping with ${c.subject.name}` : "Your AP study buddy";
  }

  /* ---------- send / retry ---------- */
  function showTyping() {
    const d = document.createElement("div");
    d.className = "gc-msg ai"; d.id = "gc-typing";
    d.innerHTML = `<div class="gc-typing"><span class="gc-dots"><i></i><i></i><i></i></span><span>Thinking…</span></div>`;
    msgsEl.appendChild(d);
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }
  async function run() {
    loading = true; sendBtn.disabled = true; renderChips();
    showTyping();
    try {
      const reply = await callAI();
      msgs.push({ role: "model", text: reply });
    } catch (err) {
      msgs.push({ role: "model", text: err.message || "Something went wrong.", err: true });
    } finally {
      loading = false; sendBtn.disabled = false;
      const t = document.getElementById("gc-typing"); if (t) t.remove();
      persist();
      // re-render the previous AI message without its Regenerate button
      const prevAi = msgsEl.querySelectorAll(".gc-msg.ai:not(.err)");
      const lastPrev = prevAi[prevAi.length - 1];
      if (lastPrev) { const r = lastPrev.querySelector('[data-a="regen"]'); if (r) r.remove(); }
      const el = msgEl(msgs[msgs.length - 1], msgs.length - 1, true);
      msgsEl.appendChild(el);
      el.scrollIntoView({ block: "start", behavior: "smooth" });
      renderChips();
      if (!mobile()) inputEl.focus({ preventScroll: true });
    }
  }
  function send(text, opts = {}) {
    text = String(text || "").trim();
    if (!text || loading) return;
    if (!msgs.length) msgsEl.innerHTML = "";
    const m = { role: "user", text };
    if (opts.kind && FORMATS[opts.kind]) m.send = `${text}\n\n(Format: ${FORMATS[opts.kind]})`;
    msgs.push(m);
    msgsEl.appendChild(msgEl(m, msgs.length - 1));
    persist();
    run();
  }
  function retry() {
    if (loading) return;
    if (msgs.length && msgs[msgs.length - 1].err) { msgs.pop(); msgsEl.lastElementChild && msgsEl.lastElementChild.remove(); }
    run();
  }
  function regenerate() {
    if (loading || !msgs.length || msgs[msgs.length - 1].role !== "model") return;
    msgs.pop();
    msgsEl.lastElementChild && msgsEl.lastElementChild.remove();
    run();
  }

  /* ---------- open / close ---------- */
  function setOpen(v) {
    if (v === open) return;
    open = v;
    win.classList.toggle("open", open);
    toggle.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close Cardly AI chat" : "Open Cardly AI chat");
    document.body.classList.toggle("gc-open", open);
    if (open) {
      openedAt = Date.now();
      updateStatus();
      if (!msgs.length) renderAll();
      fitViewport();
      if (!mobile()) setTimeout(() => inputEl.focus({ preventScroll: true }), 120);
    } else {
      studyEl.hidden = true;
      if (win.contains(document.activeElement)) document.activeElement.blur();
    }
  }
  function ask(text, opts) { setOpen(true); setTimeout(() => send(text, opts), open ? 80 : 0); }

  // keep the full-screen sheet above the on-screen keyboard on phones
  function fitViewport() {
    const vv = window.visualViewport;
    if (!vv || !mobile() || !open) { win.style.height = ""; win.style.top = ""; return; }
    win.style.height = vv.height + "px";
    win.style.top = vv.offsetTop + "px";
  }
  if (window.visualViewport) { visualViewport.addEventListener("resize", fitViewport); visualViewport.addEventListener("scroll", fitViewport); }
  addEventListener("resize", fitViewport);

  /* ---------- events ---------- */
  toggle.addEventListener("click", () => setOpen(!open));
  win.querySelector("#gc-close").addEventListener("click", () => setOpen(false));
  win.querySelector("#gc-new").addEventListener("click", () => {
    if (loading) return;
    msgs = []; persist(); renderAll(); inputEl.value = ""; autosize();
    if (!mobile()) inputEl.focus();
  });
  win.querySelector("#gc-form").addEventListener("submit", (e) => { e.preventDefault(); const t = inputEl.value; inputEl.value = ""; autosize(); send(t); });
  function autosize() { inputEl.style.height = "auto"; inputEl.style.height = Math.min(inputEl.scrollHeight + 2, 150) + "px"; }
  inputEl.addEventListener("input", autosize);
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); win.querySelector("#gc-form").requestSubmit(); }
  });
  msgsEl.addEventListener("click", (e) => {
    const b = e.target.closest(".gc-sug");
    if (!b) return;
    const s = suggestions()[+b.dataset.s];
    if (!s) return;
    if (s.fill) { inputEl.value = s.fill; autosize(); inputEl.focus(); inputEl.setSelectionRange(s.fill.length, s.fill.length); }
    else send(s.text, s);
  });
  chipsEl.addEventListener("click", (e) => { const b = e.target.closest(".gc-chip"); if (b) { const f = followUps()[+b.dataset.f]; send(f.text, f); } });
  document.addEventListener("click", (e) => {
    if (!open || mobile() || Date.now() - openedAt < 400) return;
    const path = e.composedPath ? e.composedPath() : [e.target];
    if (path.includes(win) || path.includes(toggle) || path.some((n) => n.matches && n.matches("[data-ai],[data-ai-plan],.toast"))) return;
    setOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (!open) return;
    if (!studyEl.hidden) {
      if (e.key === "Escape") { e.preventDefault(); return closeStudy(); }
      if (e.key === "ArrowRight") { e.preventDefault(); return move(1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); return move(-1); }
      if ((e.key === " " || e.key === "Enter") && document.activeElement === cardEl) return; // native button click flips
      if (e.key === " ") { e.preventDefault(); return flip(); }
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); setOpen(false); toggle.focus({ preventScroll: true }); }
  });
  window.addEventListener("cardly:context", () => { updateStatus(); if (!msgs.length && open) renderAll(); else renderChips(); });
  window.addEventListener("storage", (e) => { if (e.key === STORE && !loading) { try { msgs = JSON.parse(e.newValue || "[]"); } catch (x) { msgs = []; } renderAll(); } });

  window.CardlyAI = {
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!open),
    isOpen: () => open,
    ask,
  };

  renderAll();
  updateStatus();
})();
