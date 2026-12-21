/**
 * 洲小工具 Lite · 界面配置读写（user-config-lite.json）
 * ------------------------------------------------------------------
 * 只保存单账号版开关配置，与完整版配置隔离，互不覆盖。
 */
var util = require("./util.js");

var FILE = "user-config-lite.json";

function path() {
  return util.dataPathShared(FILE);
}

function load() {
  try {
    if (!files.exists(path())) return {};
    var o = JSON.parse(String(files.read(path())));
    return (o && typeof o === "object") ? o : {};
  } catch (e) {
    return {};
  }
}

function save(o) {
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

    JSON.parse(String(files.read(p)));
    return true;
  } catch (e) {
    return false;
  }
}

function getFlag(section, key, def) {
  var u = load();
  if (u[section] && typeof u[section][key] === "boolean") return u[section][key];
  return def;
}

function setFlag(section, key, val) {
  var u = load();
  if (!u[section]) u[section] = {};
  u[section][key] = !!val;
  return save(u);
}

function getCraftTargets(defaults) {
  var u = load();
  var out = {};
  var base = defaults || {};
  for (var k in base) {
    if (base.hasOwnProperty(k)) out[k] = base[k];
  }
  if (u.craft && u.craft.targets && typeof u.craft.targets === "object") {
    for (var tk in u.craft.targets) {
      if (u.craft.targets.hasOwnProperty(tk) && typeof u.craft.targets[tk] === "string") {
        out[tk] = u.craft.targets[tk];
      }
    }
  }
  return out;
}

function setCraftTarget(station, item) {
  if (!station) return false;
  var u = load();
  if (!u.craft) u.craft = {};
  if (!u.craft.targets || typeof u.craft.targets !== "object") u.craft.targets = {};
  u.craft.targets[station] = String(item || "").trim();
  return save(u);
}

function getNotify(defaults) {
  var u = load();
  var base = defaults || {};
  var out = {
    channel: typeof base.channel === "string" ? base.channel : "none",
    url: typeof base.url === "string" ? base.url : "",
    secret: typeof base.secret === "string" ? base.secret : "",
    onSuccess: typeof base.onSuccess === "boolean" ? base.onSuccess : true,
    onFail: typeof base.onFail === "boolean" ? base.onFail : true
  };
  if (u.notify && typeof u.notify === "object") {
    if (typeof u.notify.channel === "string") out.channel = u.notify.channel;
    if (typeof u.notify.url === "string") out.url = u.notify.url;
    if (typeof u.notify.secret === "string") out.secret = u.notify.secret;
    if (typeof u.notify.onSuccess === "boolean") out.onSuccess = u.notify.onSuccess;
    if (typeof u.notify.onFail === "boolean") out.onFail = u.notify.onFail;
  }
  return out;
}

function setNotify(nc) {
  var u = load();
  u.notify = {
    channel: String((nc && nc.channel) || "none").trim(),
    url: String((nc && nc.url) || "").trim(),
    secret: String((nc && nc.secret) || "").trim(),
    onSuccess: nc && typeof nc.onSuccess === "boolean" ? nc.onSuccess : true,
    onFail: nc && typeof nc.onFail === "boolean" ? nc.onFail : true
  };
  return save(u);
}

function reset() {
  try { files.remove(path()); } catch (e) { /* ignore */ }
}

module.exports = {
  path: path,
  load: load,
  save: save,
  getFlag: getFlag,
  setFlag: setFlag,
  getCraftTargets: getCraftTargets,
  setCraftTarget: setCraftTarget,
  getNotify: getNotify,
  setNotify: setNotify,
  reset: reset
};
