"""Build same-source panel references for conservative photo-collage search.

Production photographs and products.json are never changed. A long reference
must have a broad, sharp row/column transition and an independently bounded
product on both sides before its panels can enter the visual-only module.
The module carries the exact parent view and thumbnail identity, so a changed
catalogue cannot accidentally attach an old crop to a different photograph.
"""
import argparse
import base64
import hashlib
import io
import json
import math
from pathlib import Path, PurePosixPath
import statistics
import subprocess
import tempfile
import warnings

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
WEB = (ROOT / 'web').resolve()
TARGET = WEB / 'product-search-regions.js'
ASSETS = WEB / 'assets/search-regions'
METHOD = 'vision-foreground-v1'
DERIVATION = 'same-source-region-v1'
MAX_REGIONS = 512


def local_image(value, max_pixels=40_000_000):
    if not isinstance(value, str) or not value or '\\' in value or ':' in value or any(ord(c) < 32 for c in value):
        raise ValueError('Invalid local catalogue image path')
    relative = PurePosixPath(value)
    if relative.is_absolute() or '..' in relative.parts:
        raise ValueError('Catalogue image path escapes web')
    path = (WEB / value).resolve()
    if not path.is_relative_to(WEB) or not path.is_file() or path.stat().st_size > 32 * 1024 * 1024:
        raise ValueError('Missing or oversized catalogue image: ' + value)
    raw = path.read_bytes()
    with warnings.catch_warnings():
        warnings.simplefilter('error', Image.DecompressionBombWarning)
        with Image.open(io.BytesIO(raw)) as original:
            if original.width * original.height > max_pixels or max(original.size) > 32768:
                raise ValueError('Catalogue image exceeds pixel limit: ' + value)
            if original.format not in ('PNG', 'JPEG', 'WEBP') or getattr(original, 'n_frames', 1) != 1:
                raise ValueError('Catalogue reference must be a still raster image')
            rgba = ImageOps.exif_transpose(original).convert('RGBA')
    photo = Image.new('RGBA', rgba.size, 'white')
    photo.alpha_composite(rgba)
    return raw, photo.convert('RGB')


def catalogue_entries():
    products = json.loads((WEB / 'products.json').read_text())
    index = json.loads((WEB / 'sku-search-index.json').read_text())
    if index.get('schema') != 'logo-studio-sku-search/1' or not isinstance(index.get('entries'), list):
        raise ValueError('Invalid SKU index')
    bases = {}
    for product in products:
        if not isinstance(product, dict) or not product.get('id'):
            continue
        for view in product.get('views') or [dict(product, id=product.get('defaultViewId', product['id']))]:
            if not isinstance(view, dict) or not view.get('id') or view.get('referenceOnly'):
                continue
            bases[(product['id'], view['id'])] = (product, view)
    seen = set()
    for entry in index['entries']:
        key = (entry.get('productId'), entry.get('viewId'))
        if key in seen:
            raise ValueError('Duplicate SKU reference identity')
        seen.add(key)
        base = bases.get(key)
        if not base:
            continue
        product, view = base
        if any(entry.get(field) != view.get(field) for field in ('image', 'thumbnail', 'searchId')):
            continue
        identity = entry.get('searchId', '')
        if len(identity) != 64 or any(c not in '0123456789abcdef' for c in identity):
            continue
        width, height = entry.get('width', 0), entry.get('height', 0)
        if not all(isinstance(x, int) and x > 0 for x in (width, height)):
            continue
        if not 1.22 <= max(width / height, height / width) <= 4:
            continue
        raw, thumb = local_image(entry['thumbnail'], max_pixels=4_000_000)
        if hashlib.sha256(raw).hexdigest() != identity:
            raise ValueError('Catalogue thumbnail content digest mismatch: ' + entry['thumbnail'])
        if abs(math.log((width / height) / (thumb.width / thumb.height))) > .015:
            raise ValueError('Catalogue thumbnail aspect ratio changed')
        yield dict(entry, sourceFile=view.get('sourceFile') or product.get('sourceFile', '')), product, thumb


def line_statistics(photo, axis):
    grey = photo.convert('L').resize((128, 128), Image.Resampling.BOX)
    if axis == 'x':
        grey = grey.transpose(Image.Transpose.TRANSPOSE)
    pixels = list(grey.get_flattened_data() if hasattr(grey, 'get_flattened_data') else grey.getdata())
    output = []
    for position in range(1, 128):
        differences = [abs(a - b) for a, b in zip(pixels[(position - 1) * 128:position * 128], pixels[position * 128:(position + 1) * 128])]
        ordered = sorted(differences)
        output.append(dict(position=position, mean=sum(differences) / 128,
                           lower=ordered[38], median=(ordered[63] + ordered[64]) / 2,
                           coverage=sum(x >= 4 for x in differences) / 128,
                           edge=max(sum(x >= 4 for x in differences[:16]), sum(x >= 4 for x in differences[-16:])) / 16))
    return output


def candidate_seams(photo, axis):
    lines = line_statistics(photo, axis)
    candidates = []
    for row in lines:
        position = row['position']
        if not 26 <= position <= 102:
            continue
        if row['coverage'] < .68 or row['lower'] < 3 or row['median'] < 5 or row['mean'] < 9 or row['edge'] < .6:
            continue
        before = [x['mean'] for x in lines if 2 <= position - x['position'] <= 8]
        after = [x['mean'] for x in lines if 2 <= x['position'] - position <= 8]
        # One side can immediately contain the next view's rim and lettering.
        # Compare the quieter quarter of either surrounding band, not the
        # following view's unusually busy average.
        prominence = row['mean'] / max(1, min(sorted(before)[len(before) // 4], sorted(after)[len(after) // 4]))
        if prominence < 2.5 and not (row['lower'] >= 8 and row['median'] >= 10 and row['coverage'] >= .85 and row['edge'] >= .9):
            continue
        # Broad changes outrank a larger but localized product edge or letters.
        candidates.append((row['lower'] * 2 + row['median'] + row['mean'] * .2, position))
    selected = []
    for _, position in sorted(candidates, reverse=True):
        if all(abs(position - other) >= 8 for other in selected):
            selected.append(position)
        if len(selected) == 3:
            break
    return [position / 128 for position in selected]


def refine_seam(photo, axis, fraction):
    # Preserve source coordinates; only the perpendicular axis is downsampled.
    grey = photo.convert('L')
    if axis == 'x':
        grey = grey.transpose(Image.Transpose.TRANSPOSE)
    grey = grey.resize((128, grey.height), Image.Resampling.BOX)
    pixels = list(grey.get_flattened_data() if hasattr(grey, 'get_flattened_data') else grey.getdata())
    center, radius = round(fraction * grey.height), max(3, math.ceil(grey.height / 128 * 1.5))
    candidates = []
    for position in range(max(1, center - radius), min(grey.height, center + radius + 1)):
        differences = sorted(abs(a - b) for a, b in zip(pixels[(position - 1) * 128:position * 128], pixels[position * 128:(position + 1) * 128]))
        if sum(x >= 2 for x in differences) < 85:
            continue
        candidates.append((differences[38] * 2 + differences[64] + sum(differences) / 128 * .2, -abs(position - center), position))
    return max(candidates)[2] if candidates else None


def bounded_region(row):
    region = row.get('subject')
    if not isinstance(region, dict) or any(not isinstance(region.get(k), (int, float)) or not math.isfinite(region[k]) for k in ('x', 'y', 'width', 'height')):
        return None
    if region['x'] < 0 or region['y'] < 0 or region['width'] <= 0 or region['height'] <= 0 or region['x'] + region['width'] > 1.000001 or region['y'] + region['height'] > 1.000001:
        return None
    return region


def native_regions(prepared, helper):
    output = {}
    for offset in range(0, len(prepared), 48):
        batch = prepared[offset:offset + 48]
        request = {'references': [dict(id=row['viewId'], path=str(path)) for row, path, _ in batch]}
        result = subprocess.run([str(helper), '--product-subjects'], input=json.dumps(request), text=True, capture_output=True, check=True, timeout=180)
        subjects = json.loads(result.stdout).get('subjects')
        expected = {row['viewId'] for row, _, _ in batch}
        if not isinstance(subjects, list) or len(subjects) != len(expected):
            raise RuntimeError('Native panel foreground response incomplete')
        rows = {row.get('id'): row for row in subjects if isinstance(row, dict)}
        if set(rows) != expected or any(row.get('method') != METHOD or 'subject' not in row for row in rows.values()):
            raise RuntimeError('Native panel foreground identities or method changed')
        output.update(rows)
    return output


def independent_panels(pair, regions):
    # A table/background horizon and a vertical scene edge can be just as sharp
    # as a collage seam. Reject a cut when the recognized product continues
    # through the join on either side, or when one panel has no recognizable
    # product. This errs toward retaining only the original whole photograph.
    first, second = [bounded_region(regions[row['viewId']]) for row, _, _ in pair]
    if not first or not second or min(first['width'] * first['height'], second['width'] * second['height']) < .12:
        return False
    axis = pair[0][0]['seamAxis']
    span = 'height' if axis == 'y' else 'width'
    return first[axis] + first[span] < .9995 or second[axis] > .0005


def descriptor_rows(prepared, regions):
    requests, details, entries = [], [], []
    for row, _, photo in prepared:
        common = dict(width=photo.width, height=photo.height, rgb=base64.b64encode(photo.resize((128, 128), Image.Resampling.BOX).tobytes()).decode())
        requests.append(dict(common, key=row['viewId'] + ':subject'))
        requests.append(dict(common, key=row['viewId'] + ':foreground', foreground=True, region=regions[row['viewId']]['subject']))
        entries.append(dict(row, text='', width=photo.width, height=photo.height,
                            rgb=base64.b64encode(photo.resize((16, 16), Image.Resampling.BILINEAR).tobytes()).decode(),
                            foregroundMethod=METHOD))
        preview = photo.convert('RGBA')
        preview.thumbnail((320, 320), Image.Resampling.LANCZOS)
        details.append(dict(key=row['viewId'], width=preview.width, height=preview.height,
                            rgba=base64.b64encode(preview.tobytes()).decode()))
    if requests:
        result = subprocess.run(['node', str(ROOT / 'scripts/prepare-subject-index.mjs')], input=''.join(json.dumps(row) + '\n' for row in requests), text=True, capture_output=True, check=True, timeout=60)
        responses = [json.loads(line) for line in result.stdout.splitlines() if line.strip()]
        if len(responses) != len(requests) or any(row.get('key') != request['key'] or 'subject' not in row for row, request in zip(responses, requests)):
            raise RuntimeError('Panel descriptor response identity changed')
        for index, row in enumerate(entries):
            row['subject'] = responses[index * 2]['subject']
            row['foreground'] = responses[index * 2 + 1]['subject']
        result = subprocess.run(['node', str(ROOT / 'scripts/prepare-detail-index.mjs')],
                                input=''.join(json.dumps(row) + '\n' for row in details), text=True,
                                capture_output=True, check=True, timeout=60)
        responses = [json.loads(line) for line in result.stdout.splitlines() if line.strip()]
        if len(responses) != len(details) or any(row.get('key') != request['key'] or not isinstance(row.get('points'), str) or not isinstance(row.get('descriptors'), str) for row, request in zip(responses, details)):
            raise RuntimeError('Panel local-feature response identity changed')
        for row, detail in zip(entries, responses):
            row['detailMethod'] = 'orb-320-3x48-v1'
            row['detail'] = dict(points=detail['points'], descriptors=detail['descriptors'])
    return entries


def build(args):
    eligible, candidates, prepared, groups, skipped = 0, [], [], [], []
    helper = Path(args.helper).resolve()
    with tempfile.TemporaryDirectory(prefix='logo-search-regions-') as folder:
        stage = Path(folder)
        for parent, product, thumb in catalogue_entries():
            eligible += 1
            axis = 'y' if parent['height'] > parent['width'] else 'x'
            fractions = candidate_seams(thumb, axis)
            if not fractions:
                continue
            raw, photo = local_image(parent['image'])
            if photo.size != (parent['width'], parent['height']):
                raise ValueError('Catalogue source dimensions changed')
            cut = next((cut for fraction in fractions if (cut := refine_seam(photo, axis, fraction)) is not None), None)
            if cut is None:
                continue
            long_edge = photo.height if axis == 'y' else photo.width
            short_edge = min(photo.size)
            if min(cut, long_edge - cut) < max(.2 * long_edge, .3 * short_edge):
                continue
            boxes = [(0, 0, photo.width, cut), (0, cut, photo.width, photo.height)] if axis == 'y' else [(0, 0, cut, photo.height), (cut, 0, photo.width, photo.height)]
            parent_key = hashlib.sha256(json.dumps([parent['productId'], parent['viewId'], parent['searchId'], DERIVATION, boxes], separators=(',', ':')).encode()).hexdigest()[:20]
            pair = []
            for number, box in enumerate(boxes, 1):
                name = parent_key + '-' + str(number) + '-thumb.webp'
                panel = photo.crop(box)
                thumbnail = panel.copy()
                thumbnail.thumbnail((360, 360), Image.Resampling.LANCZOS)
                path = stage / name
                thumbnail.save(path, 'WEBP', quality=88, method=6, exact=True)
                image_url = 'assets/search-regions/' + name
                row = dict(productId=parent['productId'], viewId='search-region-' + parent_key + '-' + str(number),
                           targetViewId=parent['viewId'], targetSearchId=parent['searchId'],
                           sourceImage=parent['image'], sourceThumbnail=parent['thumbnail'], sourceImageSha256=hashlib.sha256(raw).hexdigest(),
                           image=image_url, thumbnail=image_url, searchId=hashlib.sha256(path.read_bytes()).hexdigest(),
                           sourceFile=parent['sourceFile'], label='原图独立视角 ' + str(number),
                           crop=dict(x=box[0] / photo.width, y=box[1] / photo.height, width=(box[2] - box[0]) / photo.width, height=(box[3] - box[1]) / photo.height),
                           referenceOnly=True, derivedBy=DERIVATION, seamAxis=axis)
                pair.append((row, path, panel))
            if len(prepared) + 2 > args.max_regions:
                raise ValueError('Panel candidate limit exceeded; inspect detection before raising --max-regions')
            prepared.extend(pair)
            groups.append(pair)
            candidates.append(dict(productId=parent['productId'], productName=product.get('name', ''), axis=axis, split=cut / long_edge))
        regions = native_regions(prepared, helper) if prepared else {}
        accepted = []
        for pair, candidate in zip(groups, candidates):
            candidate['accepted'] = independent_panels(pair, regions)
            if candidate['accepted']:
                accepted.extend(pair)
            else:
                skipped.append(candidate['productName'])
        entries = descriptor_rows(accepted, regions)
        report = dict(eligibleLongReferences=eligible, detectedSeams=len(groups), acceptedReferences=len(entries) // 2,
                      regions=len(entries), subjects=sum(bool(row['subject']) for row in entries), foregrounds=sum(bool(row['foreground']) for row in entries),
                      rejectedNames=skipped, candidates=candidates)
        if args.diagnose_only:
            print(json.dumps(report, ensure_ascii=False, indent=2))
            return
        payload = ('// Generated by scripts/prepare-product-search-regions.py; same-source visual search only.\n'
                   'export const PRODUCT_SEARCH_REGIONS = ' + json.dumps(entries, ensure_ascii=False, separators=(',', ':')) + ';\n')
        ASSETS.mkdir(parents=True, exist_ok=True)
        expected = set()
        for row, path, _ in accepted:
            destination = ASSETS / path.name
            expected.add(destination.name)
            if not destination.is_file() or destination.read_bytes() != path.read_bytes():
                destination.write_bytes(path.read_bytes())
        temporary = TARGET.with_suffix('.js.pending')
        temporary.write_text(payload, encoding='utf-8')
        temporary.replace(TARGET)
        for stale in ASSETS.glob('*-thumb.webp'):
            if stale.name not in expected:
                stale.unlink()
        report['moduleBytes'] = len(payload.encode('utf-8'))
        report['assetBytes'] = sum(path.stat().st_size for path in ASSETS.glob('*-thumb.webp'))
        print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--helper', default=str(ROOT / '.native-build/OrderHelper-arm64'))
    parser.add_argument('--diagnose-only', action='store_true', help='Validate and report without writing the public module or assets')
    parser.add_argument('--max-regions', type=int, default=MAX_REGIONS)
    args = parser.parse_args()
    if not 2 <= args.max_regions <= MAX_REGIONS:
        parser.error('--max-regions must be between 2 and ' + str(MAX_REGIONS))
    build(args)
