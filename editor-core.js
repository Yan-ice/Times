/* Independent scene editor model.
 * Works on scene configs: metadata plus instances.
 * The page UI calls these operations; it does not own the scene rules.
 * Self-check uses the advanced history search, and reports the assumptions it needed.
 */
(function (root) {
  const C = root.Components;
  const ID_PREFIX = {
    ball: "L",
    target: "G",
    drain: "D",
    wall: "A",
    mirror: "M",
    time: "T",
    space: "S",
    switch: "W",
    trigger: "P",
  };
  const CARDINAL_CYCLE = ["E", "S", "W", "N"];

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function emptyScene() {
    return {
      id: "untitled",
      name: "未命名场景",
      brief: "",
      w: 16,
      h: 10,
      tMin: -8,
      tMax: 28,
      maxTrips: 6,
      instances: [
        { id: "L", type: "ball", x: 1, y: 4, facing: "E" },
        { id: "G", type: "target", x: 13, y: 4 },
      ],
      removed: [],
    };
  }

  function normalizeScene(raw) {
    if (!raw || typeof raw !== "object") throw new Error("场景配置无效");
    const scene = {
      id: raw.id || "untitled",
      name: raw.name || "未命名场景",
      brief: raw.brief || "",
      w: Number(raw.w) || 16,
      h: Number(raw.h) || 10,
      tMin: raw.tMin == null ? -8 : Number(raw.tMin),
      tMax: raw.tMax == null ? 28 : Number(raw.tMax),
      maxTrips: raw.maxTrips == null ? 6 : Number(raw.maxTrips),
      instances: [],
    };
    if (raw.jinnDefault != null) scene.jinnDefault = !!raw.jinnDefault;
    if (raw.rim) scene.rim = raw.rim;
    (raw.instances || []).forEach((instance) => {
      scene.instances.push(C.resolveInstance(instance));
    });
    scene.removed = normalizeRemoved(scene, raw.removed);
    return scene;
  }

  function normalizeRemoved(scene, removed) {
    const ids = [];
    (removed || []).forEach((id) => {
      const inst = instanceById(scene, id);
      if (!inst) throw new Error("摘下的控件不存在: " + id);
      if (inst.type === "ball" || inst.type === "launcher") throw new Error("小球不能摘下: " + id);
      if (ids.indexOf(id) < 0) ids.push(id);
    });
    return ids;
  }

  function parseScene(text) {
    return normalizeScene(JSON.parse(text));
  }

  function instanceById(scene, id) {
    return (scene.instances || []).find((inst) => inst.id === id) || null;
  }

  function instanceAt(scene, x, y) {
    return (scene.instances || []).find((inst) => inst.x === x && inst.y === y) || null;
  }

  function nextId(scene, type) {
    const prefix = ID_PREFIX[type] || "X";
    const used = {};
    (scene.instances || []).forEach((inst) => {
      used[inst.id] = true;
    });
    if (!used[prefix]) return prefix;
    let n = 2;
    while (used[prefix + n]) n += 1;
    return prefix + n;
  }

  function inBoard(scene, x, y) {
    return x >= 0 && y >= 0 && x < scene.w && y < scene.h;
  }

  function place(scene, type, x, y) {
    if (!C.TEMPLATES[type]) throw new Error("未知组件模板: " + type);
    if (!inBoard(scene, x, y)) throw new Error("位置越界");
    if (instanceAt(scene, x, y)) throw new Error("这一格已经有组件");
    const template = C.TEMPLATES[type];
    const inst = C.resolveInstance({
      id: nextId(scene, type),
      type,
      x,
      y,
      facing: template.facing,
      meta: clone(template.meta),
    });
    scene.instances.push(inst);
    if (type === "space") autoPairSpace(scene, inst);
    return inst;
  }

  function autoPairSpace(scene, inst) {
    const unpaired = scene.instances.find(
      (other) => other.type === "space" && other.id !== inst.id && !other.meta.pair
    );
    if (!unpaired) return;
    inst.meta.pair = unpaired.id;
    unpaired.meta.pair = inst.id;
  }

  function move(scene, id, x, y) {
    const inst = instanceById(scene, id);
    if (!inst) throw new Error("找不到组件: " + id);
    if (!inBoard(scene, x, y)) throw new Error("位置越界");
    const occupant = instanceAt(scene, x, y);
    if (occupant && occupant.id !== id) throw new Error("这一格已经有组件");
    inst.x = x;
    inst.y = y;
    return inst;
  }

  function rotateFacing(type, facing) {
    if (type === "mirror") return facing === "slash" ? "backslash" : "slash";
    const idx = CARDINAL_CYCLE.indexOf(facing);
    return CARDINAL_CYCLE[(idx < 0 ? 0 : idx + 1) % CARDINAL_CYCLE.length];
  }

  function rotate(scene, id) {
    const inst = instanceById(scene, id);
    if (!inst) throw new Error("找不到组件: " + id);
    inst.facing = rotateFacing(inst.type, inst.facing);
    return inst;
  }

  function retargetId(scene, oldId, newId) {
    scene.instances.forEach((inst) => {
      if (inst.meta && inst.meta.pair === oldId) inst.meta.pair = newId;
      if (inst.meta && Array.isArray(inst.meta.targets)) {
        inst.meta.targets = inst.meta.targets.map((target) => (target === oldId ? newId : target));
      }
    });
  }

  function updateInstance(scene, id, patch) {
    const inst = instanceById(scene, id);
    if (!inst) throw new Error("找不到组件: " + id);
    if (patch.id && patch.id !== inst.id) {
      if (instanceById(scene, patch.id)) throw new Error("组件 id 重复: " + patch.id);
      retargetId(scene, inst.id, patch.id);
      inst.id = patch.id;
    }
    if (patch.facing !== undefined) inst.facing = patch.facing;
    if (patch.meta) inst.meta = Object.assign({}, inst.meta, clone(patch.meta));
    if (inst.type === "trigger") inst.meta.n = C.triggerN(inst.meta.n);
    if (inst.type === "space" && patch.meta && Object.prototype.hasOwnProperty.call(patch.meta, "pair")) {
      scene.instances.forEach((other) => {
        if (other.id !== inst.id && other.meta && other.meta.pair === inst.id) other.meta.pair = null;
      });
      const pair = patch.meta.pair ? instanceById(scene, patch.meta.pair) : null;
      if (pair && pair.type === "space") {
        if (pair.meta.pair && pair.meta.pair !== inst.id) {
          const old = instanceById(scene, pair.meta.pair);
          if (old) old.meta.pair = null;
        }
        pair.meta.pair = inst.id;
        inst.meta.pair = pair.id;
      } else {
        inst.meta.pair = null;
      }
    }
    return inst;
  }

  function remove(scene, id) {
    const inst = instanceById(scene, id);
    if (!inst) throw new Error("找不到组件: " + id);
    scene.instances = scene.instances.filter((item) => item.id !== id);
    scene.removed = (scene.removed || []).filter((item) => item !== id);
    scene.instances.forEach((item) => {
      if (item.meta && item.meta.pair === id) item.meta.pair = null;
      if (item.meta && Array.isArray(item.meta.targets)) {
        item.meta.targets = item.meta.targets.filter((target) => target !== id);
      }
    });
    return inst;
  }

  function updateScene(scene, patch) {
    ["id", "name", "brief", "rim"].forEach((key) => {
      if (patch[key] != null) scene[key] = patch[key];
    });
    ["w", "h", "tMin", "tMax", "maxTrips"].forEach((key) => {
      if (patch[key] != null) scene[key] = Number(patch[key]);
    });
    if (patch.jinnDefault === "" || patch.jinnDefault == null) {
      if (patch.jinnDefault === "") delete scene.jinnDefault;
    } else if (patch.jinnDefault != null) {
      scene.jinnDefault = !!patch.jinnDefault;
    }
    scene.instances = scene.instances.filter((inst) => inBoard(scene, inst.x, inst.y));
    scene.removed = (scene.removed || []).filter((id) => instanceById(scene, id));
    return scene;
  }

  function isRemoved(scene, id) {
    return (scene.removed || []).indexOf(id) >= 0;
  }

  function takeOff(scene, id) {
    const inst = instanceById(scene, id);
    if (!inst) throw new Error("找不到组件: " + id);
    if (inst.type === "ball" || inst.type === "launcher") throw new Error("小球不能摘下");
    scene.removed = scene.removed || [];
    const ids = [id];
    if (inst.type === "space" && inst.meta.pair) ids.push(inst.meta.pair);
    ids.forEach((item) => {
      if (instanceById(scene, item) && scene.removed.indexOf(item) < 0) scene.removed.push(item);
    });
    return inst;
  }

  function putBack(scene, id) {
    const inst = instanceById(scene, id);
    if (!inst) throw new Error("找不到组件: " + id);
    scene.removed = (scene.removed || []).filter((item) => item !== id);
    if (inst.type === "space" && inst.meta.pair) {
      scene.removed = scene.removed.filter((item) => item !== inst.meta.pair);
    }
    return inst;
  }

  function exportScene(scene) {
    const out = {
      id: scene.id,
      name: scene.name,
      w: scene.w,
      h: scene.h,
      tMin: scene.tMin,
      tMax: scene.tMax,
      maxTrips: scene.maxTrips,
      instances: scene.instances.map((inst) => {
        const item = { id: inst.id, type: inst.type, x: inst.x, y: inst.y };
        if (inst.facing) item.facing = inst.facing;
        const meta = {};
        Object.keys(inst.meta || {}).forEach((key) => {
          const value = inst.meta[key];
          if (value == null) return;
          if (Array.isArray(value) && !value.length) return;
          if (key === "invert" && !value) return;
          meta[key] = clone(value);
        });
        if (Object.keys(meta).length) item.meta = meta;
        return item;
      }),
    };
    if (scene.brief) out.brief = scene.brief;
    if (scene.jinnDefault != null) out.jinnDefault = !!scene.jinnDefault;
    if (scene.rim) out.rim = scene.rim;
    if (scene.removed && scene.removed.length) out.removed = scene.removed.slice();
    return out;
  }

  function serialize(scene) {
    return JSON.stringify(exportScene(scene), null, 2) + "\n";
  }

  function compileCheck(scene) {
    try {
      if (!root.Boards || !root.Boards.compileScene) throw new Error("缺少场景编译器");
      root.Boards.compileScene(exportScene(scene));
      return { ok: true, error: "" };
    } catch (err) {
      return { ok: false, error: String(err && err.message ? err.message : err) };
    }
  }

  function ballSettled(history, ballId) {
    const group = (history.groups || []).find((item) =>
      (item.timelineIds || []).some((id) => {
        const line = (history.worldlines || []).find((entry) => entry.id === id);
        return line && (line.originId === ballId || line.id === ballId);
      })
    );
    if (group && group.closed) return true;
    return (history.worldlines || []).some((line) => {
      if (line.id !== ballId && line.originId !== ballId) return false;
      return line.end === "linked" || (line.jumps || []).some((jump) => jump.kind === "target" || (jump.to && jump.to.restore));
    });
  }

  function validate(scene, options) {
    const compiled = compileCheck(scene);
    if (!compiled.ok) return compiled;
    if (!root.Solver || !root.Solver.solve) {
      return { ok: false, error: "缺少求解器，无法自检小球是否闭环或入靶。" };
    }
    const board = root.Boards.compileScene(exportScene(scene), options && options.loose ? { loose: true } : null);
    const advanced = root.Solver.solveAdvanced || root.Solver.solve;
    const result = advanced(board, {
      allowJinn: !!scene.jinnDefault,
      maxHistories: (options && options.maxHistories) || 8,
      maxSeeds: (options && options.maxSeeds) || 2,
      maxRealizations: (options && options.maxRealizations) || 2500,
    });
    const balls = (scene.instances || []).filter((inst) => inst.type === "ball" || inst.type === "launcher");
    const history = (result.histories || []).find((item) => balls.every((ball) => ballSettled(item, ball.id)));
    if (!history) {
      return {
        ok: false,
        error: result.searchedParadox
          ? "自检未通过：候选历史互相否定，小球没有全部闭环或落到靶上。"
          : "自检未通过：所有小球都要时间闭环或落到靶上。",
        result,
        history: null,
        assumptions: [],
      };
    }
    const assumptions = history.assumptions || (root.Solver.historyAssumptions ? root.Solver.historyAssumptions(history) : []);
    const assumeNote = assumptions.length
      ? " 用到 " + assumptions.length + " 条假定。"
      : " 没有用到额外假定。";
    return {
      ok: true,
      error: "",
      message: ((scene.removed && scene.removed.length)
        ? "有效：所有小球都已时间闭环或落到靶上。已记录摘下的控件，这份配置也可以当关卡。"
        : "有效：所有小球都已时间闭环或落到靶上。") + assumeNote,
      result,
      history,
      assumptions,
    };
  }

  root.EditorCore = {
    emptyScene,
    normalizeScene,
    parseScene,
    instanceById,
    instanceAt,
    nextId,
    place,
    move,
    rotate,
    rotateFacing,
    updateInstance,
    updateScene,
    remove,
    isRemoved,
    takeOff,
    putBack,
    exportScene,
    serialize,
    compileCheck,
    validate,
  };
})(typeof window !== "undefined" ? window : globalThis);
