# Asset provenance

All visual assets in Krikbuzz Live are original or open-licensed. No stock photos, broadcast
footage, league marks, sponsor logos, player cutouts or stock avatars are used.

| Asset | Location | Source / licence | Notes |
| --- | --- | --- | --- |
| Floodlit cricket stadium illustration | `frontend/public/art/stadium-night.svg` | Original vector illustration created for this project (no external references) | Used as the home hero artwork and as editorial crops for recap/highlight thumbnails. No baked-in numbers, text, sponsors or people. Falls back to a CSS gradient panel if the file fails to load. |
| Krikbuzz mark / PWA icons | `frontend/public/favicon.svg`, `frontend/public/icons/icon.svg` | Original SVG created for this project | Simple cricket-ball/emerald mark used in the header, manifest and notification icon. |
| Inter Variable font | bundled by `@fontsource-variable/inter` (`frontend/package-lock.json`) | SIL Open Font License 1.1 | Self-hosted via the npm package; no external font hotlinks. |
| Team marks | generated in `frontend/src/utils.ts` (`TeamBadge`, `teamShort`) | Original code | Two-letter monograms for the fictional teams Mumbai Blues and Coastal Gold. |
| Avatars | generated in `frontend/src/utils.ts` (`initials`) | Original code | Initials only, never stock avatars or flags. |

The generated photo was not used: image generation was unavailable, so the documented fallback
(original minimal pitch/stadium SVG artwork) is used and the page hierarchy is kept intact.
