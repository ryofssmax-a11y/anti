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

# 2. 録画 → 一時停止 → 再開 → 停止 → MP4 保存（擬似マイク使用）
NODE_PATH=$(npm root -g) timeout 150 xvfb-run -a node e2e.js . out.mp4

# 3. 出力の中身
node_modules/ffmpeg-static/ffmpeg -hide_banner -i out.mp4 -af volumedetect -f null - 2>&1 | grep -E 'Duration|Stream|max_volume'
cd "$R"
```

合格の条件：`保存しました` と出る。長さが約5秒（一時停止の1秒は含まない）。Video が h264、Audio が aac で、音量が無音でない。

`redirector.gvt1.com` への接続が拒否されたという表示は、結果に影響しない。

画面や操作を変えた場合は、その操作を下のスクリプトに足し、スクリーンショットも見て確認する。

```js
// usage: xvfb-run -a node e2e.js <app dir with node_modules> <out.mp4>
const { _electron } = require("playwright");
const path = require("path");
(async () => {
  const [dir, out] = process.argv.slice(2).map(p => path.resolve(p));
  const app = await _electron.launch({
    executablePath: require(path.join(dir, "node_modules/electron")),
    args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", dir],
  });
  try {
    await app.evaluate(({ dialog }, out) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: out }); }, out);
    const page = await app.firstWindow();
    await page.waitForSelector(".src");
    await page.uncheck("#optSystem");
    await page.check("#optMic");
    await page.click("#start");
    await page.waitForTimeout(3000);
    await page.click("#pause"); await page.waitForTimeout(1000); await page.click("#pause");
    await page.waitForTimeout(2000);
    await page.click("#stop", { timeout: 5000 });
    await page.waitForFunction(() => /保存しました|失敗|キャンセル/.test(document.querySelector("#msg").textContent), null, { timeout: 60000 });
    const msg = await page.textContent("#msg");
    console.log(msg);
    if (!msg.startsWith("保存しました")) process.exitCode = 1;
  } finally { await app.close(); }
})().catch(e => { console.error(e.message); process.exit(1); });
```

## ここでは確認できないこと（「未確認」と書く）

- システム音声（Windows の loopback）の録音
- Windows 実機での画面・ウィンドウ選択、保存ダイアログ、「フォルダを開く」
- インストーラーの作成と導入。`.github/workflows/build.yml` は `main` と `claude/**` への push か手動実行で動く（作成の確認のみ）
