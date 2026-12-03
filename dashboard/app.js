/* Trading Core Dashboard – spricht mit der Freqtrade-REST-API (ueber /api/v1). */
(() => {
  "use strict";
  const BOTS = { main: "/api/v1", ls: "/ls/api/v1", live: "/live/api/v1", ki: "/ki/api/v1" };
  let bot = (() => { try { return localStorage.getItem("bot") || "main"; } catch { return "main"; } })();
  if (!BOTS[bot]) bot = "main";
  let API = BOTS[bot];
  const POLL_MS = 5000;
  const $ = (id) => document.getElementById(id);

  const store = {
    get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch {} },
    del(k) { try { sessionStorage.removeItem(k); } catch {} },
  };

  let demo = new URLSearchParams(location.search).has("demo");
  let timer = null;
  let cfg = {};
  let lastEquity = [];

  /* ---------------- API ---------------- */
  async function login(user, pass) {
    const r = await fetch(`${API}/token/login`, {
      method: "POST",
      headers: { Authorization: "Basic " + btoa(`${user}:${pass}`) },
    });
    if (!r.ok) throw new Error(r.status === 401 ? "Benutzer oder Passwort falsch" : `Fehler ${r.status}`);
    const j = await r.json();
    store.set("at", j.access_token);
    store.set("rt", j.refresh_token);
  }

  async function refresh() {
    const rt = store.get("rt");
    if (!rt) return false;
    const r = await fetch(`${API}/token/refresh`, { method: "POST", headers: { Authorization: "Bearer " + rt } });
    if (!r.ok) return false;
    store.set("at", (await r.json()).access_token);
    return true;
  }

  // base: API-Basis des Bots; Aktionen uebergeben sie fest, damit ein Bot-Wechsel waehrenddessen nichts umleitet
  async function call(path, opts = {}, retry = true, base = API) {
    if (demo) return Demo.call(path, opts);
    const r = await fetch(base + path, {
      ...opts,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + store.get("at"), ...(opts.headers || {}) },
    });
    if (r.status === 401 && retry && (await refresh())) return call(path, opts, false, base);
    if (r.status === 401) { logout(); throw new Error("Sitzung abgelaufen"); }
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  }

  /* ---------------- Format ---------------- */
  const nf = (v, d = 2) => (v == null || isNaN(v) ? "–" : Number(v).toLocaleString("de-CH", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const sign = (v, d = 2) => (v > 0 ? "+" : "") + nf(v, d);
  const pct = (r, d = 2) => sign(r * 100, d) + " %";
  const cls = (v) => (v > 0 ? "up" : v < 0 ? "down" : "");
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function dur(ms) {
    const m = Math.max(0, Math.floor(ms / 60000));
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    if (h < 48) return `${h} h ${m % 60} min`;
    return `${Math.floor(h / 24)} T ${h % 24} h`;
  }
  const tdate = (ts) => new Date(ts).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const tsOf = (t, k) => t[k + "_timestamp"] || Date.parse(t[k + "_date"] + (String(t[k + "_date"]).includes("Z") ? "" : "Z"));
  function setV(id, text, c) { const e = $(id); e.textContent = text; e.className = e.className.replace(/\b(up|down)\b/g, "").trim() + (c ? " " + c : ""); }

  /* ---------------- Render ---------------- */
  function renderHeader(c) {
    cfg = c;
    const mode = $("modeBadge");
    mode.textContent = c.dry_run ? "DRY-RUN · SPIELGELD" : "LIVE · ECHTGELD";
    mode.className = "badge" + (c.dry_run ? "" : " live");
    const st = c.state || "unknown";
    const map = { running: ["on", "LÄUFT"], stopped: ["off", "GESTOPPT"], paused: ["pause", "PAUSIERT"] };
    const [dc, label] = map[st] || ["", st.toUpperCase()];
    $("stateBadge").innerHTML = `<i class="dot ${dc}"></i><span>${label}</span>`;
    const lev = c.trading_mode === "futures" ? ` · ${c.trading_mode.toUpperCase()}` : " · SPOT";
    $("stratBadge").textContent = `${c.strategy || "?"} · ${c.timeframe || "?"}${lev} · ${(c.exchange || "").toUpperCase()}`;
    $("pauseBtn").textContent = st === "running" ? "PAUSE" : "START";
    $("demoBadge").classList.toggle("hidden", !demo);
  }

  /* Kontostand wie bei Binance ("Margin-Saldo"): freies Guthaben + gebundene Margin + offener Gewinn.
     Freqtrades eigenes "total_bot" zaehlt bei Futures nur den Bot-Anteil des freien Guthabens
     und bewertet Short-Positionen falsch, deshalb wird es fuer Futures nicht verwendet. */
  let nowEquity = null;
  function equityNow(bal, open) {
    if (cfg.trading_mode !== "futures") return { total: bal.total_bot ?? bal.total };
    const sc = bal.stake || cfg.stake_currency || "USDT";
    const u = (bal.currencies || []).find((c) => c.currency === sc && !c.is_position);
    const free = u ? Number(u.free) || 0 : 0;
    const tied = open.reduce((a, t) => a + (t.stake_amount || 0), 0);
    const upl = open.reduce((a, t) => a + (t.profit_abs || 0), 0);
    return { total: free + tied + upl, free, tied };
  }

  function renderKpis(bal, prof, daily, count, open) {
    const sc = bal.stake || cfg.stake_currency || "USDT";
    const eq = equityNow(bal, open || []);
    nowEquity = eq.total;
    setV("kBal", `${nf(eq.total)} ${sc}`);
    const fxRate = bal.value != null && bal.total ? bal.value / bal.total : null;
    const fiat = fxRate ? `≈ ${nf(eq.total * fxRate)} ${bal.symbol || ""}` : "";
    $("kBalF").textContent = eq.tied != null ? `${fiat}${fiat ? " · " : ""}gebunden ${nf(eq.tied)} · frei ${nf(eq.free)}` : fiat;
    setV("kPl", `${sign(prof.profit_all_coin)} ${sc}`, cls(prof.profit_all_coin));
    $("kPlP").textContent = pct(prof.profit_all_ratio ?? 0) + " seit Start";
    const today = daily?.data?.[0] || {};
    setV("kDay", `${sign(today.abs_profit ?? 0)} ${sc}`, cls(today.abs_profit));
    $("kDayN").textContent = `${today.trade_count ?? 0} Trades abgeschlossen`;
    const w = prof.winning_trades || 0, l = prof.losing_trades || 0;
    setV("kWin", w + l ? `${nf((w / (w + l)) * 100, 1)} %` : "–");
    $("kWinN").textContent = `${w} Gewinn · ${l} Verlust`;
    setV("kOpen", `${count.current ?? 0} / ${count.max ?? cfg.max_open_trades ?? "?"}`);
    $("kOpenS").textContent = `${nf(count.total_stake ?? 0)} ${sc} im Einsatz`;
    setV("kDd", prof.max_drawdown != null ? `-${nf(prof.max_drawdown * 100, 1)} %` : "–", prof.max_drawdown > 0 ? "down" : "");
    $("kDdA").textContent = prof.max_drawdown_abs != null ? `-${nf(prof.max_drawdown_abs)} ${sc}` : "";
  }

  function renderOpen(trades) {
    $("openCount").textContent = `${trades.length} aktiv`;
    if (!trades.length) { $("openList").innerHTML = `<div class="empty">KEINE OFFENEN POSITIONEN<br><span class="dim">Bot wartet auf ein Signal</span></div>`; return; }
    $("openList").innerHTML = trades.map((t) => {
      const r = t.profit_ratio ?? 0;
      const w = Math.min(50, Math.abs(r) * 500);
      const col = r >= 0 ? "var(--up)" : "var(--down)";
      const left = r >= 0 ? 50 : 50 - w;
      const lev = t.leverage && t.leverage > 1 ? ` · ${t.leverage}x` : "";
      return `<div class="pos">
        <div class="row"><span class="pair">${esc(t.pair)}${t.is_short ? ' <span class="tag">SHORT</span>' : ""}</span>
        <span class="pl ${cls(r)}">${pct(r)} · ${sign(t.profit_abs)}</span></div>
        <div class="meta">Einstieg ${nf(t.open_rate, 4)} → jetzt ${nf(t.current_rate, 4)} · Einsatz ${nf(t.stake_amount)}${lev} · seit ${dur(Date.now() - tsOf(t, "open"))}</div>
        <div class="bar"><i style="left:${left}%;width:${w}%;background:${col};box-shadow:0 0 8px ${col}"></i></div>
      </div>`;
    }).join("");
  }

  const REASONS = { roi: "Ziel erreicht", stop_loss: "Stop-Loss", trailing_stop_loss: "Trailing-Stop", exit_signal: "Signal", force_exit: "Manuell", liquidation: "LIQUIDIERT" };
  function renderHist(tr) {
    const closed = (tr.trades || []).filter((t) => !t.is_open).sort((a, b) => tsOf(b, "close") - tsOf(a, "close"));
    $("histCount").textContent = `${tr.total_trades ?? closed.length} gesamt`;
    $("histBody").innerHTML = closed.length ? closed.slice(0, 60).map((t) => `<tr>
      <td><b>${esc(t.pair)}</b></td><td class="dim">${tdate(tsOf(t, "open"))}</td>
      <td class="dim">${dur(tsOf(t, "close") - tsOf(t, "open"))}</td>
      <td><span class="tag">${esc(REASONS[t.exit_reason] || t.exit_reason || "–")}</span></td>
      <td class="r ${cls(t.profit_ratio)}">${pct(t.profit_ratio)}<br><span class="dim">${sign(t.profit_abs)}</span></td></tr>`).join("")
      : `<tr><td colspan="5" class="empty">NOCH KEINE ABGESCHLOSSENEN TRADES</td></tr>`;
  }

  function renderPerf(perf) {
    if (!perf.length) { $("perfList").innerHTML = `<div class="empty">NOCH KEINE DATEN</div>`; return; }
    const max = Math.max(...perf.map((p) => Math.abs(p.profit_abs)), 1e-9);
    $("perfList").innerHTML = perf.slice(0, 10).map((p) => {
      const w = (Math.abs(p.profit_abs) / max) * 50;
      const col = p.profit_abs >= 0 ? "var(--up)" : "var(--down)";
      return `<div class="prow"><span>${esc(p.pair)}</span>
        <div class="ptrack"><span class="mid"></span><i style="left:${p.profit_abs >= 0 ? 50 : 50 - w}%;width:${w}%;background:${col};box-shadow:0 0 8px ${col}"></i></div>
        <span class="r ${cls(p.profit_abs)}">${sign(p.profit_abs)} <span class="dim">(${p.count})</span></span></div>`;
    }).join("");
  }

  function renderLogs(lg) {
    const box = $("logBox");
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
    box.innerHTML = (lg.logs || []).map((l) => `<div class="l"><span class="t">${esc(String(l[0]).slice(11, 19))}</span> <span class="${esc(l[3])}">${esc(l[3]).padEnd(7)}</span> ${esc(l[4])}</div>`).join("");
    if (atBottom) box.scrollTop = box.scrollHeight;
  }

  /* Equity-Kurve */
  function drawEquity(daily) {
    const rows = (daily?.data || []).slice().reverse();
    lastEquity = rows.map((d) => ({ x: d.date, y: d.starting_balance + d.abs_profit }));
    if (rows.length) lastEquity.unshift({ x: "", y: rows[0].starting_balance });
    // Heutiger Punkt inkl. offener Positionen (sonst bleibt die Kurve bis zum Schliessen flach)
    if (lastEquity.length && nowEquity != null) lastEquity.push({ x: "", y: nowEquity, now: true });
    $("eqRange").textContent = `${rows.length} Tage`;
    paintEquity();
  }
  function paintEquity() {
    const cv = $("eq"), dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, H = cv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext("2d"); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
    const pts = lastEquity;
    if (pts.length < 2) { g.fillStyle = "#6f8aa6"; g.font = "12px JetBrains Mono"; g.textAlign = "center"; g.fillText("NOCH ZU WENIG DATEN", W / 2, H / 2); return; }
    const pad = { l: 64, r: 16, t: 12, b: 26 };
    let lo = Math.min(...pts.map((p) => p.y)), hi = Math.max(...pts.map((p) => p.y));
    const span = hi - lo || hi * 0.01 || 1; lo -= span * 0.12; hi += span * 0.12;
    const X = (i) => pad.l + (i / (pts.length - 1)) * (W - pad.l - pad.r);
    const Y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    g.font = "10px JetBrains Mono"; g.textAlign = "right";
    for (let i = 0; i <= 4; i++) {
      const v = lo + ((hi - lo) * i) / 4, y = Y(v);
      g.strokeStyle = "rgba(0,229,255,.08)"; g.beginPath(); g.moveTo(pad.l, y); g.lineTo(W - pad.r, y); g.stroke();
      g.fillStyle = "#6f8aa6"; g.fillText(nf(v, hi - lo < 20 ? 2 : hi - lo < 200 ? 1 : 0), pad.l - 8, y + 3);
    }
    g.textAlign = "center";
    const step = Math.ceil(pts.length / 6);
    pts.forEach((p, i) => { if (p.x && i % step === 0) g.fillText(String(p.x).slice(5).split("-").reverse().join("."), X(i), H - 8); });
    const start = pts[0].y, end = pts[pts.length - 1].y, up = end >= start;
    const c1 = up ? "0,229,255" : "255,61,110", c2 = up ? "34,255,154" : "255,43,214";
    // Startlinie
    g.setLineDash([4, 6]); g.strokeStyle = "rgba(255,255,255,.18)"; g.beginPath(); g.moveTo(pad.l, Y(start)); g.lineTo(W - pad.r, Y(start)); g.stroke(); g.setLineDash([]);
    // Flaeche
    const fill = g.createLinearGradient(0, pad.t, 0, H - pad.b);
    fill.addColorStop(0, `rgba(${c1},.32)`); fill.addColorStop(1, `rgba(${c1},0)`);
    g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(i), Y(p.y)) : g.moveTo(X(i), Y(p.y))));
    g.lineTo(X(pts.length - 1), H - pad.b); g.lineTo(X(0), H - pad.b); g.closePath(); g.fillStyle = fill; g.fill();
    // Linie mit Glow
    const line = g.createLinearGradient(pad.l, 0, W, 0);
    line.addColorStop(0, `rgb(${c1})`); line.addColorStop(1, `rgb(${c2})`);
    g.shadowColor = `rgba(${c1},.9)`; g.shadowBlur = 14; g.lineWidth = 2.4; g.strokeStyle = line; g.lineJoin = "round";
    g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(i), Y(p.y)) : g.moveTo(X(i), Y(p.y)))); g.stroke(); g.shadowBlur = 0;
    // Endpunkt
    const ex = X(pts.length - 1), ey = Y(end), pulse = 4 + 3 * Math.abs(Math.sin(Date.now() / 400));
    g.fillStyle = `rgba(${c2},.25)`; g.beginPath(); g.arc(ex, ey, pulse + 4, 0, 7); g.fill();
    g.fillStyle = `rgb(${c2})`; g.beginPath(); g.arc(ex, ey, 3.5, 0, 7); g.fill();
  }

  /* Markt-Radar: Abstand Kurs zur Trendlinie der Strategie (Spalte "sma") */
  let radarAt = 0;
  async function radar(force) {
    if (!force && Date.now() - radarAt < 60000) return;
    radarAt = Date.now();
    const base = API; // Antworten eines zwischenzeitlich abgewaehlten Bots verwerfen
    if (bot === "ki") return kiPanel(base);
    try {
      const wl = (await call("/whitelist", {}, true, base)).whitelist || [];
      const openPairs = new Set((await call("/status", {}, true, base)).map((t) => t.pair));
      const tf = cfg.timeframe || "1d";
      const rows = await Promise.all(wl.map(async (pair) => {
        try {
          const pc = await call(`/pair_candles?pair=${encodeURIComponent(pair)}&timeframe=${tf}&limit=3`, {}, true, base);
          const c = pc.columns || [], d = pc.data || [];
          const iC = c.indexOf("close"), iS = c.indexOf("sma"), iT = c.indexOf("tradeable");
          if (!d.length || iC < 0) return { pair };
          // letzte ABGESCHLOSSENE Kerze ist die vorletzte Zeile
          const last = d[Math.max(0, d.length - 2)], live = d[d.length - 1];
          return { pair, close: live[iC], sma: iS >= 0 ? last[iS] : null, closedAbove: iS >= 0 ? last[iC] > last[iS] : null, open: openPairs.has(pair), watch: iT >= 0 && !live[iT] };
        } catch { return { pair }; }
      }));
      if (base !== API) return;
      renderRadar(rows);
    } catch (e) { console.warn(e); }
  }
  /* KI-Bot: statt Radar die aktuelle Entscheidung mit Begruendung */
  async function kiPanel(base) {
    try {
      const r = await fetch("/ki/signal.json", { cache: "no-store" });
      if (base !== API) return;
      if (!r.ok) { $("radarList").innerHTML = `<div class="empty">NOCH KEINE KI-ENTSCHEIDUNG</div>`; return; }
      const s = await r.json();
      const age = (Date.now() - new Date(s.erstellt)) / 36e5;
      $("radarInfo").textContent = `KI-Entscheidung · ${new Date(s.erstellt).toLocaleString("de-CH")}${age > 30 ? " · VERALTET" : ""}`;
      const map = { long: ["buy", "LONG"], short: ["sell", "SHORT"], flat: ["wait", "FLAT"] };
      const cards = Object.entries(s.positionen || {}).map(([c, p]) => {
        const st = map[p.richtung] || ["wait", String(p.richtung).toUpperCase()];
        const det = p.richtung === "flat" ? "kein Trade" : `${nf((p.anteil || 0) * 100, 0)} % vom Konto · Stopp −${nf(p.stopp_prozent, 0)} %`;
        return `<div class="rc"><div class="row"><span class="pair">${esc(c)}</span><span class="st ${st[0]}">${st[1]}</span></div>
          <div class="dim" style="font-size:11px;margin-top:6px">${esc(det)}</div>
          ${p.grund ? `<div style="font-size:11px;margin-top:6px">${esc(p.grund)}</div>` : ""}</div>`;
      }).join("");
      $("radarList").innerHTML = cards + `<div class="rc" style="grid-column:1/-1"><div style="font-size:12px;line-height:1.5">${esc(s.zusammenfassung || "")}</div></div>`;
    } catch (e) { console.warn(e); }
  }
  function renderRadar(rows) {
    if (!rows.length) { $("radarList").innerHTML = `<div class="empty">KEINE PAARE</div>`; return; }
    const above = rows.filter((r) => r.closedAbove).length;
    $("radarInfo").textContent = `${above} von ${rows.length} über der Trendlinie · ${cfg.timeframe || ""}`;
    rows = rows.slice().sort((a, b) => (a.watch === b.watch ? 0 : a.watch ? 1 : -1));
    $("radarList").innerHTML = rows.map((r) => {
      if (r.sma == null) return `<div class="rc"><div class="row"><span class="pair">${esc(r.pair)}</span><span class="st wait">KEINE DATEN</span></div></div>`;
      const dist = r.close / r.sma - 1;
      const st = r.open ? ["hold", "IM TRADE"] : (cfg.short_allowed && !r.closedAbove && !r.watch) ? ["sell", "SHORT-SIGNAL"] : r.watch ? ["wait", r.closedAbove ? "TREND ↑ · NUR BEOBACHTEN" : "NUR BEOBACHTEN"] : r.closedAbove ? ["buy", "KAUFSIGNAL"] : ["wait", "WARTEN"];
      const w = Math.min(50, Math.abs(dist) * 150), col = dist >= 0 ? "var(--up)" : "var(--down)";
      return `<div class="rc"><div class="row"><span class="pair">${esc(r.pair)}</span><span class="st ${st[0]}">${st[1]}</span></div>
        <div class="px row"><span>${nf(r.close, r.close < 1 ? 6 : 2)}</span><span class="${cls(dist)}">${pct(dist, 1)}</span></div>
        <div class="ptrack"><span class="mid"></span><i style="left:${dist >= 0 ? 50 : 50 - w}%;width:${w}%;background:${col};box-shadow:0 0 8px ${col}"></i></div>
        <div class="dim" style="font-size:10px;margin-top:6px">Trendlinie ${nf(r.sma, r.sma < 1 ? 6 : 2)}</div></div>`;
    }).join("");
  }

  /* ---------------- Poll ---------------- */
  async function tick() {
    const base = API; // Antworten eines zwischenzeitlich abgewaehlten Bots verwerfen
    const get = (p) => call(p, {}, true, base);
    try {
      const [c, bal, prof, daily, count, open, tr, perf, lg] = await Promise.all([
        get("/show_config"), get("/balance"), get("/profit"), get("/daily?timescale=30"), get("/count"),
        get("/status"), get("/trades?limit=200"), get("/performance"), get("/logs?limit=80"),
      ]);
      if (base !== API) return;
      renderHeader(c); radar(); renderKpis(bal, prof, daily, count, open); renderOpen(open); renderHist(tr); renderPerf(perf); renderLogs(lg); drawEquity(daily);
      $("sync").textContent = "SYNC " + new Date().toLocaleTimeString("de-CH");
      $("sync").style.color = "";
    } catch (e) {
      if (base !== API) return;
      $("sync").textContent = "KEINE VERBINDUNG"; $("sync").style.color = "var(--down)";
      console.warn(e);
    }
  }

  function start() {
    $("login").classList.add("hidden"); $("app").classList.remove("hidden");
    tick(); clearInterval(timer); timer = setInterval(tick, POLL_MS);
  }
  function logout() {
    clearInterval(timer); store.del("at"); store.del("rt"); demo = false;
    $("app").classList.add("hidden"); $("login").classList.remove("hidden");
  }

  /* ---------------- Aktionen ---------------- */
  function confirmBox(title, text) {
    return new Promise((res) => {
      $("mTitle").textContent = title; $("mText").textContent = text; $("modal").classList.remove("hidden");
      const done = (v) => { $("modal").classList.add("hidden"); $("mYes").onclick = $("mNo").onclick = null; res(v); };
      $("mYes").onclick = () => done(true); $("mNo").onclick = () => done(false);
    });
  }
  function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add("hidden"), 3500); }

  $("pauseBtn").onclick = async () => {
    const target = API;
    if (!cfg.state) { toast("Status wird noch geladen, bitte kurz warten"); return; }
    const running = cfg.state === "running";
    const ok = await confirmBox(running ? "Bot pausieren?" : "Bot starten?",
      running ? "Es werden keine neuen Trades eröffnet. Offene Positionen werden weiter verwaltet (Stop-Loss, Ausstiege)." : "Der Bot beginnt wieder, nach Einstiegssignalen zu suchen.");
    if (!ok) return;
    try { await call(running ? "/pause" : "/start", { method: "POST" }, true, target); toast(running ? "Bot pausiert" : "Bot gestartet"); tick(); } catch (e) { toast("Fehler: " + e.message); }
  };
  $("killBtn").onclick = async () => {
    const target = API;
    const ok = await confirmBox("NOT-AUS auslösen?", "Alle offenen Positionen werden sofort zum Marktpreis geschlossen und der Bot wird gestoppt. Das kann Verluste realisieren.");
    if (!ok) return;
    try { await call("/forceexit", { method: "POST", body: JSON.stringify({ tradeid: "all" }) }, true, target); await call("/stop", { method: "POST" }, true, target); toast("Not-Aus ausgeführt"); tick(); } catch (e) { toast("Fehler: " + e.message); }
  };
  $("logoutBtn").onclick = logout;
  function markBot() { document.querySelectorAll("#botSwitch button").forEach((b) => b.classList.toggle("on", b.dataset.bot === bot)); }
  document.querySelectorAll("#botSwitch button").forEach((b) => b.onclick = () => {
    if (b.dataset.bot === bot) return;
    bot = b.dataset.bot; API = BOTS[bot]; cfg = {}; markBot();
    try { localStorage.setItem("bot", bot); } catch {}
    $("radarList").innerHTML = ""; $("openList").innerHTML = ""; $("histBody").innerHTML = ""; lastEquity = []; radarAt = 0;
    tick();
  });
  markBot();
  $("loginForm").onsubmit = async (e) => {
    e.preventDefault(); $("loginErr").textContent = "";
    try { await login($("lu").value, $("lp").value); demo = false; start(); } catch (err) { $("loginErr").textContent = err.message.includes("fetch") ? "Bot nicht erreichbar" : err.message; }
  };
  $("demoBtn").onclick = () => { demo = true; start(); };

  /* ---------------- Uhr + Hintergrund ---------------- */
  setInterval(() => { $("clock").textContent = new Date().toLocaleTimeString("de-CH"); }, 1000);
  setInterval(() => { if (!$("app").classList.contains("hidden")) paintEquity(); }, 120);
  window.addEventListener("resize", paintEquity);

  (function background() {
    const cv = $("bg"), g = cv.getContext("2d");
    let W, H, parts;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function size() {
      W = cv.width = innerWidth; H = cv.height = innerHeight;
      parts = Array.from({ length: Math.min(70, Math.floor((W * H) / 22000)) }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 0.25, vy: (Math.random() - 0.5) * 0.25 }));
    }
    size(); addEventListener("resize", size);
    let off = 0;
    (function frame() {
      g.clearRect(0, 0, W, H);
      // Perspektiv-Gitter am Boden
      off = (off + 0.4) % 40;
      const hz = H * 0.62;
      g.strokeStyle = "rgba(0,229,255,.07)"; g.lineWidth = 1;
      for (let y = hz + off; y < H; y += 40) { const k = (y - hz) / (H - hz); g.globalAlpha = k; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      g.globalAlpha = 1;
      for (let i = -20; i <= 20; i++) { g.beginPath(); g.moveTo(W / 2 + i * 30, hz); g.lineTo(W / 2 + i * 160, H); g.stroke(); }
      // Partikel-Netz
      for (const p of parts) { p.x += p.vx; p.y += p.vy; if (p.x < 0 || p.x > W) p.vx *= -1; if (p.y < 0 || p.y > H) p.vy *= -1; }
      for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
        const a = parts[i], b = parts[j], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 130) { g.strokeStyle = `rgba(138,92,255,${0.12 * (1 - d / 130)})`; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
      }
      g.fillStyle = "rgba(0,229,255,.5)"; for (const p of parts) { g.beginPath(); g.arc(p.x, p.y, 1.2, 0, 7); g.fill(); }
      if (!reduce) requestAnimationFrame(frame);
    })();
  })();

  /* ---------------- Demo-Daten ---------------- */
  const Demo = (() => {
    const pairs = ["BTC/USDT", "ETH/USDT", "SOL/USDT", "BNB/USDT", "XRP/USDT", "ADA/USDT"];
    const price = { "BTC/USDT": 96500, "ETH/USDT": 3550, "SOL/USDT": 212, "BNB/USDT": 690, "XRP/USDT": 2.31, "ADA/USDT": 0.98 };
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const now = Date.now(), H = 3600e3;
    const closed = Array.from({ length: 38 }, (_, i) => {
      const pair = pairs[Math.floor(rnd() * pairs.length)], r = (rnd() - 0.42) * 0.09;
      const o = now - (38 - i) * 18 * H - rnd() * 6 * H, c = o + (2 + rnd() * 30) * H;
      const reason = r < -0.06 ? "stop_loss" : r > 0.03 ? "trailing_stop_loss" : "exit_signal";
      return { trade_id: i + 1, pair, is_open: false, profit_ratio: reason === "stop_loss" ? -0.08 : r, profit_abs: (reason === "stop_loss" ? -0.08 : r) * 240, open_timestamp: o, close_timestamp: c, exit_reason: reason };
    });
    let state = "running";
    const open = [
      { trade_id: 39, pair: "SOL/USDT", stake_amount: 236.5, open_rate: 204.1, open_timestamp: now - 9 * H },
      { trade_id: 40, pair: "ETH/USDT", stake_amount: 240.2, open_rate: 3512, open_timestamp: now - 3.5 * H },
    ];
    const logs = [];
    const msgs = ["Analysiere 6 Paare auf Timeframe 1h", "Kein Einstiegssignal für BTC/USDT (Kurs unter EMA200)", "Trailing-Stop für SOL/USDT nachgezogen", "Bot-Heartbeat: state='RUNNING'", "Order-Buch für ETH/USDT abgefragt", "Neue Kerze 1h verarbeitet"];
    function addLog(m, lvl = "INFO") { const d = new Date(); logs.push([d.toISOString().replace("T", " "), d.getTime() / 1000, "freqtrade.freqtradebot", lvl, m]); if (logs.length > 80) logs.shift(); }
    for (let i = 0; i < 12; i++) addLog(msgs[i % msgs.length]);
    function liveOpen() {
      return open.map((t) => {
        const cur = t.open_rate * (1 + Math.sin(Date.now() / 9000 + t.trade_id) * 0.025 + 0.008);
        const r = cur / t.open_rate - 1;
        return { ...t, current_rate: cur, profit_ratio: r, profit_abs: r * t.stake_amount, is_open: true, leverage: 1 };
      });
    }
    function daily() {
      const data = []; let bal = 1000;
      const byDay = {};
      closed.forEach((t) => { const d = new Date(t.close_timestamp).toISOString().slice(0, 10); byDay[d] = (byDay[d] || 0) + t.profit_abs; });
      for (let i = 29; i >= 0; i--) {
        const d = new Date(now - i * 24 * H).toISOString().slice(0, 10), p = byDay[d] || 0;
        data.unshift({ date: d, abs_profit: p, rel_profit: p / bal, starting_balance: bal, fiat_value: p * 0.8, trade_count: closed.filter((t) => new Date(t.close_timestamp).toISOString().slice(0, 10) === d).length });
        bal += p;
      }
      return { data, stake_currency: "USDT", fiat_display_currency: "CHF" };
    }
    async function call(path, opts) {
      if (Math.random() < 0.3) addLog(msgs[Math.floor(Math.random() * msgs.length)]);
      const p = path.split("?")[0];
      const sumClosed = closed.reduce((a, t) => a + t.profit_abs, 0);
      const lo = liveOpen(), sumOpen = lo.reduce((a, t) => a + t.profit_abs, 0);
      switch (p) {
        case "/show_config": return { dry_run: true, state, strategy: "DailySMA100", timeframe: "1d", trading_mode: "spot", exchange: "binance", stake_currency: "USDT", max_open_trades: 4 };
        case "/balance": { const t = 1000 + sumClosed + sumOpen; return { total: t, total_bot: t, value: t * 0.8, symbol: "CHF", stake: "USDT" }; }
        case "/profit": { const w = closed.filter((t) => t.profit_abs > 0).length; return { profit_all_coin: sumClosed + sumOpen, profit_all_ratio: (sumClosed + sumOpen) / 1000, winning_trades: w, losing_trades: closed.length - w, max_drawdown: 0.067, max_drawdown_abs: 71.4 }; }
        case "/daily": return daily();
        case "/count": return { current: lo.length, max: 4, total_stake: lo.reduce((a, t) => a + t.stake_amount, 0) };
        case "/status": return lo;
        case "/trades": return { trades: closed, total_trades: closed.length };
        case "/performance": { const m = {}; closed.forEach((t) => { m[t.pair] ??= { pair: t.pair, profit_abs: 0, count: 0 }; m[t.pair].profit_abs += t.profit_abs; m[t.pair].count++; }); return Object.values(m).sort((a, b) => b.profit_abs - a.profit_abs); }
        case "/logs": return { logs: logs.slice() };
        case "/whitelist": return { whitelist: ["BTC/USDT", "ETH/USDT", "SOL/USDT", "DOGE/USDT", "PEPE/USDT", "XRP/USDT"] };
        case "/pair_candles": {
          const pair = decodeURIComponent(path.split("pair=")[1].split("&")[0]);
          const base = { "BTC/USDT": 96500, "ETH/USDT": 3550, "SOL/USDT": 212, "DOGE/USDT": 0.31, "PEPE/USDT": 0.0000182, "XRP/USDT": 2.31 }[pair] || 1;
          const off = { "BTC/USDT": 0.08, "ETH/USDT": 0.03, "SOL/USDT": -0.04, "DOGE/USDT": 0.21, "PEPE/USDT": -0.17, "XRP/USDT": -0.01 }[pair] || 0;
          const sma = base / (1 + off);
          const t = ["BTC/USDT", "ETH/USDT"].includes(pair) ? 1 : 0;
          return { columns: ["date", "close", "sma", "tradeable"], data: [[0, base * 0.99, sma, t], [1, base, sma, t]] };
        }
        case "/pause": state = "paused"; addLog("Bot pausiert, keine neuen Einstiege", "WARNING"); return {};
        case "/start": state = "running"; addLog("Bot gestartet"); return {};
        case "/stop": state = "stopped"; addLog("Bot gestoppt", "WARNING"); return {};
        case "/forceexit": lo.forEach((t) => closed.push({ ...t, is_open: false, close_timestamp: Date.now(), exit_reason: "force_exit" })); open.length = 0; addLog("Alle Positionen zwangsgeschlossen", "WARNING"); return {};
      }
      return {};
    }
    return { call };
  })();

  /* ---------------- Init ---------------- */
  if (demo || store.get("at")) start(); else $("login").classList.remove("hidden");
})();
