/**
 * 洲小工具 Lite（开源单账号版）—— 默认配置
 * ------------------------------------------------------------------
 * 说明:
 *   1. 时间单位均为毫秒 (ms)。
 *   2. points / anchors 里全部是「比例坐标」(0 ~ 1)，与分辨率无关：
 *      x 按屏宽、y 按屏高换算，例如 [0.58, 0.78] → 2400x1080 上约为 (1392, 842)。
 *   3. 所有坐标取自 2400x1080 横屏截图；换手机 / 游戏改版后可先跑 tools/probe.js 标定。
 */
module.exports = {
  /** 单账号状态键（用于在 craft-state.json 中记录四个制造台进度） */
  singleKey: "default",

  /* ------------------------------------------------------------------
   * 游戏
   * ------------------------------------------------------------------ */
  game: {
    label: "三角洲行动",
    packages: [
      "com.tencent.tmgp.dfm",
      "com.tencent.dfm",
      "com.tencent.tmgp.dfm.huawei",
      "com.tencent.tmgp.dfm.mi"
    ]
  },

  /* ------------------------------------------------------------------
   * QQ
   * ------------------------------------------------------------------ */
  qq: {
    package: "com.tencent.mobileqq"
  },

  /* ------------------------------------------------------------------
   * 单账号流程配置
   * ------------------------------------------------------------------ */
  session: {
    /** 点「前往游玩」后等待进入大厅的上限 */
    lobbyMs: 120000,
    /** 第一次没进大厅时，补点一次「前往游玩」后再等多久 */
    retryLobbyMs: 60000,
    /** 进大厅后是否执行特勤处收取 + 补产 */
    collectSpecialOps: true,
    /** 按制造完成时间智能筛选：未到点时不启动游戏 */
    smartFilter: true,
    /** 提前多少秒算「到点」（登录+进特勤处约 1 分钟） */
    dueMarginSec: 60,
    /** 同账号台子合并窗口（分钟）：相差不超过此值的台子合并到最晚那台一次收齐；0 = 关闭 */
    stationMergeMin: 15,
    /** 进特勤处后，剩余不超过此秒数（默认 180s = 3 分钟）的台子会收完其他台后原地等完顺手补收；0 = 关闭 */
    waitNearDoneSec: 180
  },

  /* ------------------------------------------------------------------
   * 特勤处补产
   * ------------------------------------------------------------------ */
  craft: {
    /** 收完后自动重新开始生产 */
    enabled: true,
    /** 材料不足时自动「一键补齐」（会消耗游戏币） */
    autoBuy: true,
    /** 各制造台目标物品配置（空字符串 = 默认列表第一项；"__SKIP__" = 跳过此台） */
    targets: {
      "技术中心": "",
      "工作台": "",
      "制药台": "",
      "防具台": ""
    }
  },

  /* ------------------------------------------------------------------
   * 消息推送（企业微信 / 钉钉 / Server酱 三选一）
   * ------------------------------------------------------------------ */
  notify: {
    channel: "none",
    url: "",
    secret: "",
    onSuccess: true,
    onFail: true
  },

  /* ------------------------------------------------------------------
   * 群控平台接入（关闭时完全保持本地单机离线运行）
   * ------------------------------------------------------------------ */
  cloud: {
    enabled: false,
    serverUrl: "http://localhost:3000",
    deviceCode: "DEV-001",
    deviceToken: ""
  },

  /* ------------------------------------------------------------------
   * 休眠时间窗（支持跨午夜，如 00:00-08:00 不操作）
   * ------------------------------------------------------------------ */
  sleep: {
    enabled: false,
    windows: [{ start: "00:00", end: "08:00" }],
    allowTimedExchangeWake: true,
    releaseWakeLock: true
  },

  /* ------------------------------------------------------------------
   * 游戏风控规则（制造到点随机延时等）
   * ------------------------------------------------------------------ */
  risk: {
    craftDueRandomDelayMin: 0,
    craftDueRandomDelayMax: 0
  },

  /* ------------------------------------------------------------------
   * 常驻定时轮询（单账号智能调度）
   * ------------------------------------------------------------------ */
  daemon: {
    /** true = 点一次运行后常驻，到点自动收菜；false = 跑完一轮即结束 */
    enabled: true,
    /** 距离下次到点超过多久时进入空闲省电状态 */
    idleAfterMs: 300000,
    /** 单账号版空闲时不退出游戏/账号 */
    homeWhenIdle: false,
    /** 空闲时释放唤醒锁，允许自动熄屏锁屏省电 */
    releaseWakeLock: true
  },

  /* ------------------------------------------------------------------
   * 超时 / 节奏
   * ------------------------------------------------------------------ */
  timing: {
    launchMs: 150000,
    settleMs: 6000,
    authMs: 25000,
    lobbyMs: 90000,
    totalMs: 180000,
    stepGapMs: 900
  },

  /* ------------------------------------------------------------------
   * 识别与操作开关
   * ------------------------------------------------------------------ */
  ui: {
    agreementCheckbox: true,
    allowCoordinateFallback: true,
    allowUnverifiedClick: false,
    useScreenshot: true,
    useOcr: true,
    requireOcr: false,
    requireOcrForSession: true,
    autoRunOnStart: false,
    enterGameTexts: ["进入游戏", "开始游戏", "点击进入", "点击屏幕继续"],
    safeDismissTexts: [],
    dismissPopup: true,
    popupDarkMean: 50,
    /** 点击落点随机偏移半径（像素，0 = 关闭） */
    clickJitterPx: 6,
    /** 操作间隔随机浮动（避免固定延时） */
    humanDelay: true
  },

  /* ------------------------------------------------------------------
   * 坐标（比例，基于 2400x1080 横屏）
   * ------------------------------------------------------------------ */
  points: {
    loginQQ: [0.5802, 0.7838],
    loginWeChat: [0.4344, 0.7838],
    agreementBox: [0.3063, 0.8542],
    authAgree: [0.1696, 0.6963],
    fenghuoCard: [0.1850, 0.7640],
    goPlay: [0.1250, 0.9070],
    popupClose: [0.9170, 0.0650]
  },

  /* ------------------------------------------------------------------
   * 登录页颜色锚点
   * ------------------------------------------------------------------ */
  anchors: {
    wechatIcon: [0.3892, 0.7861],
    qqIcon: [0.5521, 0.7861],
    radius: [0.0075, 0.0167],
    minHits: 20
  },

  /* ------------------------------------------------------------------
   * 调试与清理
   * ------------------------------------------------------------------ */
  debug: {
    dir: "/sdcard/三角洲助手/debug",
    shotOnError: true,
    shotEveryLogin: false,
    keepShots: 12,
    keepFailShots: 50,
    keepLogs: 5
  }
};

/* ------------------------------------------------------------------
 * 界面配置热加载（user-config-lite.json）
 * ------------------------------------------------------------------ */
var _BASE = null;
var _lastGood = null;
var _source = "";
var _error = "";

function _clone(o) { return JSON.parse(JSON.stringify(o)); }

function _snapshotBase() {
  _BASE = _clone({
    craft: module.exports.craft,
    notify: module.exports.notify,
    daemon: module.exports.daemon,
    ui: module.exports.ui,
    session: module.exports.session
  });
}

function _resetToBase() {
  module.exports.craft.enabled = _BASE.craft.enabled;
  module.exports.craft.autoBuy = _BASE.craft.autoBuy;
  module.exports.craft.targets = _clone(_BASE.craft.targets);
  module.exports.notify.channel = _BASE.notify.channel;
  module.exports.notify.url = _BASE.notify.url;
  module.exports.notify.secret = _BASE.notify.secret;
  module.exports.notify.onSuccess = _BASE.notify.onSuccess;
  module.exports.notify.onFail = _BASE.notify.onFail;
  module.exports.daemon.enabled = _BASE.daemon.enabled;
  module.exports.daemon.idleAfterMs = _BASE.daemon.idleAfterMs;
  module.exports.daemon.homeWhenIdle = _BASE.daemon.homeWhenIdle;
  module.exports.daemon.idleAction = _BASE.daemon.idleAction;
  module.exports.daemon.releaseWakeLock = _BASE.daemon.releaseWakeLock;
  module.exports.ui.autoRunOnStart = _BASE.ui.autoRunOnStart;
  module.exports.ui.clickJitterPx = _BASE.ui.clickJitterPx;
  module.exports.ui.humanDelay = _BASE.ui.humanDelay;
  module.exports.session.smartFilter = _BASE.session.smartFilter;
  module.exports.session.dueMarginSec = _BASE.session.dueMarginSec;
  module.exports.session.stationMergeMin = _BASE.session.stationMergeMin;
  module.exports.session.waitNearDoneSec = _BASE.session.waitNearDoneSec;
}

function _applyUser(u) {
  if (u.craft) {
    if (typeof u.craft.enabled === "boolean") module.exports.craft.enabled = u.craft.enabled;
    if (typeof u.craft.autoBuy === "boolean") module.exports.craft.autoBuy = u.craft.autoBuy;
    if (u.craft.targets && typeof u.craft.targets === "object") {
      if (!module.exports.craft.targets) module.exports.craft.targets = {};
      for (var tk in u.craft.targets) {
        if (u.craft.targets.hasOwnProperty(tk) && typeof u.craft.targets[tk] === "string") {
          module.exports.craft.targets[tk] = u.craft.targets[tk];
        }
      }
    }
  }
  if (u.notify && typeof u.notify === "object") {
    if (typeof u.notify.channel === "string") module.exports.notify.channel = u.notify.channel;
    if (typeof u.notify.url === "string") module.exports.notify.url = u.notify.url;
    if (typeof u.notify.secret === "string") module.exports.notify.secret = u.notify.secret;
    if (typeof u.notify.onSuccess === "boolean") module.exports.notify.onSuccess = u.notify.onSuccess;
    if (typeof u.notify.onFail === "boolean") module.exports.notify.onFail = u.notify.onFail;
  }
  if (u.daemon) {
    if (typeof u.daemon.enabled === "boolean") module.exports.daemon.enabled = u.daemon.enabled;
    if (typeof u.daemon.homeWhenIdle === "boolean") module.exports.daemon.homeWhenIdle = u.daemon.homeWhenIdle;
    if (typeof u.daemon.releaseWakeLock === "boolean") module.exports.daemon.releaseWakeLock = u.daemon.releaseWakeLock;
    if (typeof u.daemon.idleAfterMs === "number") module.exports.daemon.idleAfterMs = u.daemon.idleAfterMs;
    if (typeof u.daemon.idleAction === "string") module.exports.daemon.idleAction = u.daemon.idleAction;
  }
  if (u.ui) {
    if (typeof u.ui.autoRunOnStart === "boolean") module.exports.ui.autoRunOnStart = u.ui.autoRunOnStart;
    if (typeof u.ui.clickJitterPx === "number") module.exports.ui.clickJitterPx = u.ui.clickJitterPx;
    if (typeof u.ui.humanDelay === "boolean") module.exports.ui.humanDelay = u.ui.humanDelay;
  }
  if (u.session) {
    if (typeof u.session.smartFilter === "boolean") module.exports.session.smartFilter = u.session.smartFilter;
    if (typeof u.session.dueMarginSec === "number") module.exports.session.dueMarginSec = u.session.dueMarginSec;
    if (typeof u.session.stationMergeMin === "number") module.exports.session.stationMergeMin = u.session.stationMergeMin;
    if (typeof u.session.waitNearDoneSec === "number") module.exports.session.waitNearDoneSec = u.session.waitNearDoneSec;
  }
}

function applyUserConfig() {
  if (!_BASE) _snapshotBase();
  _resetToBase();
  _source = "";
  _error = "";

  var cands = ["/sdcard/三角洲助手/user-config-lite.json"];
  try {
    var pkg = String(context.getPackageName());
    if (pkg && pkg.indexOf("autojs6") < 0) {
      cands.push("/sdcard/Android/data/" + pkg + "/files/三角洲助手/user-config-lite.json");
    }
  } catch (e0) { /* ignore */ }

  var best = null, bestP = "", bestT = 0;
  var seen = false;
  for (var ci = 0; ci < cands.length; ci++) {
    var p = cands[ci];
    try {
      if (typeof files === "undefined" || !files.exists(p)) continue;
      seen = true;
      var u = JSON.parse(String(files.read(p)));
      if (!u || typeof u !== "object") { _error = p + ": 内容不是 JSON 对象"; continue; }
      var t = 0;
      try { t = Number(new java.io.File(String(p)).lastModified()) || 0; } catch (eT) { t = 0; }
      if (!best || t > bestT) { best = u; bestP = p; bestT = t; }
    } catch (e) {
      _error = p + ": " + e;
    }
  }
  if (best) {
    _lastGood = best;
    _applyUser(best);
    _source = bestP;
    return _source;
  }

  if (seen && _lastGood) { _applyUser(_lastGood); }
  return _source;
}

module.exports.reload = function () { return applyUserConfig(); };
module.exports.configSource = function () { return _source; };
module.exports.configError = function () { return _error; };

applyUserConfig();
