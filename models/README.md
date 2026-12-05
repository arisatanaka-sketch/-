# Japanese scene-text OCR

PaddleOCR / RapidOCR PP-OCRv4 models, Apache-2.0 (LICENSE.txt). ONNX Runtime Web 1.22.0 is MIT (ONNXRUNTIME-LICENSE.txt). All inference runs locally in the browser.

The model bytes were obtained from the publicly distributed `textsnap-onnx-pack-v0.1.0-x64.zip` release, without executing the Windows binaries:
https://github.com/matatabi072/textsnap/releases/tag/v0.1.0

The detector and recognizer hashes match RapidOCR's published default-model manifest:
https://github.com/RapidAI/RapidOCR/blob/main/python/rapidocr/default_models.yaml

| Local file | Upstream model | SHA-256 |
| --- | --- | --- |
| ppocr-det-v4.onnx | ch_PP-OCRv4_det_mobile | d2a7720d45a54257208b1e13e36a8479894cb74155a5efe29462512d42f49da9 |
| ppocr-japan-v4.onnx | japan_PP-OCRv4_rec_mobile | e1075a67dba758ecfc7ebc78a10ae61c95ac8fb66a9c86fab5541e33f085cb7a |
| ppocr-japan-dict.txt | Matching Japanese character dictionary from the same release | 1dcfcb41eec90576a945b3084f22ade11ced506e24f14879245b071698f308e8 |

`npm run prepare:ocr` validates every model/dictionary checksum before copying assets. The dictionary is a character vocabulary, not a racing-word correction list. OCR output is not replaced with expected words or test transcriptions.

The final space-only dictionary entry is intentional. Preserve the exact bytes, including line endings; `.gitattributes` disables text conversion for this vocabulary.

## Latin-letter recognition supplement

The English PP-OCRv4 model and matching character vocabulary are copied byte-for-byte from `multilingual-purejs-ocr@1.0.1` (PaddleOCR model data, Apache-2.0):
https://www.npmjs.com/package/multilingual-purejs-ocr/v/1.0.1

Package integrity: `sha512-qsPkLqwgCiueO5NEvw0CKAmdZnjsZTcqg4NhQluYlIxQkHU3Xj2qWxhog1QyvUo8p8inK/66y3AFKMYFrF5dEg==`.

| Local file | Package file | SHA-256 |
| --- | --- | --- |
| ppocr-en-v4.onnx | models/en_PP-OCRv4_rec_infer.onnx | 5ca59a096cf493d5fd5044b9ccc1bdea9229fbcf656bd76040ff80a00201ee16 |
| ppocr-en-dict.txt | models/en_dict.txt | a42bfb563dbbf7e2e9ede54dfa051473ca9010b4edfe64b370d570b42f38bd40 |

The browser loads this model only for Latin-letter text. It can refine letter case after the Japanese and English models agree on the letters, ignoring case and spacing. It cannot remove a logo prefix or replace a word. Case disagreement remains visible for review.
