# PicsViewer

Přenosný prohlížeč pro Windows. PicsViewer prochází složky a ZIPy, ukazuje technické údaje a zvládá snímky upravit, převést a vytisknout. Rozhraní má kompaktní seznam souborů vedle náhledu a soustředí nejčastější operace kolem klávesnice.

## Spuštění ve Windows

1. Stáhni soubor `PicsViewer-1.0.0-win-x64.zip` a rozbal ho do složky, do které můžeš zapisovat.
2. Spusť `PicsViewer.exe`. Složku nebo soubor otevři z aplikace, zadáním cesty nebo přetažením do okna.
3. Procházej šipkami, mezerníkem přepínej přizpůsobení náhledu a skutečnou velikost. `Page Up` a `Page Down` skáčou o nastavený počet položek, `Home` a `End` přejdou na kraj seznamu.

Aplikace běží offline. Oblíbené cesty, rozložení a další nastavení jsou v `data/settings.json` vedle programu. Soubory prostředí Electronu jsou v `data/runtime/`. Při přenosu na jiné místo zavři aplikaci a přenes celý její adresář. Absolutní cesty k oblíbeným složkám musejí existovat i po přesunu.

K rychlé orientaci slouží [seznam funkcí, operací a scénářů](docs/OVLADANI.md). V něm je uvedeno i chování náhledů dokumentů a převodů.

## Sestavení a testy

Pro vývoj použij Node.js 22.13 nebo novější. Sestavení balíku navíc potřebuje Python 3, Git, curl a přístup k npm registru a GitHubu.

Z kořene repozitáře můžeš spustit přímo vývojovou kopii.

```sh
npm ci
npm start
```

| Příkaz | Účel |
| --- | --- |
| `npm test` | Automatické testy bez grafického okna |
| `npm run test:desktop` | Průchod desktopovým rozhraním v Electronu |
| `npm run build` | Sestavení přenosného ZIPu pro Windows x64 a otisku SHA-256 do `dist/` |

GitHub Actions ověřuje sestavení a spuštění rozbalené aplikace ve Windows x64. [Windows portable](.github/workflows/portable.yml)

Při kontrole staženého balíku srovnej hodnotu z `.sha256` s výstupem příkazu PowerShellu.

```powershell
Get-FileHash .\PicsViewer-1.0.0-win-x64.zip -Algorithm SHA256
```

## Struktura projektu

- `src/main/` obsahuje práci se soubory a nativní operace Electronu.
- `src/renderer/` obsahuje české rozhraní.
- `tests/` obsahuje automatické testy. V `scripts/` jsou nástroje pro sestavení a ověření desktopového rozhraní.
- `docs/` popisuje ovládání, scénáře, zdroje inspirace a mapu kódu.
- `.std/` uchovává vývojový deník a podklady auditu.

[Změny verzí](CHANGELOG.md) · [Vývojové předání](CLAUDE.md) · [Zdroje použitých knihoven](credits.json) · [Inspirace a návrhová rozhodnutí](docs/INSPIRACE.md)
