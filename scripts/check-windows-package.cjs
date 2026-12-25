'use strict';

const fs = require('node:fs');
const path = require('node:path');

// NSIS also stages old files below the user's TEMP directory on update.
// Leave room for the profile and temporary directory names on both moves.
module.exports = function checkWindowsPackage({ electronPlatformName, appOutDir }) {
  if (electronPlatformName !== 'win32') return;
  for (const file of fs.readdirSync(appOutDir, { recursive: true })) {
    const relative = file.split(path.sep).join('/');
    if (relative.includes('/node_modules/@capacitor/android/') || relative.length > 180) {
      throw new Error('Unsafe Windows installer path. Exclude the build dependency or shorten the path: ' + relative);
    }
  }
};
