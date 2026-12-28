// Runs in its own process (see utils/readPdf.js), because the PDF comes from a stranger.
import { buffer } from 'node:stream/consumers';
import { extractLinks, extractText, getDocumentProxy } from 'unpdf';

const maxPages = Number(process.argv[2]);
const pdf = await getDocumentProxy(new Uint8Array(await buffer(process.stdin)));
const pages = Array.from({ length: Math.min(maxPages, pdf.numPages) }, (_, i) => i + 1);
const { text } = await extractText(pdf, { pages });
const { links } = await extractLinks(pdf, { pages });
process.stdout.write(JSON.stringify({ text: text.join('\n'), links: links.flat() }));
