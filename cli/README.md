# codehunt CLI

```bash
pip install requests
export FIRECRAWL_API_KEY=fc-...
python codehunt.py find "Allbirds" --site allbirds.com
python codehunt.py report Allbirds DEAL16 worked
```
Runs on a laptop, or on a phone with Termux (Android) or a-Shell (iPhone). Tests: `python -m pytest -q tests`.
`verify` (Playwright) tries the top found codes in your own cart in a visible browser; see the extension for the same thing in one click.
