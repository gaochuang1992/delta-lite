/**
 * 探测工具（不改动游戏，只读取）
 * ------------------------------------------------------------------
 * 用法:
 *   1. 手动把游戏停在「微信登录 / QQ登录」那个界面（或 QQ 授权界面）
 *   2. AutoJs6 里运行本文件
 *   3. 结果会打印到控制台，同时写到 /sdcard/三角洲助手/probe.txt
 *   4. 如果看到 "QQ登录" 之类的文字 → 说明无障碍能读到，脚本可以走文字识别
 *      如果 "文字节点: 0" → 说明这层 UI 是 UE4 画的，只能靠坐标/OCR/模板
 */
"auto";

var cfg = require("../config.js");
var util = require("../lib/util.js");
var ui = require("../lib/ui.js");
var game = require("../lib/game.js");
var a11y = require("../lib/a11y.js");
var S = require("../lib/state.js").S;

var REPORT = util.dataPath("probe.txt");
var lines = [];

function say(s) {
  lines.push(s);
  util.log(s);
}

function main() {
  S.cfg = cfg;
  util.setLogFile("probe.log");
  util.initScreen();

  if (!a11y.ensure(20000)) {
    util.toastMsg("无障碍未连接：" + a11y.detail());
    say("无障碍服务: 未连接（" + a11y.detail() + "）");
    try {
        files.write(REPORT, lines.join("\n") + "\n");
    } catch (e) { /* ignore */ }
    return;
  }
  say("无障碍服务: 已连接（" + a11y.detail() + "）");

  say("===== 洲小工具 · 界面探测 " + new Date().toLocaleString() + " =====");
  say("分辨率: " + S.W + "x" + S.H + "（横屏基准）");
  try { say("设备型号: " + device.model + " / Android " + device.release); } catch (e) { /* ignore */ }

  say("当前前台包名: " + (ui.foregroundPackage() || "(读不到)"));

  var pkg = game.resolve();
  say("游戏包名解析: " + (pkg || "未找到"));
  if (pkg) {
    say("游戏是否前台: " + (game.foreground(pkg) ? "是" : "否"));
  }
  say("QQ 包是否安装: " + (game.installed(cfg.qq.package) ? "是" : "否"));

  if (!pkg || !game.foreground(pkg)) {
    say("");
    say("⚠⚠ 注意: 当前前台不是游戏，下面的节点/截图都是别的界面（比如 AutoJs6 自己的界面）！");
    say("⚠⚠ 请先把游戏停在「微信登录 / QQ登录」界面，再运行本工具。");
  }

  // 1. 无障碍节点
  var tree = ui.dumpTree();
  say("");
  say("----- 无障碍节点（共 " + tree.length + " 个带文字的节点）-----");
  var max = Math.min(tree.length, 60);
  for (var i = 0; i < max; i++) {
    var n = tree[i];
    say("  [" + (n.depth === undefined ? "-" : n.depth) + "] " +
      (n.text ? "text=" + n.text : "") +
      (n.desc ? " desc=" + n.desc : "") +
      " cls=" + n.cls +
      (n.clickable ? " clickable" : "") +
      " " + n.bounds);
  }
  if (!tree.length) {
    say("  (没有读到任何文字节点 → 这层 UI 不是原生控件)");
  }

  // 2. 关键文字
  say("");
  say("----- 关键文字检查 -----");
  var pool = ui.pool();
  var keys = ["QQ登录", "微信登录", "同意", "切换账号", "选择要登录的账号", "申请使用", "我已详细阅读并同意"];
  for (var k = 0; k < keys.length; k++) {
    say("  " + keys[k] + ": " + (pool.indexOf(keys[k]) >= 0 ? "有" : "没有"));
  }
  say("  识别到的状态: " + require("../flows/login.js").detect());

  // 3. 截图 + 颜色
  say("");
  say("----- 截图 / 颜色 -----");
  var img = util.capture();
  if (!img) {
    say("  截图权限: 没有拿到（坐标兜底时无法校验勾选框/锚点）");
  } else {
    say("  截图尺寸: " + util.imgWidth(img) + "x" + util.imgHeight(img));
    var p = util.saveShot(img, "probe-" + Date.now());
    say("  截图已保存: " + p);

    var anchor = ui.loginAnchorVisible(true);
    say("  登录页颜色锚点: " + (anchor === null ? "无法判断" : (anchor ? "是登录页" : "不是登录页")));
    var cb = ui.checkboxChecked(true);
    say("  协议勾选框: " + (cb === null ? "无法判断" : (cb ? "已勾选" : "未勾选")));
  }

  // 4. OCR
  say("");
  say("----- OCR -----");
  try {
    say("  ocr 引擎: " + (typeof ocr !== "undefined" ? (ocr.mode || "(无可用引擎)") : "不存在"));
  } catch (e2) {
    say("  ocr 检测异常: " + e2);
  }
  if (cfg.ui.useOcr) {
    var t = ui.ocrPool();
    say("  OCR 文本: " + (t ? t.replace(/\n/g, " | ") : "(空)"));
  } else {
    say("  config.ui.useOcr = false，已跳过（如需 OCR 请先在插件中心装插件）");
  }

  // 5. 结论
  say("");
  say("----- 结论 -----");
  if (!pkg || !game.foreground(pkg)) {
    say("  当前不在游戏里，这份报告无效。");
    say("  请先把游戏停在登录页，再运行本工具；或者直接跑 main.js，它会自己写 login-ui.txt。");
  } else if (tree.length > 0 && pool.indexOf("QQ登录") >= 0) {
    say("  这层登录 UI 可以用文字识别 → 坐标为兜底即可");
  } else if (tree.length > 0) {
    say("  能读到部分文字，但没有『QQ登录』→ 请把上面节点列表发出来，我按实际文字改匹配规则");
  } else {
    say("  这层 UI 读不到文字（UE4 渲染）→ 用坐标点击；若坐标不准，用截图重新标定 config.points");
  }

  try {
    files.write(REPORT, lines.join("\n") + "\n");
    util.toastMsg("探测完成，报告: " + REPORT);
  } catch (e3) {
    util.toastMsg("探测完成（报告写入失败）");
  }
}

try {
  main();
} catch (e) {
  try { util.log("探测异常: " + e); } catch (e1) { /* ignore */ }
  try { util.log("调用栈:\n" + (e && e.stack ? e.stack : "(无)")); } catch (e2) { /* ignore */ }
  try { util.toastMsg("探测异常: " + e); } catch (e3) { /* ignore */ }
}
