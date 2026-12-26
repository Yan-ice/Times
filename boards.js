(function (root) {
  const P = root.Physics;
  const C = root.Components;

  let SCENES = [];
  let PRESETS = [];

  function compileScene(scene, opts) {
    if (!scene) throw new Error("缺少场景配置");
    const loose = !!(opts && opts.loose);
    const board = P.makeEmptyBoard(scene.w, scene.h, {
      name: scene.name,
      brief: scene.brief,
      tMin: scene.tMin,
      tMax: scene.tMax,
      maxTrips: scene.maxTrips,
      rim: scene.rim,
    });
    board.sceneId = scene.id;
    board.instances = [];

    const resolved = (scene.instances || []).map((instance) => C.resolveInstance(instance));
    const byId = {};
    const occupied = {};

    resolved.forEach((inst) => {
      if (byId[inst.id]) throw new Error("场景实例 id 重复: " + inst.id);
      if (!P.inBounds(board, inst.x, inst.y)) throw new Error("实例越界: " + inst.id);
      const cellKey = inst.x + "," + inst.y;
      if (occupied[cellKey]) throw new Error("格子已被占用: " + inst.id);
      occupied[cellKey] = inst.id;
      byId[inst.id] = inst;
      board.instances.push(inst);
    });

    resolved.forEach((inst) => {
      if (inst.type === "space") {
        const pairId = inst.meta.pair;
        const pair = byId[pairId];
        if (!pair || pair.type !== "space") {
          if (!loose) throw new Error("空间门缺少配对: " + inst.id);
        } else if (pair.meta.pair && pair.meta.pair !== inst.id) {
          if (!loose) throw new Error("空间门配对不一致: " + inst.id + " / " + pair.id);
        } else {
          pair.meta.pair = inst.id;
        }
      }
      (inst.meta.targets || []).forEach((targetId) => {
        if (!byId[targetId]) {
          if (!loose) throw new Error(inst.id + " 的配对目标不存在: " + targetId);
          return;
        }
        if (!P.CONTROLLABLE[byId[targetId].type]) {
          throw new Error(inst.id + " 不能接到 " + targetId);
        }
      });
    });

    resolved.forEach((inst) => {
      const cell = { type: inst.type, id: inst.id, facing: inst.facing };
      if (P.CONTROLLABLE[inst.type]) cell.invert = !!inst.meta.invert;
      if (inst.type === "ball") {
        cell.face = inst.facing;
        cell.jinn = !!inst.meta.jinn;
      }
      if (inst.type === "mirror") cell.kind = inst.facing;
      if (inst.type === "switch" || inst.type === "trigger") {
        cell.initial = inst.meta.initial || 0;
        if (inst.type === "trigger") cell.n = C.triggerN(inst.meta && inst.meta.n);
      }
      P.setCell(board, inst.x, inst.y, cell);

      if (inst.type === "time") {
        board.timePortals.push({
          id: inst.id,
          x: inst.x,
          y: inst.y,
          axis: C.timeAxis(inst.facing),
          dt: C.timeDt(inst.facing, inst.meta.dt || 0),
          facing: inst.facing,
        });
      }
      if (inst.type === "space") {
        const pair = byId[inst.meta.pair];
        if (pair && pair.type === "space") {
          board.spacePortals.push({
            id: inst.id,
            x: inst.x,
            y: inst.y,
            pair: inst.meta.pair,
          });
        }
      }
    });

    P.indexBoard(board);

    resolved.forEach((inst) => {
      (inst.meta.targets || []).forEach((targetId) => {
        if (!byId[targetId]) return;
        P.connect(board, inst.id, targetId);
      });
    });

    return board;
  }

  function sceneById(id) {
    return SCENES.find((scene) => scene.id === id) || null;
  }

  function buildScene(id) {
    const scene = sceneById(id);
    if (!scene) throw new Error("未找到场景: " + id);
    return compileScene(scene);
  }

  function installScenes(scenes) {
    SCENES = (scenes || []).slice();
    PRESETS = SCENES.map((scene) => ({
      id: scene.id,
      name: scene.name,
      jinnDefault: scene.jinnDefault,
      scene,
      build: function () {
        return compileScene(scene);
      },
    }));
    root.Boards.SCENES = SCENES;
    root.Boards.PRESETS = PRESETS;
    return PRESETS;
  }

  function readJson(url) {
    return fetch(url, { cache: "no-store" }).then((res) => {
      if (!res.ok) throw new Error("无法加载 " + url);
      return res.json();
    });
  }

  function loadScenes(base) {
    const rootDir = base || "scenes";
    return readJson(rootDir + "/manifest.json").then((manifest) => {
      const files = (manifest && manifest.scenes) || [];
      if (!files.length) throw new Error("场景清单是空的");
      return Promise.all(files.map((file) => readJson(rootDir + "/" + file)));
    }).then(installScenes);
  }

  function loadScenesFromDisk(dir, fs, path) {
    const rootDir = dir || "scenes";
    const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8"));
    const scenes = (manifest.scenes || []).map((file) =>
      JSON.parse(fs.readFileSync(path.join(rootDir, file), "utf8"))
    );
    return installScenes(scenes);
  }

  root.Boards = {
    SCENES,
    PRESETS,
    compileScene,
    installScenes,
    loadScenes,
    loadScenesFromDisk,
    sceneById,
    buildScene,
    basics: function () {
      return buildScene("basics");
    },
    spaceGate: function () {
      return buildScene("space");
    },
    switchGate: function () {
      return buildScene("switch");
    },
    triggerGate: function () {
      return buildScene("trigger");
    },
    firstCause: function () {
      return buildScene("cause");
    },
    grandfather: function () {
      return buildScene("paradox");
    },
    nearMiss: function () {
      return buildScene("near");
    },
    jinnRescue: function () {
      return buildScene("jinn");
    },
    twinJinn: function () {
      return buildScene("twin");
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
