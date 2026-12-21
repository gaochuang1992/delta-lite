/**
 * 无障碍自检（mini 工具，10 秒出结果）
 * ------------------------------------------------------------------
 * 用法: AutoJs6 里直接运行本文件。
 * 结果: 屏幕 toast + 控制台 + /sdcard/三角洲助手/a11y.txt
 *
 * 出现「请先开启无障碍服务」时，先跑这个，把结果发我即可定位。
 */
var util = require("../lib/util.js");
var a11y = require("../lib/a11y.js");

var REPORT = util.dataPath("a11y.txt");
var lines = [];

function say(s) {
  lines.push(s);
  util.log(s);
}

function main() {
  util.setLogFile("a11y.log");
  util.initScreen();

  var w = 0, h = 0;
  try {
    w = Math.max(device.width, device.height);
    h = Math.min(device.width, device.height);
  } catch (e0) { /* ignore */ }

  say("===== 无障碍自检 " + new Date().toLocaleString() + " =====");
  try { say("AutoJs6 版本: " + app.autojs.versionName); } catch (e) { say("AutoJs6 版本: (读不到)"); }
  try { say("设备: " + device.model + " / Android " + device.release); } catch (e2) { /* ignore */ }
  say("屏幕: " + w + "x" + h);

  say("");
  say("----- auto 对象 -----");
  say("typeof auto            : " + (typeof auto));
  try { say("typeof auto.waitFor    : " + (typeof auto.waitFor)); } catch (e3) { say("auto.waitFor 不可用"); }
  try { say("auto.service           : " + (auto.service ? String(auto.service) : "null")); } catch (e4) { say("auto.service 读取异常: " + e4); }
  try { say("auto.root              : " + (auto.root ? String(auto.root) : "null")); } catch (e5) { say("auto.root 读取异常: " + e5); }

  say("");
  say("----- 功能性验证（真的读一次界面）-----");
  var nodeCount = a11y.nodeCount();
  say("classNameMatches(/.+/).find() 节点数: " + nodeCount);

  var texts = [];
  try {
    var arr = util.toArray(textMatches(/.+/).find());
    for (var i = 0; i < arr.length && texts.length < 12; i++) {
      var t = "";
      try { t = String(arr[i].text() || ""); } catch (e6) { t = ""; }
      if (t) texts.push(t);
    }
  } catch (e7) {
    say("textMatches 异常: " + e7);
  }
  say("读到文字节点: " + texts.length + (texts.length ? " → " + texts.join(" | ") : ""));

  var ok = a11y.isConnected();

  say("");
  say("----- waitFor() 返回值 -----");
  if (ok) {
    try {
      var ret = auto.waitFor();
      say("返回值: " + (typeof ret) + " → " + String(ret));
    } catch (e8) {
      say("异常: " + e8);
    }
  } else {
    say("未连接，跳过调用（否则会跳到系统设置页并卡住）");
  }

  say("");
  say("----- 结论 -----");
  if (ok) {
    say("无障碍可用（" + a11y.detail() + "）");
    say("说明: 服务是通的。若旧脚本仍报「请先开启无障碍」，那是它用 waitFor() 返回值判断的 bug，");
    say("      换成新版脚本（lib/a11y.js）即可。");
    util.toastMsg("无障碍可用");
  } else {
    say("无障碍不可用（" + a11y.detail() + "）");
    say("排查顺序:");
    say("  1. 系统设置 → 无障碍 → 已安装的服务 → AutoJs6 → 打开");
    say("  2. MIUI/澎湃: 设置 → 应用设置 → AutoJs6 → 省电策略 → 无限制；自启动 → 允许");
    say("  3. 把 AutoJs6 从后台清掉再打开（服务偶尔会假死）");
    say("  4. 重启手机后再试");
    util.toastMsg("无障碍不可用, 详见 a11y.txt");
  }

  try {
    files.write(REPORT, lines.join("\n") + "\n");
  } catch (e9) { /* ignore */ }
}

main();
