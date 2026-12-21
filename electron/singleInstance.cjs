const TAKEOVER_FLAGS = new Set(["--updated", "--force-run", "--takeover"]);

/** Returns true when a newly launched instance asks the running one to close safely. */
function shouldTakeover(argv = []) {
  return Array.isArray(argv) && argv.some((arg) => TAKEOVER_FLAGS.has(String(arg)));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Acquires Electron's single-instance lock. When taking over from an older instance,
 * waits while that instance drains pending requests, saves its closing backup, and exits.
 */
async function acquireSingleInstanceLockWithRetry(
  app,
  { takeover = false, retries = 24, delayMs = 500, sleepImpl = sleep } = {},
) {
  if (app.requestSingleInstanceLock()) return true;
  if (!takeover) return false;
  for (let i = 0; i < retries; i += 1) {
    await sleepImpl(delayMs);
    if (app.requestSingleInstanceLock()) return true;
  }
  return false;
}

module.exports = {
  acquireSingleInstanceLockWithRetry,
  shouldTakeover,
};
