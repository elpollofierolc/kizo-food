import app from "./app";
import { serveStatic } from "hono/bun";
const port = Number(process.env.PORT || 3000);
app.use("/*", serveStatic({ root:"./public", rewriteRequestPath: path => path === "/" ? "/index.html" : path }));
export default { port, hostname:"0.0.0.0", fetch:app.fetch };
