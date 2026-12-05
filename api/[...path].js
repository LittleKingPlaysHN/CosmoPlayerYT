import { handleApi } from "../server/index.js";

export default async function handler(req, res) {
  try {
    await handleApi(req, res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
    }
    res.end(JSON.stringify({ error: "Server error" }));
  }
}
