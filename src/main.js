const { app, BrowserWindow, ipcMain, desktopCapturer, session, dialog, shell } = require("electron");
const path = require("path");
const fs = require("fs/promises");
const { spawn } = require("child_process");

const ffmpegPath = require("ffmpeg-static").replace("app.asar", "app.asar.unpacked");

let win;
let capture = { sourceId: null, systemAudio: false };
let rec = null; // 録画中のファイル { id, file: FileHandle }
let converting = null; // MP4 変換中の { proc, done }
let quitting = false;

// 未保存の録画の置き場所。MP4 として保存できるか、利用者が削除するまで消さない
const recDir = () => path.join(app.getPath("userData"), "recordings");
const ID = /^rec-\d+\.webm$/;
function recPath(id) {
  if (!ID.test(id)) throw new Error("録画の指定が正しくありません");
  return path.join(recDir(), id);
}
const startedAt = id => new Date(Number(id.match(/\d+/)[0]));

function createWindow() {
  win = new BrowserWindow({
    width: 760,
    height: 720,
    title: "画面録画",
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false },
  });
  win.on("close", e => {
    if (quitting || (!rec && !converting)) return;
    e.preventDefault();
    const choice = dialog.showMessageBoxSync(win, {
      type: "warning",
      message: rec ? "録画中です。録画を終了して閉じますか？" : "MP4 に変換中です。中止して閉じますか？",
      detail: "録画は残ります。次に起動したとき「未保存の録画」から保存できます。",
      buttons: ["閉じる", "続ける"],
      defaultId: 1,
      cancelId: 1,
    });
    if (choice !== 0) return;
    quitting = true;
    // 変換を止め、作りかけのファイルが片付いてから閉じる
    const done = converting?.done;
    converting?.proc.kill();
    Promise.resolve(done).finally(() => win.close());
  });
  win.loadFile(path.join(__dirname, "index.html"));
}

// 二重に起動すると、もう一方が録画中のファイルを「未保存」として扱ってしまう
if (!app.requestSingleInstanceLock()) app.exit();
app.on("second-instance", () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(() => {
  // getDisplayMedia() を、画面で選んだソースとシステム音声(loopback)で自動応答する
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ["screen", "window"] });
      const src = sources.find(s => s.id === capture.sourceId) || sources[0];
      callback(capture.systemAudio ? { video: src, audio: "loopback" } : { video: src });
    } catch {
      callback({});
    }
  });
  createWindow();
});

app.on("window-all-closed", () => app.quit());

ipcMain.handle("list-sources", async () => {
  const sources = await desktopCapturer.getSources({
    types: ["screen", "window"],
    thumbnailSize: { width: 320, height: 180 },
  });
  return sources.map(s => ({ id: s.id, name: s.name, thumbnail: s.thumbnail.toDataURL() }));
});

ipcMain.handle("set-capture", (_e, opts) => { capture = opts; });

// 録画データは WebM としてディスクに逐次書き出し、停止後に MP4 へ変換する
ipcMain.handle("rec-start", async () => {
  await fs.mkdir(recDir(), { recursive: true });
  const id = `rec-${Date.now()}.webm`;
  rec = { id, file: await fs.open(recPath(id), "wx") };
});

ipcMain.handle("rec-chunk", (_e, buf) => rec.file.appendFile(Buffer.from(buf)));

// 録画ファイルを閉じて id を返す。中身が空なら消して null を返す
ipcMain.handle("rec-stop", async () => {
  if (!rec) return null;
  const { id, file } = rec;
  rec = null;
  await file.close();
  if ((await fs.stat(recPath(id))).size) return id;
  await fs.rm(recPath(id), { force: true });
  return null;
});

ipcMain.handle("rec-list", async () => {
  const names = await fs.readdir(recDir()).catch(() => []);
  const list = [];
  for (const id of names.filter(n => ID.test(n) && n !== rec?.id).sort().reverse()) {
    const { size } = await fs.stat(recPath(id));
    if (size) list.push({ id, size, startedAt: startedAt(id).getTime() });
  }
  return list;
});

ipcMain.handle("rec-delete", async (_e, id) => {
  const file = recPath(id);
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    message: "この録画を削除しますか？",
    detail: `${startedAt(id).toLocaleString("ja-JP")} の録画です。削除すると元に戻せません。`,
    buttons: ["削除", "キャンセル"],
    defaultId: 1,
    cancelId: 1,
  });
  if (response !== 0) return false;
  await fs.rm(file, { force: true });
  return true;
});

function convert(input, output) {
  const args = [
    "-y", "-i", input,
    "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "160k",
    "-movflags", "+faststart",
    "-f", "mp4", output,
  ];
  const proc = spawn(ffmpegPath, args, { windowsHide: true });
  const done = new Promise((resolve, reject) => {
    let log = "";
    proc.stderr.on("data", c => { log = (log + c).slice(-2000); });
    proc.on("error", reject);
    proc.on("close", code => (code === 0 ? resolve() : reject(new Error(log))));
  });
  return { proc, done };
}

ipcMain.handle("rec-save", async (_e, id) => {
  const input = recPath(id);
  const d = startedAt(id), p = n => String(n).padStart(2, "0");
  const name = `recording-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.mp4`;
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: "録画を保存",
    defaultPath: path.join(app.getPath("videos"), name),
    filters: [{ name: "MP4 動画", extensions: ["mp4"] }],
  });
  if (canceled || !filePath) return { canceled: true };

  // 途中で失敗しても上書き先の動画を壊さないよう、別名で作ってから置き換える
  const part = `${filePath}.${Date.now()}.part`;
  const { proc, done } = convert(input, part);
  const saving = done.then(() => fs.rename(part, filePath)).then(
    async () => {
      await fs.rm(input, { force: true }).catch(() => {});
      return { path: filePath };
    },
    async e => {
      await fs.rm(part, { force: true }).catch(() => {});
      return { error: e.message };
    },
  );
  converting = { proc, done: saving };
  try { return await saving; } finally { converting = null; }
});

ipcMain.handle("show-in-folder", (_e, p) => shell.showItemInFolder(p));
