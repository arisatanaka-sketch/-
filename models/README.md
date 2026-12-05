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
