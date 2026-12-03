// Index des photos deja copiees dans les dossiers de sauvegarde.
const fs = require("fs");
const path = require("path");

/**
 * Photo ids (file "<id>.jpg") present in EVERY backup folder: the main one
 * first, then the external copy. A photo missing from one folder (e.g. a USB
 * folder chosen after the photos were taken) is left out, so it gets copied
 * again. An external folder whose drive is unplugged is ignored, so photos are
 * not re-sent after every change while the key is away.
 * @param {string[]} dirs photo folders, main folder first
 * @returns {string[]}
 */
function commonPhotoIds(dirs) {
  let common = null;
  for (const dir of dirs) {
    if (common !== null && !fs.existsSync(path.dirname(dir))) continue;
    let ids = [];
    try {
      ids = fs
        .readdirSync(dir)
        .filter((name) => name.endsWith(".jpg"))
        .map((name) => name.slice(0, -4));
    } catch {
      ids = [];
    }
    common = common === null ? new Set(ids) : new Set(ids.filter((id) => common.has(id)));
  }
  return [...(common ?? [])];
}

module.exports = { commonPhotoIds };
