# Funkce, operace a scénáře

## Seznam funkcí

| Oblast | Funkce |
| --- | --- |
| Navigace | Práce se složkou nebo samostatným souborem, klávesové listování a skoky, filtr názvu a řazení, až 32 oblíbených cest, výběr více souborů pro dávku. |
| Náhled | Obrazové formáty, první strana PDF, náhled obsahu Office Open XML a OpenDocument, procházení podporovaných položek uvnitř ZIPu. |
| Kontrola souboru | Cesta, typ, přípona, velikost, dostupné atributy a časy, obrazové rozměry a dostupná metadata. |
| Úpravy | Ořez, změna rozlišení, otočení a zrcadlení, RGB nebo odstíny šedi, změna bitové hloubky podle zvoleného formátu, nastavení kvality a uložení podporovaných metadat. |
| Export | Jednotlivý převod a dávkový převod vybraných obrázků, volba cíle a způsobu kódování. |
| Tisk | Náhled tisku, otočení papíru na šířku nebo na výšku a systémová nabídka tisku. |
| Přenositelnost | Uložení oblíbených cest, velikosti okna, šířky a viditelnosti panelů i uživatelských voleb do adresáře aplikace. |

## Seznam operací

| Operace | Ovládání |
| --- | --- |
| Otevřít složku nebo soubor | Tlačítka **Složka** a **Soubor**, `Ctrl+Shift+O` a `Ctrl+O` |
| Přejít přímo na cestu nebo filtrovat názvy | `Ctrl+L` nebo `Ctrl+F` |
| Projít předchozí a další soubor | Šipky. `Shift` se šipkou rozšiřuje výběr. |
| Otevřít položku nebo změnit složku | `Enter` otevře složku či ZIP, `Alt+↑` přejde výš, `Alt+←` a `Alt+→` procházejí historií. |
| Označit soubory | `Insert` označí aktuální položku, `Ctrl+A` všechny zobrazené položky. Lze použít také `Ctrl` nebo `Shift` s kliknutím. |
| Obnovit seznam | `F5` |
| Přeskočit více položek | `Page Up` / `Page Down`. Výchozí skok je 50, v nastavení jej lze změnit. |
| Přejít na první a poslední položku | `Home` / `End` |
| Přepnout přizpůsobení a skutečnou velikost | `Mezerník`. Přiblížení upraví tlačítka **+** a **−** nebo kolečko. Přiblížený obrázek lze táhnout. |
| Vrátit se k oblíbené cestě | Nabídka **Oblíbené** |
| Přidat nebo odebrat aktuální cestu | `Ctrl+D` |
| Zjistit formát, rozměry, velikost a metadata | Panel **Technické údaje**, přepnutí viditelnosti `Ctrl+2`. Cestu lze zkopírovat tlačítkem v panelu. |
| Změnit seznam nebo využít celou obrazovku | Nabídka **Zobrazení**, `Ctrl+1` pro viditelnost seznamu, `F11` pro celou obrazovku |
| Procházet položky uvnitř ZIPu | Otevřít archiv a vybrat soubor nebo podsložku v seznamu |
| Upravit a uložit kopii | **Úpravy** nebo `Ctrl+E` |
| Převést více obrázků naráz | Vybrat zdrojové soubory a použít **Převod** nebo `Ctrl+B` |
| Vytisknout náhled | **Tisk** nebo `Ctrl+P` |
| Otevřít nastavení nebo nápovědu | `F10` nebo `F1` |

## Scénáře použití

1. **Rychle projdu sérii fotografií.** Otevřu složku a snímky procházím šipkami. Při delším listování použiji stránkové skoky. Rozmazání posoudím po přepnutí na skutečnou velikost.
2. **Vrátím se k pravidelnému zdroji.** Přidám pracovní adresář mezi oblíbené, přizpůsobím panely a pokračuji po příštím spuštění se stejným nastavením.
3. **Zjistím přesné parametry zdrojového snímku.** Vyberu obrázek a v panelu vlastností zkontroluji typ, skutečné rozměry, velikost v bajtech i kB a dostupná EXIF data. Užitečné při kontrole výstupů z různých programů i fotoaparátů.
4. **Vyberu obrázek z obdrženého ZIPu.** Otevřu archiv a procházím jeho obsah přímo v aplikaci. Export z náhledu uloží samostatný soubor do zvoleného cíle.
5. **Z fotek připravím menší a jednotné kopie.** Označím více obrázků, nastavím formát, rozměry nebo kvalitu a zvolím výstupní složku.
6. **Vyříznu detail a připravím tisk.** V okně **Úpravy** vymezím ořez myší nebo čísly v pixelech, zvolím výstupní parametry a uložím kopii. Otevřu ji v prohlížeči a vyvolám tisk.
7. **Rychle poznám dokument podle obsahu.** Přejdu na PDF a zobrazím první stranu. U dokumentů Office pomůže orientační náhled začátku textu, prvního viditelného listu nebo prvního snímku prezentace.
8. **Přesunu aplikaci na jiný disk.** Po zavření zkopíruji přenosný adresář včetně `data/`. Díky tomu přenesu i uživatelské volby a oblíbené cesty.

## Formáty a kvalita náhledů

| Operace | Formáty |
| --- | --- |
| Běžné obrazové vstupy | JPEG, PNG, GIF, WebP, AVIF, BMP, TIFF, SVG, ICO. Kratší animace GIF a WebP se v náhledu mohou přehrát. |
| Další obrazové vstupy | HEIC/HEIF, JPEG XL, JPEG 2000, PSD/PSB, QOI, TGA a varianty RAW. Rozpoznávané přípony jsou v [registru formátů](../src/main/formats.js). Podpora jednotlivých variant závisí na dekodéru. |
| Obrazový výstup | JPEG, PNG, WebP, AVIF, TIFF, GIF, BMP, ICO, JPEG XL, JPEG 2000, TGA a QOI. Výstup ukládá první snímek animace nebo první stránku vícestránkového souboru. |
| Dokumenty | PDF, DOCX/DOCM, XLSX/XLSM, PPTX/PPTM, ODT, ODS, ODP, TXT, MD, CSV a TSV |
| Archiv | ZIP. Náhled čte položky v archivu přímo, export ukládá kopii do vybrané složky. Pro náhled je podporovaná nešifrovaná položka do 128 MiB. |

PDF se vykresluje po první straně. Náhled dokumentu Office nebo OpenDocument se sestavuje přímo z uložených dat. Word a Writer ukazují začátek textu do dostupného zlomu první strany. Excel a Calc ukazují výřez prvního viditelného listu s uloženými hodnotami. PowerPoint a Impress ukazují text prvního snímku. U složité sazby, grafů, obrázků a písem počítej s orientačním zobrazením obsahu. Staré binární soubory DOC, XLS a PPT jsou mimo rozsah zobrazení této verze.

Některé obrazové volby se zobrazí jen u relevantních výstupů. JPEG, WebP, AVIF, JPEG XL a JPEG 2000 mají nastavitelnou kvalitu. PNG, TIFF, JPEG XL a JPEG 2000 mají nastavitelnou bitovou hloubku. PNG a GIF umožňují práci s paletou. Největší velikost ikony je 256 × 256 px. Vlastnosti vypíšou nalezená obrazová metadata a dostupné atributy souborového systému, například režim jen pro čtení nebo symbolický odkaz.
