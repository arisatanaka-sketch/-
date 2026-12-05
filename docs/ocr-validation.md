# OCR validation and remaining limits

The OCR engine is now PP-OCRv4 Japanese recognition plus DBNet detection, running locally through ONNX Runtime Web 1.22.0. The prior Tesseract/bright-band pipeline has been removed.

## Real-image checks

Five privately supplied screenshots contain an italic white title, an orange heading beside a logo, a blue subtitle, a mixed blue/yellow subtitle, and six separate name/credit lines. The screenshots and their transcriptions are kept outside the repository.

The current browser pipeline correctly reads the main caption in all four single-caption screenshots, ignoring spacing. Both logo examples read correctly after the emblem/glyph separation. Four of the six credit/name lines match (including Latin-case refinement); the small red heading and a missing slash in the role caption remain wrong. Reference strings are not part of production recognition.

A browser comparison against commit `5504952` uses the four single-caption images at scales 0.75, 1, 1.5 and 2.32, with and without JPEG quality 0.8. The original detector and recognizer produce 24/32 exact main-caption matches; the current complete pipeline produces 32/32. A separate Python comparison varies crop offset as well and produces 72/96 versus 95/96. These are correlated transformations of four supplied images, not independent examples or an accuracy estimate for unseen videos. Two complete logo crops, including the emblem, also read correctly in eight scale/compression combinations.

A lossless WebM derived from each of four real screenshots exercises upload, correct main text, the two logos, Latin case, separate credit cards, merging consecutive identical text, confirmation, CSV export and mobile width. The actual original video, transitions and motion blur are not available, so temporal-voting accuracy is not claimed. No nearby-frame voting is implemented by this revision.

The recognizer compares crops with different context margins and keeps strong conflicting readings for review. Neighbor bounds prevent expansion into another line. For Latin text, component geometry separates a group of tall emblem strokes from a regular word; ordinary capitals and punctuation have regression coverage. No known logo string or expected racing term is used. An English model may refine case only when both models agree on the letters, ignoring case and spacing. Case disagreements remain reviewable. The full original crop stays as image evidence.

The small red credit heading, punctuation, unusual fonts and unseen layouts remain limitations. Confidence is not an accuracy percentage.

## Packaging

The build versions JS module imports and CSS so existing browsers fetch the new engine. Hosted files use local models under the deployment subpath. The single-HTML download embeds the same runtime and models. File navigation is blocked by the managed browser policy, so its document is tested via a local HTTP response instead. Direct file:// operation remains unverified on a user's computer.

Multiple decorative logos, small kana, stylized Latin letters, small text and missed detection remain limitations. Every result requires comparison with its image before export as confirmed text.


## Continuous display tracking and picture-text filtering

The review controller now tracks the same display by video coordinates, OCR reading and a 640-pixel grayscale frame atlas. Compatible OCR fluctuations can share one interval when local visual evidence agrees. A visible unchanged patch can bridge a missed detection. An observed blank or an overlapping replacement ends the track; different number sequences never merge. The original/other readings remain reviewable. Manual re-reading inside a known interval does not shorten or duplicate it, and human edits are retained.

Unit checks cover repeated observations, spelling fluctuation, missed detections, blank-frame reappearance, changed numbers, overlapping detector duplicates, independent equal words, manual re-reading, exclusions and human edits. A controlled browser rendering checks that compression of identical text still matches while a one-character glyph change does not. These checks do not establish accuracy for arbitrary motion, fades or cuts in the user's original video.

Default filtering prioritizes outlined/colored captions and moves plain-panel or logo-like results into a separate candidate list. This is an appearance heuristic, not semantic identification of screenshots. Candidates can be restored and the user can select all recognized text. A timed rectangle masks a user-selected picture before OCR; overlapping detections and active tracks are excluded during that interval.

Actual-image-derived video UI checks cover continuous ranges, logo candidates, restoring and excluding rows, all-text mode, CSV target selection, a 0–1 second rectangle exclusion, resuming the caption at 1–2 seconds, removing the rectangle and mobile width. The newest screenshot examples of inserted web UI and counters are not available as original video frames in the workspace; no claim is made that those original sequences were run end-to-end.
