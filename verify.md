# 確認手順

コードを変えたら実行する。Linux のコンテナで動く範囲の確認で、リポジトリには何も書き込まない
（`npm install` はコピー側で行う）。リポジトリの直下で実行する。

```sh
R=$PWD; T=$(mktemp -d); cp -r src package.json "$T"
awk '/^```js$/{f=1;next} /^```$/{f=0} f' verify.md > "$T/e2e.js"
cd "$T" && npm install --no-audit --no-fund

# 1. 構文
node --check src/main.js && node --check src/preload.js
node -e 'new Function(require("fs").readFileSync("src/index.html","utf8").match(/<script>([\s\S]*)<\/script>/)[1])'

# 2. 録画 → 一時停止 → 再開 → 停止 → MP4 保存と、録画が消えないことの確認（擬似マイク使用、並行実行）
NODE_PATH=$(npm root -g) timeout 150 xvfb-run -a node e2e.js . out.mp4

# 3. 出力の中身
node_modules/ffmpeg-static/ffmpeg -hide_banner -i out.mp4 -af volumedetect -f null - 2>&1 | grep -E 'Duration|Stream|max_volume'
cd "$R"
```

合格の条件：手順2の7項目がすべて `OK` になる。長さが約5秒（一時停止の1秒は含まない）。Video が h264、Audio が aac で、音量が無音でない。

`redirector.gvt1.com` への接続が拒否されたという表示は、結果に影響しない。

画面や操作を変えた場合は、その操作を下のスクリプトに足し、スクリーンショットも見て確認する。

```js
// usage: xvfb-run -a node e2e.js <app dir with node_modules> <out.mp4>
const { _electron } = require("playwright");
const path = require("path"), fs = require("fs"), os = require("os"), assert = require("assert");
const [dir, out] = process.argv.slice(2).map(p => path.resolve(p));

const newData = () => fs.mkdtempSync(path.join(os.tmpdir(), "rec-e2e-"));
const kept = data => { try { return fs.readdirSync(path.join(data, "recordings")); } catch { return []; } };
const mp4 = f => fs.readFileSync(f).subarray(4, 8).toString() === "ftyp";

async function open(data) {
  const app = await _electron.launch({
    executablePath: require(path.join(dir, "node_modules/electron")),
    args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--user-data-dir=${data}`, dir],
  });
  const page = await app.firstWindow();
  await page.waitForSelector(".src");
  await page.uncheck("#optSystem");
  await page.check("#optMic");
  return { app, page };
}
// file が null ならキャンセル
const saveTo = (app, file) => app.evaluate(({ dialog }, f) => {
  dialog.showSaveDialog = async () => (f ? { canceled: false, filePath: f } : { canceled: true });
}, file);
const answer = (app, n) => app.evaluate(({ dialog }, n) => {
  dialog.showMessageBox = async () => ({ response: n });
  dialog.showMessageBoxSync = () => { globalThis.asked = (globalThis.asked || 0) + 1; return n; };
}, n);
const closeWindow = app => app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows()[0].close(), 50); });
const msg = async (page, re) => {
  await page.waitForFunction(s => new RegExp(s).test(document.querySelector("#msg").textContent), re, { timeout: 20000 });
};
const record = async (page, ms) => { await page.click("#start"); await page.waitForSelector("#stop:enabled"); await page.waitForTimeout(ms); };

const tests = {
  "録画・一時停止・保存": async data => {
    const { app, page } = await open(data);
    await saveTo(app, out);
    await record(page, 3000);
    await page.click("#pause"); await page.waitForTimeout(1000); await page.click("#pause");
    await page.waitForTimeout(2000);
    await page.click("#stop");
    await msg(page, "^保存しました");
    assert(mp4(out)); assert.deepEqual(kept(data), []); assert(await page.isHidden("#unsaved"));
    await app.close();
  },
  "キャンセル → 残る → 一覧から保存・削除": async data => {
    const { app, page } = await open(data);
    const file = path.join(data, "a.mp4");
    await saveTo(app, null);
    await record(page, 1500);
    assert(await page.isDisabled("#start"));
    await page.click("#stop"); await msg(page, "キャンセル");
    assert(await page.isHidden("#openFolder"));
    await page.waitForSelector(".item"); assert.equal(kept(data).length, 1);
    await record(page, 1500);
    assert(await page.isDisabled(".item button"));
    await page.click("#stop"); await msg(page, "キャンセル");
    await page.waitForFunction(() => document.querySelectorAll(".item").length === 2);
    await page.screenshot({ path: out + ".png", fullPage: true });
    await saveTo(app, file);
    await page.click(".item >> nth=0 >> text=MP4で保存"); await msg(page, "^保存しました");
    assert(mp4(file)); assert.equal(kept(data).length, 1);
    await answer(app, 1); await page.click(".item >> text=削除"); await page.waitForTimeout(500);
    assert.equal(kept(data).length, 1);
    await answer(app, 0); await page.click(".item >> text=削除"); await msg(page, "削除しました");
    assert.deepEqual(kept(data), []);
    await app.close();
  },
  "変換の失敗 → 録画と上書き先が残る": async data => {
    fs.mkdirSync(path.join(data, "recordings"));
    fs.writeFileSync(path.join(data, "recordings/rec-1700000000000.webm"), "broken");
    const file = path.join(data, "old.mp4"); fs.writeFileSync(file, "old");
    const { app, page } = await open(data);
    await saveTo(app, file);
    await page.click("text=MP4で保存"); await msg(page, "保存できませんでした");
    assert.equal(fs.readFileSync(file, "utf8"), "old"); assert.equal(kept(data).length, 1);
    assert(!fs.readdirSync(data).some(n => n.endsWith(".part")));
    await app.close();
  },
  "録画中に閉じる → 次の起動で保存": async data => {
    let { app, page } = await open(data);
    await answer(app, 1);
    await record(page, 2500);
    await closeWindow(app); await page.waitForTimeout(800);
    assert.equal(await app.evaluate(() => globalThis.asked), 1); assert(await page.isEnabled("#stop"));
    await answer(app, 0);
    const closed = app.waitForEvent("close"); await closeWindow(app); await closed;
    ({ app, page } = await open(data));
    const file = path.join(data, "a.mp4"); await saveTo(app, file);
    await page.click("text=MP4で保存"); await msg(page, "^保存しました"); assert(mp4(file));
    await app.close();
  },
  "変換中に閉じる → 録画が残り、作りかけは消える": async data => {
    const { app, page } = await open(data);
    await record(page, 4000);
    await answer(app, 0);
    await app.evaluate(({ dialog, BrowserWindow }, filePath) => {
      dialog.showSaveDialog = async () => {
        setTimeout(() => BrowserWindow.getAllWindows()[0].close(), 100);
        return { canceled: false, filePath };
      };
    }, path.join(data, "a.mp4"));
    const closed = app.waitForEvent("close"); await page.click("#stop"); await closed;
    assert.equal(kept(data).length, 1);
    assert(!fs.readdirSync(data).some(n => /\.mp4/.test(n)));
  },
  "強制終了 → 次の起動で保存": async data => {
    let { app, page } = await open(data);
    await record(page, 3500);
    const closed = app.waitForEvent("close"); app.process().kill("SIGKILL"); await closed;
    ({ app, page } = await open(data));
    const file = path.join(data, "a.mp4"); await saveTo(app, file);
    await page.click("text=MP4で保存"); await msg(page, "^保存しました"); assert(mp4(file));
    await app.close();
  },
  "書き込み失敗 → 止めて書けた分を残す": async data => {
    const { app, page } = await open(data);
    await saveTo(app, null);
    await record(page, 2500);
    await app.evaluate(async () => {
      const f = await process.getBuiltinModule("fs/promises").open(process.execPath);
      Object.getPrototypeOf(f).appendFile = async () => { throw new Error("ENOSPC"); };
      await f.close();
    });
    await msg(page, "途中で止めました[^]*キャンセル");
    assert.equal(kept(data).length, 1);
    await app.close();
  },
};

(async () => {
  const results = await Promise.allSettled(Object.values(tests).map(async t => {
    const data = newData();
    await t(data);
    fs.rmSync(data, { recursive: true, force: true });
  }));
  Object.keys(tests).forEach((name, i) => {
    const { status, reason } = results[i];
    console.log(status === "fulfilled" ? "OK" : "NG", name, reason ? reason.stack : "");
  });
  process.exit(results.some(r => r.status === "rejected") ? 1 : 0);
})();
```

## ここでは確認できないこと（「未確認」と書く）

- システム音声（Windows の loopback）の録音
- Windows 実機での画面・ウィンドウ選択、保存ダイアログ、「フォルダを開く」
- インストーラーの作成と導入。`.github/workflows/build.yml` は `main` と `claude/**` への push か手動実行で動く（作成の確認のみ）
