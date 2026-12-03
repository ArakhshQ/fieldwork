# Renders public/og.png and public/apple-touch-icon.png from tools/og-image.html and the favicon.
# Needs Python Playwright with a Chromium: python3 tools/render-images.py
import asyncio, pathlib
from playwright.async_api import async_playwright
root = pathlib.Path(__file__).resolve().parent.parent
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**({'executable_path': '/usr/bin/google-chrome', 'args': ['--no-sandbox']} if pathlib.Path('/usr/bin/google-chrome').exists() else {}))
        pg = await b.new_page(viewport={'width': 1200, 'height': 630})
        await pg.goto((root / 'tools/og-image.html').as_uri()); await pg.wait_for_timeout(400)
        await pg.screenshot(path=str(root / 'public/og.png'))
        svg = (root / 'public/favicon.svg').read_text().replace('<svg ', '<svg width="180" height="180" ', 1).replace('rx="9"', 'rx="0"')
        pg2 = await b.new_page(viewport={'width': 180, 'height': 180})
        await pg2.set_content(f'<html><body style="margin:0">{svg}</body></html>')
        await pg2.screenshot(path=str(root / 'public/apple-touch-icon.png'))
        await b.close()
asyncio.run(main())
