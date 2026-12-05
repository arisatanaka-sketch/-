# OCR validation and remaining limits

The OCR engine is now PP-OCRv4 Japanese recognition plus DBNet detection, running locally through ONNX Runtime Web 1.22.0. The prior Tesseract/bright-band pipeline has been removed.

## Real-image checks

Five privately supplied screenshots contain an italic white title, an orange heading beside a logo, a blue subtitle, a mixed blue/yellow subtitle, and six separate name/credit lines. The screenshots and their transcriptions are kept outside the repository.

The actual browser pipeline automatically detected and correctly read the main title, orange heading and blue subtitle: **3 of the 4 single-caption images** had an exact main-caption match, ignoring spacing. Extra logo text is also detected and is not always correct. The mixed-color subtitle still confuses small kana. Three of the six credit/name lines matched, ignoring spacing; Latin case, a slash, and the red heading still have errors. These are distinct region-level checks, not a claim that three complete screenshots or an entire video are perfect.

A lossless WebM derived from each of four real screenshots exercised the production upload/scan UI: correct title, heading, blue subtitle, three correct name lines, separate credit cards, merging across consecutive sampled frames, confirmation, CSV export and mobile width. This does not establish quality on transitions, moving text, or subtitle timing in an original video.

The recognizer compares the original crop with a color-isolated version. Substantial alternative text with sufficient confidence is retained as a review candidate; differences flag the row even when the primary confidence is high. No reference transcription, racing-word correction, forced case conversion or small-kana replacement is applied to OCR output. Confidence is not an accuracy percentage.

## Packaging

The build versions JS module imports and CSS so existing browsers fetch the new engine. Hosted files use local models under the deployment subpath. The single-HTML download embeds the same runtime and models. File navigation is blocked by the managed browser policy, so its document is tested via a local HTTP response instead. Direct file:// operation remains unverified on a user's computer.

Multiple decorative logos, small kana, stylized Latin letters, small text and missed detection remain limitations. Every result requires comparison with its image before export as confirmed text.
