(function () {
  const sceneList = document.getElementById("sceneList");
  const tableCanvas = document.getElementById("tableCanvas");
  const spaceCanvas = document.getElementById("spaceCanvas");
  const historyList = document.getElementById("historyList");
  const solveStatus = document.getElementById("solveStatus");
  const boardBrief = document.getElementById("boardBrief");
  const jinnToggle = document.getElementById("jinnToggle");
  const resolveBtn = document.getElementById("resolveBtn");
  const playBtn = document.getElementById("playBtn");
  const followBtn = document.getElementById("followBtn");
  const toStart = document.getElementById("toStart");
  const timeSlider = document.getElementById("timeSlider");
  const timeLabel = document.getElementById("timeLabel");
  const followStatus = document.getElementById("followStatus");
  const portalControls = document.getElementById("portalControls");
  const timelineList = document.getElementById("timelineList");
  const aliveStatus = document.getElementById("aliveStatus");
  const groupList = document.getElementById("groupList");
  const groupStatus = document.getElementById("groupStatus");
  const circuitList = document.getElementById("circuitList");
  const circuitStatus = document.getElementById("circuitStatus");
  const assumeList = document.getElementById("assumeList");
  const assumeStatus = document.getElementById("assumeStatus");

  const tableCtx = tableCanvas ? tableCanvas.getContext("2d") : null;
  const spaceCtx = spaceCanvas ? spaceCanvas.getContext("2d") : null;

  const state = {
    scene: null,
    sceneId: "",
    board: null,
    result: null,
    historyIndex: 0,
    time: 0,
    playing: false,
    lastTs: 0,
    playMode: "clock",
    followId: "L",
    followDone: false,
    followT: 0,
    warp: null,
  };

  const PLAY_SPEED = 4;
  const WARP_RATE_MAX = 32;
  const WARP_RATE_ACCEL = 32;
  const WARP_MIN_SECONDS = 1;
  const WARP_OVERLAY_MAX = 0.40;
  const WARP_OVERLAY_FADE = 0.3;

  function currentHistory() {
    return state.result && state.result.histories[state.historyIndex];
  }

  function setScene(scene) {
    state.scene = scene || null;
    state.sceneId = scene && scene.id ? scene.id : "";
    state.result = null;
    state.historyIndex = 0;
    state.playing = false;
    state.playMode = "clock";
    state.followDone = false;
    state.followT = 0;
    state.warp = null;
    if (playBtn) playBtn.textContent = "播放";
    if (followBtn) followBtn.textContent = "跟随播放";
    if (!scene) {
      state.board = null;
      if (solveStatus) {
        solveStatus.textContent = "还没有打开文件。";
        solveStatus.className = "status-bad";
      }
      if (boardBrief) boardBrief.textContent = "";
      renderHistories();
      renderAssumptions();
      renderGroups();
      renderTimelines();
      return;
    }
    try {
      const exported = window.EditorCore ? window.EditorCore.exportScene(scene) : scene;
      state.board = Boards.compileScene(exported, { loose: true });
    } catch (err) {
      state.board = null;
      if (solveStatus) {
        solveStatus.textContent = String(err && err.message ? err.message : err);
        solveStatus.className = "status-bad";
      }
      if (boardBrief) boardBrief.textContent = scene.brief || "";
      renderHistories();
      renderAssumptions();
      renderGroups();
      renderTimelines();
      return;
    }
    if (jinnToggle && scene.jinnDefault != null) jinnToggle.checked = !!scene.jinnDefault;
    state.time = state.board.tMin;
    state.followId = firstBallId();
    solve();
    renderPortalControls();
  }

  function pause() {
    state.playing = false;
    state.playMode = "clock";
    state.warp = null;
    if (typeof syncTransportButtons === "function") syncTransportButtons();
  }

  function solve() {
    if (!state.board) {
      solveStatus.textContent = "还没有加载到场景配置。";
      solveStatus.className = "status-bad";
      return;
    }
    solveStatus.textContent = "正在把桌面升维并搜索自洽历史…";
    solveStatus.className = "";
    const t0 = performance.now();
    state.result = Solver.solve(state.board, {
      allowJinn: !!(jinnToggle && jinnToggle.checked),
      maxHistories: 24,
      maxSeeds: 2,
      maxRealizations: 2500,
    });
    const ms = Math.round(performance.now() - t0);
    if (!state.result.histories.length) {
      solveStatus.textContent = "没有自洽历史。每一种候选都会否定自己，这是时间悖论。";
      solveStatus.className = "status-bad";
    } else {
      solveStatus.textContent =
        state.result.histories.length + " 条自洽历史 · " + state.result.realizations + " 次试探 · " + ms + " ms";
      solveStatus.className = "status-ok";
    }
    if (state.historyIndex >= state.result.histories.length) state.historyIndex = 0;
    boardBrief.textContent = state.board.brief;
    resetFollowLock();
    renderHistories();
    renderAssumptions();
    renderGroups();
    renderTimelines();
    draw();
  }

  function renderHistories() {
    if (!historyList) return;
    historyList.innerHTML = "";
    if (!state.result || !state.result.histories || !state.result.histories.length) {
      const empty = document.createElement("p");
      empty.textContent = jinnToggle.checked
        ? "即使允许时间精灵，这张桌子仍没有闭环解。"
        : "可打开“允许时间精灵”，看宇宙是否用闭环粒子补上历史。";
      historyList.appendChild(empty);
      return;
    }
    state.result.histories.forEach((history, index) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "history" + (index === state.historyIndex ? " active" : "");
      const tags = [];
      if (history.jinnCount) tags.push("时间精灵 ×" + history.jinnCount);
      if (history.collisions) tags.push("斥力 ×" + history.collisions);
      if (history.worldlines.some((w) => w.kind === "return")) tags.push("遇见自己");
      btn.innerHTML =
        "历史 " +
        (index + 1) +
        "<small>入靶 t=" +
        history.targetT +
        (tags.length ? " · " + tags.join(" · ") : " · 无斥力") +
        "</small>";
      btn.addEventListener("click", () => {
        state.historyIndex = index;
        resetFollowLock();
        if (state.playMode === "follow") {
          state.time = 0;
          state.followDone = false;
        }
        renderHistories();
        renderAssumptions();
        renderGroups();
        renderTimelines();
        draw();
      });
      historyList.appendChild(btn);
    });
  }

  function renderAssumptions() {
    if (!assumeList) return;
    assumeList.innerHTML = "";
    const history = currentHistory();
    const rows = (history && (history.assumptions || (window.Solver.historyAssumptions && window.Solver.historyAssumptions(history)))) || [];
    if (assumeStatus) {
      if (!history) {
        assumeStatus.textContent = "还没有自洽历史。";
      } else if (!rows.length) {
        assumeStatus.textContent = "这条历史没有用到额外假定。";
      } else {
        assumeStatus.textContent = "高级求解用到 " + rows.length + " 条假定。";
      }
    }
    if (!rows.length) {
      const empty = document.createElement("li");
      empty.textContent = history ? "没有假定。" : "—";
      assumeList.appendChild(empty);
      return;
    }
    rows.forEach((item) => {
      const li = document.createElement("li");
      li.textContent = item.text || window.Solver.assumptionText(item);
      assumeList.appendChild(li);
    });
  }

  function renderPortalControls() {
    if (!portalControls) return;
    portalControls.innerHTML = "";
    if (!state.board) return;
    const seen = new Set();
    state.board.timePortals.forEach((portal) => {
      if (seen.has(portal.id)) return;
      seen.add(portal.id);
      const axis = portal.axis === "NS" ? "南向" : "东向";
      const label = document.createElement("label");
      label.innerHTML = "<span>时间门 " + portal.id + " " + axis + " Δt</span>";
      const input = document.createElement("input");
      input.type = "number";
      input.value = portal.dt;
      input.addEventListener("change", () => {
        const dt = Number(input.value) || 0;
        const inst = ((state.scene && state.scene.instances) || []).find((item) => item.id === portal.id);
        if (inst) {
          inst.meta = inst.meta || {};
          inst.meta.dt = portal.facing === "W" || portal.facing === "N" ? -dt : dt;
        }
        setScene(state.scene);
      });
      label.appendChild(input);
      portalControls.appendChild(label);
    });
  }

  function cellColor(cell) {
    if (!cell) return "#132013";
    if (cell.type === "mirror") return "#8aa0b8";
    if (cell.type === "target") return "#1f6b45";
    if (cell.type === "drain") return "#3a2030";
    if (cell.type === "wall") return "#4a4038";
    if (cell.type === "ball" || cell.type === "launcher") return "#3a2a14";
    if (cell.type === "time") return "#163c44";
    if (cell.type === "space") return "#1d2a44";
    if (cell.type === "switch") return "#3a2a14";
    if (cell.type === "trigger") return "#2a2140";
    return "#132013";
  }

  function firstBallId() {
    if (!state.board) return "L";
    for (let y = 0; y < state.board.h; y++) {
      for (let x = 0; x < state.board.w; x++) {
        const cell = state.board.cells[y][x];
        if (cell && (cell.type === "ball" || cell.type === "launcher")) return cell.id || "L";
      }
    }
    return "L";
  }

  function drawOriginMark(ctx, cell, left, top, size) {
    const facing = cell.face || cell.facing || "E";
    ctx.save();
    ctx.globalAlpha = 0.45;
    Glyphs.draw(ctx, "ball", facing, left, top, size);
    ctx.restore();
  }

  function deviceActiveNow(x, y) {
    const history = currentHistory();
    const t = Physics.circuitTick(state.time);
    const dev = Physics.deviceAt(state.board, x, y);
    if (!dev) return true;
    return Physics.deviceIsActive(dev, (id) => {
      if (!history || !history.circuit) return 0;
      const row = history.circuit[id];
      return row && row[t] ? 1 : 0;
    });
  }

  function renderCircuit() {
    circuitList.innerHTML = "";
    const controllers = state.board.controllers || [];
    if (!controllers.length) {
      circuitStatus.textContent = "这张桌子没有开关或触发器。未接线的元件保持默认状态：普通元件低电平激活，反转元件默认失效。";
      return;
    }
    const history = currentHistory();
    const t = Physics.circuitTick(state.time);
    circuitStatus.textContent = "t=" + t + " 时的控制器输出（开关/触发器在踩中前 0.5 拍已生效）。普通元件低电平激活，反转元件高电平才生效。";
    controllers.forEach((ctrl) => {
      const row = document.createElement("div");
      const level = history && history.circuit && history.circuit[ctrl.id] ? history.circuit[ctrl.id][t] || 0 : ctrl.initial || 0;
      row.className = "timeline-row" + (level ? "" : " alive");
      row.innerHTML =
        "<strong>" +
        ctrl.id +
        "</strong><span>" +
        (ctrl.type === "switch" ? "开关" : "触发器 · " + (ctrl.n || 1) + " 拍") +
        " · 输出 " +
        (level ? "高电平 / 失效" : "低电平 / 激活") +
        "</span>";
      circuitList.appendChild(row);
    });
  }

  const GROUP_COLORS = ["#e2b15a", "#6fd3d0", "#c59bff", "#e07a6a", "#8fce7a", "#7eb6ff", "#f2a0c4", "#f0a05a"];

  function timelineNumbers(history) {
    const numbers = new Map();
    if (!history) return numbers;
    let next = 0;
    Solver.followChain(history).forEach((seg) => {
      if (!numbers.has(seg.id)) numbers.set(seg.id, next++);
    });
    history.worldlines.forEach((line) => {
      if (!numbers.has(line.id)) numbers.set(line.id, next++);
    });
    return numbers;
  }

  function timelineLabel(id) {
    const number = timelineNumbers(currentHistory()).get(id);
    return number == null ? "?" : String(number);
  }

  function groupColor(groupId) {
    const history = currentHistory();
    if (!history || !history.groups) return GROUP_COLORS[0];
    const index = history.groups.findIndex((group) => group.id === groupId);
    return GROUP_COLORS[(index < 0 ? 0 : index) % GROUP_COLORS.length];
  }

  function lineColor(line) {
    return groupColor(line && line.groupId);
  }

  function ballFill(ball) {
    const history = currentHistory();
    const line = history && history.worldlines.find((item) => item.id === ball.id);
    return lineColor(line);
  }

  function groupLabel(group) {
    if (group.kind === "jinn") return "时间精灵 · 闭环组";
    if (group.kind === "launch") return group.closed ? "小球-靶闭环" : "小球组";
    if (group.kind === "return") return "返回组";
    return "因果组";
  }

  function renderGroups() {
    groupList.innerHTML = "";
    const history = currentHistory();
    if (!history || !history.groups || !history.groups.length) {
      groupStatus.textContent = "当前没有可划分的闭环组。";
      return;
    }
    const closed = history.groups.filter((g) => g.closed).length;
    groupStatus.textContent =
      "共 " + history.groups.length + " 组，其中 " + closed + " 组是闭环。时间精灵按闭环组计数。";
    const numbers = timelineNumbers(history);
    history.groups.forEach((group, index) => {
      const row = document.createElement("div");
      const members = group.timelineIds.map((id) => numbers.get(id));
      row.className = "timeline-row group-row " + group.kind;
      row.innerHTML =
        "<strong><i class=\"swatch\" style=\"background:" +
        groupColor(group.id) +
        "\"></i>组 " +
        index +
        " · " +
        groupLabel(group) +
        "</strong><span>" +
        (group.closed ? "闭环" : "开放") +
        " · " +
        group.size +
        " 条时间线 · " +
        members.join(" → ") +
        (group.closed ? " → " + members[0] : "") +
        "</span>";
      groupList.appendChild(row);
    });
  }

  function renderTimelines() {
    timelineList.innerHTML = "";
    const history = currentHistory();
    if (!history) {
      aliveStatus.textContent = "当前没有可播放的历史。";
      return;
    }
    const t = Math.floor(state.time);
    const alive = Solver.aliveVisualTimelines(history, state.time);
    aliveStatus.textContent =
      "t=" + state.time.toFixed(2) + " 时有 " + alive.length + " 条时间线可见，含入门淡出和出门淡入。";
    const span = Math.max(1, state.board.tMax - state.board.tMin);
    const numbers = timelineNumbers(history);
    history.worldlines.slice().sort((a, b) => numbers.get(a.id) - numbers.get(b.id)).forEach((line) => {
      const row = document.createElement("div");
      row.className =
        "timeline-row" +
        (Solver.visualAlive(line, state.time) ? " alive" : "") +
        (state.playMode === "follow" && line.id === state.followId ? " following" : "");
      const visualStart = line.lifeStart - Solver.VISUAL_PAD;
      const visualEnd = line.lifeEnd + Solver.VISUAL_PAD;
      const left = ((visualStart - state.board.tMin) / span) * 100;
      const width = (Math.max(0.4, visualEnd - visualStart) / span) * 100;
      const now = ((t - state.board.tMin) / span) * 100;
      const color = lineColor(line);
      row.innerHTML =
        "<strong style=\"color:" +
        color +
        "\">" +
        numbers.get(line.id) +
        "</strong><span>生命 [" +
        line.lifeStart +
        ", " +
        line.lifeEnd +
        "]</span><div class=\"timeline-bar\"><i style=\"left:" +
        left +
        "%;width:" +
        width +
        "%;background:" +
        color +
        "\"></i><b style=\"left:" +
        now +
        "%\"></b></div>";
      timelineList.appendChild(row);
    });
  }

  function lerpBalls(history, t) {
    return Solver.sampleVisualHistory(history, t);
  }

  function buildWarpTiming(deltaT) {
    const mag = Math.abs(deltaT);
    const sign = deltaT < 0 ? -1 : deltaT > 0 ? 1 : 0;
    if (mag < 1e-9) {
      return {
        sign: 0,
        peak: 0,
        accel: WARP_RATE_ACCEL,
        tAccel: 0.5,
        tCruise: 0,
        tDecel: 0.5,
        duration: WARP_MIN_SECONDS,
        deltaT: 0,
      };
    }
    const rateMax = WARP_RATE_MAX;
    const rateAccel = WARP_RATE_ACCEL;
    let peak = Math.sqrt(rateAccel * mag);
    let accel = rateAccel;
    let tAccel;
    let tCruise;
    let tDecel;
    if (peak <= rateMax) {
      tAccel = peak / accel;
      tCruise = 0;
      tDecel = tAccel;
    } else {
      peak = rateMax;
      tAccel = rateMax / accel;
      tDecel = tAccel;
      tCruise = Math.max(0, (mag - peak * tAccel) / peak);
    }
    let duration = tAccel + tCruise + tDecel;
    if (duration < WARP_MIN_SECONDS) {
      duration = WARP_MIN_SECONDS;
      tAccel = duration / 2;
      tDecel = duration / 2;
      tCruise = 0;
      peak = mag / tAccel;
      accel = peak / tAccel;
    }
    return { sign, peak, accel, tAccel, tCruise, tDecel, duration, deltaT };
  }

  function warpTraveled(warp, elapsed) {
    const e = Math.max(0, Math.min(warp.duration, elapsed));
    const t1 = warp.tAccel;
    const t2 = warp.tAccel + warp.tCruise;
    if (e <= t1) return warp.sign * 0.5 * warp.accel * e * e;
    const afterAccel = warp.sign * 0.5 * warp.accel * warp.tAccel * warp.tAccel;
    if (e <= t2) return afterAccel + warp.sign * warp.peak * (e - t1);
    const afterCruise = afterAccel + warp.sign * warp.peak * warp.tCruise;
    const u = e - t2;
    return afterCruise + warp.sign * (warp.peak * u - 0.5 * warp.accel * u * u);
  }

  function warpBallCrossT(warp, elapsed) {
    const e = Math.max(0, Math.min(warp.duration, elapsed));
    const inDist = Math.max(0, warp.enterT - warp.startBallT);
    const outDist = Math.max(0, warp.endBallT - warp.enterT);
    if (e <= warp.tAccel) {
      if (inDist <= 1e-9 || warp.tAccel <= 1e-9) return warp.enterT;
      const power = (PLAY_SPEED * warp.tAccel) / inDist;
      const u = e / warp.tAccel;
      const traveled = power <= 1 ? inDist * u : inDist * (1 - Math.pow(1 - u, power));
      return warp.startBallT + traveled;
    }
    if (e <= warp.tAccel + warp.tCruise) return warp.enterT;
    if (outDist <= 1e-9 || warp.tDecel <= 1e-9) return warp.endBallT;
    const power = (PLAY_SPEED * warp.tDecel) / outDist;
    const u = (e - warp.tAccel - warp.tCruise) / warp.tDecel;
    const traveled = power <= 1 ? outDist * u : outDist * Math.pow(u, power);
    return warp.enterT + traveled;
  }

  function warpRate(warp, elapsed) {
    if (!warp) return 0;
    const e = Math.max(0, Math.min(warp.duration, elapsed == null ? warp.elapsed : elapsed));
    const t1 = warp.tAccel;
    const t2 = warp.tAccel + warp.tCruise;
    if (e <= t1) return warp.accel * e;
    if (e <= t2) return warp.peak;
    return Math.max(0, warp.peak - warp.accel * (e - t2));
  }

  function warpOverlayUnit(warp) {
    if (!warp) return 0;
    const p = Math.max(0, Math.min(1, warp.progress == null ? 0 : warp.progress));
    const fade = WARP_OVERLAY_FADE;
    if (p < fade) {
      const u = fade <= 1e-9 ? 1 : p / fade;
      return u * u * (3 - 2 * u);
    }
    if (p > 1 - fade) {
      const u = fade <= 1e-9 ? 0 : (1 - p) / fade;
      return u * u * (3 - 2 * u);
    }
    return 1;
  }

  function warpOverlayAlpha(warp) {
    return WARP_OVERLAY_MAX * warpOverlayUnit(warp);
  }

  function warpCrossBall(history) {
    const warp = state.warp;
    if (!history || !warp) return null;
    const line = history.worldlines.find((item) => item.id === warp.fromId);
    if (!line) return null;
    const crossT = warpBallCrossT(warp, warp.elapsed);
    const pose = Solver.sampleVisualTimeline(line, crossT, history);
    if (!pose) return null;
    return {
      id: warp.fromId,
      kind: pose.kind,
      x: pose.x,
      y: pose.y,
      alpha: 1,
      crossing: true,
    };
  }

  function drawTable() {
    const board = state.board;
    const ctx = tableCtx;
    const w = tableCanvas.width;
    const h = tableCanvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#0c120c";
    ctx.fillRect(0, 0, w, h);

    const pad = 28;
    const cw = (w - pad * 2) / board.w;
    const ch = (h - pad * 2) / board.h;
    const size = Math.min(cw, ch);
    const ox = (w - size * board.w) / 2;
    const oy = (h - size * board.h) / 2;

    for (let y = 0; y < board.h; y++) {
      for (let x = 0; x < board.w; x++) {
        const cell = board.cells[y][x];
        const isBall = cell.type === "ball" || cell.type === "launcher";
        ctx.fillStyle = isBall ? cellColor({ type: "empty" }) : cellColor(cell);
        ctx.fillRect(ox + x * size + 1, oy + y * size + 1, size - 2, size - 2);
        if (isBall) {
          drawOriginMark(ctx, cell, ox + x * size, oy + y * size, size);
        } else if (cell.type && cell.type !== "empty") {
          Glyphs.draw(ctx, cell.type, cell.facing || cell.face || cell.kind, ox + x * size, oy + y * size, size);
        }
      }
    }

    board.timePortals.forEach((portal) => {
      ctx.fillStyle = portal.dt < 0 ? "#6fd3d0" : "#e2b15a";
      ctx.font = "10px sans-serif";
      ctx.fillText((portal.dt > 0 ? "+" : "") + portal.dt, ox + portal.x * size + 6, oy + (portal.y + 1) * size - 8);
    });
    (board.controllers || []).forEach((ctrl) => {
      if (ctrl.type !== "trigger") return;
      ctx.fillStyle = "#c59bff";
      ctx.font = "10px sans-serif";
      ctx.fillText(String(ctrl.n || 1), ox + ctrl.x * size + 6, oy + (ctrl.y + 1) * size - 8);
    });

    for (let y = 0; y < board.h; y++) {
      for (let x = 0; x < board.w; x++) {
        const cell = board.cells[y][x];
        if (!deviceActiveNow(x, y) && cell.type !== "empty" && cell.type !== "ball" && cell.type !== "launcher") {
          ctx.fillStyle = "rgba(8,12,8,0.55)";
          ctx.fillRect(ox + x * size + 1, oy + y * size + 1, size - 2, size - 2);
        }
      }
    }

    const drawnPairs = new Set();
    board.spacePortals.forEach((portal) => {
      ctx.strokeStyle = "#8fb4ff";
      ctx.lineWidth = 2;
      const pair = board.spacePortals.find((p) => p.id === portal.pair);
      const key = [portal.id, portal.pair].sort().join("-");
      if (pair && !drawnPairs.has(key)) {
        drawnPairs.add(key);
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(ox + (portal.x + 0.5) * size, oy + (portal.y + 0.5) * size);
        ctx.lineTo(ox + (pair.x + 0.5) * size, oy + (pair.y + 0.5) * size);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });

    (board.devices || []).forEach((dev) => {
      (dev.inputs || []).forEach((srcId) => {
        const src = Physics.deviceById(board, srcId);
        if (!src) return;
        ctx.strokeStyle = "rgba(226,177,90,0.7)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(ox + (src.x + 0.5) * size, oy + (src.y + 0.5) * size);
        ctx.lineTo(ox + (dev.x + 0.5) * size, oy + (dev.y + 0.5) * size);
        ctx.stroke();
      });
    });

    const history = currentHistory();
    let balls = lerpBalls(history, state.time);
    const crossBall = warpCrossBall(history);
    if (state.warp) {
      const jump = state.warp.jump;
      ctx.strokeStyle = "rgba(226,177,90," + (0.35 + 0.55 * state.warp.progress) + ")";
      ctx.lineWidth = 3;
      ctx.strokeRect(ox + jump.x * size + 3, oy + jump.y * size + 3, size - 6, size - 6);
    }
    function drawBall(ball, radiusScale) {
      ctx.save();
      ctx.globalAlpha = ball.alpha == null ? 1 : ball.alpha;
      ctx.beginPath();
      ctx.fillStyle = ballFill(ball);
      const cx = ox + (ball.x + 0.5) * size;
      const cy = oy + (ball.y + 0.5) * size;
      ctx.arc(cx, cy, size * 0.26 * radiusScale, 0, Math.PI * 2);
      ctx.fill();
      if (state.playMode === "follow" && (state.warp ? ball.crossing : ball.id === state.followId)) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, size * 0.34, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    balls.forEach((ball) => {
      const stacked = balls.filter((other) => Math.hypot(other.x - ball.x, other.y - ball.y) < 0.08);
      const rank = stacked.indexOf(ball);
      const radiusScale = stacked.length > 1 ? Math.max(0.42, 1 - rank * 0.32) : 1;
      drawBall(ball, radiusScale);
    });
    const veil = warpOverlayAlpha(state.warp);
    if (veil > 0.001) {
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.fillStyle = "rgba(0,0,0," + veil + ")";
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    if (crossBall) drawBall(crossBall, 1);
  }

  function project(board, x, y, t) {
    const left = 36;
    const right = spaceCanvas.width - 16;
    const top = 18;
    const bottom = spaceCanvas.height - 28;
    const px = left + ((x + y * 0.18) / Math.max(1, board.w)) * (right - left);
    const py = bottom - ((t - board.tMin) / Math.max(1, board.tMax - board.tMin)) * (bottom - top);
    return [px, py];
  }

  function drawSpace() {
    const board = state.board;
    const ctx = spaceCtx;
    ctx.clearRect(0, 0, spaceCanvas.width, spaceCanvas.height);
    ctx.fillStyle = "#0c120c";
    ctx.fillRect(0, 0, spaceCanvas.width, spaceCanvas.height);

    ctx.strokeStyle = "#243024";
    ctx.fillStyle = "#8aa08a";
    ctx.font = "11px sans-serif";
    for (let t = Math.ceil(board.tMin / 5) * 5; t <= board.tMax; t += 5) {
      const y = project(board, 0, 0, t)[1];
      ctx.beginPath();
      ctx.moveTo(36, y);
      ctx.lineTo(spaceCanvas.width - 16, y);
      ctx.stroke();
      ctx.fillText(String(t), 8, y + 3);
    }
    ctx.fillText("x →", spaceCanvas.width - 42, spaceCanvas.height - 8);
    ctx.fillText("t ↑", 8, 14);

    const history = currentHistory();
    if (history) {
      history.worldlines.forEach((line) => {
        ctx.strokeStyle = lineColor(line);
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        let drawing = false;
        line.points.forEach((q, i) => {
          const [px, py] = project(board, q.x, q.y, q.t);
          const prev = i > 0 ? line.points[i - 1] : null;
          const jumped = prev && (Math.abs(q.t - prev.t) > 1 || q.x !== prev.x && q.t === prev.t || q.y !== prev.y && q.t === prev.t);
          if (!drawing || jumped) {
            ctx.moveTo(px, py);
            drawing = true;
          } else {
            ctx.lineTo(px, py);
          }
        });
        ctx.stroke();
        line.jumps.forEach((jump) => {
          const a = project(board, jump.x, jump.y, jump.t);
          const b = project(board, jump.to.x, jump.to.y, jump.to.t);
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          ctx.stroke();
          ctx.setLineDash([]);
        });
      });
    }

    const sliceY = project(board, 0, 0, state.time)[1];
    ctx.strokeStyle = "rgba(226,177,90,0.85)";
    ctx.beginPath();
    ctx.moveTo(36, sliceY);
    ctx.lineTo(spaceCanvas.width - 16, sliceY);
    ctx.stroke();
  }

  function followChain() {
    return Solver.followChain(currentHistory());
  }

  function followSegment(id) {
    return followChain().find((seg) => seg.id === id) || null;
  }

  function resetFollowLock() {
    state.followId = firstBallId();
    state.followDone = false;
    state.followT = 0;
    state.warp = null;
  }

  function syncTransportButtons() {
    playBtn.textContent = state.playing && state.playMode === "clock" ? "暂停" : "播放";
    followBtn.textContent = state.playing && state.playMode === "follow" ? "暂停跟随" : "跟随播放";
    playBtn.classList.toggle("active", state.playMode === "clock" && state.playing);
    followBtn.classList.toggle("active", state.playMode === "follow");
  }

  function renderFollowStatus() {
    if (state.playMode !== "follow") {
      followStatus.textContent = "时钟播放沿全局时间前进。小球的位置和淡入淡出都跟随当前 t；t 倒带时，运动和淡入淡出也会倒带。跟随播放从 t=0 锁定时间线 0。进入时间门时先暂停正常播放，再按代码里的加速度和最大速度平滑拨 t，并拨到出门时刻再加 0.5 拍。临时小球只做穿门动画，按这段时长减速进门、加速出门；旅行较长时会停在传送门上。过空间门时，靠近的 0.5 拍淡出到门心，瞬移到另一扇门心，再 0.5 拍淡入。靶会把时间拨到 t=0.50，并让小球复原到自己的初始位置。";
      return;
    }
    const seg = followSegment(state.followId);
    if (!seg) {
      followStatus.textContent = "当前历史没有可跟随的时间线 0。";
      return;
    }
    if (state.followDone) {
      followStatus.textContent = "跟随仍在继续：当前锁定 " + timelineLabel(seg.id) + "，t=" + state.time.toFixed(2) + "。";
      return;
    }
    if (state.warp) {
      followStatus.textContent =
        "跟随 " +
        timelineLabel(state.followId) +
        " · 时间门过渡中 · 临时 " +
        timelineLabel(state.warp.fromId) +
        " 正在穿门 · t 正从 " +
        state.warp.fromT.toFixed(2) +
        " 以平滑速率拨向 " +
        state.warp.toT.toFixed(2);
      return;
    }
    if (seg.successor) {
      followStatus.textContent =
        "跟随 " +
        timelineLabel(seg.id) +
        " · 生命周期 [" +
        seg.lifeStart +
        ", " +
        seg.lifeEnd +
        "] · 随后改跟 " +
        timelineLabel(seg.successor) +
        (seg.jump && seg.jump.to && (seg.jump.to.restore || seg.jump.to.launch) ? "，靶把时间拨到 t=0.50" : "");
      return;
    }
    followStatus.textContent =
      "跟随 " + timelineLabel(seg.id) + " · 生命周期 [" + seg.lifeStart + ", " + seg.lifeEnd + "]。";
  }

  function startFollow() {
    const history = currentHistory();
    if (!history) return;
    state.playMode = "follow";
    state.followDone = false;
    state.followId = firstBallId();
    state.time = 0;
    state.followT = 0;
    state.warp = null;
    state.playing = true;
    state.lastTs = 0;
    syncTransportButtons();
    draw();
  }

  function timeJumpOf(seg) {
    return seg && seg.jump && seg.jump.kind === "time" && seg.jump.to ? seg.jump : null;
  }

  function beginTimeWarp(seg, next) {
    const jump = timeJumpOf(seg);
    const half = 0.5;
    const startBallT = Math.max(seg.lifeStart, seg.lifeEnd - half);
    const afterExit = Math.min(half, Math.max(0, next.lifeEnd - jump.to.t));
    const endBallT = seg.lifeEnd + afterExit;
    const fromT = state.time;
    const toT = Math.min(next.lifeEnd, jump.to.t + half);
    const timing = buildWarpTiming(toT - fromT);
    state.warp = {
      fromId: seg.id,
      toId: next.id,
      enterT: seg.lifeEnd,
      exitT: jump.to.t,
      startBallT,
      endBallT,
      fromT,
      toT,
      jump,
      elapsed: 0,
      progress: 0,
      sign: timing.sign,
      peak: timing.peak,
      accel: timing.accel,
      tAccel: timing.tAccel,
      tCruise: timing.tCruise,
      tDecel: timing.tDecel,
      duration: timing.duration,
    };
  }

  function advanceWarp(realDt) {
    const warp = state.warp;
    if (!warp) return 0;
    const remain = Math.max(0, warp.duration - warp.elapsed);
    const used = Math.min(Math.max(0, realDt), remain);
    warp.elapsed += used;
    warp.progress = warp.duration > 0 ? warp.elapsed / warp.duration : 1;
    state.time = warp.fromT + warpTraveled(warp, warp.elapsed);
    state.followT = warpBallCrossT(warp, warp.elapsed);
    state.followId = warp.elapsed >= warp.tAccel ? warp.toId : warp.fromId;
    if (warp.elapsed >= warp.duration - 1e-9) {
      state.time = warp.toT;
      state.followT = warp.toT;
      state.followId = warp.toId;
      state.warp = null;
    }
    return Math.max(0, realDt - used);
  }

  function stepFollow(realDt) {
    const history = currentHistory();
    if (!history) {
      state.playing = false;
      syncTransportButtons();
      return;
    }
    let seg = followSegment(state.followId) || followSegment(firstBallId());
    if (!seg) {
      state.playing = false;
      syncTransportButtons();
      return;
    }

    if (state.warp) {
      const leftover = advanceWarp(realDt);
      if (leftover > 1e-6 && !state.warp) stepFollow(leftover);
      return;
    }

    const jump = timeJumpOf(seg);
    const warpStart =
      jump && seg.successor ? Math.max(seg.lifeStart, seg.lifeEnd - 0.5) : null;
    if (warpStart != null && state.followT >= warpStart - 1e-9) {
      const next = followSegment(seg.successor);
      if (next) {
        state.followT = warpStart;
        state.time = warpStart;
        beginTimeWarp(seg, next);
        const leftover = advanceWarp(realDt);
        if (leftover > 1e-6 && !state.warp) stepFollow(leftover);
        return;
      }
    }

    const nextT = state.followT + realDt * PLAY_SPEED;
    if (warpStart != null && nextT >= warpStart) {
      const next = followSegment(seg.successor);
      if (next) {
        const usedReal = Math.max(0, (warpStart - state.followT) / PLAY_SPEED);
        state.followT = warpStart;
        state.time = warpStart;
        beginTimeWarp(seg, next);
        const leftover = advanceWarp(Math.max(0, realDt - usedReal));
        if (leftover > 1e-6 && !state.warp) stepFollow(leftover);
        return;
      }
    }

    state.followT = nextT;
    state.time = state.followT;
    state.followId = seg.id;

    while (seg && state.followT >= seg.lifeEnd + Solver.VISUAL_PAD) {
      if (seg.successor) {
        const next = followSegment(seg.successor);
        if (!next) break;
        const closing = !!(seg.jump && seg.jump.to && (seg.jump.to.restore || seg.jump.to.launch));
        const landT = Math.min(next.lifeEnd, next.lifeStart + Solver.VISUAL_PAD);
        state.followId = next.id;
        state.followT = landT;
        state.time = landT;
        seg = next;
        if (closing) {
          state.followDone = false;
        }
        break;
      }
      state.followId = firstBallId();
      state.followT = 0;
      state.time = 0;
      state.followDone = false;
      break;
    }
  }

  function lockFollowAtTime(t) {
    const chain = followChain();
    if (!chain.length) return;
    const current = chain.find((seg) => seg.id === state.followId);
    if (current && t >= current.lifeStart && t <= current.lifeEnd) return;
    const hit = chain.find((seg) => t >= seg.lifeStart && t <= seg.lifeEnd);
    if (hit) state.followId = hit.id;
  }

  function draw() {
    if (!state.board || !tableCtx) return;
    timeLabel.textContent = state.time.toFixed(2);
    const span = state.board.tMax - state.board.tMin;
    timeSlider.value = String(Math.round(((state.time - state.board.tMin) / span) * 1000));
    timeSlider.parentElement.classList.toggle("warping", !!state.warp);
    renderTimelines();
    renderCircuit();
    renderFollowStatus();
    syncTransportButtons();
    drawTable();
    drawSpace();
  }

  function tick(ts) {
    if (state.playing) {
      if (!state.lastTs) state.lastTs = ts;
      const dt = (ts - state.lastTs) / 1000;
      state.lastTs = ts;
      if (state.playMode === "follow") stepFollow(dt);
      else {
        state.time += dt * PLAY_SPEED;
        if (state.time > state.board.tMax) state.time = state.board.tMin;
      }
      draw();
    } else {
      state.lastTs = 0;
    }
    requestAnimationFrame(tick);
  }

  playBtn.addEventListener("click", () => {
    if (!state.board) return;
    if (state.playMode === "follow") {
      state.playMode = "clock";
      state.followDone = false;
      state.playing = true;
      state.lastTs = 0;
      syncTransportButtons();
      draw();
      return;
    }
    state.playing = !state.playing;
    syncTransportButtons();
  });
  followBtn.addEventListener("click", () => {
    if (!state.board) return;
    if (state.playMode === "follow" && state.playing) {
      state.playing = false;
      syncTransportButtons();
      draw();
      return;
    }
    if (state.playMode === "follow" && !state.playing && !state.followDone) {
      state.playing = true;
      state.lastTs = 0;
      syncTransportButtons();
      return;
    }
    startFollow();
  });
  toStart.addEventListener("click", () => {
    if (!state.board) return;
    state.playing = false;
    state.warp = null;
    if (state.playMode === "follow") {
      resetFollowLock();
      state.time = 0;
      state.followT = 0;
    } else {
      state.time = state.board.tMin;
    }
    syncTransportButtons();
    draw();
  });
  timeSlider.addEventListener("input", () => {
    if (!state.board) return;
    const span = state.board.tMax - state.board.tMin;
    state.time = state.board.tMin + (Number(timeSlider.value) / 1000) * span;
    state.followT = state.time;
    state.playing = false;
    state.followDone = false;
    state.warp = null;
    if (state.playMode === "follow") lockFollowAtTime(state.time);
    syncTransportButtons();
    draw();
  });
  if (jinnToggle) {
    jinnToggle.addEventListener("change", () => {
      if (state.scene) state.scene.jinnDefault = !!jinnToggle.checked;
      solve();
    });
  }
  if (resolveBtn) resolveBtn.addEventListener("click", solve);

  window.SolverView = {
    setScene,
    pause,
    currentScene: () => state.scene,
  };
  requestAnimationFrame(tick);
})();
