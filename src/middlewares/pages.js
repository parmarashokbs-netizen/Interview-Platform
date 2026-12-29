import { fileURLToPath } from 'node:url';
import express from 'express';

const PUBLIC = fileURLToPath(new URL('../../public', import.meta.url));

export const publicFiles = express.static(PUBLIC);

/** Every page is index.html: public/app.js reads the address and shows the right one. */
export function pages(req, res, next) {
  // Only a visit in a browser asks for HTML. A missing file or a wrong API path must stay a 404.
  const isVisit = req.method === 'GET' && req.get('Accept')?.includes('text/html') && !/^\/api(\/|$)/i.test(req.path);
  if (isVisit) res.sendFile('index.html', { root: PUBLIC });
  else next();
}
