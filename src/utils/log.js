/** One JSON object per line. Never pass passwords, tokens, emails, resume text or answers. */
export function log(level, event, fields = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), level, event, ...fields }));
}
