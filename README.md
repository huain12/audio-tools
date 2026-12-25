# Audio Tools Hub

Free online audio editing and conversion tools: **https://huain12.github.io/audio-tools/**

15 tools, all processed locally in the browser with the Web Audio API — files are never uploaded.

Tools: MP3 Cutter, Audio Trimmer, Audio Merger, Volume Booster, Speed Changer, Audio Reverser,
Fade In/Out, Loop Generator, Stereo to Mono, Waveform Viewer, Silence Remover, Audio Recorder,
WAV to MP3, MP3 to WAV, Audio Extractor from Video.

## Deployment (GitHub Pages)
1. Create public repo `audio-tools`.
2. Add `.github/workflows/extract.yml` (unzips `audio-tools.zip` to repo root, deletes zip, commits).
3. Upload `audio-tools.zip` to repo root; workflow extracts it.
4. Settings → Pages → Deploy from branch `main`, root `/`.
5. Verify https://huain12.github.io/audio-tools/ loads.

## Google Search Console
1. Add URL-prefix property `https://huain12.github.io/audio-tools/`.
2. Verify with the HTML file method (upload the given file to repo root) or HTML tag.
3. Submit sitemap: `https://huain12.github.io/audio-tools/sitemap.xml`.
4. Check indexing under Pages after a few days; request indexing for the homepage.

## Bing Webmaster Tools
1. Import the site from Google Search Console, or add it manually and verify.
2. Submit the same sitemap URL and check its processing status.

## Adsterra
Ads are configured in `assets/ads-config.js` (10 iframe-isolated banner slots per page +
Popunder + Social Bar, clearly separated from tool controls). Replace the keys there with your
own publisher codes if needed; set `enabled:false` to disable all ads.

## Third-party
MP3 encoding uses lamejs (LGPL) loaded lazily from CDN only on MP3 export.
See THIRD-PARTY-LICENSES.md.
