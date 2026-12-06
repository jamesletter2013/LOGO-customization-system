"""Rebuild user-confirmed visual-only search examples without changing products.

The native helper reads the exact content-addressed thumbnails used by search.
Only relative asset paths, provenance and coarse descriptors enter the public
module; local source paths and scene OCR are deliberately excluded.
"""
import base64
from datetime import date
import hashlib
import json
import math
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import tempfile
import warnings

from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parents[1]
WEB = (ROOT / 'web').resolve()
MANIFEST = ROOT / 'scripts/product-search-examples.json'
TARGET = WEB / 'product-search-examples.js'
SCHEMA = 'logo-studio-product-search-examples/1'
METHOD = 'vision-foreground-v1'
MAX_EXAMPLES = 1000
MAX_IMAGE_PIXELS = 40_000_000
MAX_THUMBNAIL_PIXELS = 4_000_000
PUBLIC_FIELDS = (
    'productId', 'viewId', 'image', 'thumbnail', 'searchId', 'targetSearchId',
    'sourceSha256', 'label', 'sourceFile', 'confirmedBy', 'referenceOnly',
    'confirmedAt', 'basis',
)


def relative_path(value):
    if not isinstance(value, str) or not value or '\\' in value or any(ord(c) < 32 for c in value):
        raise ValueError('An example path must be a nonempty relative path')
    path = PurePosixPath(value)
    if path.is_absolute() or '..' in path.parts or ':' in value:
        raise ValueError('Absolute or unsafe example paths are not allowed')
    return path


def local_image(value, thumbnail=False):
    relative_path(value)
    path = (WEB / value).resolve()
    if not path.is_relative_to(WEB) or not path.is_file():
        raise ValueError('Missing or unsafe example image: ' + value)
    if path.stat().st_size > (8 if thumbnail else 32) * 1024 * 1024:
        raise ValueError('Example image exceeds the byte limit: ' + value)
    with warnings.catch_warnings():
        warnings.simplefilter('error', Image.DecompressionBombWarning)
        with Image.open(path) as image:
            width, height = image.size
            limit = MAX_THUMBNAIL_PIXELS if thumbnail else MAX_IMAGE_PIXELS
            if width <= 0 or height <= 0 or width * height > limit or max(width, height) > 32768:
                raise ValueError('Example image exceeds the pixel limit: ' + value)
            if image.format not in ('PNG', 'JPEG', 'WEBP') or getattr(image, 'n_frames', 1) != 1:
                raise ValueError('An example must be a still PNG, JPEG or WebP: ' + value)
            rgba = ImageOps.exif_transpose(image).convert('RGBA')
    background = Image.new('RGBA', rgba.size, 'white')
    background.alpha_composite(rgba)
    return path, background.convert('RGB')


def confirmed_examples():
    manifest = json.loads(MANIFEST.read_text())
    rows = manifest.get('examples')
    if manifest.get('schema') != SCHEMA or not isinstance(rows, list) or len(rows) > MAX_EXAMPLES:
        raise ValueError('Invalid product search example manifest')
    products = json.loads((WEB / 'products.json').read_text())
    targets, catalogue_keys = {}, set()
    for product in products:
        if not isinstance(product, dict) or product.get('referenceOnly'):
            continue
        identifier = product.get('id')
        views = product.get('views') or [dict(product, id=product.get('defaultViewId', identifier))]
        for view in views:
            if not isinstance(view, dict):
                continue
            key = (identifier, view.get('id'))
            catalogue_keys.add(key)
            if not view.get('referenceOnly') and not str(view.get('id', '')).startswith('search-example-'):
                targets.setdefault(identifier, set()).add(view.get('searchId'))
    prepared, seen = [], set()
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError('Invalid search example entry')
        for field in ('productId', 'viewId', 'label', 'sourceFile', 'confirmedAt'):
            if not isinstance(row.get(field), str) or not row[field].strip():
                raise ValueError('Missing search example field: ' + field)
        for field in ('searchId', 'targetSearchId', 'sourceSha256'):
            if not isinstance(row.get(field), str) or not re.fullmatch(r'[a-f0-9]{64}', row[field]):
                raise ValueError('Invalid search example content identity: ' + field)
        if row.get('confirmedBy') != 'user' or row.get('referenceOnly') is not True:
            raise ValueError('Search examples require explicit user confirmation and referenceOnly')
        date.fromisoformat(row['confirmedAt'])
        relative_path(row['sourceFile'])
        key = (row['productId'], row['viewId'])
        if key in seen or key in catalogue_keys:
            raise ValueError('Duplicate or production view identity: ' + row['viewId'])
        if row['targetSearchId'] not in targets.get(row['productId'], set()):
            raise ValueError('Search example target is missing or its image identity changed')
        seen.add(key)
        image_path, photo = local_image(row.get('image'))
        thumbnail_path, thumbnail = local_image(row.get('thumbnail'), thumbnail=True)
        if hashlib.sha256(thumbnail_path.read_bytes()).hexdigest() != row['searchId']:
            raise ValueError('Search example thumbnail content digest mismatch')
        # Native regions use the thumbnail; applying them to the full photo is
        # valid only when both retain the same physical aspect after EXIF.
        if abs(math.log((photo.width / photo.height) / (thumbnail.width / thumbnail.height))) > .015:
            raise ValueError('Search example image and thumbnail aspect ratios differ')
        entry = {field: row[field] for field in PUBLIC_FIELDS if field in row}
        prepared.append((entry, thumbnail_path, photo))
    return prepared


def native_regions(prepared, helper):
    if not prepared:
        return {}
    request = {'references': [dict(id=entry['viewId'], path=str(path)) for entry, path, _ in prepared]}
    result = subprocess.run([str(helper), '--product-subjects'], input=json.dumps(request),
                            text=True, capture_output=True, check=True, timeout=180)
    rows = json.loads(result.stdout).get('subjects')
    expected = {entry['viewId'] for entry, _, _ in prepared}
    if not isinstance(rows, list) or len(rows) != len(expected) or any(not isinstance(row, dict) for row in rows):
        raise RuntimeError('Native example foreground response incomplete')
    regions = {row.get('id'): row for row in rows}
    if set(regions) != expected or any(row.get('method') != METHOD or 'subject' not in row for row in rows):
        raise RuntimeError('Native example foreground identities or method changed')
    return regions


def build():
    helper = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / '.native-build/OrderHelper-arm64'
    prepared = confirmed_examples()
    regions = native_regions(prepared, helper)
    requests, entries = [], []
    for entry, _, photo in prepared:
        preview = base64.b64encode(photo.resize((128, 128), Image.Resampling.BOX).tobytes()).decode()
        common = dict(width=photo.width, height=photo.height, rgb=preview)
        requests.append(dict(common, key=entry['viewId'] + ':subject'))
        requests.append(dict(common, key=entry['viewId'] + ':foreground', foreground=True,
                             region=regions[entry['viewId']]['subject']))
        entries.append(dict(entry, width=photo.width, height=photo.height, text='',
                            rgb=base64.b64encode(photo.resize((16, 16), Image.Resampling.BILINEAR).tobytes()).decode(),
                            foregroundMethod=METHOD))
    if requests:
        result = subprocess.run(['node', str(ROOT / 'scripts/prepare-subject-index.mjs')],
                                input=''.join(json.dumps(row) + '\n' for row in requests),
                                text=True, capture_output=True, check=True, timeout=60)
        responses = [json.loads(line) for line in result.stdout.splitlines() if line.strip()]
        if len(responses) != len(requests) or any(row.get('key') != request['key'] or 'subject' not in row
                                               for row, request in zip(responses, requests)):
            raise RuntimeError('Search example descriptor identities changed')
        for index, entry in enumerate(entries):
            entry['subject'] = responses[index * 2]['subject']
            entry['foreground'] = responses[index * 2 + 1]['subject']
    payload = ('// Generated by scripts/prepare-product-search-examples.py; visual search references only.\n'
               'export const PRODUCT_SEARCH_EXAMPLES = ' + json.dumps(entries, ensure_ascii=False, separators=(',', ':')) + ';\n')
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=TARGET.parent,
                                         prefix=TARGET.name + '.', suffix='.tmp', delete=False) as output:
            temporary = Path(output.name)
            output.write(payload)
        temporary.replace(TARGET)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
    print(json.dumps(dict(examples=len(entries), subjects=sum(bool(row['subject']) for row in entries),
                          foregrounds=sum(bool(row['foreground']) for row in entries), bytes=len(payload.encode('utf-8')))))


if __name__ == '__main__':
    build()
