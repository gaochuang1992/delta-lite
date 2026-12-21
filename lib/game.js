/**
 * 游戏 App 的定位 / 启动 / 前台判断
 */
var util = require("./util.js");
var S = require("./state.js").S;

/** 包是否已安装 */
function installed(pkg) {
  try {
    var pi = context.getPackageManager().getPackageInfo(pkg, 0);
    return !!pi;
  } catch (e) {
    return false;
  }
}

/** 按桌面名称反查包名（应对渠道包改了包名的情况） */
function findByLabel(label) {
  try {
    var pm = context.getPackageManager();
    var list = pm.getInstalledApplications(0);
    var n = 0;
    try { n = list.size(); } catch (e) { n = 0; }
    var fallback = "";
    for (var i = 0; i < n; i++) {
      var info = list.get(i);
      var name = "";
      try { name = String(pm.getApplicationLabel(info)); } catch (e2) { continue; }
      if (name.indexOf(label) >= 0) {
        var p = String(info.packageName);
        if (p === "com.tencent.tmgp.dfm") return p;
        if (!fallback) fallback = p;
      }
    }
    return fallback;
  } catch (e3) {
    return "";
  }
}

/** 解析出真正的游戏包名，找不到返回空串 */
function resolve() {
  var cfg = S.cfg;
  var i;
  for (i = 0; i < cfg.game.packages.length; i++) {
    if (installed(cfg.game.packages[i])) return cfg.game.packages[i];
  }
  try {
    var p = app.getPackageName(cfg.game.label);
    if (p) return String(p);
  } catch (e) { /* ignore */ }
  var byLabel = findByLabel(cfg.game.label);
  if (byLabel) return byLabel;
  return "";
}

/** 已知的启动 Activity（打包版没有包可见性权限时，用显式组件启动绕过去） */
var KNOWN_LAUNCH = {
  "com.tencent.tmgp.dfm": "com.epicgames.ue4.SplashActivity"
};

/**
 * 用显式组件启动。
 * 显式 Intent 不受 Android 11+ 的"包可见性"限制，所以打包版即使没声明
 * QUERY_ALL_PACKAGES，也能把游戏拉起来。
 */
function launchExplicit(pkg) {
  var cls = KNOWN_LAUNCH[pkg];
  if (!cls) return false;
  try {
    app.startActivity({
      action: "android.intent.action.MAIN",
      category: "android.intent.category.LAUNCHER",
      packageName: pkg,
      className: cls
    });
    util.log("已用显式组件启动: " + pkg + "/" + cls);
    return true;
  } catch (e) {
    util.log("显式组件启动失败: " + e);
    return false;
  }
}

/** 启动游戏（同时兼容 AutoJs6 的两种启动 API） */
function launch(pkg) {
  // 锁屏状态下无法把游戏拉到前台，先确保屏幕亮着
  if (!util.wakeScreen()) {
    util.log("屏幕没有点亮（可能被锁屏了）→ 启动游戏大概率会失败");
  }
  try {
    if (app.launchPackage(pkg)) return true;
  } catch (e) {
    util.log("launchPackage 失败: " + e);
  }
  try {
    app.startActivity({
      packageName: pkg,
      action: "android.intent.action.MAIN",
      category: "android.intent.category.LAUNCHER"
    });
    return true;
  } catch (e2) {
    util.log("startActivity 失败: " + e2);
    return false;
  }
}

/** 是否在前台（前台包名 == 游戏包名） */
function foreground(pkg) {
  var cur = "";
  try { cur = String(currentPackage()); } catch (e) { cur = ""; }
  return !!pkg && cur === pkg;
}

/** 等待游戏进入前台 */
function waitForeground(pkg, timeoutMs) {
  var end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (foreground(pkg)) return true;
    if (!S.running) return false;
    sleep(1000);
  }
  return foreground(pkg);
}

module.exports = {
  installed: installed,
  resolve: resolve,
  launch: launch,
  launchExplicit: launchExplicit,
  foreground: foreground,
  waitForeground: waitForeground,
  findByLabel: findByLabel
};
