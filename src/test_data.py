import csv
import json
import unittest
import os
import runpy
import shutil
import sys
import tempfile
from pathlib import Path
from unittest.mock import MagicMock, patch
from xml.etree import ElementTree as ET

from build_data import DATA, TRANSLATORS, build, locate, render
from preprocess import align_paragraphs, extract_paragraphs


class DataTests(unittest.TestCase):
    def test_generation_isolated(self):
        # Exercise the actual CLI with a fake provider and no network or credentials.
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copytree(DATA.parents[1] / 'prompts', root / 'prompts')
            (root / 'app/data').mkdir(parents=True)
            shutil.copytree(DATA / 'processed', root / 'app/data/processed')
            modules = {name: MagicMock() for name in
                       ('anthropic', 'google', 'openai', 'dotenv', 'tenacity', 'tqdm')}
            modules['tenacity'].retry.return_value = lambda func: func
            modules['tqdm'].tqdm.side_effect = lambda items, **kwargs: items
            provider = modules['openai'].OpenAI.return_value.chat.completions.create
            message = provider.return_value.choices[0].message
            message.content = '{"source_segments":[],"target_segments":[],"explanations":[]}'
            argv = ['call.py', '--translator', 'knight', '--tag', 'IIM', '--model', 'gpt', '--test']
            previous = os.getcwd()
            try:
                os.chdir(root)
                with patch.dict(sys.modules, modules), patch.object(sys, 'argv', argv), patch.dict(
                        os.environ, OPENAI_MODEL='fixture', OPENAI_API_KEY='fixture'):
                    script = str(DATA.parents[1] / 'src/call.py')
                    runpy.run_path(script, run_name='__main__')
                    output, = root.glob('runs/test/gpt/*/knight_IIM.json')
                    self.assertEqual(len(json.loads(output.read_bytes())['chunks']), 2)
                    message.content = '{}'
                    with self.assertRaises(ValueError):
                        runpy.run_path(script, run_name='__main__')
                    self.assertFalse((root / 'app/data/results').exists())
            finally:
                os.chdir(previous)

    def test_alignment(self):
        raw = DATA / 'raw'
        with (raw / 'concordance.csv').open(encoding='utf-8-sig', newline='') as file:
            table = list(csv.DictReader(file))
        source = extract_paragraphs(raw / 'fontenelle_tagged.xml')
        for translator in TRANSLATORS:
            target = extract_paragraphs(raw / f'{translator}_tagged.xml')
            expected = json.loads((DATA / f'processed/{translator}_aligned.json').read_bytes())
            covered = [row[translator] for row in table if row[translator]]
            # Glanvill P043 consists solely of a removed page number.
            self.assertEqual(covered, [p[1:5] for p in target if p != '<P043></P043>'])
            self.assertEqual(align_paragraphs(source, target, table, translator), expected['chunks'])

    def test_repeated_and_conflicting_ranges(self):
        notes = []
        text = 'a & b, a & b'
        spans, = locate([text], ['a & b', 'a & b', '& b', '', 'missing'],
                        lambda *args: notes.append(args))
        self.assertEqual(spans, [(0, 5, 0), (7, 12, 1)])
        self.assertCountEqual(notes, [(2, 'overlap'), (3, 'empty'), (4, 'unmatched')])
        html, xml = render(text, spans, 'LS', 'target')
        for value in (html, xml):
            self.assertEqual(''.join(ET.fromstring('<root>' + value + '</root>').itertext()), text)

    def test_fragment_membership(self):
        html, xml = render('a&bcd', [(0, 3, 0), (1, 4, 1), (1, 4, 2), (4, 5, 0)],
                           'RW', 'target', 7)
        for markup, selector, attr, prefix in (
                (html, './/span/span', 'data-index', ''), (xml, './/RW', 'refs', '7.')):
            root = ET.fromstring('<root>' + markup + '</root>')
            self.assertEqual(''.join(root.itertext()), 'a&bcd')
            self.assertEqual([e.get(attr).replace(prefix, '') for e in root.findall(selector)],
                             ['0', '0 1 2', '1 2', '0'])

    def test_recovered_ranges(self):
        """Reconstruct both sides and exports from the actual checked-in viewer files."""
        manifest = json.loads((DATA / 'recoveries.json').read_bytes())['datasets']
        verified = 0
        for key, entry in manifest.items():
            cache = json.loads((DATA / 'cache' / (key + '.json')).read_bytes())['chunks']
            rows = json.loads((DATA / 'results' / (key + '.json')).read_bytes())['chunks']
            model, name = key.split('/')
            exports = DATA / 'cache/extracted' / model
            xml = (exports / 'xml' / (name + '.xml')).read_text(encoding='utf-8')
            txt = (exports / 'txt' / (name + '.txt')).read_text(encoding='utf-8')
            self.assertEqual(xml.split('<root>\n')[1].split('</root>')[0].replace('&amp;', '&'), txt)
            exported = {p.tag: p for p in ET.fromstring(xml)}
            for pair in entry['pairs']:
                cid, i = pair['chunk'], pair['index']
                chunk = cache[cid]
                self.assertIn(i, chunk['recovered'])
                self.assertEqual(chunk['explanations'][i], rows[cid]['explanations'][i])
                for field, side in [('sourceHtml', 'source'), ('aiHtml', 'target')]:
                    root = ET.fromstring('<root>' + chunk[field] + '</root>')
                    expected = {(pid, j) for pid, a, b, _ in pair[side] for j in range(a, b)}
                    actual, saved = set(), set()
                    for p in root:
                        pid = p.text[:4]
                        pos = len(p.text) - 6  # strip the viewer's "P001: " prefix
                        for outer in p.findall('span'):
                            part = outer[0]
                            if str(i) in part.get('data-index').split():
                                actual.update((pid, j) for j in range(pos, pos + len(part.text)))
                            pos += len(part.text) + len(outer.tail or '')
                        if side == 'target':
                            para = exported[pid]
                            pos = len(para.text or '')
                            for tag in para:
                                if f'{cid}.{i}' in tag.get('refs', '').split():
                                    saved.update((pid, j) for j in range(pos, pos + len(tag.text)))
                                pos += len(tag.text or '') + len(tag.tail or '')
                    self.assertEqual(actual, expected, (key, cid, i, side))
                    if side == 'target':
                        self.assertEqual(saved, expected, (key, cid, i))
                verified += 1
        self.assertEqual(verified, 235)

    def test_glanvill_html_regression(self):
        row = json.loads((DATA / 'results/gpt/glanvill_RW.json').read_bytes())['chunks'][2]
        data, _, _ = build([row], 'RW', [])
        for key in ('sourceHtml', 'aiHtml', 'manualHtml'):
            root = ET.fromstring('<root>' + data['chunks'][0][key] + '</root>')
            self.assertFalse(root.findall('.//span/span/span'))
            self.assertNotIn('data-index=', ''.join(root.itertext()))


if __name__ == '__main__':
    unittest.main()
