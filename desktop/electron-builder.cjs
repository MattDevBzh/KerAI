const path = require('node:path');
const pkg = require('../package.json');
const signed = process.env.KERAI_SIGNED_RELEASE === '1';
const updateUrl = process.env.KERAI_UPDATE_URL;
if (updateUrl && new URL(updateUrl).protocol !== 'https:')
  throw new Error('KERAI_UPDATE_URL must use HTTPS.');
if (signed && !updateUrl) throw new Error('A signed release requires KERAI_UPDATE_URL.');

module.exports = {
  appId: 'fr.mattdevbzh.kerai',
  productName: 'KerAI',
  electronVersion: pkg.devDependencies.electron,
  directories: {
    app: path.resolve(__dirname, '../dist/desktop-app'),
    output: path.resolve(__dirname, '../releases/desktop'),
    buildResources: path.resolve(__dirname, '../resources'),
  },
  // Node/CLI workers and Playwright's runtime must be executable as real files.
  asar: false,
  npmRebuild: false,
  afterPack: require('./after-pack.cjs'),
  files: ['**/*', '!**/*.map', '!node_modules/**'],
  artifactName: 'KerAI-${version}-${os}-${arch}.${ext}',
  forceCodeSigning: signed,
  publish: updateUrl ? { provider: 'generic', url: updateUrl, channel: 'desktop' } : null,
  mac: {
    target: ['dmg', 'zip'],
    category: 'public.app-category.developer-tools',
    icon: path.resolve(__dirname, '../resources/icon.png'),
    ...(signed ? {} : { identity: '-' }),
    notarize: signed,
    hardenedRuntime: signed,
    entitlements: path.resolve(__dirname, 'entitlements.mac.plist'),
    entitlementsInherit: path.resolve(__dirname, 'entitlements.mac.plist'),
  },
  dmg: { sign: signed },
  win: {
    target: ['nsis', 'zip'],
    icon: path.resolve(__dirname, '../resources/feature-studio.ico'),
    // Cross-builds from macOS need Wine for editing PE resources. Native CI edits them normally.
    signAndEditExecutable: process.platform === 'win32' || signed,
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    shortcutName: 'KerAI',
    deleteAppDataOnUninstall: false,
  },
};
