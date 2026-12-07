# Práce na PicsViewer

PicsViewer je česká offline desktopová aplikace postavená na Electronu. Distribuce cílí na přenosný adresář pro Windows x64. Používá původní rozhraní s kompaktním seznamem a náhledem, uzpůsobené klávesnici.

Začni dokumenty [.std/digest.md](.std/digest.md) a [.std/lessons.md](.std/lessons.md). [Mapa kódu](docs/MAP.md) se vytváří příkazem `std map`. [README](README.md) uvádí příkazy a [seznam funkcí, operací a scénářů](docs/OVLADANI.md) uvádí očekávané chování.

## Zásady projektu

- Práci se soubory, dekódování a tisk drž v hlavním procesu nebo v řízeném podprocesu. Rozhraní přistupuje k operacím přes úzké API preloadu.
- Technický typ souboru, zvlášť u grafiky, ber pokud možno z dekodéru. Název přípony pomáhá s filtrováním a nasměrováním souboru.
- Zachovej rychlou odezvu výběru i u pomalých náhledů. Po změně výběru dokončená práce smí upravit jen dokument, ke kterému patří.
- Oblíbené složky, stav oken a uživatelské volby drž v přenosné konfiguraci vedle aplikace. Při chybě souboru konfigurace musí rozhraní zůstat spustitelné.
- Převody zapisují kopie, kolize názvů řeš bezpečně. ZIP slouží jako zdroj ke čtení.
- Při změně formátů aktualizuj způsob zjišťování podpory i uživatelskou dokumentaci.

## Ověření

Po úpravách spusť `npm test` a `npm run test:desktop`. Změny distribuce ověř příkazem `npm run build`, kontrolou obsahu ZIPu a spuštěním rozbaleného programu ve Windows. Automatické ověření tisku a fyzický výtisk mají různé předpoklady. V deníku zaznamenej, které ověření opravdu proběhlo.

## Standardy

Etapa projektu je **S2**. Dočasnou kopii [Ondřejových standardů](https://github.com/OndrejKaplan-DRM/STANDARDS) drž vedle projektu. Z kořene PicsViewer spusť tyto příkazy.

```sh
python3 ../STANDARDS/scripts/std.py session start "Pracovní cíl" --repo .
python3 ../STANDARDS/scripts/std.py check . --eslint
python3 ../STANDARDS/scripts/std.py map .
python3 ../STANDARDS/scripts/std.py session end "Ověřený výsledek" --repo .
```

Příkaz `std log` průběžně ukládá rozhodnutí, ukončené pokusy, opravené chyby a poznámky. Do historie projektu patří původní `.std/journal.jsonl` i jeho výtah. Standardy popisují i centrální deník pro sešny s autorizovaným přístupem k zápisu. V této sešně se deník ukládá do repozitáře PicsViewer.
