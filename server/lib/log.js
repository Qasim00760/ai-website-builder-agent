// Small structured logger. Never pass keys or message bodies to it.
const stamp = () => new Date().toISOString();
export const log = {
  info: (msg, meta) => console.log(`${stamp()} info  ${msg}`, meta ? JSON.stringify(meta) : ''),
  warn: (msg, meta) => console.warn(`${stamp()} warn  ${msg}`, meta ? JSON.stringify(meta) : ''),
  error: (msg, meta) => console.error(`${stamp()} error ${msg}`, meta ? JSON.stringify(meta) : ''),
};
