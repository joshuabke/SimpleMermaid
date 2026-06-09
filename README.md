# SimpleMermaid

MediaWiki extension for rendering Mermaid diagrams from a CDN.

Fork of [jmnote/SimpleMermaid](https://github.com/jmnote/SimpleMermaid). This branch (`overlay-viewer-gestures`) changes how diagrams are expanded and viewed.

## Changes from upstream

| Area | Upstream (`jmnote/SimpleMermaid`) | This fork |
| --- | --- | --- |
| Expand action | **Fullscreen** — uses the browser Fullscreen API (whole monitor) | **Expand viewer** — tab overlay like [MultimediaViewer](https://www.mediawiki.org/wiki/Extension:MultimediaViewer) |
| Mobile / iOS | Fullscreen API missing or unreliable; often no-op | Same overlay on all platforms; scroll position preserved on close |
| Pan & zoom | D-pad and +/- buttons only | Buttons plus drag, scroll wheel, and pinch-to-zoom |
| Close viewer | Exit fullscreen button | Close button, Escape, or click outside the diagram |
| Overlay look | Native fullscreen backdrop | White/dark overlay follows Codex `--background-color-base` |
| Dark mode | Mermaid theme switches with skin; fullscreen UI less consistent | Mermaid `dark` theme plus overlay/controls track skin; reacts to OS theme in auto mode |

No wiki config or `<mermaid>` attributes were added. Tag usage and installation are unchanged.

## Installation

`LocalSettings.php`

```php
wfLoadExtension( 'SimpleMermaid' );
```

## Usage

```wiki
<mermaid>
flowchart TD
	Start --> Check{OK?}
	Check -->|yes| Done
	Check -->|no| Retry
</mermaid>
```

Optional alignment:

```wiki
<mermaid align="center">
graph LR
	A --> B
</mermaid>
```

## UI Controls

- Diagram overlay buttons: `Copy`, `Expand viewer`
- Copy button: shows `Copied` feedback after copying the Mermaid source
- Expanded viewer (tab overlay, MultimediaViewer-style): drag/pinch/wheel zoom, directional pan, reset view, close, and Escape
- Dark mode: Mermaid uses the `dark` theme when the MediaWiki skin is in night mode (or OS dark when set to auto); overlay and controls follow Codex design tokens
