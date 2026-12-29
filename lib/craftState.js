/**
 * 制造进度记录（craft-state.json）
 * ------------------------------------------------------------------
 * 每次检查台子时记录：这个账号这个台子，什么时候做完。
 * 下次运行按 finishAt 筛选"该跑了"的账号。
 *
 * 结构:
 * {
 *   "updatedAt": 1796...,
 *   "accounts": {
 *     "123456789": {
 *       "技术中心": { "item": "AUG突击步枪", "remainSec": 86000, "finishAt": 1796... },
 *       "工作台":   { "item": "4.6x30mm AP SX", "remainSec": 28000, "finishAt": 1796... }
 *     }
 *   }
 * }
 */
var util = require("./util.js");
var S = require("./state.js").S;

var FILE = "craft-state.json";
var _cache = null;

function path() {
  return util.dataPathShared(FILE);
}

function load(force) {
  if (_cache && !force) return _cache;
  var obj = { updatedAt: 0, accounts: {} };
  try {
    if (files.exists(path())) {
      var txt = String(files.read(path()));
      var o = JSON.parse(txt);
      if (o && o.accounts) obj = o;
    }
  } catch (e) {
    util.log("读取 craft-state 失败: " + e);
  }
  _cache = obj;
  return obj;
}

function save() {
  var o = load();
  o.updatedAt = Date.now();
  try {
    files.write(path(), JSON.stringify(o, null, 2));
  } catch (e) {
    util.log("写入 craft-state 失败: " + e);
  }
}

/** 记录某账号某台子的剩余秒数；remainSec<=0 表示空闲 */
function setStation(uin, station, item, remainSec) {
  if (!uin || !station) return;
  var o = load();
  if (!o.accounts[uin]) o.accounts[uin] = {};
  var sec = Math.max(0, Math.round(remainSec || 0));
  o.accounts[uin][station] = {
    item: item || "",
    remainSec: sec,
    finishAt: sec > 0 ? (Date.now() + sec * 1000) : 0
  };
  save();
}

/** 把 "HH:MM:SS" 或 "MM:SS" 转成秒 */
function parseHms(str) {
  if (!str) return 0;
  var parts = String(str).split(":");
  var sec = 0;
  for (var i = 0; i < parts.length; i++) {
    sec = sec * 60 + (parseInt(parts[i], 10) || 0);
  }
  return sec;
}

/**
 * 某账号的触发完成时间（0 = 没有正在生产的）。
 * 若同账号有多个台子在 mergeWindowMin（默认取 cfg.session.stationMergeMin，缺省 15 分钟）
 * 内陆续完成，自动合并到这批里最晚完成的那台，避免相差 5~10 分钟时只收一半。
 */
function earliest(uin, mergeWindowMin) {
  var o = load();
  var acc = o.accounts[uin];
  if (!acc) return 0;
  var times = [];
  for (var k in acc) {
    if (!acc.hasOwnProperty(k)) continue;
    var f = acc[k].finishAt || 0;
    if (f > 0) times.push(f);
  }
  if (!times.length) return 0;
  times.sort(function (a, b) { return a - b; });

  var winMin = 15;
  if (typeof mergeWindowMin === "number") {
    winMin = mergeWindowMin;
  } else if (S.cfg && S.cfg.session && typeof S.cfg.session.stationMergeMin === "number") {
    winMin = S.cfg.session.stationMergeMin;
  }
  if (winMin <= 0) return times[0];

  var base = times[0];
  var target = base;
  var winMs = winMin * 60000;
  for (var i = 1; i < times.length; i++) {
    if (times[i] - base <= winMs) target = times[i];
    else break;
  }
  return target;
}

/**
 * 从账号列表里筛出"该跑了"的：
 *   - 没有记录（第一次跑）→ 跑
 *   - 最早完成时间 <= 现在 + margin → 跑
 */
function dueAccounts(list, marginSec) {
  var out = [];
  var margin = (marginSec || 0) * 1000;
  var now = Date.now();
  for (var i = 0; i < list.length; i++) {
    var a = list[i];
    var key = a.uin || a.name || "";
    var e = earliest(key);
    if (!e) {
      out.push(a);
      continue;
    }
    if (now + margin >= e) out.push(a);
  }
  return out;
}

/** 给日志用：某账号的最早完成时间描述 */
function describe(uin) {
  var e = earliest(uin);
  if (!e) return "无记录";
  var left = Math.round((e - Date.now()) / 60000);
  if (left <= 0) return "已到点";
  return "约 " + left + " 分钟后";
}

/* ------------------------------------------------------------------
 * 补产重试计数（"失败只重试一次"用）
 * 单独存一份，不跟着 setStation 走 —— 否则每次进台子写 remainSec=0 就把计数冲掉了。
 * ------------------------------------------------------------------ */

function _rkey(uin, station) { return uin + "|" + station; }

/** 这个台子已经重试过几次（0 = 还没重试过） */
function getRetry(uin, station) {
  if (!uin || !station) return 0;
  var o = load();
  var r = o.retries && o.retries[_rkey(uin, station)];
  return r ? (r.count || 0) : 0;
}

/** 记一次失败；返回累计次数 */
function bumpRetry(uin, station) {
  if (!uin || !station) return 0;
  var o = load();
  if (!o.retries) o.retries = {};
  var k = _rkey(uin, station);
  var cur = o.retries[k] || { count: 0 };
  cur.count = (cur.count || 0) + 1;
  cur.at = Date.now();
  o.retries[k] = cur;
  save();
  return cur.count;
}

/** 补产成功 / 放弃重试时清掉计数 */
function clearRetry(uin, station) {
  if (!uin || !station) return;
  var o = load();
  if (!o.retries) return;
  var k = _rkey(uin, station);
  if (o.retries[k]) {
    delete o.retries[k];
    save();
  }
}

/** 上一次集中收菜的时间戳（用于 3 小时合并调度窗口） */
function getLastBatchAt() {
  var o = load();
  return Number(o.lastBatchAt) || 0;
}

function setLastBatchAt(ts) {
  var o = load();
  o.lastBatchAt = Number(ts) || Date.now();
  save();
}

module.exports = {
  load: load,
  save: save,
  path: path,
  setStation: setStation,
  parseHms: parseHms,
  earliest: earliest,
  dueAccounts: dueAccounts,
  describe: describe,
  getRetry: getRetry,
  bumpRetry: bumpRetry,
  clearRetry: clearRetry,
  getLastBatchAt: getLastBatchAt,
  setLastBatchAt: setLastBatchAt
};
