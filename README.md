# Kahawa platform (private)

This repo holds the landing page for [kahawa.site](https://kahawa.site) and polished platform work for Kahawa, powered by Field Voice. The live demo is at https://app.kahawa.site/demo.

## Layout

- `landing/` – static landing page. Plain HTML + CSS, no build step. Images are in `landing/img/*.webp`.
- `app/` – core imported from 3xpp/kahawa@d020baf (MIT, see `app/LICENSE-MIT`) + new work.

## Preview

```
python3 -m http.server -d landing 8099
```

Then open http://localhost:8099.

## Note on content

The hero picture is an illustration. All demo data (farmers, reports, voices) is synthetic.

## Licence

Proprietary. Copyright 2026 Kahawa team. All rights reserved. See LICENSE.

The original offline pipeline (speech-to-text, Swahili word-list matching, fail-safe, officer dashboard) remains MIT-licensed and public in [3xpp/kahawa](https://github.com/3xpp/kahawa) (tag `hackathon-submission`).
