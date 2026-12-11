# SmartGreenhouse

Web stranica za pametni plastenik. Čita isti Firebase projekat (`smartmonitor-7b800`) i iste ključeve
kao aplikacija ASD Garden 4.0, pa stranica i aplikacija uvijek pokazuju isto stanje.

## Šta je gdje

| Fajl | Uloga |
|---|---|
| `index.html` | Struktura stranice |
| `css/styles.css` | Izgled |
| `js/data.js` | Veza s Firebase bazom, pragovi, ocjena zdravlja. **Konfiguracija je na vrhu ovog fajla.** |
| `js/scene3d.js` | 3D model plastenika po fotografijama makete, 45 × 50 cm (three.js) |
| `js/app.js` | Brojevi, graf, prekidači, kamera, kartice s detaljima o dijelovima, animacija naslova |
| `js/vendor/three.min.js` | three.js r128 (MIT licenca) |
| `fonts/` | Inter (SIL OFL licenca, isti font kao u aplikaciji) |
| `aplikacija/` | Aplikacija ASD Garden 4.0 kao web aplikacija (radi i na iPhoneu). Otvara se na `/aplikacija/`. Upute su u `aplikacija/UPUTE.txt` |

## Tab „Aplikacija”

Zadnji tab u navigaciji vodi na sekciju `#aplikacija`. Na računaru i tabletu aplikacija radi u okviru telefona
pored teksta (učitava se tek kad se sekcija približi). Na telefonu (do 640 px) okvir se ne učitava, nego kartica
„Otvori” otvara aplikaciju preko cijelog ekrana, odakle se na iPhoneu dodaje na početni ekran (Podijeli ▸ Dodaj na
početni ekran).

Aplikacija je ASD Garden 4.0: ista kao na Androidu (Pregled, Senzori, 3D obilazak, Rezervoar, Energija, AI,
Obavijesti, Postavke, računi i dozvole). Prijava je emailom i šifrom ili Google računom, s istim računima kao na
Androidu. Prijava licem i widget postoje samo u Android aplikaciji. Zadana tema je svijetla.

Folder `aplikacija/` se pravi iz projekta ASD Garden:

```
node web-src/build-web.js putanja/do/SmartGreenhouse/aplikacija
```

Za Google prijavu na stranici dodaj domen stranice u Firebase konzoli: Authentication ▸ Settings ▸ Authorized domains.

## Kako stranica dolazi do podataka

1. Firebase Web SDK: sluša `senzori`, `postavke` i `.info/connected`. Promjene stižu odmah.
   Ako je posjetilac prijavljen u aplikaciju na istoj stranici, čita se kao taj račun (prijava se dijeli).
2. Ako se SDK ne učita ili u 7 sekundi ne isporuči podatke, stranica čita bazu preko REST-a svake 3 sekunde.
3. Ako baza uopće nije dostupna, prikazuju se demo podaci s jasnom oznakom „Demo podaci”,
   a veza se provjerava svakih 20 sekundi. Demo se gasi sam čim baza odgovori.

Stranica upisuje samo `postavke/automatsko_zalijevanje` i `postavke/otvaranje_prozora`.

## Dijelovi na 3D modelu

Klik na Raspberry Pi, senzor ili drugi dio modela približi kameru tom dijelu i otvori karticu s opisom,
živim vrijednostima i ključem u bazi. Zatvara se dugmetom, tipkom Esc ili klikom u prazno.

- Tekst kartica (naziv, opis, specifikacije) je u `js/app.js`, objekat `PARTS`. Tu se upisuje tačan model senzora.
- Ugao i udaljenost kamere za svaki dio su u `js/scene3d.js`, objekat `FOCUS`.
- Ventilator i LED traka nemaju ključ u bazi, pa kartica to i kaže. Kad ih kontroler počne upisivati,
  dodaju se u `PARTS` isto kao pumpa (`set` je naziv ključa u čvoru `postavke`).

Specifikacije na kartici Raspberry Pi 4 su opšte za model 4 B. Količina memorije zavisi od verzije ploče.

## Podešavanje (`js/data.js`, objekat `SG.config`)

- `allowControl: false` pretvara prekidače u prikaz bez upisa u bazu.
- `demoFallback: false` isključuje demo podatke.
- `defaultCamera` je adresa kamere kad u bazi nema `senzori/kamera_url`.

## Objavljivanje

Stranica je statična, pa radi na bilo kojem hostingu. Najkraći put je Firebase Hosting u istom projektu:

```
npm install -g firebase-tools
firebase login
firebase init hosting      # projekat smartmonitor-7b800, javni folder: ovaj folder
firebase deploy --only hosting
```

Za brzu provjeru na računaru dovoljno je otvoriti `index.html` u pregledniku.

## Sigurnost baze (privatna baza)

Baza je privatna: pravila traže prijavljenog korisnika (`auth != null`). Stranica i web aplikacija se zato
same prijave **anonimno** (bez imena i lozinke) i šalju token uz svaki zahtjev. Korisnik se pamti u pregledniku,
pa se pri svakom otvaranju ne pravi novi. Token traje 1 sat i osvježava se sam.

Jednom u Firebase konzoli (projekat `smartmonitor-7b800`):

1. **Authentication → Get started → Sign-in method → Anonymous → Enable → Save.**
2. **Realtime Database → Rules**: zalijepi sadržaj fajla `database.rules.json` i klikni **Publish**.
   Pravila moraju dozvoliti čitanje i `napajanje` (tamo uređaj šalje energiju i nivo vode), inače kartice
   Solarni panel i Baterija pišu da pravila ne dozvoljavaju čitanje.

Napomene:
- Raspberry Pi koji upisuje u `senzori` mora biti prijavljen ili koristiti service account (Admin SDK).
  Ako šalje podatke bez prijave, i on će nakon promjene pravila dobiti „Permission denied”.
- Android aplikacija (Firebase SDK) također treba prijavu: `FirebaseAuth.getInstance().signInAnonymously()`
  prije čitanja baze. Unutar Android aplikacije web dio ide preko Android SDK-a, ne preko ovog koda.
- Anonimna prijava sprečava neprijavljeni pristup, ali svako ko otvori stranicu dobije anonimni nalog.
  Za stvarnu zaštitu prekidača postavi `allowControl: false` ili uvedi prijavu e-mailom.
- Ako je posjetilac prijavljen u aplikaciju ASD Garden (tab „Aplikacija”), stranica čita bazu kao taj račun.
  Anonimna prijava stranice je u zasebnoj Firebase instanci, pa ne odjavljuje prijavu u aplikaciji.

## Kamera

Kamera šalje sliku s lokalne adrese preko HTTP-a. Radi kad je uređaj u istoj mreži kao plastenik.
Na stranici objavljenoj preko HTTPS-a preglednik blokira HTTP sliku, pa stranica tada nudi link
za otvaranje prijenosa u novoj kartici.
