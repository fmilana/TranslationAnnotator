# Translation Annotator: Web version

Link to the web version: [https://fmilana.com/TranslationAnnotator](https://fmilana.com/TranslationAnnotator).

## Using the Application

Select the translator, tag and model in the navigation bar on the top left. 

The source text is shown in the left column, manual annotations on the target text in the middle column, and AI-generated annotations on the target text in the right column. 

Click a highlight in the source or AI column to see its explanation. A double underline indicates overlapping proposals. Use **Previous** and **Next** to select each one. The outline follows all fragments of the selected proposal across both columns. Escape closes the popup.

Click Save All to export all combinations of translator and tag as individual txt and xml files.
## Local verification

Run `python3 -m http.server 8000 --bind 127.0.0.1` from this checkout and open http://127.0.0.1:8000/. The UI libraries and dataset are bundled. Save All downloads one ZIP with 114 TXT and XML files. The AI badge counts each highlighted annotation once, even when it spans several passages.

The main branch contains the original responses, review log, snapshot generator and browser tests. Regenerate from main using `python3 src/build_data.py --web ../TranslationAnnotator-web` and compare the two viewers before publishing.

Knight P100 was restored from the raw text and was absent from all historical model inputs. It appears without predicted annotations. Glanvill P043 contains only a page reference.

### Counting annotations in exports

In chunks with recoveries, category tags in TXT and XML have a `refs` attribute. For example, `<RW refs="2.0 2.1">…</RW>` marks text shared by proposals 0 and 1 in chunk 2. A reference can recur across fragments or paragraphs. The text between discontinuous fragments stays outside that proposal. Count each distinct reference once per file and add one for every ordinary category tag without references. This preserves the original plain tag format in unaffected chunks. Existing readers that match only literal opening tags such as `<RW>` need to account for attributes.
