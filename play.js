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
  const levelBrief = document.getElementById("levelBrief");
  const playEyebrow = document.getElementById("playEyebrow");
  const playTitle = document.getElementById("playTitle");
  const playSub = document.getElementById("playSub");
  const playActions = document.getElementById("playActions");

  const PLAY_SPEED = 4;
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
    pendingJudge: null,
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
    return "预览只能拖到整数时刻。点检查会从 t=0 播完再判定；播放中再点一次即可取消。";
  }

  function snapTime() {
    if (!state.level) return;
    const t = Math.round(state.time);
    state.time = Math.max(state.level.tMin, Math.min(t, state.level.tMax));
  }

  function configureSlider() {
    if (!state.level || !timeSlider) return;
    timeSlider.min = String(state.level.tMin);
    timeSlider.max = String(state.level.tMax);
    timeSlider.step = state.reviewing ? "any" : "1";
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
    playStatus.textContent = result && result.ok
      ? "这一桌已经闭环。可以再拖时间轴回看。"
      : idleStatus();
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

  function cancelReview(message) {
    if (!state.reviewing && !state.pendingJudge) return;
    state.reviewing = false;
    state.pendingJudge = null;
    state.playing = false;
    setReviewLock(false);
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
    state.playing = false;
    setReviewLock(false);
    snapTime();
    setJudge(judged, !!(judged && judged.ok));
    if (judged && judged.history) {
      state.preview = {
        ok: true,
        history: judged.history,
        reports: judged.reports || [],
      };
    }
    renderAssumptions();
    draw();
  }

  function startCheck() {
    if (!state.level) return;
    if (state.reviewing) {
      cancelReview("检查已取消，尚未判定。");
      return;
    }
    if ((state.level.tray || []).length) {
      setJudge(Core.judge(state.level, { assumptions: state.assumptions }), false);
      refreshPreview();
      return;
    }
    const judged = Core.judge(state.level, { assumptions: state.assumptions });
    state.pendingJudge = judged;
    state.reviewing = true;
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
    playSub.textContent = (level.lesson ? "本关学习「" + level.lesson + "」。" : "") + (level.brief || "");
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
    nextBtn.hidden = true;
    judgeStatus.textContent = "尚未检查。";
    judgeStatus.className = "";
    levelName.textContent = state.level.name;
    levelBrief.textContent = state.level.brief;
    goalText.textContent = (state.level.removed || []).length
      ? "把摘下的控件放回后，点检查：从 t=0 播完，所有小球都要时间闭环或落到靶上。"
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
      if (inst.meta && inst.meta.invert) {
        ctx.fillStyle = "#e2b15a";
        ctx.font = "11px sans-serif";
        ctx.fillText("反", x + 6, y + 14);
      }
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
        ctx.save();
        ctx.globalAlpha = ball.alpha == null ? 1 : ball.alpha;
        ctx.beginPath();
        ctx.fillStyle = ball.kind === "jinn" ? "#c59bff" : "#e2b15a";
        ctx.arc(m.ox + (ball.x + 0.5) * m.size, m.oy + (ball.y + 0.5) * m.size, m.size * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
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

    timeLabel.textContent = state.reviewing ? state.time.toFixed(2) : String(Math.round(state.time));
    configureSlider();
    timeSlider.value = String(state.reviewing ? state.time : Math.round(state.time));
  }

  function afterEdit() {
    cancelReview();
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
    if (!state.selectedId) return;
    try {
      Core.rotatePiece(state.level, state.selectedId);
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
    state.time = 0;
    draw();
  });
  timeSlider.addEventListener("input", () => {
    if (!state.level || state.reviewing) return;
    state.time = Math.round(Number(timeSlider.value));
    snapTime();
    draw();
  });

  function addAssumption(item) {
    const key = assumptionKey(item);
    state.assumptions = state.assumptions.filter((other) => assumptionKey(other) !== key);
    item.id = "A" + state.assumeSerial++;
    state.assumptions.push(item);
    state.assumptions.sort((a, b) => a.t - b.t || a.y - b.y || a.x - b.x);
    cancelReview();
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
      state.time += dt * PLAY_SPEED;
      if (state.reviewing) {
        if (state.time >= state.level.tMax) {
          state.time = state.level.tMax;
          finishCheck();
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
