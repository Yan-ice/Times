(function () {
  const Core = window.PlayCore;
  const Editor = window.EditorCore;
  const canvas = document.getElementById("playCanvas");
  const ctx = canvas.getContext("2d");
  const campaignView = document.getElementById("campaignView");
  const playView = document.getElementById("playView");
  const inventory = document.getElementById("inventory");
  const selectBtn = document.getElementById("selectBtn");
  const rotateBtn = document.getElementById("rotateBtn");
  const deleteBtn = document.getElementById("deleteBtn");
  const resetBtn = document.getElementById("resetBtn");
  const checkBtn = document.getElementById("checkBtn");
  const reviewActions = document.getElementById("reviewActions");
  const replayBtn = document.getElementById("replayBtn");
  const followBtn = document.getElementById("followBtn");
  const followList = document.getElementById("followList");
  const nextBtn = document.getElementById("nextBtn");
  const playBtn = document.getElementById("playBtn");
  const toStart = document.getElementById("toStart");
  const timeSlider = document.getElementById("timeSlider");
  const timeLabel = document.getElementById("timeLabel");
  const assumeBallE = document.getElementById("assumeBallE");
  const assumeBallS = document.getElementById("assumeBallS");
  const assumeBallW = document.getElementById("assumeBallW");
  const assumeBallN = document.getElementById("assumeBallN");
  const assumeActiveBtn = document.getElementById("assumeActiveBtn");
  const assumeList = document.getElementById("assumeList");
  const playStatus = document.getElementById("playStatus");
  const judgeStatus = document.getElementById("judgeStatus");
  const goalText = document.getElementById("goalText");
  const levelName = document.getElementById("levelName");
  const playEyebrow = document.getElementById("playEyebrow");
  const playTitle = document.getElementById("playTitle");
  const playSub = document.getElementById("playSub");
  const playActions = document.getElementById("playActions");

  const PLAY_SPEED = 4;
  const WARP_RATE_MAX = 32;
  const WARP_RATE_ACCEL = 32;
  const WARP_MIN_SECONDS = 1;
  const WARP_OVERLAY_MAX = 0.50;
  const WARP_OVERLAY_FADE = 0.3;
  const PROGRESS_KEY = "autoplayp.cleared";
  const state = {
    campaign: { chapters: [], levels: [] },
    source: null,
    level: null,
    selectedId: null,
    tool: "select",
    drag: null,
    hover: null,
    judge: null,
    preview: null,
    assumptions: [],
    assumeSerial: 1,
    reviewing: false,
    reviewed: false,
    pendingJudge: null,
    playMode: "clock",
    followId: null,
    followT: 0,
    followDone: false,
    warp: null,
    time: 0,
    playing: false,
    lastTs: 0,
    view: "campaign",
  };

  function chapterLabel(index) {
    return "第" + ["一", "二", "三", "四", "五", "六", "七", "八", "九"][index] + "章";
  }

  function readProgress() {
    try {
      return JSON.parse(localStorage.getItem(PROGRESS_KEY) || "{}") || {};
    } catch (err) {
      return {};
    }
  }

  function markCleared(id) {
    const progress = readProgress();
    progress[id] = true;
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  }

  function isCleared(id) {
    return !!readProgress()[id];
  }

  function queryLevelId() {
    return new URLSearchParams(location.search).get("level");
  }

  function setLevelUrl(id, replace) {
    const url = id ? "play.html?level=" + encodeURIComponent(id) : "play.html";
    if (replace) history.replaceState({ level: id || "" }, "", url);
    else history.pushState({ level: id || "" }, "", url);
  }

  function cellColor(type) {
    if (type === "mirror") return "#8aa0b8";
    if (type === "target") return "#1f6b45";
    if (type === "drain") return "#3a2030";
    if (type === "wall") return "#4a4038";
    if (type === "ball" || type === "launcher") return "#3a2a14";
    if (type === "time") return "#163c44";
    if (type === "space") return "#1d2a44";
    if (type === "switch") return "#3a2a14";
    if (type === "trigger") return "#2a2140";
    return "#132013";
  }

  function cellMetrics() {
    const pad = 16;
    const cw = (canvas.width - pad * 2) / state.level.w;
    const ch = (canvas.height - pad * 2) / state.level.h;
    const size = Math.min(cw, ch);
    return {
      size,
      ox: (canvas.width - size * state.level.w) / 2,
      oy: (canvas.height - size * state.level.h) / 2,
    };
  }

  function cellFromEvent(ev) {
    const rect = canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((ev.clientY - rect.top) / rect.height) * canvas.height;
    const m = cellMetrics();
    const cx = Math.floor((x - m.ox) / m.size);
    const cy = Math.floor((y - m.oy) / m.size);
    if (cx < 0 || cy < 0 || cx >= state.level.w || cy >= state.level.h) return null;
    return { x: cx, y: cy };
  }

  function currentHistory() {
    if (state.reviewing && state.pendingJudge && state.pendingJudge.history) {
      return state.pendingJudge.history;
    }
    return (state.preview && state.preview.history) || (state.judge && state.judge.history) || null;
  }

  function currentReports() {
    if (state.reviewing && state.pendingJudge && state.pendingJudge.reports) return state.pendingJudge.reports;
    if (state.judge && state.judge.reports) return state.judge.reports;
    return (state.preview && state.preview.reports) || [];
  }

  function assumptionKey(item) {
    return item.kind + ":" + item.t + ":" + item.x + ":" + item.y + ":" + (item.dir || "");
  }

  function idleStatus() {
    if (state.reviewed) {
      return "可以再次播放、点一个小球跟随，或进入下一关。";
    }
    return "预览只能拖到整数时刻。点检查会从 t=0 播完再判定；播放中再点一次即可取消。";
  }

  function livePlayback() {
    return !!(state.reviewing || (state.reviewed && (state.playing || state.playMode === "follow")));
  }

  function historyClockEnd(history) {
    const lines = (history && history.worldlines) || [];
    let end = 0;
    let any = false;
    lines.forEach((line) => {
      if (line.lifeEnd == null) return;
      any = true;
      if (Number(line.lifeEnd) > end) end = Number(line.lifeEnd);
    });
    if (!any) return state.level ? Number(state.level.tMax) : 0;
    const pad = Solver.VISUAL_PAD || 0;
    end += pad;
    if (state.level && end > Number(state.level.tMax)) end = Number(state.level.tMax);
    return end;
  }

  function snapTime() {
    if (!state.level) return;
    if (state.reviewed || state.reviewing) {
      state.time = Math.max(state.level.tMin, Math.min(state.time, state.level.tMax));
      return;
    }
    const t = Math.round(state.time);
    state.time = Math.max(state.level.tMin, Math.min(t, state.level.tMax));
  }

  function configureSlider() {
    if (!state.level || !timeSlider) return;
    timeSlider.min = String(state.level.tMin);
    timeSlider.max = String(state.level.tMax);
    timeSlider.step = state.reviewing || state.reviewed ? "any" : "1";
    timeSlider.disabled = !!state.reviewing;
  }

  function setReviewLock(on) {
    document.body.classList.toggle("is-reviewing", on);
    const locked = [
      selectBtn,
      rotateBtn,
      deleteBtn,
      resetBtn,
      playBtn,
      toStart,
      timeSlider,
      assumeBallE,
      assumeBallS,
      assumeBallW,
      assumeBallN,
      assumeActiveBtn,
      nextBtn,
    ];
    locked.forEach((el) => {
      if (el) el.disabled = on;
    });
    if (inventory) {
      inventory.querySelectorAll("button").forEach((btn) => {
        btn.disabled = on;
      });
    }
    if (assumeList) {
      assumeList.querySelectorAll("button").forEach((btn) => {
        btn.disabled = on;
      });
    }
    checkBtn.textContent = on ? "取消检查" : "检查这一桌";
    configureSlider();
  }

  function nextLevel() {
    if (!state.level) return null;
    const levels = state.campaign.levels || [];
    const index = levels.findIndex((item) => item.id === state.level.id);
    return index >= 0 ? levels[index + 1] || null : null;
  }

  function setJudge(result, cleared) {
    state.judge = result;
    judgeStatus.textContent = result ? result.message : "尚未检查。";
    judgeStatus.className = result ? (result.ok ? "status-ok" : "status-bad") : "";
    playStatus.textContent = idleStatus();
    const nxt = nextLevel();
    if (cleared && result && result.ok) {
      markCleared(state.level.id);
      nextBtn.hidden = !nxt;
      nextBtn.textContent = nxt
        ? "下一关 · " + nxt.name
        : "已完成全部关卡";
      if (!nxt) nextBtn.hidden = true;
    } else {
      nextBtn.hidden = true;
    }
    renderAssumptions();
  }

  function refreshPreview() {
    if (!state.level) return;
    state.preview = Core.preview(state.level, state.assumptions);
    snapTime();
    renderAssumptions();
    draw();
  }

  function stopPlayback() {
    state.playing = false;
    state.playMode = "clock";
    state.warp = null;
    state.followDone = false;
    state.lastTs = 0;
  }

  function hideReviewActions() {
    state.reviewed = false;
    stopPlayback();
    if (reviewActions) reviewActions.hidden = true;
    if (followList) followList.innerHTML = "";
    if (replayBtn) {
      replayBtn.textContent = "再次播放";
      replayBtn.classList.remove("active");
    }
    if (followBtn) {
      followBtn.textContent = "跟随播放";
      followBtn.classList.remove("active");
    }
  }

  function showReviewActions() {
    if (!reviewActions) return;
    reviewActions.hidden = false;
    renderFollowList();
    syncReviewButtons();
  }

  function worldlineById(id) {
    const history = currentHistory();
    return (history && history.worldlines || []).find((line) => line.id === id) || null;
  }

  function followSegment(id) {
    const line = worldlineById(id);
    if (!line) return null;
    return {
      id: line.id,
      kind: line.kind,
      lifeStart: line.lifeStart,
      lifeEnd: line.lifeEnd,
      end: line.end,
      successor: line.successor || null,
      jump:
        (line.jumps || []).find((item) => item.kind === "time" || item.kind === "target") ||
        (line.jumps || [])[0] ||
        null,
    };
  }

  function followableGroups(history) {
    const groups = (history && history.groups) || [];
    const launch = groups.filter((group) => group.kind === "launch");
    if (launch.length) return launch;
    return groups.filter((group) => group.closed);
  }

  function groupStartId(history, group) {
    const ids = (group && group.timelineIds) || [];
    for (let i = 0; i < ids.length; i++) {
      const line = (history.worldlines || []).find((item) => item.id === ids[i]);
      if (line && (line.born === "ball" || line.born === "launch" || line.kind === "ball")) return ids[i];
    }
    return ids[0] || null;
  }

  function groupOfLine(history, lineId) {
    if (!history || !lineId) return null;
    const line = (history.worldlines || []).find((item) => item.id === lineId);
    const groups = followableGroups(history);
    if (line && line.groupId) {
      const hit = groups.find((group) => group.id === line.groupId);
      if (hit) return hit;
    }
    return groups.find((group) => (group.timelineIds || []).indexOf(lineId) >= 0) || null;
  }

  function groupLabel(group, history) {
    if (!group) return "闭环";
    if (group.kind === "jinn") return "时间精灵";
    const start = worldlineById(groupStartId(history, group));
    const name = (start && (start.originId || start.id)) || group.id;
    return "发射器 " + name;
  }

  function firstFollowId() {
    const history = currentHistory();
    const groups = followableGroups(history);
    if (groups.length) return groupStartId(history, groups[0]);
    const launch = history && history.worldlines && history.worldlines.find((line) => line.born === "ball" || line.kind === "ball");
    return launch ? launch.id : null;
  }

  function renderFollowList() {
    if (!followList) return;
    followList.innerHTML = "";
    const history = currentHistory();
    const groups = followableGroups(history);
    const hint = document.getElementById("followHint");
    if (hint) hint.hidden = groups.length < 2;
    if (groups.length < 2) return;
    const currentGroup = groupOfLine(history, state.followId);
    groups.forEach((group) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = state.playMode === "follow" && currentGroup && currentGroup.id === group.id ? "following" : "";
      btn.textContent = groupLabel(group, history);
      btn.addEventListener("click", () => startFollow(groupStartId(history, group)));
      li.appendChild(btn);
      followList.appendChild(li);
    });
  }

  function syncReviewButtons() {
    if (replayBtn) {
      replayBtn.textContent = state.playing && state.playMode === "clock" && state.reviewed && !state.reviewing
        ? "暂停播放"
        : "再次播放";
      replayBtn.classList.toggle("active", state.playing && state.playMode === "clock" && state.reviewed && !state.reviewing);
    }
    if (followBtn) {
      followBtn.textContent = state.playing && state.playMode === "follow" ? "暂停跟随" : "跟随播放";
      followBtn.classList.toggle("active", state.playMode === "follow");
    }
    renderFollowList();
  }

  function startReplay() {
    const history = currentHistory();
    if (!history || !state.reviewed) return;
    if (state.playing && state.playMode === "clock") {
      state.playing = false;
      syncReviewButtons();
      draw();
      return;
    }
    state.playMode = "clock";
    state.warp = null;
    state.followDone = false;
    state.time = 0;
    state.playing = true;
    state.lastTs = 0;
    playStatus.textContent = "再次播放这条历史。";
    syncReviewButtons();
    draw();
  }

  function startFollow(id) {
    const history = currentHistory();
    if (!history || !state.reviewed) return;
    const group = groupOfLine(history, id) || followableGroups(history)[0] || null;
    const startId = (group && groupStartId(history, group)) || id || firstFollowId();
    const line = worldlineById(startId);
    if (!line) {
      playStatus.textContent = "当前历史没有可跟随的闭环。";
      return;
    }
    state.playMode = "follow";
    state.followId = line.id;
    state.followDone = false;
    state.warp = null;
    state.time = 0;
    state.followT = 0;
    state.playing = true;
    state.lastTs = 0;
    playStatus.textContent = "正在跟随 " + groupLabel(group, history) + " 的闭环。";
    syncReviewButtons();
    draw();
  }

  function toggleFollow() {
    if (!state.reviewed) return;
    if (state.playMode === "follow" && state.playing) {
      state.playing = false;
      syncReviewButtons();
      draw();
      return;
    }
    if (state.playMode === "follow" && !state.playing && !state.followDone) {
      state.playing = true;
      state.lastTs = 0;
      syncReviewButtons();
      return;
    }
    startFollow(state.followId || firstFollowId());
  }

  function timeJumpOf(seg) {
    return seg && seg.jump && seg.jump.kind === "time" && seg.jump.to ? seg.jump : null;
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
      syncReviewButtons();
      return;
    }
    let seg = followSegment(state.followId) || followSegment(firstFollowId());
    if (!seg) {
      state.playing = false;
      syncReviewButtons();
      return;
    }
    if (state.warp) {
      const leftover = advanceWarp(realDt);
      if (leftover > 1e-6 && !state.warp) stepFollow(leftover);
      return;
    }
    const jump = timeJumpOf(seg);
    const warpStart = jump && seg.successor ? Math.max(seg.lifeStart, seg.lifeEnd - 0.5) : null;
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
    const pad = Solver.VISUAL_PAD || 0.5;
    if (state.followT >= seg.lifeEnd + pad) {
      if (seg.successor) {
        const next = followSegment(seg.successor);
        if (next) {
          const closing = !!(seg.jump && seg.jump.to && (seg.jump.to.restore || seg.jump.to.launch));
          const landT = Math.min(next.lifeEnd, next.lifeStart + pad);
          state.followId = next.id;
          state.followT = landT;
          state.time = landT;
          if (closing) {
            state.playing = false;
            state.followDone = true;
            playStatus.textContent = "跟随已回到发射处。";
            syncReviewButtons();
          }
          return;
        }
      }
      state.playing = false;
      state.followDone = true;
      playStatus.textContent = "这条时间线已经走完。可以再选一个小球，或再次播放。";
      syncReviewButtons();
    }
  }

  function ballAtPointer(ev) {
    const history = currentHistory();
    if (!history || !state.reviewed || state.reviewing) return null;
    const rect = canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((ev.clientY - rect.top) / rect.height) * canvas.height;
    const m = cellMetrics();
    let best = null;
    let bestD = m.size * 0.48;
    Solver.sampleVisualHistory(history, state.time).forEach((ball) => {
      const bx = m.ox + (ball.x + 0.5) * m.size;
      const by = m.oy + (ball.y + 0.5) * m.size;
      const d = Math.hypot(x - bx, y - by);
      if (d < bestD) {
        bestD = d;
        best = ball;
      }
    });
    return best;
  }

  function cancelReview(message) {
    if (!state.reviewing && !state.pendingJudge) return;
    state.reviewing = false;
    state.pendingJudge = null;
    stopPlayback();
    setReviewLock(false);
    hideReviewActions();
    if (state.checkTime != null) state.time = state.checkTime;
    state.checkTime = null;
    snapTime();
    if (message) {
      judgeStatus.textContent = message;
      judgeStatus.className = "";
    }
    playStatus.textContent = idleStatus();
    refreshPreview();
  }

  function finishCheck() {
    const judged = state.pendingJudge;
    state.reviewing = false;
    state.pendingJudge = null;
    stopPlayback();
    setReviewLock(false);
    if (!judged || !judged.ok) {
      hideReviewActions();
      setJudge(judged, false);
      if (state.checkTime != null) state.time = state.checkTime;
      state.checkTime = null;
      snapTime();
      refreshPreview();
      return;
    }
    if (judged.history) {
      state.preview = {
        ok: true,
        history: judged.history,
        reports: judged.reports || [],
      };
    }
    state.reviewed = !!(judged.history && judged.history.worldlines && judged.history.worldlines.length);
    state.checkTime = null;
    setJudge(judged, true);
    if (state.reviewed) showReviewActions();
    else hideReviewActions();
    renderAssumptions();
    draw();
  }

  function startCheck() {
    if (!state.level) return;
    if (state.reviewing) {
      cancelReview("检查已取消，尚未判定。");
      return;
    }
    hideReviewActions();
    const judged = Core.judge(state.level, { assumptions: state.assumptions });
    state.checkTime = state.time;
    state.pendingJudge = judged;
    state.reviewing = true;
    state.playMode = "clock";
    if (judged.history) {
      state.preview = {
        ok: true,
        history: judged.history,
        reports: judged.reports || [],
      };
    } else {
      state.preview = Core.preview(state.level, state.assumptions);
    }
    state.time = 0;
    state.playing = true;
    state.lastTs = 0;
    nextBtn.hidden = true;
    judgeStatus.textContent = "正在从 t=0 播放…";
    judgeStatus.className = "";
    playStatus.textContent = "正在检查。其它操作已锁定，再点一次「检查这一桌」可取消。";
    renderAssumptions();
    setReviewLock(true);
    draw();
  }

  function showCampaign() {
    state.view = "campaign";
    state.source = null;
    state.level = null;
    state.playing = false;
    state.reviewing = false;
    document.body.classList.remove("is-playing", "mode-play", "is-reviewing");
    document.body.classList.add("mode-campaign");
    campaignView.hidden = false;
    playView.hidden = true;
    window.scrollTo(0, 0);
    playEyebrow.textContent = "闯关";
    playTitle.textContent = "选择章节";
    playSub.textContent = "从第一章「基础」开始。先认识发射器和靶，再依次熟悉反射面、门、开关和触发器。";
    playActions.innerHTML =
      "<a class=\"text-link\" href=\"index.html\">主页</a>" +
      "<a class=\"text-link\" href=\"editor.html\">创意工坊</a>";
    renderCampaign();
  }

  function showPlay(level, skipUrl) {
    if (!level) return;
    state.view = "play";
    document.body.classList.remove("mode-campaign");
    document.body.classList.add("is-playing", "mode-play");
    campaignView.hidden = true;
    playView.hidden = false;
    window.scrollTo(0, 0);
    if (!skipUrl && queryLevelId() !== level.id) setLevelUrl(level.id);
    const chapterName = level.chapterName || "闯关";
    const chapterNo = chapterLabel(level.chapterIndex || 0);
    playEyebrow.textContent = chapterNo + " · " + chapterName;
    playTitle.textContent = (level.levelIndex + 1) + ". " + level.name;
    playSub.textContent = level.lesson ? "本关学习「" + level.lesson + "」。" : "";
    playActions.innerHTML = "";
    const back = document.createElement("a");
    back.className = "text-link play-back";
    back.href = "play.html";
    back.textContent = "返回章节";
    playActions.appendChild(back);
    const home = document.createElement("a");
    home.className = "text-link";
    home.href = "index.html";
    home.textContent = "主页";
    playActions.appendChild(home);
    loadLevel(level);
  }

  function loadLevel(level) {
    state.source = level;
    state.level = Core.normalizeLevel(Core.clone(level));
    state.level.lesson = level.lesson;
    state.level.chapterId = level.chapterId;
    state.level.chapterName = level.chapterName;
    state.level.chapterIndex = level.chapterIndex;
    state.level.levelIndex = level.levelIndex;
    state.selectedId = null;
    state.tool = "select";
    state.drag = null;
    state.time = 0;
    state.playing = false;
    state.reviewing = false;
    state.pendingJudge = null;
    state.judge = null;
    state.assumptions = [];
    state.assumeSerial = 1;
    playBtn.textContent = "播放";
    setReviewLock(false);
    hideReviewActions();
    nextBtn.hidden = true;
    judgeStatus.textContent = "尚未检查。";
    judgeStatus.className = "";
    levelName.textContent = state.level.name;
    goalText.textContent = (state.level.removed || []).length
      ? "库存里的控件可以选用，不必全部放回。点检查：从 t=0 播完，所有小球都要时间闭环或落到靶上。"
      : "这一关没有要放的控件。点检查会从 t=0 播放，入靶后通关。";
    renderInventory();
    refreshPreview();
    playStatus.textContent = idleStatus();
  }

  function renderCampaign() {
    campaignView.innerHTML = "";
    state.campaign.chapters.forEach((chapter) => {
      const cleared = chapter.levels.filter((level) => isCleared(level.id)).length;
      const card = document.createElement("article");
      card.className = "chapter-card";
      const head = document.createElement("div");
      head.className = "chapter-head";
      const copy = document.createElement("div");
      copy.innerHTML =
        "<p class=\"chapter-index\">" +
        chapterLabel(chapter.index) +
        "</p><h2>" +
        chapter.name +
        "</h2><p>" +
        chapter.brief +
        "</p>";
      if (chapter.lessons && chapter.lessons.length) {
        const tags = document.createElement("ul");
        tags.className = "mode-tags";
        chapter.lessons.forEach((lesson) => {
          const li = document.createElement("li");
          li.textContent = lesson;
          tags.appendChild(li);
        });
        copy.appendChild(tags);
      }
      const progress = document.createElement("p");
      progress.className = "chapter-progress";
      progress.textContent = cleared + " / " + chapter.levels.length + " 已过关";
      head.appendChild(copy);
      head.appendChild(progress);
      const grid = document.createElement("div");
      grid.className = "level-grid";
      chapter.levels.forEach((level) => {
        const btn = document.createElement("a");
        btn.href = "play.html?level=" + encodeURIComponent(level.id);
        btn.className = "level-card" + (isCleared(level.id) ? " cleared" : "");
        btn.innerHTML =
          "<span class=\"level-num\">" +
          (chapter.index + 1) +
          "-" +
          (level.levelIndex + 1) +
          "</span><strong>" +
          level.name +
          "</strong><span class=\"level-lesson\">" +
          (level.lesson || "") +
          "</span>";
        grid.appendChild(btn);
      });
      card.appendChild(head);
      card.appendChild(grid);
      campaignView.appendChild(card);
    });
  }

  function renderInventory() {
    if (!inventory || !state.level) return;
    inventory.innerHTML = "";
    Core.remainingPieces(state.level).forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "inv-tile";
      btn.title = item.id + " · " + (ComponentsName(item.type) || item.type);
      btn.setAttribute("aria-label", btn.title);
      btn.classList.toggle("active", state.tool === item.id);
      const icon = document.createElement("canvas");
      icon.width = 72;
      icon.height = 72;
      icon.className = "inv-icon";
      const iconCtx = icon.getContext("2d");
      if (Glyphs.drawCell) Glyphs.drawCell(iconCtx, item.type, item.facing, 4, 4, 64);
      else Glyphs.draw(iconCtx, item.type, item.facing, 4, 4, 64);
      if (item.meta && item.meta.invert) {
        iconCtx.fillStyle = "rgba(8,12,8,0.45)";
        iconCtx.fillRect(5, 5, 62, 62);
      }
      drawPieceMarks(iconCtx, item, 4, 4, 64);
      btn.appendChild(icon);
      btn.addEventListener("click", () => {
        state.tool = item.id;
        renderInventory();
        draw();
      });
      inventory.appendChild(btn);
    });
    if (!(state.level.tray || []).length) {
      const empty = document.createElement("p");
      empty.className = "inv-empty";
      empty.textContent = (state.level.removed || []).length
        ? "摘下的控件都已放回。"
        : "这一关没有要放的控件。点右侧检查，会从 t=0 播完再判定。";
      inventory.appendChild(empty);
    }
    selectBtn.classList.toggle("active", state.tool === "select");
    syncAssumeButtons();
  }

  function ComponentsName(type) {
    const template = window.Components.TEMPLATES[type];
    return template ? template.name : type;
  }

  function effectiveTimeDt(inst) {
    const dt = (inst.meta && inst.meta.dt) || 0;
    return window.Components && window.Components.timeDt ? window.Components.timeDt(inst.facing, dt) : dt;
  }

  function drawPieceMarks(g, inst, x, y, size) {
    g.font = "11px sans-serif";
    if (inst.meta && inst.meta.invert) {
      g.fillStyle = "#e2b15a";
      g.fillText("反", x + 6, y + 14);
    }
    if (inst.type === "time") {
      const dt = effectiveTimeDt(inst);
      g.fillStyle = dt < 0 ? "#6fd3d0" : "#e2b15a";
      g.fillText((dt > 0 ? "+" : "") + dt, x + 6, y + size - 8);
    }
    if (inst.type === "trigger") {
      g.fillStyle = "#c59bff";
      g.fillText(String((inst.meta && inst.meta.n) || 1), x + 6, y + size - 8);
    }
  }

  function rotateTargetId() {
    if (!state.level) return null;
    if (state.tool && Core.trayPiece(state.level, state.tool)) return state.tool;
    return state.selectedId;
  }

  function draw() {
    if (!state.level) return;
    const m = cellMetrics();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#0c120c";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let y = 0; y < state.level.h; y++) {
      for (let x = 0; x < state.level.w; x++) {
        ctx.fillStyle = "#132013";
        ctx.fillRect(m.ox + x * m.size + 1, m.oy + y * m.size + 1, m.size - 2, m.size - 2);
      }
    }

    state.level.instances.forEach((inst) => {
      const x = m.ox + inst.x * m.size;
      const y = m.oy + inst.y * m.size;
      ctx.fillStyle = cellColor(inst.type);
      ctx.fillRect(x + 1, y + 1, m.size - 2, m.size - 2);
      Glyphs.draw(ctx, inst.type, inst.facing, x, y, m.size);
      drawPieceMarks(ctx, inst, x, y, m.size);
      if (Core.isLocked(state.level, inst.id)) {
        ctx.fillStyle = "#e2b15a";
        ctx.fillRect(x + m.size - 10, y + 4, 6, 6);
      }
      if (inst.id === state.selectedId) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 3, y + 3, m.size - 6, m.size - 6);
      }
    });

    state.level.instances.forEach((inst) => {
      if (inst.type !== "space" || !inst.meta || !inst.meta.pair) return;
      const pair = Editor.instanceById(state.level, inst.meta.pair);
      if (!pair || pair.id < inst.id) return;
      ctx.strokeStyle = "#8fb4ff";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(m.ox + (inst.x + 0.5) * m.size, m.oy + (inst.y + 0.5) * m.size);
      ctx.lineTo(m.ox + (pair.x + 0.5) * m.size, m.oy + (pair.y + 0.5) * m.size);
      ctx.stroke();
      ctx.setLineDash([]);
    });

    const history = currentHistory();
    const tNow = Physics.circuitTick(state.time);
    function assumptionAt(x, y, kind) {
      return state.assumptions.find(
        (item) => item.kind === kind && item.x === x && item.y === y && Number(item.t) === tNow
      ) || null;
    }
    state.level.instances.forEach((inst) => {
      if (!Physics.CONTROLLABLE[inst.type]) return;
      const inputs = (state.level.instances || [])
        .filter((other) => ((other.meta && other.meta.targets) || []).indexOf(inst.id) >= 0)
        .map((other) => other.id);
      let active = Physics.deviceIsActive(
        { invert: !!(inst.meta && inst.meta.invert), inputs },
        (id) => {
          const row = history && history.circuit && history.circuit[id];
          return row && row[tNow] ? 1 : 0;
        }
      );
      if (assumptionAt(inst.x, inst.y, "active")) {
        active = Core.drivenActive({ invert: !!(inst.meta && inst.meta.invert) });
      }
      if (active) return;
      const x = m.ox + inst.x * m.size;
      const y = m.oy + inst.y * m.size;
      ctx.fillStyle = "rgba(8,12,8,0.55)";
      ctx.fillRect(x + 1, y + 1, m.size - 2, m.size - 2);
    });
    if (history) {
      Solver.sampleVisualHistory(history, state.time).forEach((ball) => {
        const cx = m.ox + (ball.x + 0.5) * m.size;
        const cy = m.oy + (ball.y + 0.5) * m.size;
        ctx.save();
        ctx.globalAlpha = ball.alpha == null ? 1 : ball.alpha;
        ctx.beginPath();
        ctx.fillStyle = ball.kind === "jinn" ? "#c59bff" : "#e2b15a";
        ctx.arc(cx, cy, m.size * 0.22, 0, Math.PI * 2);
        ctx.fill();
        if (state.playMode === "follow" && !state.warp && state.followId === ball.id) {
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, m.size * 0.32, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      });
    }
    const veil = warpOverlayAlpha(state.warp);
    if (veil > 0.001) {
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.fillStyle = "rgba(0,0,0," + veil + ")";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
    const crossBall = warpCrossBall(history);
    if (crossBall) {
      const cx = m.ox + (crossBall.x + 0.5) * m.size;
      const cy = m.oy + (crossBall.y + 0.5) * m.size;
      ctx.save();
      ctx.beginPath();
      ctx.fillStyle = crossBall.kind === "jinn" ? "#c59bff" : "#e2b15a";
      ctx.arc(cx, cy, m.size * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, m.size * 0.32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    state.assumptions.forEach((item) => {
      if (Physics.circuitTick(state.time) !== Number(item.t)) return;
      const x = m.ox + item.x * m.size;
      const y = m.oy + item.y * m.size;
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = "#7ec8e3";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(x + 4, y + 4, m.size - 8, m.size - 8);
      ctx.setLineDash([]);
      if (item.kind === "ball") {
        const vel = Physics.DIRS[item.dir] || Physics.DIRS.E;
        ctx.beginPath();
        ctx.fillStyle = "#7ec8e3";
        ctx.arc(x + m.size * 0.5, y + m.size * 0.5, m.size * 0.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#d8f2ff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + m.size * 0.5, y + m.size * 0.5);
        ctx.lineTo(x + m.size * (0.5 + vel.dx * 0.32), y + m.size * (0.5 + vel.dy * 0.32));
        ctx.stroke();
      }
      ctx.restore();
    });

    timeLabel.textContent = livePlayback() || state.reviewed ? state.time.toFixed(2) : String(Math.round(state.time));
    configureSlider();
    timeSlider.value = String(livePlayback() || state.reviewed ? state.time : Math.round(state.time));
  }

  function afterEdit() {
    cancelReview();
    hideReviewActions();
    state.judge = null;
    judgeStatus.textContent = "尚未检查。";
    judgeStatus.className = "";
    nextBtn.hidden = true;
    renderInventory();
    refreshPreview();
    playStatus.textContent = idleStatus();
  }

  canvas.addEventListener("pointerdown", (ev) => {
    if (!state.level || state.reviewing) return;
    if (state.reviewed) {
      const ball = ballAtPointer(ev);
      if (ball && ball.id) {
        startFollow(ball.id);
        return;
      }
    }
    const cell = cellFromEvent(ev);
    if (!cell) return;
    canvas.setPointerCapture(ev.pointerId);
    if (state.tool === "assume-active") {
      addAssumption({ kind: "active", t: Math.round(state.time), x: cell.x, y: cell.y });
      return;
    }
    if (state.tool.indexOf("assume-ball-") === 0) {
      addAssumption({
        kind: "ball",
        t: Math.round(state.time),
        x: cell.x,
        y: cell.y,
        dir: state.tool.slice("assume-ball-".length),
      });
      return;
    }
    if (state.tool !== "select") {
      try {
        const inst = Core.placePiece(state.level, state.tool, cell.x, cell.y);
        state.selectedId = inst.id;
        state.tool = "select";
        afterEdit();
      } catch (err) {
        playStatus.textContent = String(err.message || err);
      }
      return;
    }
    const hit = Editor.instanceAt(state.level, cell.x, cell.y);
    state.selectedId = hit ? hit.id : null;
    if (hit && !Core.isLocked(state.level, hit.id)) {
      state.drag = { id: hit.id };
      canvas.classList.add("dragging");
    }
    draw();
  });

  canvas.addEventListener("pointermove", (ev) => {
    if (!state.level || state.reviewing) return;
    state.hover = cellFromEvent(ev);
    if (!state.drag || !state.hover) return;
    try {
      Core.movePiece(state.level, state.drag.id, state.hover.x, state.hover.y);
      draw();
    } catch (err) {
      /* keep dragging over occupied cells */
    }
  });

  canvas.addEventListener("pointerup", () => {
    if (state.drag) {
      state.drag = null;
      canvas.classList.remove("dragging");
      afterEdit();
    }
  });

  selectBtn.addEventListener("click", () => {
    if (state.reviewing) return;
    state.tool = "select";
    renderInventory();
  });
  rotateBtn.addEventListener("click", () => {
    if (state.reviewing) return;
    const id = rotateTargetId();
    if (!id) {
      playStatus.textContent = "先选库存里的控件，或点台面上已放回的控件再旋转。";
      return;
    }
    try {
      Core.rotatePiece(state.level, id);
      afterEdit();
    } catch (err) {
      playStatus.textContent = String(err.message || err);
    }
  });
  deleteBtn.addEventListener("click", () => {
    if (state.reviewing) return;
    if (!state.selectedId) return;
    try {
      Core.removePiece(state.level, state.selectedId);
      state.selectedId = null;
      afterEdit();
    } catch (err) {
      playStatus.textContent = String(err.message || err);
    }
  });
  resetBtn.addEventListener("click", () => {
    if (state.reviewing) return;
    if (state.source) loadLevel(state.source);
  });
  checkBtn.addEventListener("click", startCheck);
  nextBtn.addEventListener("click", () => {
    if (state.reviewing) return;
    const nxt = nextLevel();
    if (nxt) location.href = "play.html?level=" + encodeURIComponent(nxt.id);
  });
  toStart.addEventListener("click", () => {
    if (state.reviewing || !state.level) return;
    state.playing = false;
    state.warp = null;
    state.time = 0;
    state.followT = 0;
    if (state.playMode === "follow") state.followDone = false;
    snapTime();
    syncReviewButtons();
    draw();
  });
  timeSlider.addEventListener("input", () => {
    if (!state.level || state.reviewing) return;
    state.playing = false;
    state.warp = null;
    state.time = Number(timeSlider.value);
    if (!state.reviewed) state.time = Math.round(state.time);
    snapTime();
    if (state.playMode === "follow") {
      state.followT = state.time;
      const line = worldlineById(state.followId);
      if (line && !Solver.visualAlive(line, state.time)) {
        const history = currentHistory();
        const hit = history && history.worldlines.find((item) => Solver.visualAlive(item, state.time));
        if (hit) state.followId = hit.id;
      }
    }
    syncReviewButtons();
    draw();
  });
  if (replayBtn) replayBtn.addEventListener("click", startReplay);
  if (followBtn) followBtn.addEventListener("click", toggleFollow);

  function addAssumption(item) {
    const key = assumptionKey(item);
    state.assumptions = state.assumptions.filter((other) => assumptionKey(other) !== key);
    item.id = "A" + state.assumeSerial++;
    state.assumptions.push(item);
    state.assumptions.sort((a, b) => a.t - b.t || a.y - b.y || a.x - b.x);
    cancelReview();
    hideReviewActions();
    state.judge = null;
    judgeStatus.textContent = "尚未检查。";
    judgeStatus.className = "";
    nextBtn.hidden = true;
    refreshPreview();
    playStatus.textContent = idleStatus();
  }

  function removeAssumption(id) {
    state.assumptions = state.assumptions.filter((item) => item.id !== id);
    cancelReview();
    hideReviewActions();
    state.judge = null;
    judgeStatus.textContent = "尚未检查。";
    judgeStatus.className = "";
    nextBtn.hidden = true;
    refreshPreview();
    playStatus.textContent = idleStatus();
  }

  function renderAssumptions() {
    if (!assumeList) return;
    assumeList.innerHTML = "";
    if (!state.assumptions.length) {
      const empty = document.createElement("li");
      empty.className = "assume-empty";
      empty.textContent = "还没有假定。";
      assumeList.appendChild(empty);
      return;
    }
    const reports = currentReports();
    state.assumptions.forEach((item) => {
      const report = reports.find((row) => row.id === item.id) || null;
      const li = document.createElement("li");
      const copy = document.createElement("div");
      copy.className = "assume-copy " + (report ? (report.ok ? "assume-ok" : "assume-bad") : "assume-wait");
      copy.textContent = Core.assumptionText(item) + (report ? " · " + (report.ok ? "已满足" : "未满足") : "");
      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "删";
      del.disabled = !!state.reviewing;
      del.addEventListener("click", () => removeAssumption(item.id));
      li.appendChild(copy);
      li.appendChild(del);
      assumeList.appendChild(li);
    });
  }

  function syncAssumeButtons() {
    if (assumeBallE) assumeBallE.classList.toggle("active", state.tool === "assume-ball-E");
    if (assumeBallS) assumeBallS.classList.toggle("active", state.tool === "assume-ball-S");
    if (assumeBallW) assumeBallW.classList.toggle("active", state.tool === "assume-ball-W");
    if (assumeBallN) assumeBallN.classList.toggle("active", state.tool === "assume-ball-N");
    if (assumeActiveBtn) assumeActiveBtn.classList.toggle("active", state.tool === "assume-active");
  }

  function setAssumeTool(tool) {
    if (state.reviewing) return;
    state.tool = state.tool === tool ? "select" : tool;
    state.selectedId = null;
    renderInventory();
  }

  if (assumeBallE) assumeBallE.addEventListener("click", () => setAssumeTool("assume-ball-E"));
  if (assumeBallS) assumeBallS.addEventListener("click", () => setAssumeTool("assume-ball-S"));
  if (assumeBallW) assumeBallW.addEventListener("click", () => setAssumeTool("assume-ball-W"));
  if (assumeBallN) assumeBallN.addEventListener("click", () => setAssumeTool("assume-ball-N"));
  if (assumeActiveBtn) assumeActiveBtn.addEventListener("click", () => setAssumeTool("assume-active"));

  function tick(ts) {
    if (state.playing && state.level) {
      if (!state.lastTs) state.lastTs = ts;
      const dt = (ts - state.lastTs) / 1000;
      state.lastTs = ts;
      if (state.reviewing) {
        state.time += dt * PLAY_SPEED;
        const stopAt = historyClockEnd(currentHistory());
        if (state.time >= stopAt) {
          state.time = stopAt;
          finishCheck();
        }
      } else if (state.playMode === "follow") {
        stepFollow(dt);
      } else if (state.reviewed) {
        state.time += dt * PLAY_SPEED;
        const stopAt = historyClockEnd(currentHistory());
        if (state.time >= stopAt) {
          state.time = stopAt;
          state.playing = false;
          playStatus.textContent = idleStatus();
          syncReviewButtons();
        }
      } else {
        state.playing = false;
      }
      draw();
    } else {
      state.lastTs = 0;
    }
    requestAnimationFrame(tick);
  }

  function openFromUrl() {
    const id = queryLevelId();
    const level = id && state.campaign.levels.find((item) => item.id === id);
    if (level) showPlay(level, true);
    else showCampaign();
  }

  window.addEventListener("popstate", openFromUrl);

  PlayCore.loadCampaign()
    .then((campaign) => {
      state.campaign = campaign;
      openFromUrl();
      requestAnimationFrame(tick);
    })
    .catch((err) => {
      const message = String(err && err.message ? err.message : err);
      playStatus.textContent = message;
      judgeStatus.textContent = "关卡加载失败。";
      judgeStatus.className = "status-bad";
      campaignView.innerHTML =
        "<p class=\"status-bad\">闯关章节加载失败。" +
        message +
        "。请用本地静态服务打开本页，并确认 levels/campaign.json 可读。</p>";
    });
})();
