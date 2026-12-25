/* Playable levels for the first core loop.
 * A level is a valid scene plus the controls that were taken off.
 * The player puts those pieces back so every ball closes in time or lands on the target.
 */
(function (root) {
  const Core = root.EditorCore;
  const C = root.Components;

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function normalizeLevel(raw) {
    const source = clone(raw || {});
    if (Array.isArray(source.tray) && source.tray.length) {
      source.instances = (source.instances || []).concat(source.tray);
    }
    const scene = Core.normalizeScene(source);
    const removed = (scene.removed || []).slice();
    const tray = [];
    const board = [];
    scene.instances.forEach((inst) => {
      if (removed.indexOf(inst.id) >= 0) tray.push(clone(inst));
      else board.push(inst);
    });
    const balls = scene.instances.filter((inst) => inst.type === "ball");
    const targets = scene.instances.filter((inst) => inst.type === "target");
    scene.instances = board;
    scene.tray = tray;
    scene.removed = removed;
    scene.locked = board.map((inst) => inst.id);
    scene.goal = {
      mainBall: (raw.goal && raw.goal.mainBall) || (balls[0] && balls[0].id),
      target: (raw.goal && raw.goal.target) || (targets[0] && targets[0].id),
    };
    scene.allowJinn = !!scene.jinnDefault;
    return scene;
  }

  function isLocked(level, id) {
    return (level.locked || []).indexOf(id) >= 0;
  }

  function trayPiece(level, id) {
    return (level.tray || []).find((inst) => inst.id === id) || null;
  }

  function remainingPieces(level) {
    return (level.tray || []).slice();
  }

  function remaining(level, type) {
    return (level.tray || []).filter((inst) => inst.type === type).length;
  }

  function placePiece(level, pieceId, x, y) {
    const piece = trayPiece(level, pieceId);
    if (!piece) throw new Error("库存里没有这件控件");
    if (Core.instanceAt(level, x, y)) throw new Error("这一格已经有组件");
    if (x < 0 || y < 0 || x >= level.w || y >= level.h) throw new Error("位置越界");
    const placed = C.resolveInstance({
      id: piece.id,
      type: piece.type,
      x,
      y,
      facing: piece.facing,
      meta: clone(piece.meta),
    });
    level.instances.push(placed);
    level.tray = level.tray.filter((inst) => inst.id !== pieceId);
    return placed;
  }

  function movePiece(level, id, x, y) {
    if (isLocked(level, id)) throw new Error("锁定组件不能移动");
    return Core.move(level, id, x, y);
  }

  function rotatePiece(level, id) {
    if (isLocked(level, id)) throw new Error("锁定组件不能旋转");
    return Core.rotate(level, id);
  }

  function removePiece(level, id) {
    if (isLocked(level, id)) throw new Error("锁定组件不能收回");
    const inst = Core.instanceById(level, id);
    if (!inst) throw new Error("找不到组件: " + id);
    Core.remove(level, id);
    level.tray = level.tray || [];
    level.tray.push(clone(inst));
    return inst;
  }

  function hitWall(board) {
    const probe = root.Solver.realize(board, []);
    const finished = probe && probe.world && probe.world.finished;
    return !!(finished && finished.some((ball) => ball.end === "wall"));
  }

  function historyHitWall(history) {
    return !!(history && (history.worldlines || []).some((line) => line.end === "wall"));
  }

  function boardScene(level) {
    const scene = Core.exportScene(level);
    scene.instances = (level.instances || []).map((inst) => {
      const item = { id: inst.id, type: inst.type, x: inst.x, y: inst.y, facing: inst.facing };
      if (inst.meta) item.meta = clone(inst.meta);
      return item;
    });
    delete scene.removed;
    return scene;
  }

  function judge(level, options) {
    if ((level.tray || []).length) {
      return {
        ok: false,
        reason: "inventory",
        message: "还有摘下的控件没有放回。",
        result: null,
        history: null,
      };
    }
    const scene = boardScene(level);
    const compiled = Core.compileCheck(scene);
    if (!compiled.ok) {
      return { ok: false, reason: "invalid", message: compiled.error, result: null, history: null };
    }
    let board;
    try {
      board = root.Boards.compileScene(scene, { loose: true });
    } catch (err) {
      return { ok: false, reason: "invalid", message: String(err.message || err), result: null, history: null };
    }
    const check = Core.validate(scene, options);
    if (!check.ok) {
      if (hitWall(board)) {
        return {
          ok: false,
          reason: "wall",
          message: "有小球从侧面撞上了门，小球消失，闯关失败。",
          result: check.result || null,
          history: check.history || null,
        };
      }
      return {
        ok: false,
        reason: check.result && check.result.searchedParadox ? "paradox" : "no-history",
        message: check.error,
        result: check.result || null,
        history: check.history || null,
      };
    }
    if (historyHitWall(check.history)) {
      return {
        ok: false,
        reason: "wall",
        message: "有小球从侧面撞上了门，小球消失，闯关失败。",
        result: check.result,
        history: check.history,
      };
    }
    return {
      ok: true,
      reason: "clear",
      message: "过关：所有小球都已时间闭环或落到靶上。",
      result: check.result,
      history: check.history,
    };
  }

  function isLevelScene(scene) {
    return !!(scene && scene.removed && scene.removed.length);
  }

  function levelFileName(entry) {
    const id = typeof entry === "string" ? entry : entry.id || entry.file;
    const name = String(id || "");
    return name.slice(-5) === ".json" ? name : name + ".json";
  }

  function campaignFiles(campaign) {
    const files = [];
    ((campaign && campaign.chapters) || []).forEach((chapter) => {
      (chapter.levels || []).forEach((entry) => files.push(levelFileName(entry)));
    });
    return files;
  }

  function loadJson(url) {
    return fetch(url, { cache: "no-store" }).then((res) => {
      if (!res.ok) throw new Error("无法加载 " + url);
      return res.text().then((text) => {
        if (!String(text || "").trim()) throw new Error(url + " 是空的");
        try {
          return JSON.parse(text);
        } catch (err) {
          throw new Error(url + " 不是合法 JSON");
        }
      });
    });
  }

  function loadScenes(base) {
    const rootDir = base || "scenes";
    return loadJson(rootDir + "/manifest.json").then((manifest) => {
      const files = (manifest && manifest.scenes) || [];
      if (!files.length) throw new Error("场景清单是空的");
      return Promise.all(files.map((file) => loadJson(rootDir + "/" + file)));
    });
  }

  function loadLevels(base) {
    return loadCampaign(base).then((campaign) => campaign.levels);
  }

  function loadLevelsFromDisk(dir, fs, path) {
    return loadCampaignFromDisk(dir, fs, path).levels;
  }

  function bindCampaign(campaign, scenes) {
    const byId = {};
    (scenes || []).forEach((scene) => {
      if (scene && scene.id) byId[scene.id] = scene;
    });
    const chapters = ((campaign && campaign.chapters) || []).map((chapter, chapterIndex) => {
      const levels = (chapter.levels || []).map((entry, levelIndex) => {
        const id = typeof entry === "string" ? entry : entry.id;
        const scene = byId[id];
        if (!scene) throw new Error("关卡不存在: " + id);
        const level = normalizeLevel(scene);
        level.lesson = (entry && entry.lesson) || "";
        level.chapterId = chapter.id;
        level.chapterName = chapter.name;
        level.chapterIndex = chapterIndex;
        level.levelIndex = levelIndex;
        return level;
      });
      return {
        id: chapter.id,
        name: chapter.name,
        brief: chapter.brief || "",
        lessons: chapter.lessons || [],
        index: chapterIndex,
        levels,
      };
    });
    const levels = [];
    chapters.forEach((chapter) => {
      chapter.levels.forEach((level) => levels.push(level));
    });
    return { chapters, levels };
  }

  function loadCampaign(base) {
    const rootDir = base || "levels";
    return loadJson(rootDir + "/campaign.json").then((campaign) => {
      const files = campaignFiles(campaign);
      if (!files.length) throw new Error("闯关章节是空的");
      return Promise.all(files.map((file) => loadJson(rootDir + "/" + file))).then((scenes) =>
        bindCampaign(campaign, scenes)
      );
    });
  }

  function loadCampaignFromDisk(dir, fs, path) {
    const rootDir = dir || "levels";
    const campaign = JSON.parse(fs.readFileSync(path.join(rootDir, "campaign.json"), "utf8"));
    const scenes = campaignFiles(campaign).map((file) =>
      JSON.parse(fs.readFileSync(path.join(rootDir, file), "utf8"))
    );
    return bindCampaign(campaign, scenes);
  }

  root.PlayCore = {
    normalizeLevel,
    isLocked,
    remaining,
    remainingPieces,
    trayPiece,
    placePiece,
    movePiece,
    rotatePiece,
    removePiece,
    judge,
    loadLevels,
    loadLevelsFromDisk,
    loadCampaign,
    loadCampaignFromDisk,
    bindCampaign,
    isLevelScene,
    clone,
  };
})(typeof window !== "undefined" ? window : globalThis);
