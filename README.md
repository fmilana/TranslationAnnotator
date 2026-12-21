# Translation Annotator: Web version

Link to the web version: [https://fmilana.com/TranslationAnnotator](https://fmilana.com/TranslationAnnotator).

## Using the Application

Select the translator, tag and model in the navigation bar on the top left. 

The source text is shown in the left column, manual annotations on the target text in the middle column, and AI-generated annotations on the target text in the right column. 

Click on an annotation (highlighted text) either in the source text or in the AI-annotated target text to view an explanation for the annotation.

Click Save All to export all combinations of translator and tag as individual txt and xml files.
## Local verification

Run `python3 -m http.server 8000 --bind 127.0.0.1` from this checkout and open http://127.0.0.1:8000/. The UI libraries and dataset are bundled. Save All downloads one ZIP with 114 TXT and XML files. The AI badge distinguishes displayed highlights from total model proposals.

The main branch contains the original responses, review log, snapshot generator and browser tests. Regenerate from main using `python3 src/build_data.py --web ../TranslationAnnotator-web` and compare the two viewers before publishing.

Knight P100 was restored from the raw text and was absent from all historical model inputs. It appears without predicted annotations. Glanvill P043 contains only a page reference.
