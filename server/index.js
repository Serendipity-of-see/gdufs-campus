import { createServer } from 'node:http';
import sirv from 'sirv';
import { createFeedback, feedbackDir } from './feedback.js';

const feedback = createFeedback();
const assets = sirv('dist', { etag: true });
const server = createServer({ requestTimeout: 90000 }, (req, res) => {
  feedback(req, res, () => {
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
    assets(req, res);
  });
});
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
server.listen(port, host, () => {
  console.log(`校园地图 http://${host}:${port}/\n反馈保存至 ${feedbackDir}`);
});
