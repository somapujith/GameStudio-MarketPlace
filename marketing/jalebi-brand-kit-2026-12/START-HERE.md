# Jalebi Games — Hyderabad. Now playing.

Start with **campaign-overview.jpg** to see the six designs together. Open **studio.html** in Chrome or Edge to edit a headline, change supporting copy, switch sizes, and download your poster. It works offline; no account or installation needed.

## Ready to publish

- `exports/feed/`: six 1080 × 1350 PNGs.
- `exports/story/`: six 1080 × 1920 PNGs, with extra space for story controls.
- `exports/square/`: six 1080 × 1080 PNGs.
- `exports/identity/`: profile avatar, social cover and wordmark previews.
- `campaign-copy.md`: matching captions, short on-art text, optional expanded copy and alt text.
- `Jalebi-Games-Poster-Collection.pdf`: all six feed posters in one shareable PDF.

## Reuse the identity

- `Jalebi-Games-Brand-Guide.pdf`: eight-page visual guide.
- `brand-guide.html`: the editable HTML source of the guide.
- `brand-strategy.md`: positioning, voice, campaign pillars and a two-week publishing plan.
- `brand-tokens.json`: reusable colours, typefaces, sizes and margins.
- `templates/`: 18 self-contained SVG poster masters plus four identity assets. SVG text is editable; install Bricolage Grotesque and Plus Jakarta Sans when using another design application. The included offline studio already embeds these fonts. SVG import support varies across design applications; PNGs are the stable publishing output.
- `assets/`: original mascot, artwork and openly licensed font files with their licenses. Ink and cream wordmarks have transparent backgrounds: place them on a contrasting surface.

The permanent signature stays **Gully made. Game ready.** The campaign line is **Hyderabad. Now playing.** Keep them separate: one is the enduring brand; the other is this campaign's invitation.

## Editing and export

1. Open `studio.html` and select the design and size.
2. Edit the two headline lines and the short supporting copy. The fit indicator blocks export if copy crosses the right safe edge.
3. Visually check your changes, especially unusually long words. Text does not auto-shrink or wrap.
4. Download PNG to publish or SVG for further editing. Keep the original masters for future campaigns.
5. Pair the image with its matching caption and alt text. Preview a story in the destination app before posting: interface overlays differ by placement and device.

These are digital RGB assets. The feed and square exports are social-media sizes, not press-ready print files with bleed or CMYK profiles. Ask your printer for a production specification before making physical posters.

## Artwork and claims

The two new city and tiffin illustrations are AI-generated campaign art. Other illustration and mascot assets come from the existing Jalebi Games project. These visuals are **not gameplay screenshots**. They express the setting; they do not imply that every depicted object, character or location is in a game.

Copy reflects the local game manifests inspected for Nawabi Raj, Autowala and Tiffin Centre. No app-store badge, release-date promise, invented rating or unsupported popularity claim is included. Before publishing, confirm that your public catalogue and destination links match the campaign. Regional-language variants should get a fluent local review.

The website and application code were not changed as part of this kit.

## Rebuilding the deliverables

From the repository root:

```
python marketing/jalebi-brand-kit-2026-12/tools/build_kit.py
python marketing/jalebi-brand-kit-2026-12/tools/render_kit.py
```

The renderer needs Python Pillow, Playwright and a Chromium executable. Its default Chromium path is this workstation's existing browser; change `CHROME` in the script if rendering elsewhere. Rebuild after editing the source, since the studio embeds a copy of every master. `qa.json` records text-bound checks and an actual editor PNG download test.
