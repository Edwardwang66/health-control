/* 百岁陪伴 — 本地健康提醒原型
 * 五个维度：声音频率 / 温度 / 心态 / 情绪 / 生活微习惯
 * 全部数据存在浏览器 localStorage，不上传任何服务器。 */

const STORE_KEY = "centenarian_companion_v1";
const todayKey = () => new Date().toISOString().slice(0, 10);

function loadStore() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; }
  catch { return {}; }
}
function saveStore(s) { localStorage.setItem(STORE_KEY, JSON.stringify(s)); }
function today() {
  const s = loadStore();
  s[todayKey()] = s[todayKey()] || { habits: {}, moods: [], mind: [], temp: [], sound: [] };
  return s;
}
function commit(mutator) {
  const s = today();
  mutator(s[todayKey()], s);
  saveStore(s);
  renderScore();
}

const $ = (id) => document.getElementById(id);
const setAdvice = (el, text, cls = "") => { el.textContent = text; el.className = "advice " + cls; };

/* ---------------- 1. 声音频率 ---------------- */
let audioCtx, analyser, micStream, rafId;
const soundViz = $("soundViz").getContext("2d");

async function startSound() {
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    setAdvice($("soundAdvice"), "无法访问麦克风：" + e.message + "（请用 https 或 localhost 打开，并允许麦克风权限）", "warn");
    return;
  }
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const src = audioCtx.createMediaStreamSource(micStream);
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 2048;
  src.connect(analyser);
  $("soundStart").disabled = true;
  $("soundStop").disabled = false;
  loopSound();
}

function loopSound() {
  const freqData = new Uint8Array(analyser.frequencyBinCount);
  const timeData = new Uint8Array(analyser.fftSize);
  analyser.getByteFrequencyData(freqData);
  analyser.getByteTimeDomainData(timeData);

  // 近似响度（RMS -> 粗略 dB）
  let sum = 0;
  for (const v of timeData) { const n = (v - 128) / 128; sum += n * n; }
  const rms = Math.sqrt(sum / timeData.length);
  const db = Math.round(20 * Math.log10(rms + 1e-6) + 90); // 偏移到正区间，仅供相对参考

  // 主频
  let maxV = 0, maxI = 0;
  for (let i = 1; i < freqData.length; i++) if (freqData[i] > maxV) { maxV = freqData[i]; maxI = i; }
  const freq = Math.round(maxI * audioCtx.sampleRate / analyser.fftSize);

  $("soundLevel").textContent = db;
  $("soundFreq").textContent = maxV > 20 ? freq : "--";

  // 可视化
  soundViz.clearRect(0, 0, 320, 60);
  soundViz.fillStyle = "#4cc9a4";
  const bars = 64;
  for (let i = 0; i < bars; i++) {
    const h = (freqData[i] / 255) * 60;
    soundViz.fillRect(i * 5, 60 - h, 4, h);
  }

  if (db > 78) setAdvice($("soundAdvice"), "环境偏吵（约 " + db + " dB）。长时间噪声会升高皮质醇，戴个耳塞或换个安静角落吧。", "warn");
  else setAdvice($("soundAdvice"), "声音环境平稳，适合专注与放松。", "good");

  rafId = requestAnimationFrame(loopSound);
}

function stopSound() {
  cancelAnimationFrame(rafId);
  if (micStream) micStream.getTracks().forEach(t => t.stop());
  if (audioCtx) audioCtx.close();
  $("soundStart").disabled = false;
  $("soundStop").disabled = true;
  const db = parseInt($("soundLevel").textContent) || 0;
  commit(d => d.sound.push({ t: Date.now(), db }));
}

$("soundStart").onclick = startSound;
$("soundStop").onclick = stopSound;

/* ---------------- 2. 温度 ---------------- */
$("tempSave").onclick = () => {
  const body = parseFloat($("bodyTemp").value);
  const env = parseFloat($("envTemp").value);
  let msg = [], cls = "good";
  if (!isNaN(body)) {
    if (body < 36.0) { msg.push("体温偏低，注意保暖、补充热食。"); cls = "warn"; }
    else if (body > 37.3) { msg.push("体温偏高，可能发热，多休息多喝水，必要时就医。"); cls = "warn"; }
    else msg.push("体温正常 ✔");
  }
  if (!isNaN(env)) {
    if (env < 18) { msg.push("环境偏冷（<18℃），加件衣服。"); cls = "warn"; }
    else if (env > 28) { msg.push("环境偏热（>28℃），注意通风补水。"); cls = "warn"; }
    else msg.push("环境温度舒适。");
  }
  if (!msg.length) { setAdvice($("tempAdvice"), "请至少填写一个温度。", "warn"); return; }
  commit(d => d.temp.push({ t: Date.now(), body, env }));
  setAdvice($("tempAdvice"), msg.join(" "), cls);
};

/* ---------------- 3. 心态 ---------------- */
const PROMPTS = [
  "今天有什么让你心存感激的小事？",
  "此刻身体哪个部位最紧张？能放松它吗？",
  "如果以100岁的自己回看今天，会给什么建议？",
  "你今天为未来的健康做了哪一件事？",
  "现在最想放下的一个念头是什么？",
  "有没有一件被你拖延、其实5分钟就能做完的事？",
  "今天你对自己说过的最温柔的一句话是？",
];
function newPrompt() { $("mindPrompt").textContent = PROMPTS[Math.floor(Math.random() * PROMPTS.length)]; }
$("mindNew").onclick = newPrompt;
$("mindSave").onclick = () => {
  const text = $("mindInput").value.trim();
  if (!text) { setAdvice($("mindAdvice"), "写一点点也好。", "warn"); return; }
  commit(d => d.mind.push({ t: Date.now(), q: $("mindPrompt").textContent, a: text }));
  $("mindInput").value = "";
  setAdvice($("mindAdvice"), "已记录。给自己这一刻的停顿，本身就是养生。", "good");
};

/* ---------------- 4. 情绪 ---------------- */
const MOODS = [
  { e: "😄", n: "很好", v: 5 },
  { e: "🙂", n: "还行", v: 4 },
  { e: "😐", n: "一般", v: 3 },
  { e: "😟", n: "低落", v: 2 },
  { e: "😣", n: "很糟", v: 1 },
];
function renderMoods() {
  const g = $("moodGrid");
  g.innerHTML = "";
  MOODS.forEach(m => {
    const b = document.createElement("button");
    b.textContent = m.e;
    b.title = m.n;
    b.onclick = () => {
      commit(d => d.moods.push({ t: Date.now(), v: m.v }));
      [...g.children].forEach(c => c.classList.remove("sel"));
      b.classList.add("sel");
      const txt = m.v >= 4 ? "保持这份好状态，记得分享给身边的人。"
        : m.v === 3 ? "平稳也很好。要不要起身走两步、晒会儿太阳？"
        : "看见自己的低落已经很棒。深呼吸4秒、停4秒、呼6秒，重复三次试试。";
      setAdvice($("moodAdvice"), txt, m.v >= 4 ? "good" : "warn");
      drawMoodTrend();
    };
    g.appendChild(b);
  });
}
function drawMoodTrend() {
  const ctx = $("moodTrend").getContext("2d");
  ctx.clearRect(0, 0, 320, 70);
  const s = loadStore();
  const days = Object.keys(s).sort().slice(-7);
  const pts = days.map(d => {
    const ms = (s[d].moods || []).map(x => x.v);
    return ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : null;
  });
  ctx.strokeStyle = "#5b8def"; ctx.lineWidth = 2; ctx.beginPath();
  let started = false;
  pts.forEach((p, i) => {
    if (p == null) return;
    const x = 10 + i * (300 / 6);
    const y = 60 - (p - 1) * (50 / 4);
    if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    ctx.fillStyle = "#5b8def"; ctx.fillRect(x - 2, y - 2, 4, 4);
  });
  ctx.stroke();
}

/* ---------------- 5. 生活微习惯 ---------------- */
const HABITS = [
  { id: "water", t: "💧 喝够 8 杯水" },
  { id: "stand", t: "🚶 每小时起身活动" },
  { id: "breathe", t: "🌬️ 一次深呼吸练习" },
  { id: "sun", t: "☀️ 晒 10 分钟太阳" },
  { id: "sleep", t: "🌙 23:00 前准备入睡" },
  { id: "veg", t: "🥗 吃一份蔬果" },
];
function renderHabits() {
  const list = $("habitList");
  list.innerHTML = "";
  const d = today()[todayKey()];
  HABITS.forEach(h => {
    const li = document.createElement("li");
    const done = !!d.habits[h.id];
    li.className = done ? "done" : "";
    li.innerHTML = `<input type="checkbox" ${done ? "checked" : ""}/> <span>${h.t}</span>`;
    li.onclick = (ev) => {
      if (ev.target.tagName !== "INPUT") li.querySelector("input").checked = !li.querySelector("input").checked;
      const checked = li.querySelector("input").checked;
      commit(dd => { dd.habits[h.id] = checked; });
      li.className = checked ? "done" : "";
      const total = HABITS.filter(x => today()[todayKey()].habits[x.id]).length;
      setAdvice($("habitAdvice"),
        total === HABITS.length ? "全部完成！这就是长寿体质的复利。" : `已完成 ${total}/${HABITS.length}，继续加油。`,
        total === HABITS.length ? "good" : "");
    };
    list.appendChild(li);
  });
}

/* ---------------- 今日健康分 ---------------- */
function renderScore() {
  const d = today()[todayKey()];
  let score = 0;
  // 微习惯 50 分
  score += (HABITS.filter(h => d.habits[h.id]).length / HABITS.length) * 50;
  // 情绪 20 分（取今天平均）
  if (d.moods.length) {
    const avg = d.moods.reduce((a, b) => a + b.v, 0) / d.moods.length;
    score += (avg / 5) * 20;
  }
  // 心态记录 15 分
  if (d.mind.length) score += 15;
  // 温度记录 10 分
  if (d.temp.length) score += 10;
  // 声音监测 5 分
  if (d.sound.length) score += 5;
  score = Math.round(score);
  $("todayScore").textContent = score;
  $(".score-ring") ? null : null;
  document.querySelector(".score-ring").style.setProperty("--p", score + "%");
}

/* ---------------- 提醒引擎 ---------------- */
let remindTimer = null;
const NUDGES = [
  "起身伸个懒腰，给身体一点流动。",
  "喝一口水了吗？",
  "深呼吸三次：吸4秒 · 停4秒 · 呼6秒。",
  "看看远处放松眼睛，20-20-20 法则。",
  "现在的情绪如何？回来记录一下吧。",
  "肩膀是不是又耸起来了？放下来。",
];
$("remindOn").onclick = async () => {
  if (Notification && Notification.permission !== "granted") {
    const p = await Notification.requestPermission();
    if (p !== "granted") { setAdvice($("remindStatus"), "未授予通知权限，将用页面内提示代替。", "warn"); }
  }
  const mins = Math.max(1, parseInt($("remindMins").value) || 60);
  if (remindTimer) clearInterval(remindTimer);
  remindTimer = setInterval(fireNudge, mins * 60 * 1000);
  setAdvice($("remindStatus"), `提醒已开启：每 ${mins} 分钟一次。`, "good");
};
$("remindOff").onclick = () => {
  if (remindTimer) clearInterval(remindTimer);
  remindTimer = null;
  setAdvice($("remindStatus"), "提醒已关闭。", "");
};
function fireNudge() {
  const msg = NUDGES[Math.floor(Math.random() * NUDGES.length)];
  if (Notification && Notification.permission === "granted") {
    new Notification("百岁陪伴 · 回归健康", { body: msg });
  } else {
    setAdvice($("remindStatus"), "提醒：" + msg, "warn");
  }
}

/* ---------------- 导出 / 清空 ---------------- */
$("exportBtn").onclick = () => {
  const blob = new Blob([JSON.stringify(loadStore(), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "health-data-" + todayKey() + ".json";
  a.click();
};
$("resetBtn").onclick = () => {
  if (confirm("确定清空所有本地数据？此操作不可恢复。")) {
    localStorage.removeItem(STORE_KEY);
    location.reload();
  }
};

/* ---------------- 初始化 ---------------- */
newPrompt();
renderMoods();
renderHabits();
drawMoodTrend();
renderScore();
