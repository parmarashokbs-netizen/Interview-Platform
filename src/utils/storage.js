import { AwsClient } from 'aws4fetch';
import { DOWNLOAD_LINK_SECONDS } from '../constants.js';
import { env } from './env.js';

const client = new AwsClient({
  accessKeyId: env.S3_ACCESS_KEY_ID,
  secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  region: env.S3_REGION,
  service: 's3',
  retries: 2,
});

const urlOf = (key) => `${env.S3_ENDPOINT.replace(/\/+$/, '')}/${env.S3_BUCKET}/${key}`;

async function request(method, key, options) {
  const res = await client.fetch(urlOf(key), { method, signal: AbortSignal.timeout(20_000), ...options });
  // Deleting a file that is already gone is fine.
  if (!res.ok && !(method === 'DELETE' && res.status === 404)) {
    throw new Error(`Storage replied ${res.status} to ${method}`);
  }
  return res;
}

export const putPdf = (key, body) =>
  request('PUT', key, { body, headers: { 'Content-Type': 'application/pdf' } });

export const getFile = async (key) => Buffer.from(await (await request('GET', key)).arrayBuffer());

export const deleteFile = (key) => request('DELETE', key);

/** A private link that downloads the file and stops working after 5 minutes. */
export async function downloadUrl(key) {
  const url = new URL(urlOf(key));
  url.searchParams.set('X-Amz-Expires', String(DOWNLOAD_LINK_SECONDS));
  url.searchParams.set('response-content-disposition', 'attachment; filename="resume.pdf"');
  return (await client.sign(url, { aws: { signQuery: true } })).url;
}
