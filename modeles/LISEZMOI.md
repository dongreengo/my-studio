# Modèles d'IA embarqués

## isnet-general-use-quint8.onnx (détourage)
- Modèle : IS-Net « general use » (DIS — Dichotomous Image Segmentation), Xuebin Qin et al.
- Licence : Apache 2.0 (https://github.com/xuebinqin/DIS) — usage commercial autorisé.
- Fichier d'origine : isnet-general-use.onnx (projet rembg, licence MIT), 179 Mo.
- Transformé pour My Studio : quantification dynamique 8 bits (onnxruntime.quantization.quantize_dynamic, QUInt8) → 46 Mo,
  découpé en 2 morceaux (.part0, .part1) recollés par src/detourage/travailleur.js.
- Entrée : input_image [1,3,1024,1024], RGB, (pixel/255 − 0,5). Sortie : output_image [1,1,1024,1024] (0 = fond, 1 = objet).
