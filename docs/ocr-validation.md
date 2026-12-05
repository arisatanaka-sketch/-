# OCR validation and remaining limits

The revision was checked against five privately supplied real screenshots with colored, outlined, italic captions and multiple name cards. Neither the screenshots nor their transcriptions are part of the repository.

Using automatic lower-half detection and the same candidate selection as the app, a full caption matched the visual transcription in **1 of 5 screenshots**. The blue caption matched. The italic title, orange heading, mixed-color subtitle, and multiple name cards still contain errors or missing text. This small sample is a regression check, not an accuracy estimate for other videos.

The changes improve color isolation and replace the old Japanese model with a pinned official tessdata_best model. A de-slanted candidate can help italic text but is not consistently correct. Confidence scores are not accuracy percentages. Results require image comparison, and low-confidence text stays in the raw-result disclosure instead of the main transcript.

A browser check used a lossless WebM derived from one of the actual supplied screenshots to exercise upload, automatic OCR, confirmation, CSV export and the mobile layout. It does not establish performance on changing video frames or subtitle timing.

Do not describe this version as reliable automatic proofreading. Multiple independent caption regions, unusual fonts and names remain unresolved.
