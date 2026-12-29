/**
 * 群控平台端侧接入模块（AutoJs6 Rhino 兼容）
 * ------------------------------------------------------------------
 * 职责：
 *   1. 轻量心跳（/gc/agent/heartbeat）+ 接收远程指令 + 动态心跳间隔
 *   2. 配置版本变化时拉取合并策略（/gc/agent/config）并热更新到 cfg
 *   3. 事件驱动上报账号信息（昵称/哈弗币/信用分/4台制造进度）
 *   4. 上报制造词典（/gc/agent/report/catalog）与任务日志/风控熔断（/gc/agent/report/task-log）
 *   5. 本地判定休眠时间窗（支持跨午夜）与制造到点随机延时
 */
var util = require("./util.js");
var S = require("./state.js").S;

var _configVersion = 0;
var _pausedByCloud = false;
var _nextHeartbeatAt = 0;
var _nextHeartbeatSec = 60;
var _roundDelayMs = 0;
var _roundDelayKey = "";

function cloudCfg() {
  return (S.cfg && S.cfg.cloud) || {};
}

function isEnabled() {
  var c = cloudCfg();
  return !!(c.enabled && c.serverUrl && c.deviceToken);
}

function baseUrl() {
  return String(cloudCfg().serverUrl || "").replace(/\/+$/, "");
}

function headers() {
  return {
    "Content-Type": "application/json",
    "X-Device-Token": String(cloudCfg().deviceToken || "")
  };
}

function parseResp(res) {
  if (!res) return null;
  var code = res.statusCode || 0;
  var bodyStr = "";
  try { bodyStr = res.body ? res.body.string() : ""; } catch (e) { bodyStr = ""; }
  if (code < 200 || code >= 300) {
    util.log("[cloud] HTTP " + code + ": " + bodyStr.slice(0, 160));
    return null;
  }
  try {
    var obj = JSON.parse(bodyStr);
    return obj && obj.data !== undefined ? obj.data : obj;
  } catch (e2) {
    return null;
  }
}

function postJson(path, payload) {
  if (!isEnabled()) return null;
  try {
    var res = http.postJson(baseUrl() + path, payload || {}, {
      headers: headers()
    });
    return parseResp(res);
  } catch (e) {
    util.log("[cloud] POST " + path + " 异常: " + e);
    return null;
  }
}

function getJson(path) {
  if (!isEnabled()) return null;
  try {
    var res = http.get(baseUrl() + path, {
      headers: headers()
    });
    return parseResp(res);
  } catch (e) {
    util.log("[cloud] GET " + path + " 异常: " + e);
    return null;
  }
}

function getBatteryLevel() {
  try {
    if (typeof device !== "undefined" && typeof device.getBattery === "function") {
      return Math.round(Number(device.getBattery()) || 0);
    }
  } catch (e) { /* ignore */ }
  return undefined;
}

/** 将平台下发的合并策略应用到内存 cfg */
function applyCloudConfig(remote) {
  if (!remote || !S.cfg) return;
  _configVersion = Number(remote.configVersion) || _configVersion;
  _pausedByCloud = !!remote.paused;

  var c = remote.config || {};
  if (c.craftConfig) {
    if (typeof c.craftConfig.enabled === "boolean") S.cfg.craft.enabled = c.craftConfig.enabled;
    if (typeof c.craftConfig.autoBuy === "boolean") S.cfg.craft.autoBuy = c.craftConfig.autoBuy;
    if (c.craftConfig.targets && typeof c.craftConfig.targets === "object") {
      S.cfg.craft.targets = c.craftConfig.targets;
    }
  }
  if (c.sleepConfig) {
    S.cfg.sleep = c.sleepConfig;
  }
  if (c.riskConfig) {
    S.cfg.risk = c.riskConfig;
    if (typeof c.riskConfig.stationMergeMin === "number") {
      S.cfg.session.stationMergeMin = c.riskConfig.stationMergeMin;
    }
    if (typeof c.riskConfig.waitNearDoneSec === "number") {
      S.cfg.session.waitNearDoneSec = c.riskConfig.waitNearDoneSec;
    }
    if (typeof c.riskConfig.clickJitterPx === "number") {
      S.cfg.ui.clickJitterPx = c.riskConfig.clickJitterPx;
    }
    if (typeof c.riskConfig.humanDelay === "boolean") {
      S.cfg.ui.humanDelay = c.riskConfig.humanDelay;
    }
  }
  if (c.exchangeConfig) S.cfg.exchange = c.exchangeConfig;
  if (c.sellConfig) S.cfg.sell = c.sellConfig;

  util.log("[cloud] 已同步平台配置 v" + _configVersion + (_pausedByCloud ? "（平台已暂停调度）" : ""));
}

/** 拉取最新配置 */
function syncConfig() {
  var data = getJson("/gc/agent/config");
  if (data) applyCloudConfig(data);
  return data;
}

/**
 * 节流心跳（带 ±15% 随机抖动防惊群）
 * 返回收到的远程指令数组（未到心跳时间返回空数组）
 */
function tickHeartbeat(runStatus, force) {
  if (!isEnabled()) return [];
  var now = Date.now();
  if (!force && now < _nextHeartbeatAt) return [];

  var payload = {
    deviceCode: cloudCfg().deviceCode || undefined,
    runStatus: runStatus || "idle",
    configVersion: _configVersion || undefined,
    appVersion: "lite-cloud-1.0",
    batteryLevel: getBatteryLevel()
  };

  var data = postJson("/gc/agent/heartbeat", payload);
  if (!data) {
    _nextHeartbeatAt = now + 60000;
    return [];
  }

  _nextHeartbeatSec = Number(data.nextHeartbeatSec) || 60;
  var jitter = 0.85 + Math.random() * 0.3; // ±15%
  _nextHeartbeatAt = now + Math.round(_nextHeartbeatSec * 1000 * jitter);

  if (data.needSyncConfig || !_configVersion) {
    syncConfig();
  }
  return Array.isArray(data.commands) ? data.commands : [];
}

/** 上报账号信息数组（兼容一机一号与一机多号） */
function reportAccounts(accounts) {
  if (!isEnabled() || !accounts || !accounts.length) return null;
  return postJson("/gc/agent/report/accounts", { accounts: accounts });
}

/** 上报特勤处 4 台制造词典 */
function reportCatalog(stations) {
  if (!isEnabled() || !stations) return null;
  return postJson("/gc/agent/report/catalog", { stations: stations });
}

/** 批量上报任务执行日志（含风控熔断与指令回执） */
function reportTaskLogs(logs) {
  if (!isEnabled() || !logs || !logs.length) return null;
  return postJson("/gc/agent/report/task-log", { logs: logs });
}

/** 将 "HH:MM" 转为当天分钟数 */
function parseHm(str) {
  var m = String(str || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return -1;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

/**
 * 判断当前是否处于休眠时段（支持跨午夜，如 23:30-07:30 或 00:00-08:00）
 * 返回 { sleeping: boolean, waitMs: number, window: string }
 */
function checkSleepWindow() {
  var sc = (S.cfg && S.cfg.sleep) || {};
  if (!sc.enabled || !Array.isArray(sc.windows) || !sc.windows.length) {
    return { sleeping: false, waitMs: 0, window: "" };
  }

  var now = new Date();
  var curMin = now.getHours() * 60 + now.getMinutes();

  for (var i = 0; i < sc.windows.length; i++) {
    var w = sc.windows[i];
    var start = parseHm(w && w.start);
    var end = parseHm(w && w.end);
    if (start < 0 || end < 0 || start === end) continue;

    var inWin = false;
    var remainMin = 0;
    if (start < end) {
      if (curMin >= start && curMin < end) {
        inWin = true;
        remainMin = end - curMin;
      }
    } else {
      // 跨午夜区间，例如 23:30 - 07:30
      if (curMin >= start) {
        inWin = true;
        remainMin = (1440 - curMin) + end;
      } else if (curMin < end) {
        inWin = true;
        remainMin = end - curMin;
      }
    }

    if (inWin) {
      return {
        sleeping: true,
        waitMs: Math.max(60000, remainMin * 60000),
        window: w.start + "-" + w.end
      };
    }
  }
  return { sleeping: false, waitMs: 0, window: "" };
}

/**
 * 根据风控配置为同一批次到期时间生成稳定的随机延时（毫秒）
 * 避免轮询循环每次重新随机导致永远等不到点
 */
function getCraftRandomDelayMs(earliestFinishAt) {
  var rc = (S.cfg && S.cfg.risk) || {};
  var minM = Number(rc.craftDueRandomDelayMin) || 0;
  var maxM = Number(rc.craftDueRandomDelayMax) || 0;
  if (maxM <= 0 || maxM < minM) return 0;

  var key = String(earliestFinishAt || 0);
  if (_roundDelayKey !== key) {
    _roundDelayKey = key;
    var chosenMin = minM + Math.random() * (maxM - minM);
    _roundDelayMs = Math.round(chosenMin * 60000);
    if (_roundDelayMs > 0) {
      util.log("[风控] 本轮制造到点随机延时 +" + Math.round(_roundDelayMs / 60000) + " 分钟");
    }
  }
  return _roundDelayMs;
}

/** 从大厅 OCR 文本尝试提取哈弗币与信用分（供上报参考） */
function extractLobbyStats(ocrItems) {
  var out = { nickname: undefined, hafuCoin: undefined, creditScore: undefined };
  if (!Array.isArray(ocrItems)) return out;

  for (var i = 0; i < ocrItems.length; i++) {
    var it = ocrItems[i];
    var txt = String(it.text || "").trim();
    if (!txt) continue;
    // 顶部货币栏常见格式：如 1,234,567 或 123.4万 / 1.2M
    if (it.cy < S.H * 0.12 && it.cx > S.W * 0.55) {
      var mWan = txt.match(/^(\d+(?:\.\d+)?)\s*[万wW]$/);
      if (mWan && out.hafuCoin === undefined) {
        out.hafuCoin = Math.round(parseFloat(mWan[1]) * 10000);
      } else {
        var digits = txt.replace(/,/g, "");
        if (/^\d{4,11}$/.test(digits) && out.hafuCoin === undefined) {
          out.hafuCoin = parseInt(digits, 10);
        }
      }
    }
    var mCredit = txt.match(/信用分[:：\s]*(\d{1,4})/);
    if (mCredit) {
      out.creditScore = parseInt(mCredit[1], 10);
    }
  }
  return out;
}

function isPaused() {
  return _pausedByCloud;
}

module.exports = {
  isEnabled: isEnabled,
  tickHeartbeat: tickHeartbeat,
  syncConfig: syncConfig,
  reportAccounts: reportAccounts,
  reportCatalog: reportCatalog,
  reportTaskLogs: reportTaskLogs,
  checkSleepWindow: checkSleepWindow,
  getCraftRandomDelayMs: getCraftRandomDelayMs,
  extractLobbyStats: extractLobbyStats,
  isPaused: isPaused
};
