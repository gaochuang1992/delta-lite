/**
 * 游戏中各制造台的可制造物品列表（craft-catalog.json）
 * ------------------------------------------------------------------
 * 由「读取制造列表」功能自动进入特勤处 4 个制造台滑动 OCR 采集，
 * 保存到共享数据目录，供界面配置「每个台子要造什么」以及补产时按名选中。
 *
 * 结构:
 * {
 *   "updatedAt": 1796...,
 *   "stations": {
 *     "技术中心": ["AUG突击步枪", "AN94突击步枪", ...],
 *     "工作台":   ["4.6x30mm AP SX", ...],
 *     "制药台":   ["M2肌肉注射剂", ...],
 *     "防具台":   ["精英防弹背心", ...]
 *   }
 * }
 */
var util = require("./util.js");

var FILE = "craft-catalog.json";
var STATIONS = ["技术中心", "工作台", "制药台", "防具台"];
var SKIP_VALUE = "__SKIP__";
var _cache = null;

function path() {
  return util.dataPathShared(FILE);
}

function emptyCatalog() {
  var st = {};
  for (var i = 0; i < STATIONS.length; i++) st[STATIONS[i]] = [];
  return { updatedAt: 0, stations: st };
}

/** 名称归一化：去空白、转小写、统一常见符号，提升 OCR 匹配容错 */
function normalizeName(s) {
  return String(s || "")
    .replace(/[\s\u3000]+/g, "")
    .replace(/[×✕＊*]/g, "x")
    .replace(/[（]/g, "(")
    .replace(/[）]/g, ")")
    .replace(/[－—–]/g, "-")
    .replace(/[：]/g, ":")
    .toLowerCase();
}

/**
 * 判断 OCR 识别到的物品名与目标配置名是否匹配。
 * 返回匹配度：2 = 归一化完全一致；1 = 包含匹配；0 = 不匹配。
 */
function matchScore(ocrText, targetName) {
  var a = normalizeName(ocrText);
  var b = normalizeName(targetName);
  if (!a || !b) return 0;
  if (a === b) return 2;
  // 去掉右侧详情页可能带的 " * 150" / " x 150" 数量后缀再比一次
  var aBase = a.replace(/x\d+$/, "");
  var bBase = b.replace(/x\d+$/, "");
  if (aBase && bBase && aBase === bBase) return 2;
  if (b.length >= 3 && a.indexOf(b) >= 0) return 1;
  if (a.length >= 3 && b.indexOf(a) >= 0) return 1;
  return 0;
}

function dedupeItems(list) {
  var out = [];
  var seen = {};
  if (!list || !list.length) return out;
  for (var i = 0; i < list.length; i++) {
    var name = String(list[i] || "").replace(/\s+/g, " ").trim();
    if (!name) continue;
    var key = normalizeName(name);
    if (!key || seen[key]) continue;
    seen[key] = true;
    out.push(name);
  }
  return out;
}

function load(force) {
  if (_cache && !force) return _cache;
  var obj = emptyCatalog();
  try {
    if (files.exists(path())) {
      var o = JSON.parse(String(files.read(path())));
      if (o && typeof o === "object") {
        obj.updatedAt = Number(o.updatedAt) || 0;
        if (o.stations && typeof o.stations === "object") {
          for (var i = 0; i < STATIONS.length; i++) {
            var st = STATIONS[i];
            if (o.stations[st] && o.stations[st].length) {
              obj.stations[st] = dedupeItems(o.stations[st]);
            }
          }
        }
      }
    }
  } catch (e) {
    util.log("读取 craft-catalog 失败: " + e);
  }
  _cache = obj;
  return obj;
}

function save(obj) {
  var o = obj || load();
  o.updatedAt = Date.now();
  try {
    files.ensureDir(util.dataDir() + "/");
    var p = path();
    var txt = JSON.stringify(o, null, 2);
    var tmp = p + ".tmp";
    var moved = false;
    try {
      files.write(tmp, txt);
      JSON.parse(String(files.read(tmp)));
      try { files.remove(p); } catch (e0) { /* ignore */ }
      files.move(tmp, p);
      moved = true;
    } catch (e1) {
      try { files.remove(tmp); } catch (e2) { /* ignore */ }
    }
    if (!moved) files.write(p, txt);
    _cache = o;
    return true;
  } catch (e) {
    util.log("写入 craft-catalog 失败: " + e);
    return false;
  }
}

function setStationItems(station, items) {
  if (!station) return false;
  var o = load(true);
  if (!o.stations) o.stations = {};
  o.stations[station] = dedupeItems(items);
  return save(o);
}

function setAll(stationsMap) {
  var o = load(true);
  if (!o.stations) o.stations = {};
  for (var i = 0; i < STATIONS.length; i++) {
    var st = STATIONS[i];
    if (stationsMap && stationsMap[st]) {
      o.stations[st] = dedupeItems(stationsMap[st]);
    }
  }
  return save(o);
}

function getStationItems(station, force) {
  var o = load(force);
  return (o.stations && o.stations[station]) ? o.stations[station].slice() : [];
}

function totalCount(force) {
  var o = load(force);
  var n = 0;
  for (var i = 0; i < STATIONS.length; i++) {
    var arr = o.stations && o.stations[STATIONS[i]];
    if (arr && arr.length) n += arr.length;
  }
  return n;
}

module.exports = {
  STATIONS: STATIONS,
  SKIP_VALUE: SKIP_VALUE,
  path: path,
  load: load,
  save: save,
  setStationItems: setStationItems,
  setAll: setAll,
  getStationItems: getStationItems,
  totalCount: totalCount,
  normalizeName: normalizeName,
  matchScore: matchScore,
  dedupeItems: dedupeItems
};
