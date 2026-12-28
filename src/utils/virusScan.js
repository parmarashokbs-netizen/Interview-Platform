import { connect } from 'node:net';
import { env } from './env.js';

/**
 * Asks ClamAV about a file. Returns true if it is clean and false if it is infected.
 * Throws on anything else, so an unclear reply never counts as clean.
 */
export async function isClean(file) {
  const reply = await new Promise((resolve, reject) => {
    const socket = connect(env.CLAMAV_PORT, env.CLAMAV_HOST);
    const chunks = [];
    const timer = setTimeout(() => socket.destroy(new Error('ClamAV took too long')), 60_000);
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('error', reject);
    socket.on('close', () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks).toString().replace(/\0/g, '').trim());
    });
    // INSTREAM: each chunk follows its 4-byte length, and a zero length ends the file.
    const length = Buffer.alloc(4);
    length.writeUInt32BE(file.length);
    socket.write(Buffer.concat([Buffer.from('zINSTREAM\0'), length, file, Buffer.alloc(4)]));
  });
  if (reply === 'stream: OK') return true;
  if (/^stream: .+ FOUND$/.test(reply)) return false;
  throw new Error(`Unexpected ClamAV reply: ${reply.slice(0, 100)}`);
}
