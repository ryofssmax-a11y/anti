// 録画をHTTPで操作するローカル専用サーバー（127.0.0.1のみ、トークン必須）
// 例: curl -H "X-Token: <token>" -X POST http://127.0.0.1:47800/start
const http = require("http");
const crypto = require("crypto");

const ACTIONS = { start: "start", pause: "pause", stop: "stop" };

function startRemoteControl(win, { host = "127.0.0.1", port = 47800, token = crypto.randomBytes(16).toString("hex") } = {}) {
  const run = id => win.webContents.executeJavaScript(
    `(()=>{const b=document.getElementById(${JSON.stringify(id)});if(!b||b.disabled)return false;b.click();return true})()`);
  const state = () => win.webContents.executeJavaScript(
    `({recording:!document.getElementById("stop").disabled,timer:document.getElementById("timer").textContent})`);

  const server = http.createServer(async (req, res) => {
    const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
    const given = Buffer.from(String(req.headers["x-token"] || ""));
    const want = Buffer.from(token);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return send(401, { error: "unauthorized" });
    try {
      const name = req.url.replace(/^\//, "");
      if (req.method === "GET" && name === "status") return send(200, await state());
      if (req.method === "POST" && ACTIONS[name]) return send(200, { ok: await run(ACTIONS[name]) });
      send(404, { error: "not found" });
    } catch (e) { send(500, { error: e.message }); }
  });
  server.listen(port, host);
  console.log(`remote-control: http://${host}:${port}  token=${token}`);
  return { server, token, port };
}

module.exports = { startRemoteControl };
