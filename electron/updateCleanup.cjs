// Nettoyage du dossier ou la mise a jour automatique telecharge l'installateur.
//
// Sans ce menage, chaque installateur telecharge restait dans le dossier
// temporaire de Windows (jusqu'a 567 Mo pour la 1.3.0 qui embarquait l'IA).
//
// Securite des donnees : ce module ne touche QUE le dossier « Stockat-maj » du
// dossier temporaire, et dans ce dossier seulement les installateurs
// (Stockat-*.exe et leurs telechargements partiels .part). Les donnees de la
// boutique sont ailleurs (%AppData%\Le Comptoir) et ne sont jamais visees.
const fs = require("fs");
const path = require("path");

// Only installer files produced by the updater: "Stockat-1.3.1-Setup-x64.exe" and its ".part".
const INSTALLER_NAME = /^Stockat-[\w.-]+\.exe(\.part)?$/i;

/**
 * Deletes the installers left in the update folder, except `keep` (the one just
 * downloaded and waiting to be run). Never recursive, never follows links, never
 * throws: a file still locked (installer running) is simply left for next time.
 * Returns the names actually deleted.
 */
function cleanOldInstallers(folder, keep = null) {
  const removed = [];
  // Refuse anything that is not the updater's own folder, so a wrong argument can never wipe another place.
  if (path.basename(folder) !== "Stockat-maj") return removed;
  let entries;
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return removed; // Folder absent: nothing to clean.
  }
  const keepName = keep ? path.basename(keep).toLowerCase() : null;
  for (const entry of entries) {
    if (!entry.isFile() || !INSTALLER_NAME.test(entry.name)) continue;
    if (keepName && entry.name.toLowerCase() === keepName) continue;
    try {
      fs.unlinkSync(path.join(folder, entry.name));
      removed.push(entry.name);
    } catch {
      // Locked by a running installer or by an antivirus scan: try again at the next start.
    }
  }
  return removed;
}

module.exports = { cleanOldInstallers, INSTALLER_NAME };
