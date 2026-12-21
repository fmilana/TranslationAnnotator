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

    def test_glanvill_html_regression(self):
        row = json.loads((DATA / 'results/gpt/glanvill_RW.json').read_bytes())['chunks'][2]
        data, _, _ = build([row], 'RW', [])
        for key in ('sourceHtml', 'aiHtml', 'manualHtml'):
            root = ET.fromstring('<root>' + data['chunks'][0][key] + '</root>')
            self.assertFalse(root.findall('.//span/span/span'))
            self.assertNotIn('data-index=', ''.join(root.itertext()))


if __name__ == '__main__':
    unittest.main()
