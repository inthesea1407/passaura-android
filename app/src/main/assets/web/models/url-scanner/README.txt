PassAura local link scanner - on-device AI model (format passaura-url-model-2)
==============================================================================
Runs offline in plain JavaScript. Nothing is uploaded.
  model.json   n-gram vocabulary, TLD table, top-10k domain ranks, 400 boosted trees
  weights.bin  one linear n-gram classifier (float32)
Pipeline: linear n-gram score + 36 structural URL features -> gradient-boosted trees -> probability.
Train: python3 tools/train_url_stack.py --data <datasets dir> --out <dir>   (stage 1 helper: tools/train_url_model.py)
Metrics: tools/url_model_report.json. The old format-1 files still load (url-scanner.js supports both).
Limit: it reads the URL text only; it cannot know a page's content or whether a clean-looking domain was hacked.
