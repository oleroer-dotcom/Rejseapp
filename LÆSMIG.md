# Rejseapp – webudgave til iPhone

Kultur, restauranter, oplevelser, hoteller, lokale vine og guide fra åbne kilder:
OpenStreetMap, Wikipedia, Wikivoyage og X-Wines (CC0). Ingen Google, ingen reklame, ingen sporing.
Favoritter (Min rejse) og gemte byer ligger kun på din telefon.

## 1. Lav vinfilerne (på iMac'en, én gang)
Kræver at `vin-installer.sh` er kørt.
```
cd ~/Documents/Rejseapp
python3 vin-eksport.py
```
Det laver en fil pr. land i `web/vin/` (fx `IT.json`, `FR.json`).

## 2. Læg webudgaven på GitHub Pages
1. Gå til github.com → **New repository** → navn `rejseapp` → **Public** → **Create repository**.
2. Klik **uploading an existing file**, og træk **alt indholdet** af mappen `web` ind
   (index.html, app.js, style.css, sw.js, manifest.webmanifest, ikonerne og mappen `vin`). Klik **Commit changes**.
3. **Settings → Pages** → Source: **Deploy from a branch** → Branch: **main** og **/ (root)** → **Save**.
4. Efter 1–2 minutter ligger appen på `https://DIT-BRUGERNAVN.github.io/rejseapp/`

## 3. På iPhonen
Åbn adressen i **Safari** → del-knappen → **Føj til hjemmeskærm**. Så åbner den som en app.

## Uden net på rejsen
- Søg byen, mens du har net, og vent til listerne er hentet.
- ⚙︎ → **Gem denne by til brug uden net**. Byen ligger derefter på forsiden.
- Kortudsnit, du har set, gemmes også. Søgning og nye byer kræver net.

## Opdateringer
Upload de ændrede filer til samme repository igen. Telefonen henter dem næste gang den har net.
