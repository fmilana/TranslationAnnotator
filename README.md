# <img src="app/build/icon.png" width="28" height="28" style="vertical-align: middle"> Translation Annotator

![App Screenshot](screenshots/LS_light.png)

An Electron application to visualize and compare manual and AI-generated annotations of English translations of "Conversations on the Plurality of Worlds" by Bernard Le Bovier de Fontenelle, 1686. 

### Download links for Mac (ARM), Windows and Linux [here](https://github.com/fmilana/TranslationAnnotator/releases).

### Web version of the application [here](https://fmilana.com/TranslationAnnotator).

## Using the Application

Select the translator, tag and model in the navigation bar on the top left. 

The source text is shown in the left column, manual annotations on the target text in the middle column, and AI-generated annotations on the target text in the right column. 

Click on an annotation (highlighted text) either in the source text or in the AI-annotated target text to view an explanation for the annotation.

Click Save All to export all combinations of translator and tag as individual txt and xml files.

## Development

### Local viewing and verification

Use Node.js 22.12+ and npm. From the repository root run

```sh
cd app
npm ci
npm start
```

The first run may download Electron. The viewer then uses bundled assets and data. No provider keys are needed. Save All creates a new **Translation Annotator Results** directory with 114 files. Choose a destination without an existing copy.

From `app/`, use `npm test` with Python 3 to verify alignment, simulated API runs, HTML/XML structure and snapshot freshness. To exercise both viewers on macOS with Chrome installed, check out the web branch alongside main and run

```sh
git worktree add ../../TranslationAnnotator-web web
npm run test:ui -- ../../TranslationAnnotator-web
```

Skip the worktree command if that branch is already checked out. The smoke test visits 54 combinations in each viewer and compares both exports with the checked-in snapshots.

### Research data

The AI badge shows the number of displayed target highlights and the total proposed. Each displayed highlight maps to one annotation in the corresponding tagged TXT and XML files. Empty quotes, unmatched text and conflicting overlaps are excluded from display. Exact matches take priority, then conservative approximate matches. The originals remain in `app/data/results/`. Inspect `app/data/review.json` before quantitative use. Each row gives the chunk ID, side, zero-based segment index and reason. Unequal array lengths require human review. Explanations use the original model indices and may be incomplete.

From the repository root, `python3 src/preprocess.py` rewrites aligned files from the raw texts. Run `python3 src/build_data.py --web ../TranslationAnnotator-web` to rebuild both viewers from the historical results. Omit the web argument for desktop alone. Add `--check` to compare without writing. The app reads prebuilt snapshots and never rewrites packaged data.

### Optional new inference

Use a separate current Python environment and `python -m pip install -r requirements.txt`. Set the appropriate pair in the ignored root `.env` file. Choose an available model ID for your account.

| Provider flag | Key | Model ID |
| --- | --- | --- |
| gpt | OPENAI_API_KEY | OPENAI_MODEL |
| claude | ANTHROPIC_API_KEY | ANTHROPIC_MODEL |
| gemini | GEMINI_API_KEY | GEMINI_MODEL |

`python src/call.py --translator knight --tag IIM --model gpt --test` sends two real chunks to the provider and can incur charges. Omit `--test` for a full run. Each invocation writes checkpoints under a unique ignored `runs/test/` or `runs/full/` directory. New experiments are separate from the historical viewer. Review results and model labels before publishing any replacements.

### Historical coverage

The concordance now places Knight P100 with P099 under Fontenelle P101. All 18 historical Knight runs omitted P100 from their input. The viewer identifies that gap, and exports include the restored text without predicted tags. Glanvill P043 contains only a page reference. Each of the 54 original model response files remains unchanged.
