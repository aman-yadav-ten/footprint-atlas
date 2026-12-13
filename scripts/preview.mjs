import { createServer } from "node:http";
import worker from "../dist/server/index.js";

createServer(async (request, response) => {
  try {
    const origin = "http://" + request.headers.host;
    const data = { method: request.method, headers: request.headers };
    if (!["GET", "HEAD"].includes(request.method)) {
      data.body = request;
      data.duplex = "half";
    }
    const result = await worker.fetch(new Request(new URL(request.url, origin), data), process.env);
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    response.writeHead(500);
    response.end("Preview unavailable.");
  }
}).listen(8741, "127.0.0.1", () => console.log("http://127.0.0.1:8741"));
