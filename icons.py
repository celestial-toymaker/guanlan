"""Local identification marks from public FMP image links. No browser tracking."""
from pathlib import Path
import json, time
import requests
ROOT=Path(__file__).parent
folder=ROOT/'public'/'marks'
folder.mkdir(parents=True,exist_ok=True)
groups=json.loads((ROOT/'symbols.json').read_text())
with requests.Session() as session:
    for sym in sum(groups.values(),[]):
        dest=folder/(sym+'.png')
        if dest.exists():continue
        code=sym.replace('-USD','USD')
        url=f'https://financialmodelingprep.com/image-stock/{code}.png'
        try:
            response=session.get(url,timeout=(5,12))
            if response.ok and response.content.startswith(b'\x89PNG\r\n\x1a\n') and 300<len(response.content)<280000:
                dest.write_bytes(response.content)
            else: print(sym,response.status_code)
            if response.status_code==429:break
        except requests.RequestException as e:
            print(sym,e)
        time.sleep(.4)
