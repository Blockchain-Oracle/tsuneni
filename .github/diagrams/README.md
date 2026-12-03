# README diagrams

The README's pictures are rendered from `readme-system.mmd` (the system) and `readme-loop.mmd` (one rule firing, swap to callback). The themes use the app's own tokens (`apps/web/src/app/globals.css`). Edit the Mermaid source, then render light and dark PNGs into `.github/assets/` with Mermaid CLI 11.15.0 at 2× scale:

```sh
mmdc -i .github/diagrams/readme-system.mmd -o .github/assets/system-light.png -c .github/diagrams/mermaid-light.json -b '#F5F3EE' -s 2
mmdc -i .github/diagrams/readme-system.mmd -o .github/assets/system-dark.png -c .github/diagrams/mermaid-dark.json -b '#11100E' -s 2
mmdc -i .github/diagrams/readme-loop.mmd -o .github/assets/loop-light.png -c .github/diagrams/mermaid-light.json -b '#F5F3EE' -s 2
mmdc -i .github/diagrams/readme-loop.mmd -o .github/assets/loop-dark.png -c .github/diagrams/mermaid-dark.json -b '#11100E' -s 2
```

Mermaid CLI needs a local Chromium. Where Puppeteer can't find one, pass `-p puppeteer.json` with `{"executablePath": "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}`.
