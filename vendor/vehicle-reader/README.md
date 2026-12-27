# Vehicle photo check

Google MediaPipe EfficientDet-Lite0, quantized int8, COCO, version 1. The unchanged TensorFlow Lite model is distributed under Apache 2.0. See LICENSE and [the model card](https://www.kaggle.com/models/tensorflow/efficientdet/tfLite/lite0-detection-metadata/1).

[Original file](https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite). SHA-256 0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb.

The browser loads the model from AutoFlow and checks that the selected photo contains a prominent vehicle. A failed check prevents the photo action. Detection is probabilistic. Employees must confirm they chose an exterior photo.

## Licence reader assets

The build copies the PDF.js worker, Tesseract.js worker and core, and the Arabic and English models from the pinned npm packages. The language data uses the [Apache-2.0 Tesseract model family](https://github.com/tesseract-ocr/tessdata_best/blob/main/LICENSE), packaged and optimized by the [Tesseract.js trained-data project](https://github.com/naptha/tessdata). MediaPipe supplies its package license and notice beside the WebAssembly assets.

The Tesseract worker carries its original license sidecar beside the script. The public `licenses` directory contains the engine, model and PDF.js licenses and the license texts for buffer, ieee754, regenerator-runtime and zlibjs. The vendored texts come from the installed packages at the versions shown in the filenames.
