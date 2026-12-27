# Stormland

Een strategiespel in de geest van Command & Conquer, Warcraft en Age of Empires, waarin het weer het slagveld verandert en je officieren zelf vechten.

- **Kaarten:** Rivierland, Glasmeer, Tweestroom, Hoogland en Duinen. Ze komen uit de kaartgenerator, dus elke partij is anders.
- **Weer:** droogte legt de rivier droog, storm zet haar vol. Bliksem smelt zand tot fulguriet, de grondstof. Met een weertoren stuur je de storm.
- **Weer:** onweer, zandstorm, vorst en mist wisselen elkaar af. Elk weer verandert zicht, rivier, tempo of fulguriet.
- **Officieren:** geef één opdracht (val aan, houd stand, plunder, bewaak) en ze voeren die zelf uit, elk met een eigen karakter en vaardigheid. Ze leren van wat ze meemaken, hebben moreel en vetes, en stellen zelf plannen voor.
- **Spelen:** tegen de computer (drie niveaus) of online met maximaal vier spelers, tegen elkaar of samen.

## Ontwikkelen

```sh
npm install
npm run dev      # lokaal spelen
npm test         # spelkern, kaarten en multiplayer
npm run build    # naar dist/
npm run relay    # eigen kennismakingsserver; open het spel met ?relay=ws://localhost:8787
```

Elke push naar `main` wordt getest en, als de repo openbaar is, op GitHub Pages gezet (Settings > Pages > Source: GitHub Actions).

## Opbouw

| Map | Wat | Weet niets van |
| --- | --- | --- |
| `src/sim` | Spelkern: regels, kaart, gevecht, weer, officieren. Deterministisch, 10 stappen per seconde. | browser, beeld, netwerk |
| `src/ai` | Computertegenstander. Geeft dezelfde opdrachten als een mens. | beeld, netwerk |
| `src/net` | `Relay` verdeelt opdrachten per stap; `Transport` is de verbinding. | beeld |
| `src/render` | 3D-beeld met Three.js. Leest de toestand, verandert niets. | netwerk |
| `src/ui` | Bediening, paneel, geluid. | |
| `src/theme.ts` | Alle namen, teksten en kleuren. | regels |

### Oefenmissie en uitleg

- `src/ui/tutorial.ts` zet een gewone partij klaar met een kleine, passieve buitenpost. Een stap is een titel, een tekst, wat er moet oplichten (`GameUi.find`) en wanneer hij klaar is. De missie grijpt rechtstreeks in de toestand in en is daarom alleen voor één speler; `PROTO` hoeft er niet voor omhoog.
- De uitleg (`help()` in `src/main.ts`) haalt eenheden en gebouwen uit de regels, dus nieuwe eenheden staan er vanzelf in.

### Naar het echte spel

- **Spelserver:** alleen opdrachten gaan over de lijn. Nu draait `Relay` bij de gastheer; dezelfde klasse kan op een Node-server draaien. Daarvoor is een nieuwe `Transport` nodig (bijvoorbeeld WebSocket) naast die in `src/net/p2p.ts`.
- **Apps:** de webversie is met Capacitor (Android, iOS) en Tauri of Electron (Mac, Windows) in te pakken. Bediening werkt al met muis en touch.
- **Versies:** verhoog `PROTO` in `src/sim/rules.ts` bij elke wijziging die een partij anders laat verlopen, zodat verschillende versies niet samen spelen.

### Beperkingen van de Pages-versie

- Spelers verbinden rechtstreeks (WebRTC). Openbare Nostr-relays regelen de kennismaking. Zonder TURN-server lukt dat niet op elk netwerk, vooral mobiel en zakelijk.
- Elke speler heeft de volledige toestand in het geheugen; een aangepaste client kan dus door de mist kijken.

### Regels voor `src/sim`

Geen `Math.random`, `Math.sin`, `Date` of DOM: alle toestellen moeten exact hetzelfde uitrekenen. Toeval komt uit `rand(state)`.
