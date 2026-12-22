"""Adds the code and the game to the APK that aapt2 made (manifest and resources).

python -I tools/android/pack_apk.py <base.apk> <classes.dex> <web build dir> <out.apk>

The game goes under assets/www. Files that are already compressed (models, textures, sound, images, fonts, sky light)
are stored as they are, so the app reads them straight out of the APK; text and the WebAssembly are deflated. The
web build's other pages (the landing page, model viewer and stadium viewer) and the viewer's studio light stay out:
the app opens phone.html.
"""
import os
import shutil
import sys
import zipfile

base, dex, web, out = sys.argv[1:5]
SKIP = {'index.html', 'viewer.html', 'stadium.html'}
SKIP_PREFIX = ('env/studio_',)
STORED = {'.glb', '.ktx2', '.mp3', '.png', '.jpg', '.jpeg', '.hdr', '.ttf', '.woff2'}

shutil.copyfile(base, out)
count = size = 0
with zipfile.ZipFile(out, 'a') as z:
    z.write(dex, 'classes.dex', compress_type=zipfile.ZIP_DEFLATED)
    for root, dirs, files in os.walk(web):
        dirs.sort()
        for name in sorted(files):
            path = os.path.join(root, name)
            rel = os.path.relpath(path, web).replace(os.sep, '/')
            if rel in SKIP or rel.startswith(SKIP_PREFIX):
                continue
            stored = os.path.splitext(name)[1].lower() in STORED
            z.write(path, 'assets/www/' + rel, compress_type=zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED)
            count += 1
            size += os.path.getsize(path)
if not count or not os.path.exists(os.path.join(web, 'phone.html')):
    sys.exit(f'no game in {web}: build it first (pnpm build)')
print(f'  {count} game files, {size / 1048576:.1f} MB')
