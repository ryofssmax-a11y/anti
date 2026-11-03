# remote-control

録画を外部から操作するローカル専用HTTPサーバー。環境変数 `REMOTE_CONTROL=1` で起動時に有効化されます（既定は無効）。

```
REMOTE_CONTROL=1 npm start      # 起動ログにトークンが表示される
curl -H "X-Token: TOKEN" -X POST http://127.0.0.1:47800/start   # 録画開始
curl -H "X-Token: TOKEN" -X POST http://127.0.0.1:47800/pause   # 一時停止/再開
curl -H "X-Token: TOKEN" -X POST http://127.0.0.1:47800/stop    # 停止して保存
curl -H "X-Token: TOKEN" http://127.0.0.1:47800/status
```
`REMOTE_CONTROL_PORT` / `REMOTE_CONTROL_TOKEN` で変更可能。127.0.0.1 のみで待ち受けます。
