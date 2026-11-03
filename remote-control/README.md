# remote-control

録画を外部から操作するHTTPサーバー。環境変数 `REMOTE_CONTROL=1` で起動時に有効化されます（既定は無効）。
すべてのリクエストに `X-Token` ヘッダーが必須です（トークンは起動ログに表示。`REMOTE_CONTROL_TOKEN` で固定可能）。

## 基本（同じPC内のみ）
```
REMOTE_CONTROL=1 npm start
curl -H "X-Token: TOKEN" -X POST http://127.0.0.1:47800/start   # 録画開始
curl -H "X-Token: TOKEN" -X POST http://127.0.0.1:47800/pause   # 一時停止/再開
curl -H "X-Token: TOKEN" -X POST http://127.0.0.1:47800/stop    # 停止して保存
curl -H "X-Token: TOKEN" http://127.0.0.1:47800/status
```
`REMOTE_CONTROL_PORT` でポート変更可能（既定 47800）。

## スマホなど他の端末から使う: REMOTE_CONTROL_HOST
待ち受けアドレスを `REMOTE_CONTROL_HOST` で指定します。**未指定なら 127.0.0.1（同じPCのみ）**で、従来と同じ安全な挙動です。

| 値 | 待ち受け |
|---|---|
| 未指定 / `127.0.0.1` | 同じPC内のみ |
| `0.0.0.0` | 全インターフェース（自宅LAN内から接続可能） |
| `100.x.x.x`（Tailscale の IP） | そのIPのみ（Tailscale 経由でだけ接続可能） |

```
# Windows (PowerShell)
$env:REMOTE_CONTROL="1"; $env:REMOTE_CONTROL_HOST="0.0.0.0"; npm start
# macOS / Linux
REMOTE_CONTROL=1 REMOTE_CONTROL_HOST=0.0.0.0 npm start
```

### PCのLAN IPアドレスの調べ方
- Windows: `ipconfig` → 「IPv4 アドレス」（例 192.168.1.23）
- macOS: `ipconfig getifaddr en0`
- Linux: `hostname -I`

### スマホから叩く例（`192.168.1.23` と `TOKEN` を置き換える）
SSH/Termux や、HTTPリクエストを送れるアプリ・ショートカットから:
```
curl -H "X-Token: TOKEN" -X POST http://192.168.1.23:47800/start
curl -H "X-Token: TOKEN" -X POST http://192.168.1.23:47800/pause
curl -H "X-Token: TOKEN" -X POST http://192.168.1.23:47800/stop
curl -H "X-Token: TOKEN" http://192.168.1.23:47800/status
```
Windows ファイアウォールが初回に許可を求めたら、プライベートネットワークで許可してください。

## 外出先から使う
**Tailscale 経由を推奨**します。PCとスマホの両方に Tailscale を入れ、PCの Tailscale IP（`tailscale ip -4`、100.x.x.x）を `REMOTE_CONTROL_HOST` に指定すると、そのIPだけで待ち受けます。スマホからは `http://100.x.x.x:47800/...` で操作できます。

> ⚠️ ルーターのポート開放などで **47800 をインターネットに直接公開しないでください。** 通信は暗号化されない HTTP で、トークンだけが防御です。トークンは推測されにくい長い値を使い、他人に見せないでください。

## 注意
`/stop` を実行すると、**PC側に保存ダイアログが表示され、保存の確認はPCで行う必要があります**（スマホからは保存先の確定までできません）。
