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
    return state.judge && state.judge.history;
  }

  function nextLevel() {
    if (!state.level) return null;
    const levels = state.campaign.levels || [];
    const index = levels.findIndex((item) => item.id === state.level.id);
    return index >= 0 ? levels[index + 1] || null : null;
  }

  function setJudge(result) {
    state.judge = result;
    judgeStatus.textContent = result ? result.message : "尚未检查。";
    judgeStatus.className = result ? (result.ok ? "status-ok" : "status-bad") : "";
    playStatus.textContent = result && result.history
      ? "可以播放当前历史，看主小球是否入靶。"
      : "摆好元件后会自动检查。锁定组件不能改。";
    const nxt = nextLevel();
    if (result && result.ok) {
      markCleared(state.level.id);
      nextBtn.hidden = !nxt;
      nextBtn.textContent = nxt
        ? "下一关 · " + nxt.name
        : "已完成全部关卡";
      if (!nxt) nextBtn.hidden = true;
    } else {
      nextBtn.hidden = true;
    }
  }

  function checkLevel() {
    if (!state.level) return;
    setJudge(Core.judge(state.level));
    state.time = Math.max(state.level.tMin, Math.min(state.time, state.level.tMax));
    draw();
  }

  function showCampaign() {
    state.view = "campaign";
    state.source = null;
    state.level = null;
    state.playing = false;
    document.body.classList.remove("is-playing", "mode-play");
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
    playBtn.textContent = "播放";
    levelName.textContent = state.level.name;
    levelBrief.textContent = state.level.brief;
    goalText.textContent = (state.level.removed || []).length
      ? "把摘下的控件放回后，所有小球都要时间闭环或落到靶上。"
      : "这一关没有要放的控件。点检查：小球入靶就算过关。";
    renderInventory();
    checkLevel();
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
        : "这一关没有要放的控件。点右侧检查即可通关。";
      inventory.appendChild(empty);
    }
    selectBtn.classList.toggle("active", state.tool === "select");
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
    state.level.instances.forEach((inst) => {
      if (!Physics.CONTROLLABLE[inst.type]) return;
      const inputs = (state.level.instances || [])
        .filter((other) => ((other.meta && other.meta.targets) || []).indexOf(inst.id) >= 0)
        .map((other) => other.id);
      const active = Physics.deviceIsActive(
        { invert: !!(inst.meta && inst.meta.invert), inputs },
        (id) => {
          const row = history && history.circuit && history.circuit[id];
          return row && row[tNow] ? 1 : 0;
        }
      );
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

    timeLabel.textContent = state.time.toFixed(2);
    const span = Math.max(1, state.level.tMax - state.level.tMin);
    timeSlider.value = String(Math.round(((state.time - state.level.tMin) / span) * 1000));
  }

  function afterEdit() {
    renderInventory();
    checkLevel();
  }

  canvas.addEventListener("pointerdown", (ev) => {
    if (!state.level) return;
    const cell = cellFromEvent(ev);
    if (!cell) return;
    canvas.setPointerCapture(ev.pointerId);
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
    if (!state.level) return;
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
    state.tool = "select";
    renderInventory();
  });
  rotateBtn.addEventListener("click", () => {
    if (!state.selectedId) return;
    try {
      Core.rotatePiece(state.level, state.selectedId);
      afterEdit();
    } catch (err) {
      playStatus.textContent = String(err.message || err);
    }
  });
  deleteBtn.addEventListener("click", () => {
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
    if (state.source) loadLevel(state.source);
  });
  checkBtn.addEventListener("click", checkLevel);
  nextBtn.addEventListener("click", () => {
    const nxt = nextLevel();
    if (nxt) location.href = "play.html?level=" + encodeURIComponent(nxt.id);
  });
  playBtn.addEventListener("click", () => {
    if (!currentHistory()) return;
    state.playing = !state.playing;
    state.lastTs = 0;
    playBtn.textContent = state.playing ? "暂停" : "播放";
  });
  toStart.addEventListener("click", () => {
    state.playing = false;
    state.time = 0;
    playBtn.textContent = "播放";
    draw();
  });
  timeSlider.addEventListener("input", () => {
    if (!state.level) return;
    const span = state.level.tMax - state.level.tMin;
    state.time = state.level.tMin + (Number(timeSlider.value) / 1000) * span;
    state.playing = false;
    playBtn.textContent = "播放";
    draw();
  });

  function tick(ts) {
    if (state.playing && state.level) {
      if (!state.lastTs) state.lastTs = ts;
      const dt = (ts - state.lastTs) / 1000;
      state.lastTs = ts;
      state.time += dt * PLAY_SPEED;
      if (state.time > state.level.tMax) state.time = state.level.tMin;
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
