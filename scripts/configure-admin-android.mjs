import fs from 'node:fs';
import path from 'node:path';

const androidRoot = path.resolve(process.cwd(), 'android');
const manifestPath = path.join(androidRoot, 'app/src/main/AndroidManifest.xml');

if (!fs.existsSync(manifestPath)) {
  console.error(`ERROR: AndroidManifest.xml not found at ${manifestPath}`);
  process.exit(1);
}

let xml = fs.readFileSync(manifestPath, 'utf8');

if (!xml.includes('android.permission.INTERNET')) {
  xml = xml.replace(
    '</manifest>',
    '    <uses-permission android:name="android.permission.INTERNET" />\n</manifest>'
  );
}

if (!xml.includes('android:hardwareAccelerated=')) {
  xml = xml.replace(
    /<application\b/,
    '<application\n        android:hardwareAccelerated="true"'
  );
}

fs.writeFileSync(manifestPath, xml, 'utf8');

// Apply distinct Nexaura Admin dark background and launcher icons where present
const androidResRoot = path.join(androidRoot, 'app/src/main/res');
const valuesDir = path.join(androidResRoot, 'values');
if (fs.existsSync(valuesDir)) {
  fs.writeFileSync(
    path.join(valuesDir, 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0F172A</color>\n</resources>\n`,
    'utf8'
  );
}

const icon512 = path.resolve(process.cwd(), 'public/icons/admin-512x512.png');
const icon192 = path.resolve(process.cwd(), 'public/icons/admin-192x192.png');
if (fs.existsSync(icon512) && fs.existsSync(androidResRoot)) {
  const densityMap = [
    ['mipmap-mdpi', icon192],
    ['mipmap-hdpi', icon192],
    ['mipmap-xhdpi', icon192],
    ['mipmap-xxhdpi', icon512],
    ['mipmap-xxxhdpi', icon512],
  ];
  for (const [folder, src] of densityMap) {
    if (!fs.existsSync(src)) continue;
    const destDir = path.join(androidResRoot, folder);
    fs.mkdirSync(destDir, { recursive: true });
    fs.copyFileSync(src, path.join(destDir, 'ic_launcher.png'));
    fs.copyFileSync(src, path.join(destDir, 'ic_launcher_round.png'));
    fs.copyFileSync(src, path.join(destDir, 'ic_launcher_foreground.png'));
  }

  const anydpiDir = path.join(androidResRoot, 'mipmap-anydpi-v26');
  fs.mkdirSync(anydpiDir, { recursive: true });
  const adaptiveIconXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveIconXml, 'utf8');
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveIconXml, 'utf8');
}

console.log('Nexaura One Admin Android project configured successfully.');
