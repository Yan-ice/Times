/* Component templates.
 * Each template has a stable id and default meta.
 * A scene places instances: id, type, position, facing, and meta overrides.
 */
(function (root) {
  const TEMPLATES = {
    ball: {
      id: "ball",
      name: "小球",
      facing: "E",
      meta: {},
    },
    target: {
      id: "target",
      name: "靶",
      facing: "E",
      meta: { invert: false },
    },
    drain: {
      id: "drain",
      name: "吸收器",
      facing: "E",
      meta: { invert: false },
    },
    wall: {
      id: "wall",
      name: "门",
      facing: "E",
      meta: { invert: false },
    },
    mirror: {
      id: "mirror",
      name: "反射面",
      facing: "slash",
      meta: { invert: false },
    },
    time: {
      id: "time",
      name: "时间门",
      facing: "E",
      meta: { dt: 0, invert: false },
    },
    space: {
      id: "space",
      name: "空间门",
      facing: "E",
      meta: { pair: null, invert: false },
    },
    switch: {
      id: "switch",
      name: "开关",
      facing: "E",
      meta: { targets: [], initial: 0, invert: false },
    },
    trigger: {
      id: "trigger",
      name: "触发器",
      facing: "E",
      meta: { n: 1, targets: [], initial: 0, invert: false },
    },
  };

  const CARDINALS = { E: true, W: true, S: true, N: true };
  const MIRROR_FACING = { slash: true, backslash: true };

  function cloneMeta(meta) {
    return JSON.parse(JSON.stringify(meta || {}));
  }

  function triggerN(value) {
    const n = Math.round(Number(value));
    return Number.isFinite(n) && n >= 1 ? n : 1;
  }

  function resolveInstance(instance) {
    if (!instance || !instance.type) throw new Error("实例缺少 type");
    const type = instance.type === "launcher" ? "ball" : instance.type;
    const template = TEMPLATES[type];
    if (!template) throw new Error("未知组件模板: " + instance.type);
    if (!instance.id) throw new Error("实例缺少 id: " + instance.type);
    if (instance.x == null || instance.y == null) throw new Error("实例缺少位置: " + instance.id);
    const facing = instance.facing != null ? instance.facing : template.facing;
    const meta = Object.assign(cloneMeta(template.meta), cloneMeta(instance.meta));
    if (template.id === "ball" && !CARDINALS[facing]) {
      throw new Error("小球朝向无效: " + instance.id);
    }
    if (template.id === "time" && !CARDINALS[facing]) {
      throw new Error("时间门朝向无效: " + instance.id);
    }
    if (template.id === "mirror" && !MIRROR_FACING[facing]) {
      throw new Error("反射面朝向无效: " + instance.id);
    }
    if (template.id === "wall" && !CARDINALS[facing]) {
      throw new Error("门朝向无效: " + instance.id);
    }
    if (template.id === "time" && meta.dt == null) meta.dt = 0;
    if (template.id === "trigger") meta.n = triggerN(meta.n);
    if ((template.id === "switch" || template.id === "trigger") && !Array.isArray(meta.targets)) {
      meta.targets = [];
    }
    if (template.id !== "ball") {
      meta.invert = !!meta.invert;
    }
    return {
      id: instance.id,
      type: template.id,
      x: instance.x,
      y: instance.y,
      facing,
      meta,
    };
  }

  function timeAxis(facing) {
    return facing === "N" || facing === "S" ? "NS" : "EW";
  }

  function timeDt(facing, dt) {
    return facing === "W" || facing === "N" ? -dt : dt;
  }

  root.Components = {
    TEMPLATES,
    resolveInstance,
    triggerN,
    timeAxis,
    timeDt,
  };
})(typeof window !== "undefined" ? window : globalThis);
