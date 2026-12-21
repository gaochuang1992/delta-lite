"ui";
/**
 * 洲小工具 Lite（开源单账号版）—— 界面入口
 * ------------------------------------------------------------------
 * 仅保留单账号特勤处自动收取/补产与智能定时轮询；无授权校验，开箱即用。
 * 注意: "ui"; 指令必须在文件第一行。
 */

/** 开源交流群 / 完整版说明文案（发布前按需修改这里即可） */
var COMMUNITY_INFO = {
  title: "关于完整版 & 交流反馈",
  content:
    "当前版本：洲小工具 Lite（开源免费单账号版）\n" +
    "已包含：单账号直登 + 特勤处 4 台自动收取/补产 + 到点智能定时轮询。\n\n" +
    "如果你有多个小号需要自动切换轮换，完整版（Pro）额外提供：\n" +
    "• 多账号自动切换与批量启停管理\n" +
    "• 跨账号智能排班（按各账号制造进度自动轮询）\n" +
    "• 游戏改版优先适配与群内一对一答疑\n\n" +
    "开源地址：https://github.com/gaochuang1992/delta-lite\n" +
    "交流群 / 联系作者：（发布前请替换为你的 QQ 群号或联系方式）"
};

var UI_ERR = "/sdcard/三角洲助手/ui-lite-error.log";

function logErr(tag, e) {
  var msg = "[" + new Date().toLocaleString() + "] " + tag + ": " + e +
    (e && e.stack ? "\n" + e.stack : "") + "\n";
  try {
    files.ensureDir("/sdcard/三角洲助手/");
    files.append(UI_ERR, msg);
  } catch (e2) { /* ignore */ }
  try { toast(tag + ": " + e); } catch (e3) { /* ignore */ }
}

try {
  var cfg = require("./config.js");
  var util = require("./lib/util.js");
  var craftState = require("./lib/craftState.js");
  var craftCatalog = require("./lib/craftCatalog.js");
  var notify = require("./lib/notify.js");
  var userConfig = require("./lib/userConfig.js");

  var FLAG = "running.flag";
  var engine = null;
  var SINGLE_KEY = cfg.singleKey || "default";
  var STATION_NAMES = ["技术中心", "工作台", "制药台", "防具台"];

  function flagPath() { return util.dataPath(FLAG); }

  function otherEngineCount() {
    var n = 0;
    try {
      var all = engines.all();
      var me = engines.myEngine();
      for (var i = 0; i < all.length; i++) {
        if (all[i] && all[i] !== me) n++;
      }
    } catch (e) { /* ignore */ }
    return n;
  }

  function isRunning() {
    try {
      if (!files.exists(flagPath())) return false;
      var t = parseInt(String(files.read(flagPath())), 10) || 0;
      var fresh = (Date.now() - t) > 0 && (Date.now() - t < 3 * 3600 * 1000);
      if (!fresh) return false;
      if (otherEngineCount() === 0) {
        try { files.remove(flagPath()); } catch (e2) { /* ignore */ }
        return false;
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function pad2(n) { return n < 10 ? "0" + n : "" + n; }

  function runningSuffix() {
    return isRunning() ? "（正在运行，下一轮自动生效）" : "";
  }

  function fmtFinish(ts) {
    if (!ts) return "无记录";
    var d = new Date(ts);
    var now = new Date();
    var hm = pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
      return hm;
    }
    return (d.getMonth() + 1) + "月" + d.getDate() + "日 " + hm;
  }

  function fmtStationStatus(rec) {
    if (!rec || !rec.finishAt) return "空闲 / 尚未记录";
    var leftMin = Math.round((rec.finishAt - Date.now()) / 60000);
    var itemPart = rec.item ? (rec.item + " · ") : "";
    if (leftMin <= 0) return itemPart + "已可收取";
    return itemPart + "剩 " + leftMin + " 分钟（预计 " + fmtFinish(rec.finishAt) + "）";
  }

  function isDueNow() {
    try {
      if (!(cfg.session && cfg.session.smartFilter)) return true;
      var due = craftState.dueAccounts([{ name: "当前账号", uin: SINGLE_KEY }],
        (cfg.session && cfg.session.dueMarginSec) || 60);
      return due.length > 0;
    } catch (e) {
      return true;
    }
  }

  ui.layout(
    <vertical padding="14" layout_width="match_parent" layout_height="match_parent">
      <text text="洲小工具 Lite" textSize="24sp" textStyle="bold" gravity="center"/>
      <text id="subtitle" text="○ 就绪 · 开源单账号版" textSize="13sp" textColor="#888888" gravity="center" marginTop="2"/>

      <frame layout_weight="1" marginTop="12">
        <scroll>
          <vertical id="stationList"/>
        </scroll>
      </frame>

      <text id="foot" textSize="11sp" textColor="#666666" marginTop="6"/>

      <horizontal marginTop="6">
        <button id="btnRun" text="立即运行" layout_weight="2"/>
        <button id="btnStop" text="停止" layout_weight="1"/>
      </horizontal>
      <horizontal>
        <button id="btnRefresh" text="刷新状态" layout_weight="1"/>
        <button id="btnLog" text="查看日志" layout_weight="1"/>
      </horizontal>
      <horizontal>
        <button id="btnCraftCfg" text="制造配置" layout_weight="1"/>
        <button id="btnNotify" text="消息推送" layout_weight="1"/>
        <button id="btnSettings" text="开关设置" layout_weight="1"/>
      </horizontal>
      <horizontal>
        <button id="btnPerm" text="权限设置" layout_weight="1"/>
        <button id="btnClean" text="清理截图" layout_weight="1"/>
        <button id="btnClear" text="清空记录" layout_weight="1"/>
      </horizontal>
      <button id="btnProInfo" text="多账号完整版 / 交流群" layout_width="match_parent" marginTop="4"/>
    </vertical>
  );

  function fmtTargetLabel(val) {
    if (!val) return "默认（列表第一项）";
    if (val === craftCatalog.SKIP_VALUE) return "跳过此台（不制造）";
    return val;
  }

  function startScanCraft() {
    function launchScan() {
      try {
        var spath = util.dataPath("scan-craft.flag");
        files.write(spath, String(Date.now()));
        var rpath = files.join(files.cwd(), "runner.js");
        engine = engines.execScriptFile(rpath);
        toast("正在进入游戏读取 4 个制造台列表…");
        setTimeout(refresh, 1200);
        return true;
      } catch (e) {
        logErr("启动制造列表读取失败", e);
        return false;
      }
    }

    if (isRunning()) {
      dialogs.confirm("当前任务正在运行", "读取制造列表需要先停止当前常驻任务，扫完后请重新点「立即运行」。是否继续？", function (ok) {
        if (!ok) return;
        try { engines.stopAll(); } catch (eS) { /* ignore */ }
        try { files.remove(flagPath()); } catch (eF) { /* ignore */ }
        setTimeout(launchScan, 1200);
      });
      return true;
    }
    return launchScan();
  }

  function pickStationTarget(station, onDone) {
    var scanned = craftCatalog.getStationItems(station, true);
    var wrap = ui.inflate(<scroll><vertical padding="8"/></scroll>, null, false);
    var box = wrap.getChildAt(0);
    var dlg = dialogs.build({
      title: station + " · 选择制造物品",
      customView: wrap,
      negative: "取消",
      cancelable: true
    });

    function saveChoice(val) {
      dlg.dismiss();
      if (!userConfig.setCraftTarget(station, val)) {
        toast("保存失败");
        return;
      }
      if (!cfg.craft.targets) cfg.craft.targets = {};
      cfg.craft.targets[station] = val;
      toast("已保存" + runningSuffix());
      refresh();
      if (onDone) onDone();
    }

    function addOption(label, colorHex, onClickFn) {
      var btn = ui.inflate(<button textSize="13sp" gravity="left|center_vertical" padding="10" marginBottom="4"/>, null, false);
      btn.setText(label);
      if (colorHex) {
        try { btn.setTextColor(android.graphics.Color.parseColor(colorHex)); } catch (eC) { /* ignore */ }
      }
      btn.on("click", onClickFn);
      box.addView(btn);
    }

    addOption("★ 默认（列表第一项 / 置顶）", "#2e7d32", function () { saveChoice(""); });
    addOption("⊘ 跳过此台（不补产）", "#d84315", function () { saveChoice(craftCatalog.SKIP_VALUE); });
    addOption("✎ 手动输入物品名…", "#5e35b1", function () {
      dlg.dismiss();
      setTimeout(function () {
        dialogs.rawInput("输入「" + station + "」要制造的物品名称（需与游戏内一致）", "", function (txt) {
          if (txt === null) return;
          var s = String(txt).trim();
          if (!s) { toast("未输入物品名"); return; }
          saveChoice(s);
        });
      }, 120);
    });

    if (scanned.length) {
      var tip = ui.inflate(<text textSize="12sp" textColor="#666666" padding="6"/>, null, false);
      tip.setText("以下为从游戏读取到的已解锁制造列表（共 " + scanned.length + " 项）：");
      box.addView(tip);
      for (var i = 0; i < scanned.length; i++) {
        (function (itemName) {
          addOption(itemName, null, function () { saveChoice(itemName); });
        })(scanned[i]);
      }
    } else {
      var emptyTip = ui.inflate(<text textSize="12sp" textColor="#888888" padding="8"/>, null, false);
      emptyTip.setText("尚未读取到「" + station + "」的制造列表，可先在上一页点「读取制造列表」，或点上方「手动输入物品名」。");
      box.addView(emptyTip);
    }
    dlg.show();
  }

  function openCraftConfig() {
    var cat = craftCatalog.load(true);
    var total = craftCatalog.totalCount(false);
    var targets = userConfig.getCraftTargets((cfg.craft && cfg.craft.targets) || {});

    var wrap = ui.inflate(
      <scroll>
        <vertical padding="10">
          <text textSize="12sp" textColor="#666666" marginBottom="8"/>
          <vertical/>
        </vertical>
      </scroll>, null, false);
    var inner = wrap.getChildAt(0);
    var infoTv = inner.getChildAt(0);
    var rowsBox = inner.getChildAt(1);

    infoTv.setText(total > 0
      ? ("已读取游戏制造列表：共 " + total + " 项" + (cat.updatedAt ? ("（" + fmtFinish(cat.updatedAt) + "）") : ""))
      : "尚未读取游戏制造列表，点下方「读取制造列表」会自动进特勤处采集 4 个台子的已解锁物品。");

    var dlg = dialogs.build({
      title: "制造配置",
      customView: wrap,
      positive: "关闭",
      neutral: "读取制造列表",
      cancelable: true
    }).on("neutral", function (d) {
      d.dismiss();
      startScanCraft();
    });

    for (var i = 0; i < STATION_NAMES.length; i++) {
      (function (st) {
        var curVal = targets[st] || "";
        var cnt = (cat.stations && cat.stations[st]) ? cat.stations[st].length : 0;
        var row = ui.inflate(
          <horizontal padding="6" marginBottom="4" gravity="center_vertical">
            <vertical layout_weight="1">
              <text textSize="14sp" textStyle="bold" textColor="#333333"/>
              <text textSize="12sp" textColor="#1976d2" marginTop="2"/>
            </vertical>
            <button text="选择" textSize="12sp" layout_width="64dp"/>
          </horizontal>, null, false);
        var col = row.getChildAt(0);
        col.getChildAt(0).setText(st + (cnt ? ("（" + cnt + " 项）") : ""));
        col.getChildAt(1).setText(fmtTargetLabel(curVal));
        row.getChildAt(1).on("click", function () {
          dlg.dismiss();
          setTimeout(function () {
            pickStationTarget(st, function () {
              setTimeout(openCraftConfig, 100);
            });
          }, 100);
        });
        rowsBox.addView(row);
      })(STATION_NAMES[i]);
    }
    dlg.show();
  }

  function openNotifySettings() {
    var cur = userConfig.getNotify(cfg.notify || {});
    var wrap = ui.inflate(
      <scroll>
        <vertical padding="10">
          <text text="推送渠道（三选一）" textSize="13sp" textStyle="bold" textColor="#333333"/>
          <radiogroup marginTop="4">
            <radio text="关闭推送"/>
            <radio text="企业微信（群机器人 Webhook）"/>
            <radio text="钉钉（群机器人 Webhook）"/>
            <radio text="Server酱（SendKey / 推送地址）"/>
          </radiogroup>
          <text text="Webhook 地址 / SendKey" textSize="12sp" textColor="#555555" marginTop="8"/>
          <input hint="粘贴 Webhook 地址或 Server酱 SendKey" textSize="12sp" singleLine="false"/>
          <text text="钉钉加签密钥（选填，未开启加签可留空）" textSize="12sp" textColor="#555555" marginTop="6"/>
          <input hint="SEC 开头密钥（仅钉钉加签需要）" textSize="12sp" singleLine="true"/>
          <checkbox text="制造成功时推送" marginTop="8"/>
          <checkbox text="制造失败时推送"/>
        </vertical>
      </scroll>, null, false);

    var box = wrap.getChildAt(0);
    var rg = box.getChildAt(1);
    var rNone = rg.getChildAt(0);
    var rWecom = rg.getChildAt(1);
    var rDing = rg.getChildAt(2);
    var rSc = rg.getChildAt(3);
    var urlLabel = box.getChildAt(2);
    var urlInput = box.getChildAt(3);
    var secLabel = box.getChildAt(4);
    var secInput = box.getChildAt(5);
    var cbOk = box.getChildAt(6);
    var cbFail = box.getChildAt(7);

    var ch = cur.channel || "none";
    if (ch === "wecom") rWecom.setChecked(true);
    else if (ch === "dingtalk") rDing.setChecked(true);
    else if (ch === "serverchan") rSc.setChecked(true);
    else rNone.setChecked(true);

    urlInput.setText(cur.url || "");
    secInput.setText(cur.secret || "");
    cbOk.setChecked(cur.onSuccess !== false);
    cbFail.setChecked(cur.onFail !== false);

    function currentChannel() {
      if (rWecom.isChecked()) return "wecom";
      if (rDing.isChecked()) return "dingtalk";
      if (rSc.isChecked()) return "serverchan";
      return "none";
    }

    function syncFields() {
      var c = currentChannel();
      var showUrl = (c !== "none");
      var showSec = (c === "dingtalk");
      urlLabel.setVisibility(showUrl ? 0 : 8);
      urlInput.setVisibility(showUrl ? 0 : 8);
      secLabel.setVisibility(showSec ? 0 : 8);
      secInput.setVisibility(showSec ? 0 : 8);
      if (c === "wecom") {
        urlLabel.setText("企业微信机器人 Webhook 地址");
        urlInput.setHint("https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...");
      } else if (c === "dingtalk") {
        urlLabel.setText("钉钉机器人 Webhook 地址");
        urlInput.setHint("https://oapi.dingtalk.com/robot/send?access_token=...");
      } else if (c === "serverchan") {
        urlLabel.setText("Server酱 SendKey（或完整推送地址）");
        urlInput.setHint("例如 SCTxxxxx 或 sctp1234txxxxx");
      }
    }

    rNone.on("click", syncFields);
    rWecom.on("click", syncFields);
    rDing.on("click", syncFields);
    rSc.on("click", syncFields);
    syncFields();

    function readForm() {
      return {
        channel: currentChannel(),
        url: String(urlInput.getText() || "").trim(),
        secret: String(secInput.getText() || "").trim(),
        onSuccess: cbOk.isChecked(),
        onFail: cbFail.isChecked()
      };
    }

    dialogs.build({
      title: "消息推送设置",
      customView: wrap,
      positive: "保存",
      neutral: "测试推送",
      negative: "取消",
      cancelable: true
    })
      .on("positive", function () {
        var data = readForm();
        if (data.channel !== "none" && !data.url) {
          toast("请填写 Webhook 地址或 SendKey");
          return;
        }
        if (!userConfig.setNotify(data)) {
          toast("保存失败");
          return;
        }
        cfg.notify = data;
        toast("已保存推送设置" + runningSuffix());
        refresh();
      })
      .on("neutral", function () {
        var data = readForm();
        if (data.channel === "none") {
          toast("请先选择一个推送渠道");
          return;
        }
        if (!data.url) {
          toast("请先填写 Webhook 地址或 SendKey");
          return;
        }
        toast("正在发送测试消息…");
        notify.sendAsync("【洲小工具 Lite】测试推送", "渠道：" + notify.channelLabel(data.channel) + "\n消息推送配置正常！", function (res) {
          try {
            ui.run(function () {
              toast(res && res.ok ? "测试推送成功 ✓" : ("测试推送失败：" + ((res && res.message) || "未知错误")));
            });
          } catch (eU) { /* ignore */ }
        }, data);
      })
      .show();
  }

  function openSettings() {
    var view = ui.inflate(
      <vertical padding="8">
        <checkbox text="补产总开关（收完自动重新制造）"/>
        <checkbox text="材料不足自动买（一键补齐）"/>
        <checkbox text="常驻定时轮询（到点自动收菜，仅授权一次投屏）"/>
        <checkbox text="空闲时退出游戏省电"/>
        <checkbox text="空闲时释放唤醒锁（允许锁屏省电）"/>
        <checkbox text="被拉起后自动运行"/>
      </vertical>, null, false);

    view.getChildAt(0).setChecked(cfg.craft.enabled);
    view.getChildAt(1).setChecked(cfg.craft.autoBuy);
    view.getChildAt(2).setChecked(!!(cfg.daemon && cfg.daemon.enabled));
    view.getChildAt(3).setChecked(!(cfg.daemon && cfg.daemon.homeWhenIdle === false));
    view.getChildAt(4).setChecked(!(cfg.daemon && cfg.daemon.releaseWakeLock === false));
    view.getChildAt(5).setChecked(!!cfg.ui.autoRunOnStart);

    dialogs.build({
      title: "开关设置",
      customView: view,
      positive: "保存",
      negative: "取消",
      neutral: "重置配置"
    })
      .on("positive", function () {
        userConfig.setFlag("craft", "enabled", view.getChildAt(0).isChecked());
        userConfig.setFlag("craft", "autoBuy", view.getChildAt(1).isChecked());
        userConfig.setFlag("daemon", "enabled", view.getChildAt(2).isChecked());
        userConfig.setFlag("daemon", "homeWhenIdle", view.getChildAt(3).isChecked());
        userConfig.setFlag("daemon", "releaseWakeLock", view.getChildAt(4).isChecked());
        userConfig.setFlag("ui", "autoRunOnStart", view.getChildAt(5).isChecked());

        cfg.craft.enabled = view.getChildAt(0).isChecked();
        cfg.craft.autoBuy = view.getChildAt(1).isChecked();
        if (!cfg.daemon) cfg.daemon = {};
        cfg.daemon.enabled = view.getChildAt(2).isChecked();
        cfg.daemon.homeWhenIdle = view.getChildAt(3).isChecked();
        cfg.daemon.releaseWakeLock = view.getChildAt(4).isChecked();
        cfg.ui.autoRunOnStart = view.getChildAt(5).isChecked();

        toast("已保存" + runningSuffix());
        refresh();
      })
      .on("neutral", function (dialog) {
        dialog.dismiss();
        dialogs.confirm("重置界面配置？", "将恢复为默认开关设置。", function (ok) {
          if (!ok) return;
          userConfig.reset();
          cfg.reload();
          toast("已重置" + runningSuffix());
          refresh();
        });
      })
      .show();
  }

  function clearRecords() {
    dialogs.confirm("清空制造进度记录？", "会删除 craft-state.json，下次运行将重新识别四个制造台。", function (ok) {
      if (!ok) return;
      try { files.remove(craftState.path()); } catch (e) { /* ignore */ }
      craftState.load(true);
      toast("已清空");
      refresh();
    });
  }

  function cleanShots() {
    var n = 0;
    try {
      var keep = (cfg.debug && cfg.debug.keepShots) ? cfg.debug.keepShots : 12;
      n += util.pruneDir(util.dataDir() + "/debug", keep);
      n += util.pruneDir(util.dataDir() + "/shots", keep * 2);
    } catch (e2) { /* ignore */ }
    toast("已清理 " + n + " 张截图");
  }

  function lastResult() {
    try {
      var txt = String(files.read(util.dataPath("run.log")));
      var arr = txt.split("\n");
      for (var i = arr.length - 1; i >= 0; i--) {
        if (arr[i].indexOf("===== 本轮执行") >= 0 || arr[i].indexOf("===== 执行") >= 0) {
          var m = arr[i].match(/^\[(\d+:\d+:\d+)\]/);
          return (m ? m[1] + " " : "") + (arr[i].indexOf("成功") >= 0 ? "成功" : "失败");
        }
      }
    } catch (e) { /* ignore */ }
    return "无记录";
  }

  function refresh() {
    craftState.load(true);
    var o = craftState.load();
    var acc = (o.accounts && o.accounts[SINGLE_KEY]) || {};

    var targets = userConfig.getCraftTargets((cfg.craft && cfg.craft.targets) || {});
    ui.stationList.removeAllViews();
    for (var i = 0; i < STATION_NAMES.length; i++) {
      var name = STATION_NAMES[i];
      var rec = acc[name];
      var tLabel = targets[name] ? (" · 配置: " + fmtTargetLabel(targets[name])) : "";
      var card = ui.inflate(
        <vertical padding="10" marginBottom="8" bg="#1e1e1e">
          <text textSize="16sp" textStyle="bold" textColor="#ffffff"/>
          <text textSize="13sp" textColor="#bbbbbb" marginTop="3"/>
        </vertical>, null, false);
      card.getChildAt(0).setText(name + tLabel);
      card.getChildAt(1).setText(fmtStationStatus(rec));
      if (rec && rec.finishAt && rec.finishAt <= Date.now()) {
        card.getChildAt(1).setTextColor(android.graphics.Color.parseColor("#4caf50"));
      }
      ui.stationList.addView(card);
    }

    var running = isRunning();
    ui.subtitle.setText(running ? "● 运行中 · 开源单账号版" : "○ 就绪 · 开源单账号版");
    ui.subtitle.setTextColor(android.graphics.Color.parseColor(running ? "#4caf50" : "#888888"));

    var nd = craftState.earliest(SINGLE_KEY);
    var permWarn = "";
    try {
      if (!android.provider.Settings.canDrawOverlays(context)) {
        permWarn = "\n⚠ 建议开启「显示在其他应用上层」（点「权限设置」）";
      }
    } catch (eP) { /* ignore */ }

    var nc = userConfig.getNotify(cfg.notify || {});
    var notifyDesc = (nc.channel && nc.channel !== "none") ? notify.channelLabel(nc.channel) : "关";

    ui.foot.setText(
      "补产 " + (cfg.craft.enabled ? "开" : "关") +
      " · 自动买材料 " + (cfg.craft.autoBuy ? "开" : "关") +
      " · 推送 " + notifyDesc +
      "\n下次到点: " + (nd ? fmtFinish(nd) : "无记录（将立即检查）") +
      "\n上次运行: " + lastResult() +
      permWarn
    );
  }

  function startRun(force) {
    if (isRunning()) {
      if (!force) {
        toast("已经在运行了；开关改动下一轮自动生效");
        return false;
      }
      try { engines.stopAll(); } catch (eS) { /* ignore */ }
      sleep(1500);
      try { files.remove(flagPath()); } catch (eF) { /* ignore */ }
    }
    try {
      var fpath = util.dataPath("force-run.flag");
      try {
        if (force) files.write(fpath, String(Date.now()));
        else files.remove(fpath);
      } catch (e0) { /* ignore */ }

      var path = files.join(files.cwd(), "runner.js");
      engine = engines.execScriptFile(path);
      toast(force ? "强制开始运行…" : "已启动，正在操作游戏…");
      setTimeout(refresh, 1200);
      return true;
    } catch (e) {
      logErr("启动 runner 失败", e);
      return false;
    }
  }

  function openSystemPage(action, data) {
    var me = String(context.getPackageName());
    var actions = [];
    if (action) actions.push({ a: action, d: data ? ("package:" + me) : null });
    actions.push({ a: "android.settings.APPLICATION_DETAILS_SETTINGS", d: "package:" + me });

    for (var i = 0; i < actions.length; i++) {
      try {
        var it = new android.content.Intent(actions[i].a);
        if (actions[i].d) it.setData(android.net.Uri.parse(actions[i].d));
        it.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(it);
        return true;
      } catch (e) { /* ignore */ }
    }
    return false;
  }

  function openPermissions() {
    var overlay = false;
    try { overlay = android.provider.Settings.canDrawOverlays(context); } catch (e) { overlay = false; }
    var a11yOk = false;
    try { a11yOk = !!auto.service; } catch (e2) { a11yOk = false; }

    dialogs.build({
      title: "权限设置",
      content:
        "显示在其他应用上层: " + (overlay ? "已允许 ✓" : "未允许 ✗") +
        "\n无障碍服务: " + (a11yOk ? "已连接 ✓" : "未连接 ✗") +
        "\n\n使用前请先开启无障碍服务；首次点击运行会弹出屏幕录制授权，选择「立即开始」即可。",
      positive: "去开启悬浮窗",
      neutral: "无障碍设置",
      negative: "关闭"
    })
      .on("positive", function () {
        if (!openSystemPage("android.settings.action.MANAGE_OVERLAY_PERMISSION", true)) {
          toast("请手动：设置 → 应用 → 洲小工具 Lite → 显示在其他应用上层");
        }
        setTimeout(refresh, 1500);
      })
      .on("neutral", function () {
        if (!openSystemPage("android.settings.ACCESSIBILITY_SETTINGS", false)) {
          toast("请手动：设置 → 无障碍 → 已下载的应用 → 洲小工具 Lite");
        }
      })
      .on("negative", function (d) { d.dismiss(); })
      .show();
  }

  ui.btnRun.on("click", function () {
    if (isDueNow()) {
      startRun(false);
      return;
    }

    var nd = craftState.earliest(SINGLE_KEY);
    dialogs.build({
      title: "制造台尚未到点",
      content:
        "预计下次到点: " + (nd ? fmtFinish(nd) : "无") + "\n\n" +
        "「进常驻等待」= 现在启动并完成投屏授权，到点自动收菜\n" +
        "「强制跑一轮」= 跳过时间判断，立刻检查特勤处",
      positive: "进常驻等待",
      neutral: "强制跑一轮",
      negative: "取消"
    })
      .on("positive", function () { startRun(false); })
      .on("neutral", function () { startRun(true); })
      .on("negative", function (d) { d.dismiss(); })
      .show();
  });

  ui.btnStop.on("click", function () {
    try { engines.stopAll(); } catch (e) { /* ignore */ }
    try { files.remove(flagPath()); } catch (e2) { /* ignore */ }
    toast("已停止");
    setTimeout(refresh, 600);
  });

  ui.btnRefresh.on("click", refresh);
  ui.btnCraftCfg.on("click", openCraftConfig);
  ui.btnNotify.on("click", openNotifySettings);
  ui.btnSettings.on("click", openSettings);
  ui.btnPerm.on("click", openPermissions);
  ui.btnClean.on("click", cleanShots);
  ui.btnClear.on("click", clearRecords);

  ui.btnLog.on("click", function () {
    var p = util.dataPath("run.log");
    var txt;
    try { txt = String(files.read(p)); } catch (e) { txt = "(暂无日志: " + p + ")"; }
    var arr = txt.split("\n");
    var tail = arr.slice(Math.max(0, arr.length - 120)).join("\n");
    dialogs.build({
      title: "运行日志",
      content: tail,
      positive: "关闭",
      cancelable: true
    }).show();
  });

  ui.btnProInfo.on("click", function () {
    dialogs.build({
      title: COMMUNITY_INFO.title,
      content: COMMUNITY_INFO.content,
      positive: "知道了",
      cancelable: true
    }).show();
  });

  setInterval(refresh, 5000);
  refresh();

  if (cfg.ui && cfg.ui.autoRunOnStart) {
    setTimeout(function () {
      if (isRunning()) return;
      if (cfg.daemon && cfg.daemon.enabled) {
        startRun(false);
        return;
      }
      if (isDueNow()) startRun(false);
    }, 1500);
  }
} catch (e) {
  logErr("界面初始化失败", e);
}
