"""Rebuild read-only viewer snapshots from historical results. No API calls."""
import argparse
import difflib
import json
import re
from collections import Counter
from html import escape
from itertools import product
from pathlib import Path
from xml.etree import ElementTree as ET

DATA = Path(__file__).resolve().parents[1] / 'app/data'
MODELS = ('claude', 'gemini', 'gpt')
TRANSLATORS = ('behn', 'glanvill', 'knight')
TAGS = ('IIM', 'LS', 'NCE', 'RW', 'SC', 'UP')
PARA = re.compile(r'<(P\d+)>(.*?)</\1>', re.S)
MARK = re.compile(r'</?(?:IIM|LS|NCE|NCP|RW|SC|UP)>')
PUNCT = str.maketrans('’‘“”–—', """''""--""")


def paragraphs(value, ids):
    matches = list(PARA.finditer(value))
    if PARA.sub('', value).strip() or [m[1] for m in matches] != ids.split(', '):
        raise ValueError(f'Unexpected paragraph structure for {ids}')
    return [(m[1], m[2]) for m in matches]


def normalize(text):
    # Keep offsets stable so all ranges refer to the unchanged corpus.
    return ''.join(c.lower() if len(c.lower()) == 1 else c for c in text.translate(PUNCT))


def candidates(text, quote, exact):
    for match in re.finditer(re.escape(quote), text):
        yield (1, match.start(), match.end())
    if exact or len(quote) < 16 or len(text) < len(quote) * 0.8:
        return
    # Only accept a close match anchored by a long verbatim block.
    offsets = Counter()
    for i in range(0, len(quote) - 9, 5):
        j = text.find(quote[i:i+10])
        if j != -1:
            offsets[j - i] += 1
    if not offsets:
        return
    start = max(0, offsets.most_common(1)[0][0])
    end = min(len(text), start + len(quote))
    score = difflib.SequenceMatcher(None, quote, text[start:end], autojunk=True).ratio()
    if score >= 0.9:
        yield (score, start, end)


def locate(lines, quotes, report):
    found = [[] for _ in lines]
    options = []
    normalized = [normalize(line) for line in lines]
    for i, raw in enumerate(quotes):
        quote = normalize(re.sub(r'<[^>]+>', '', raw).strip())
        if not quote:
            report(i, 'empty')
            continue
        exact = any(quote in line for line in normalized)
        choices = [(-score, p, a, b) for p, line in enumerate(normalized)
                   for score, a, b in candidates(line, quote, exact)]
        if not choices:
            report(i, 'unmatched')
            continue
        options.append((min(choices)[0], i, sorted(choices)))
    # Exact matches win. Never search generated markup or nest conflicting spans.
    for _, i, choices in sorted(options):
        for score, p, a, b in choices:
            if all(b <= left or a >= right for left, right, _ in found[p]):
                found[p].append((a, b, i))
                if score > -1:
                    report(i, 'approximate')
                break
        else:
            report(i, 'overlap')
    return [sorted(spans) for spans in found]


def render(text, spans, tag, side):
    html, xml = [], []
    pos = 0
    kind = 'semi-highlight-text' if side == 'source' else 'highlight-text'
    for a, b, i in spans:
        prefix, content = escape(text[pos:a], False), escape(text[a:b], False)
        attr = '' if side == 'manual' else f' data-index="{i}"'
        html.append(f'{prefix}<span class="highlight-text-container">'
                    f'<span class="{kind} {tag}"{attr}>{content}</span></span>')
        xml.append(f'{prefix}<{tag}>{content}</{tag}>')
        pos = b
    suffix = escape(text[pos:], False)
    return ''.join(html) + suffix, ''.join(xml) + suffix


def build(rows, tag, report):
    chunks, exports, source = [], [], []
    counts = dict(manual=0, ai=0, proposed=0)
    for row in rows:
        def note(side, index, reason):
            report.append([row['chunk_id'], side, index, reason])

        arrays = [row[k] for k in ('source_segments', 'target_segments', 'explanations')]
        if any(not isinstance(a, list) or not all(isinstance(s, str) for s in a) for a in arrays):
            raise ValueError('Expected lists of strings')
        if len(set(map(len, arrays))) > 1:
            note('pair', None, 'unequal lengths')
        counts['proposed'] += len(arrays[1])
        chunk = {'explanations': row['explanations']}
        for side in ('source', 'target'):
            paras = paragraphs(row[side + '_manual'], row[side + '_ids'])
            lines = [MARK.sub('', value) for _, value in paras]
            ranges = locate(lines, row[side + '_segments'], lambda i, why: note(side, i, why))
            html, manual = [], []
            for (pid, raw), text, spans in zip(paras, lines, ranges):
                body, xml = render(text, spans, tag, side)
                html.append(f'<p>{pid}: {body}</p>')
                if side == 'source':
                    source.append(f'<{pid}>{escape(text, False)}</{pid}>')
                    continue
                exports.append(f'<{pid}>{xml}</{pid}>')
                counts['ai'] += len(spans)
                human = []
                for m in re.finditer(f'<{tag}>(.*?)</{tag}>', raw, re.S):
                    a = len(MARK.sub('', raw[:m.start()]))
                    human.append((a, a + len(MARK.sub('', m[1])), None))
                if len(human) != raw.count(f'<{tag}>'):
                    raise ValueError(f'Unbalanced manual annotation in {pid}')
                counts['manual'] += len(human)
                manual.append(f'<p>{pid}: {render(text, human, tag, "manual")[0]}</p>')
            if side == 'target':
                # The original models never received Knight P100. Append it only
                # after matching so no historical prediction can land on it.
                if 'restored' in row:
                    pid, text = row['restored']
                    prefix = f'<p>{pid}: {escape(text, False)}'
                    manual.append(prefix + '</p>')
                    html.append(prefix + ' <em>(Absent from historical model input)</em></p>')
                    exports.append(f'<{pid}>{escape(text, False)}</{pid}>')
                    note('target', None, f'{pid} absent from model input')
                chunk.update(aiHtml=''.join(html), manualHtml=''.join(manual))
            else:
                chunk['sourceHtml'] = ''.join(html)
        for field in ('sourceHtml', 'aiHtml', 'manualHtml'):
            tree = ET.fromstring('<root>' + chunk[field] + '</root>')
            if tree.findall('.//span/span/span'):
                raise ValueError(f'Nested annotation in {field}')
        chunks.append(chunk)
    return dict(chunks=chunks, counts=counts), exports, source


def generate():
    files, review = {}, {}
    for model, translator, tag in product(MODELS, TRANSLATORS, TAGS):
        key = f'{model}/{translator}_{tag}'
        rows = json.loads((DATA / f'results/{key}.json').read_bytes())['chunks']
        aligned = json.loads((DATA / f'processed/{translator}_aligned.json').read_bytes())['chunks']
        if len(rows) != len(aligned):
            raise ValueError(f'Incomplete results for {key}')
        for row, original in zip(rows, aligned):
            expected = dict(original)
            if (translator == 'knight' and original['source_ids'] == 'P101'
                    and row['target_ids'] == 'P099' and original['target_ids'] == 'P099, P100'):
                first, restored = paragraphs(original['target_manual'], original['target_ids'])
                expected.update(target_ids='P099', target_manual=f'<P099>{first[1]}</P099>')
                row['restored'] = restored
            if any(row[k] != v for k, v in expected.items()):
                raise ValueError(f'Stale results for {key}, chunk {row["chunk_id"]}')
        review[key] = []
        cache, lines, source = build(rows, tag, review[key])
        files[key + '.json'] = json.dumps(cache, ensure_ascii=False, separators=(',', ':'))
        counts = cache['counts']
        if counts['ai'] != sum(c['aiHtml'].count('data-index=') for c in cache['chunks']):
            raise ValueError(key)
        for name, body in [(translator + '_' + tag, lines), ('fontenelle', source)]:
            inner = '\n'.join(body) + '\n'
            xml = '<?xml version="1.0" encoding="UTF-8"?>\n<root>\n' + inner + '</root>'
            root = ET.fromstring(xml)
            if name != 'fontenelle' and len(root.findall('.//' + tag)) != counts['ai']:
                raise ValueError(key)
            for ext, content in [('xml', xml), ('txt', inner.replace('&amp;', '&'))]:
                path = f'extracted/{model}/{ext}/{name}.{ext}'
                if files.setdefault(path, content) != content:
                    raise ValueError(f'Inconsistent source in {key}')
    return files, review


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='fail on stale or missing files')
    parser.add_argument('--web', type=Path, help='also synchronize a web worktree')
    args = parser.parse_args()
    outputs, review = generate()
    roots = [DATA / 'cache']
    if args.web and not (args.web / 'main.js').is_file():
        parser.error('Expected a web checkout with main.js')
    if args.web:
        roots.append(args.web / 'data')
    stale = []
    for root in roots:
        for name, value in outputs.items():
            dest = root / name
            if args.check:
                if not dest.exists() or dest.read_bytes() != value.encode():
                    stale.append(str(dest))
            else:
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(value.encode())
    report = DATA / 'review.json'
    payload = (json.dumps(review, indent=2) + '\n').encode()
    if args.check:
        if not report.exists() or report.read_bytes() != payload:
            stale.append(str(report))
    else:
        report.write_bytes(payload)
    print(len(outputs), 'files per viewer.', Counter(r[-1] for group in review.values() for r in group))
    if stale:
        raise SystemExit('Stale files: ' + ', '.join(stale[:10]))
