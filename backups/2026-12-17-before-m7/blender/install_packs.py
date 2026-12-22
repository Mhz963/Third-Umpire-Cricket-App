"""Install MakeHuman asset packs into MPFB's user data dir (same as MPFB's 'Load pack from zip').
Usage: blender -b --python install_packs.py -- <zip> [<zip> ...]"""
import sys, zipfile, os
from bl_ext.user_default.mpfb.services.locationservice import LocationService
from bl_ext.user_default.mpfb.services.assetservice import AssetService

zips = sys.argv[sys.argv.index("--") + 1:]
data_dir = LocationService.get_user_data()
os.makedirs(data_dir, exist_ok=True)
print("MPFB user data:", data_dir)
for z in zips:
    check = AssetService.check_asset_pack_zip(z)
    if check is not None:
        print("PACK CHECK", os.path.basename(z), "->", check)
        res = AssetService.fix_and_extract_asset_pack_zip(z, data_dir)
        print("  fixed:", res)
    else:
        with zipfile.ZipFile(z) as zf:
            zf.extractall(data_dir)
        print("installed", os.path.basename(z))
AssetService.update_all_asset_lists()
print("DONE")
