const Upload = require('../models/Upload');

// Returns a clean attachment list, or null if it references a file the caller
// neither uploaded nor already has on this record. Without this check, anyone could
// gain access to a file by attaching its URL to their own task.
async function checkAttachments(next, existing, userId) {
  if (!Array.isArray(next)) return null;
  const known = new Set((existing || []).map((a) => a.url));
  const clean = [];
  for (const item of next) {
    if (!item || typeof item.url !== 'string') return null;
    if (!known.has(item.url)) {
      const filename = item.url.replace(/^\/uploads\//, '');
      if (item.url !== `/uploads/${filename}`) return null;
      if (!(await Upload.exists({ filename, owner: userId }))) return null;
    }
    clean.push({ url: item.url, name: String(item.name || 'file').slice(0, 200) });
  }
  return clean;
}

module.exports = { checkAttachments };
