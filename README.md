# Schweizer Kartengenerator 3.16 – exakte Dreizonen-Grenze und rote Verwischmaske

Ausgangspunkt: vollständige Version 3.15. Die tonale Abstufung entlang der Landesgrenze entfällt. Neu: eigenständige, transparente rote Markierung in der Vorschau (35 %). Erst beim PDF-Export werden markierte Auslandsbereiche weichgezeichnet.

**Bei ausgewählter Gemeinde oder ausgewähltem Kanton und Kartentyp Luftbild:**
- A: ausgewähltes Polygon bitgenau in Originalfarben.
- B: übrige Schweiz unverändert in den bisherigen Graustufen.
- C: ab amtlicher Landesgrenze deutlich hellere, kontrastärmere Graustufen; genau ab der Grenze, überall dieselbe Tonwertkurve, kein Puffer.

Ohne Auswahl bleibt SWISSIMAGE vollständig farbig. Die Landesgrenze wird über das offizielle swisstopo-Layer mit mehreren offiziellen Abrufwegen geladen. Wenn die Landesgrenze nicht geliefert werden kann, wird das ausdrücklich rot angezeigt, mit Schaltfläche «Erneut laden». Die Anwendung meldet niemals «Dreizonen aktiv», solange die Grenze fehlt.

## Version 3.10.4-Dreizonen – auf funktionierendem 3.10.4-Farbfix aufbauend

**Die Dreizonendarstellung ist ausschliesslich aktiv, wenn im Bereich «Gebiet farbig hervorheben» eine Gemeinde oder ein Kanton tatsächlich ausgewählt wurde und der Kartentyp «Luftbild» lautet.** Ohne Auswahl bleibt das Luftbild wie zuvor vollständig farbig.

1. **Zone A – ausgewählte Gemeinde bzw. Kanton:** originale SWISSIMAGE-Farben, exakt nach der amtlichen Gebietspolygonmaske. Keine Farb- oder Kontraständerung, auch nicht durch den Verwisch-Pinsel.
2. **Zone B – übrige Schweiz:** unveränderte Graustufenbehandlung des 3.10.4-Farbfix. Keine Verwischung.
3. **Zone C – Ausland:** ab amtlicher Schweizer Landesgrenze kontrastärmere und hellere Graustufen. Es wird nur die bestehende swisstopo-Auslandsergänzung verwendet; die Tonänderung wechselt unmittelbar an der amtlichen Landesgrenze ohne Übergangsstreifen.

**Neu: Manueller Verwisch-Pinsel für Zone C.** Im Menü «Gebiet farbig hervorheben» nach Wahl einer Gemeinde/eines Kantons im Luftbildmodus verfügbar, sobald die Landesgrenze geladen ist. Durch Klicken und Ziehen lassen sich Unterschiede zwischen benachbarten Auslands-Bildkacheln nicht-destruktiv abschwächen. Pinseldurchmesser (25–2000 m), Stärke (5–100 %) und Weichheit (10–100 %) sind einstellbar. Der Radierer entfernt lokale Verwischpunkte. Einzelne Striche lassen sich rückgängig machen oder insgesamt löschen. **Zone A und Zone B werden dabei pixelgenau nicht verändert.**

Pinselstriche werden nach LV95-Koordinaten lokal im Browser abgelegt und zusammen mit Routen und Spielfiguren im bisherigen Spielfeld-JSON exportiert/importiert. Die Vorschau zeigt ausschliesslich die transparente rote Markierungsmaske. Die Verwischung wird erst im WMTS-Schnelldruck und Original-/SWISSIMAGE-Druck-PDF angewendet. Überlappende Nachbarschaftspixel verhindern neue Blocknähte; die rote Ebene wird nie exportiert. Druckformat, tatsächlicher Massstab und geografische Geometrien werden durch den Pinsel nicht verändert.

Die Original-Luftbilder der Schweiz werden nicht überschrieben. Die Pinseländerung ist eine eigenständige nachträgliche Graustufen-Darstellung ausschliesslich ausserhalb der Landesgrenze. Die automatische Dreizonen-Abgrenzung benötigt die amtliche Landesgeometrie aus swisstopo. Falls dieser Dienst ausfällt, werden keine Auslandsstriche angewendet; die Gemeinde-/Kantonsfarbe bleibt in der Vorschau erhalten. Der hervorgehobene Luftbild-PDF-Export wartet auf die amtliche Geometrie bzw. bricht mit klarer Fehlermeldung ab.

**Tests:** `node --test tests/*.test.mjs`. Die statische App kann auf GitHub Pages ohne Backend betrieben werden, der Datenabruf benötigt Internet.

---

## Version 3.10.4
- SWISSIMAGE-Originaldruck ergänzt fehlende Auslands-/Randbereiche automatisch mit dem swisstopo-Bilddienst.
- Nur wenn auch dort kein Bild verfügbar ist und die Exportoption aktiv bleibt, werden Restlücken weiss markiert.

# Schweizer Kartengenerator v3.7 – vollständige Spielfeldkacheln

**Update des vollständigen v3.6-Projekts für GitHub Pages.** Alle bestehenden Einstellungen, Datenquellen, Druckmassstäbe, Kartentypen, Gemeinde-/Kantonsmasken, Höhenlinien, Büchlein und bisherigen Exporte bleiben im Projekt enthalten.


## Neu in v3.7: Angeschnittene Spielfeldkacheln entfernen

- Unter **Koordinaten** die Checkbox **«Spielfeld: angeschnittene Randkacheln entfernen»** aktivieren. Das Buchstaben-Zahlen-Netz wird automatisch eingeschaltet.
- Das Programm rundet die Koordinatengrenzen zum nächsten vollständigen Viereck des offiziellen **LV95-Rasters** nach innen. Alle Randbereiche mit angeschnittenen Rasterfeldern werden auf der Karte **weiss** ausgeblendet.
- Beschriftung beginnt erneut mit **A / 1** am oberen linken vollständig sichtbaren Feld. Bei vielen Spalten folgen AA, AB usw.
- Papierformat, gedruckter Massstab, Kartenlage, Linien- und Wegkoordinaten bleiben unverändert.
- Funktion ist in **Kartenvorschau, WMS/WMTS- und Original-PDF, SWISSIMAGE-Streaming-PDF, Höhenlinien-Gesamt-PDF und Höhenlinien-Gesamt-SVG** enthalten. Im Graukarton-Büchlein und bei einzelnen Höhenstufen-Schnitt-SVGs wird das Spielfeld absichtlich nicht hinzugefügt.
- Keine vollständige Kachel vorhanden: In der Vorschau erscheint eine Warnung. Der PDF-Export bricht mit einer verständlichen Meldung ab, statt eine leere oder falsche Karte zu exportieren.
- Wird die Option deaktiviert, sind alle Randfelder wieder sichtbar.

## Installation

1. ZIP entpacken, **den Inhalt des Projektordners** in das Stammverzeichnis des bestehenden GitHub-Pages-Repositorys hochladen und die bisherigen Dateien überschreiben.
2. `.nojekyll`, sämtliche `.mjs`, `app.js`, `index.html`, `style.css` und die weiteren Dateien gemeinsam übernehmen.
3. Nach der Veröffentlichung im Browser mit **Strg + F5** neu laden (App-Version 3.7).
4. Die App arbeitet weiterhin browserbasiert ohne eigenen Server. Die Karten- und Routing-Anfragen erfordern Internet.

## Neu: einklappbare Einstellungsmodule

Die Seitenleiste enthält die bisherigen Einstellbereiche als auf-/zuklappbare Menüs. Neue Gruppen:
- **Koordinaten:** Optionales Schiffe-versenken-Netz entlang der amtlichen LV95-Koordinaten. Horizontal **A–Z, AA, AB …**, vertikal **1, 2, 3 …**. Abstand in 100-m-Schritten.
- **Spielfelder:** Zeichenwerkzeuge und Routen.

## Neu: Spielfeld zeichnen

- **Karte bewegen:** Kartenfenster wie gewohnt mit der Maus verschieben und mit dem Mausrad zoomen.
- **Weg zeichnen:** Verkehrsmittel auswählen, einmal Startpunkt anklicken, danach nächstes Ziel. Jeder weitere Klick fügt eine Etappe entlang des tatsächlichen gerouteten Verkehrsnetzes hinzu. **Esc** oder Wechsel des Werkzeugs beendet die Route. Wechsel von Farbe/Verkehrsmittel beginnt eine neue Route. Fehlende Netze **nicht** durch erfundene Geraden ersetzen.
- **Spielfigur:** Klick erzeugt einen **weiss gefüllten Kreis mit schwarzer Kontur und exakt 12 mm Durchmesser**. Diese Grösse ist unabhängig von Kartenmassstab und Druckformat.
- **Löschen:** Auf eine Route klicken, um **alle Etappen dieser Route** zu entfernen. Kreise sind separat löschbar. Für routenweises Löschen gibt es zusätzlich Buttons in der Liste.
- **Rückgängig**, **alles löschen**, **Spielfeld speichern (JSON)** und **Spielfeld laden (JSON)**. Zeichnungen werden ausserdem lokal im Browser gespeichert; Daten verbleiben dort bis zum manuellen Entfernen.
- **Linienfarben:** Gelb, Grün, Rot, Blau, Hellblau, Hellgrün, Rosa, Violett, Orange.
- Linien und Spielfiguren werden anhand von **LV95-Koordinaten** gespeichert und beim Verschieben / Ändern des Kartenmassstabs korrekt neu positioniert. Die Spielfiguren behalten ihren Druckdurchmesser.
- Zeichnungen erscheinen in Karten-Vorschau, WMS-/WMTS-Druck-PDF, Original-COG-Druck-PDF, SWISSIMAGE-Streaming-PDF sowie im Gesamt-Höhenlinien-SVG und im Standard-Höhenlinien-PDF. Einzelne Schneidvorlagen für das Höhenlinien-Büchlein bleiben bewusst unverändert.

## Routing-Daten, Genauigkeit und Grenzen

**Es handelt sich nicht um einen amtlichen Schweizer Routenplaner.** Die Hintergrundkarten stammen von **swisstopo**, die Netzgeometrie für Wege dagegen aus **OpenStreetMap**. Ein OSM-Weg kann geringfügig von der Darstellung der swisstopo-Karte abweichen. Eine geometrische 1:1-Deckungsgarantie zur Landeskarte ist deshalb nicht möglich.

- **Auto:** öffentlich erreichbarer Valhalla-Router (OSM), Profil `auto`, entfernungsoptimierte Wegsuche. Fusswege/Autobahnverbote werden nach den OSM-Zugangsregeln beurteilt.
- **Zu Fuss:** Valhalla-Profil `pedestrian` mit entfernungsbasierter Suche. Waldwege, Forststrassen und Wanderpfade können berücksichtigt werden, soweit in OSM kartiert und zugelassen.
- **Bahn:** OSM-Gleislinien und Bahnhofsknoten aus der Overpass API, dann eine kürzeste Verbindung **auf dem verbundenen Gleisgraphen**. Kein Fahrplan-Routing und keine Garantie, dass jedes Gleis Personenverkehr erlaubt. Klicks in Bahnhofsnähe erforderlich.
- **Schiff:** OSM-Fährlinien und Fährterminals aus Overpass. **Nur tatsächlich kartierte und verbundene Fährlinien**. Viele Kursschiffe und freie Schifffahrtsrouten sind nicht als durchgehende Ferry-Relation erfasst; in diesem Fall erscheint eine Fehlermeldung und es wird **keine Gerade** gezeichnet.
- Die Routing-Dienste sind **öffentliche, möglicherweise gedrosselte Demo-APIs**. Bei hoher Klassenlast, Ausfällen, CORS-Problemen, Abdeckungslücken oder blockierten Netzwerken kann das Routing fehlschlagen. Ohne eigenen API-Zugang/Backend kann keine dauerhafte Verfügbarkeit zugesichert werden.
- Die Valhalla-Option `shortest: true` optimiert nach Distanz (quasi-kürzester Weg; je nach Hierarchie nicht zwingend global mathematisch optimal). Bahn/Schiff verwenden Dijkstra auf dem jeweils abgerufenen OSM-Teilgraphen; ist ein Teilgraph unvollständig, kann die Ausgabe scheitern oder nicht das globale Optimum enthalten.
- *Daten-/Quellenhinweis:* © swisstopo (Kartendaten); © OpenStreetMap-Mitwirkende (Wegenetz). Valhalla-Demo: FOSSGIS e.V. / openstreetmap.de. Einhaltung von OSM-Attribution und fair-use-Raten ist Voraussetzung.

**Routing-Quellen:**
- https://valhalla.github.io/valhalla/api/route/api-reference/
- https://valhalla.github.io/valhalla/start/introduction/
- https://dev.overpass-api.de/
- https://www.openstreetmap.org/copyright

## Tests und Qualität

Automatisierte Node-Tests im Ordner `tests/` ausführen mit:

```bash
node --test tests/*.test.mjs
```

Geprüft: alte Kernfunktionen, LV95/WGS84-Umrechnung, neun Farben, SVG-Geometrie, 12-mm-Spielfigur, Netz-Graph und keine Ersatzgeraden. Ein PDF-Render-Test der Streaming-Vektorgrafiken bestätigte die Kreismasse **12,0 × 12,0 mm**. Der interaktive Browsertest konnte in der Ausführungsumgebung wegen einer administrativen Browser-Sperre nicht abgeschlossen werden; die tatsächlichen API-Anfragen an den Live-Demo-Server wurden ebenfalls nicht durchgehend getestet.

---

## Archiv: bisherige Dokumentation (v3.5 und ältere Funktionen)

# Schweizer Kartengenerator – Version 3.3

Statische Webanwendung für **GitHub Pages**, ohne Backend, von Reto Speerli. Drei Betriebsarten: Landeskarte, SWISSIMAGE-Luftbild, Höhenlinien für Graukarton-Schichtreliefs. Zusätzliche Farbmaske für **politische Gemeinden oder Kantone**.

## Schnellstart

Alle Dateien aus diesem Ordner in ein GitHub-Repository hochladen. Unter **Settings → Pages → Deploy from a branch → main → /(root)** aktivieren. Anschliessend GitHub-Pages-Adresse öffnen. Die Datei `.nojekyll` muss im Root bleiben.

Lokal testen: `python3 -m http.server 8000` im Ordner starten, dann `http://localhost:8000` öffnen. `file://` ist für ES-Module nicht vorgesehen.

## Echte Druckdaten statt WMTS-Kacheln

Der **Standardexport** nutzt originalgetreue **Swiss Map Raster**-GeoTIFFs über den swisstopo-STAC-Dienst, nicht die kleine WMTS-Kachelpyramide. Quelle ist die **KREL**-Farbkombination mit Relief.

**Separat wählbare Kartenlayouts (unabhängig vom tatsächlichen Druckmassstab):**

| Gewähltes Kartenlayout | Kartenserie | WMS-Vorschau und Schnelldruck | Original-Rasterquelle |
|---|---|---|---|
| 1:10'000 | SMR10 | `ch.swisstopo.landeskarte-farbe-10` | `ch.swisstopo.landeskarte-farbe-10` |
| 1:25'000 | SMR25 | `ch.swisstopo.pixelkarte-farbe-pk25.noscale` | dieselbe STAC-Collection |
| 1:50'000 | SMR50 | `ch.swisstopo.pixelkarte-farbe-pk50.noscale` | dieselbe STAC-Collection |
| 1:100'000 | SMR100 | `ch.swisstopo.pixelkarte-farbe-pk100.noscale` | dieselbe STAC-Collection |
| 1:200'000 | SMR200 | `ch.swisstopo.pixelkarte-farbe-pk200.noscale` | dieselbe STAC-Collection |
| 1:500'000 | SMR500 | `ch.swisstopo.pixelkarte-farbe-pk500.noscale` | dieselbe STAC-Collection |
| 1:1'000'000 | SMR1000 | `ch.swisstopo.pixelkarte-farbe-pk1000.noscale` | dieselbe STAC-Collection |

Die App nutzt nun **nie** den automatisch umschaltenden Sammellayer `ch.swisstopo.pixelkarte-farbe` für Landeskarte oder Karte grau. Die **Original-Kartengrafik** (Schrift, Signaturen, Selektions- und Generalisierungsregeln) stammt bei den offiziellen Massstäben aus derselben nationalen Kartenserie. Die Graukarte wird aus derselben Kartengrafik in Graustufen ausgegeben.

Bei einem frei gewählten **Zwischenmassstab** (z. B. 1:40'000) wird die nächstgeeignete amtliche Karte (hier SMR50) für die exakte Druckgeometrie im gewünschten Massstab skaliert. Das ist **keine neue amtliche Kartengrafik** – die App zeigt Produkt und Vergrösserung in Prozent offen an. Eine amtliche Ausgabe mit exakt passenden Beschriftungen/Signaturen ist deshalb nur bei den sieben offiziell unterstützten Massstäben möglich. Das Kartenlayout lässt sich zusätzlich ausdrücklich festlegen (z. B. LK25 bei Druckmassstab 1:5'000); der geografische Massstab und die tatsächliche Druckgeometrie werden dadurch nicht verändert.

Die Landeskarten-Vorschau wird aus dem expliziten WMS-Layer gerendert. Die normgetreuen Druckdaten stammen als `KREL`-TIFF aus dem jeweils gleichen Kartenprodukt. Lokal zugefügte TIFFs müssen die zur Karte passende native Bodenpixelweite (508 dpi im Nennmassstab) aufweisen; andernfalls wird die Ausgabe abgebrochen. Der WMS-Schnell-PDF-Export bleibt ein qualitativ niedrigeres Verfahren und **kein** Ersatz für das GeoTIFF-Druck-PDF.

Beim Luftbildmodus: **SWISSIMAGE-Original-COGs** (10 cm Bodenauflösung, regional ältere/geringere Originaldetailauflösung; der tatsächliche Pixelabstand wird gelesen).

508 dpi ist **Voreinstellung für das Ausgaberaster**. Die Original-Swiss-Map-Raster-GeoTIFFs besitzen 508 dpi **bei ihrem jeweiligen Nennmassstab**. Bei beliebig eingegebenen Druckmassstäben ist die *effektive Quellen-DPI* anders. Beispiel: Swiss Map Raster 25 im Druckmassstab 1:25'000 = 508 Original-dpi; im nicht-amtlichen Zwischenmassstab 1:20'000 wäre SMR25 vergrössert und hätte ca. 406 effektive Quelldpi. Die App zeigt nach dem Lesen der TIFF-Metadaten die tatsächliche Quellenauflösung an. **Ausgabe-DPI bedeutet nicht zusätzliche Quelldetails.**

DIN A5, A4, A3, A2, A1, A0, hoch/quer, freier Massstab und Rand. Die App berechnet exakt georeferenzierte PDF-Bildkacheln von maximal 512 × 512 Pixel. Die PDF-Seite selbst ist auf die Originalmasse in Millimetern eingestellt. **Beim Drucken 100 % / tatsächliche Grösse** ohne Skalierung wählen.

### Speicher- und Druckhinweise

A0 bei 508 dpi bedeutet ungefähr **400 Millionen Ausgabepixel** (je nach Rand). Die Ausgabe wird zwar blockweise verarbeitet, aber das PDF wird von jsPDF im Speicher aufgebaut. A0 kann **sehr lange dauern**, mehrere Hundert MB bis GB beanspruchen oder auf Geräten mit wenig RAM fehlschlagen. Die App bricht bei zu vielen Kacheln oder fehlenden Original-TIFFs ab. Ein Desktop-PC mit genügend Speicher ist sinnvoll; ein kleiner A4-Testdruck empfiehlt sich vor dem Grossformatdruck. Das PDF enthält RGB, nicht zwingend das CMYK-Profil einer Druckerei; im Zweifel ICC-Profil/Druckerei abstimmen.

**Fallback:** WMS-Schnellexport für Landeskarten und WMTS-Schnellexport für Luftbilder bleiben enthalten, sind aber **nicht** als echter 508-dpi-Originaldruck gekennzeichnet.

Für lokale Nutzung kann man die Original-GeoTIFFs selbst herunterladen und im Exportbereich per Mehrfachauswahl hinzufügen. Diese Dateien müssen in **EPSG:2056** georeferenziert sein. Die App verwirft nicht passende oder unvollständige Quellen, statt leere Flächen als fertige Karten auszugeben.

## Korrektur Version 2.2 – Gemeindesuche

Die Gemeindesuche prüft `SearchServer?origins=gg25` und verwirft gültige Treffer nicht mehr, wenn das optionale Feld `layerBodId` fehlt. Liefert die Ortssuche keine verwertbare Feature-ID, verwendet sie zusätzlich den offiziellen `MapServer/find`-Dienst mit `searchField=gemname`. Historische Gemeinden werden nach Möglichkeit anhand `is_current_jahr` ausgeschlossen. Der Testfall **Wädenswil (ZH)** ist als automatisierter Regressionstest hinterlegt (simulierte API-Antworten). Live-Anfragen konnten in dieser Umgebung nicht geprüft werden.

Bei GitHub Pages nach Austausch der Dateien einmal mit **Strg+F5** aktualisieren. Die Modul-URLs enthalten einen Versionsparameter zur Cache-Aktualisierung.

## Politische Gemeinde / Kanton in Farbe

Unter «Gebiet farbig hervorheben» auswählen:

- **Gemeinde**: Name eingeben, Treffer aus der GeoAdmin-Ortssuche auswählen.
- **Kanton**: einen von 26 Kantonen aus dem Dropdown übernehmen.

Die App lädt danach die **Originalpolygon-Geometrie** von **swissBOUNDARIES3D** über `api3.geo.admin.ch` als GeoJSON in **EPSG:2056**, mit Löchern und mehrfach getrennten Flächenteilen. Optional wird das gewählte Gebiet automatisch auf der Druckseite eingepasst.

**Darstellung:** innen unverändert in Farbe, ausserhalb echtes Graustufenbild. Die Geometrie wird in der Vorschau und im Original- sowie WMS-/WMTS-PDF-Export als Maske verwendet. Für die Hervorhebung im Landeskarte- bzw. Luftbildmodus bleiben. «Karte grau» zeigt bewusst die gesamte Karte grau.

## Höhenlinien / Graukarton

Vorhandener Modus aus Version 1.0: swissALTI³D mit 2-m-COG-Höhenraster oder lokalen LV95-GeoTIFFs, Äquidistanz und Abtastung wählbar, Export als Vektor-PDF, SVG und ein SVG pro Höhenstufe im ZIP. **Die SVGs sind Linienvorlagen, noch keine automatisch geschlossenen Ausschnittflächen**. Die farbige Gemeinde-/Kantonsmaske gilt nicht für den Höhenlinienmodus.

## Korrektur Version 2.2 – 165 Höhenkacheln bei A2 hoch / 1:25’000

Der Abbruch bei 160 Kacheln war eine **willkürliche Anwendungsschranke**, keine Grenze des Browsers oder von swisstopo. Sie ist entfernt. Ein A2-Blatt (5 mm Rand) bei 1:25’000 umfasst 10,25 × 14,60 km, im Beispiel um 2’692’322 / 1’228’496 sind es 165 Stück swissALTI³D-COGs mit 2 m Quelldaten. Die Höhenlinien können weiterhin aus den originalen 2-m-Quellen und dem gewählten Ausgangsraster (z. B. 10 m) abgeleitet werden.

- Quellen nacheinander laden und unmittelbar in das Zielraster integrieren; keine 165 kompletten Rasterkacheln gleichzeitig im Speicher halten.
- Bis zu zwei zusätzliche Versuche pro fehlgeschlagene Quelle; klare Fortschrittsanzeige und jederzeit Abbruch über **Vorgang abbrechen**.
- Kleine geometrische Korrektur: Die Rasterprobe liegt nun exakt innerhalb der Druckfläche, einschliesslich des rechten und unteren Blattrands. Keine künstliche Lücke durch Aufrundung auf den nächsten vollen Rasterabstand.
- Bei echter unvollständiger Abdeckung wird **kein** Höhenlinienexport erzeugt. Die Meldung nennt fehlende Rasterwerte und die zuerst ausgefallenen Quellen.
- Die erwartete Kachelzahl und die grobe Datenmenge werden angezeigt. Gemäss swisstopo liegt eine 2-m-COG-Datei typischerweise bei etwa 1 MB; der reale HTTP-Transfer hängt vom COG-Zugriff ab.

Die App ist statisch für GitHub Pages. Der Vollabruf echter swisstopo-Quellen wurde in dieser Entwicklungsumgebung nicht end-to-end überprüft. Der 165-Kachel-Test verwendet simulierte STAC- und GeoTIFF-Antworten, prüft aber die komplette Datenpipeline bis zur vollständigen Rasterabdeckung.

## Verwendete Daten und APIs

- Swiss Map Raster 10/25/50/100/200/500: `https://data.geo.admin.ch/api/stac/v1/collections/<collection>/items?bbox=...`
- SWISSIMAGE: STAC Collection `ch.swisstopo.swissimage-dop10`
- Höhenmodell: STAC Collection `ch.swisstopo.swissalti3d`
- Amtliche Gemeinde-/Kantonsgrenzen: `SearchServer` (`origins=gg25` oder `origins=kantone`) und `MapServer/<layer>/<featureId>?sr=2056&geometryFormat=geojson`
- Vorschau und optionaler Schnellexport: `wmts.geo.admin.ch`

**Bibliotheken** (per CDN, für Offlinebetrieb nicht gebündelt): `GeoTIFF.js 2.1.3`, `jsPDF 2.5.2`, `JSZip 3.10.1`.

### Prüfstand

Unit-Tests: `node --test tests/*.mjs`. Die Berechnungen für Druckformat, Geometrie, Quellwahl, STAC-Assetfilterung, Quellabdeckung und Höhenlinien wurden lokal ausgeführt. **Der Live-Abruf von originalen swisstopo-COGs und echten politischen Gemeinde-/Kantonsgeometrien konnte mangels Internetzugriff im Ausführungscontainer nicht end-to-end bestätigt werden.** Auch die Speichergrenzen für A0 wurden nicht praktisch verifiziert. Bei einem ersten Online-Test sind API-Erreichbarkeit, Decodierung und PDF-Druck wichtig.

Daten: **© swisstopo**, Nutzungsbedingungen: <https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste>


## Neu in 2.3

- Bei Auswahl einer politischen Gemeinde werden angrenzende Seen zusätzlich farbig hervorgehoben, sofern die Gemeinde an eine See-Fläche grenzt.
- Der ausgegraute Bereich ausserhalb der ausgewählten Gemeinde bzw. des ausgewählten Kantons wird heller dargestellt, damit das Zielgebiet stärker hervorsticht.


## Version 2.4 – Seen an Gemeindegrenzen

- Zusätzlicher amtlicher **Seeflächenlayer** `ch.bafu.vec25-seen` (Polygone) neben `swissTLM3D` (Gewässernetz, teils Seeufer-Linien). Das BAFU-Layer basiert auf älteren VECTOR25-Daten.
- Abfragegebiete werden aufgeteilt; pro Gebiet `limit=200` mit `offset`-Paginierung. Fehlende Seegeometrien werden nicht stillschweigend erfunden.
- **Union statt XOR:** See- und Gemeindegeometrien werden separat farbig eingeblendet. Gemeinsame Überlappungsbereiche bleiben farbig. Mehrere Seen werden ebenfalls separat gezeichnet.
- Erkennung der Seebezeichnungen mit Endung `-see` sowie `-weiher` korrigiert; Fliessgewässer ausgeschlossen.
- 35 m Abstandstoleranz zwischen unabhängigen Gemeinde- und Uferpolygonen für leicht unterschiedliche Datenstände.
- Das Auswahlfeld meldet die Zahl der erkannten angrenzenden Seen und API-Warnungen.
- Prüffall Wädenswil: Zürichsee und Hüttnersee als zwei separate farbige Seeflächen. Tests mit simulierten API-Antworten, kein Live-Test der swisstopo-API.

**Hinweis zur Genauigkeit:** Der BAFU-Seeflächenlayer verwendet VECTOR25-Geometrien mit Datenstand 2007. Für allerhöchste Seeuferpräzision wird eine Aktualisierung auf aktuelle swissTLM3D-Bodenbedeckungs-Polygone benötigt; die aktuelle Browser-API liefert nicht in allen Fällen diese Flächen als einzelne Geometrien. Diese Version versucht keinen künstlichen Farbflächenersatz.


## Version 2.5 – Kartografische Generalisierung passend zum Ausgabemassstab

Die Landeskarten erhalten statt der automatisch skalierten GeoAdmin-Sammelkarte je eine feste Kartenserie für Vorschau, Schnelldruck-PDF und Originaldruck. Sieben offizielle Massstäbe werden berücksichtigt, freie Zwischenmassstäbe mit transparenter Kennzeichnung ihrer Ausgangskarte und Bildskalierung. Bei massstabsfremden lokalen GeoTIFFs bricht der Originaldruck ab. Graukarten verwenden dieselbe kartografische Serie in Graustufen. Gemeinde-/Kantonshervorhebung, See-Erkennung, Luftbild- und Höhenlinienmodus bleiben erhalten.


## Version 2.6 – Reparatur der Landeskarten-Vorschau bei A0 / 1:10'000

**Ursache:** Die frühere Vorschau hat die WMTS-Zoomstufe allein aus der Bildschirmbreite bestimmt. Bei A0 / 1:10'000 waren das neun Kacheln auf Zoom 19, obwohl die massstabsgebundenen swisstopo-Layer nicht an jeder WMTS-Zoomstufe verfügbar sind. Das führte zu 0/9 Kacheln und einer leeren Vorschau.

**Korrektur:** Landeskarte und Karte grau werden nun per offiziellem WMS `GetMap` (`wms.geo.admin.ch`, `EPSG:2056`) mit der ausdrücklich gewählten Kartenserie und der exakten LV95-Kartenbegrenzung gerendert – ohne WMTS-Zoomstufen. Das funktioniert für A0 bei 1:10'000 genauso wie für die übrigen Formate und Massstäbe, sofern der WMS-Dienst im Browser erreichbar ist. Der schnelle PDF-Kartendienst-Export verwendet für Landeskarten ebenfalls WMS, mit blockweiser Abfrage und derselben Geo-Referenz. Die Vorschau meldet `lädt`, `geladen` oder einen konkreten Fehler, nicht mehr ein irreführendes 0/9.

**Unverändert:** Der Standard-Originaldruck bezieht 508-dpi-Swiss-Map-Raster-COGs; Luftbilder bleiben über WMTS/SWISSIMAGE, Höhenlinien über swissALTI³D. Alle Gemeinde-/Kantonshervorhebungen einschliesslich der Seen bleiben erhalten.

**Einschränkung:** Die WMS-Erreichbarkeit für jede konkrete Kombination von Layer und Ausschnitt lässt sich in der Entwicklungsumgebung nicht live bestätigen; ein Online-Test über GitHub Pages bleibt nötig.


## Version 2.7 – A0-SWISSIMAGE ist Pflichtfall

**Neu: A0-Luftbilddruck als echtes einseitiges Streaming-PDF in Originalgrösse.**
Die bisherige jsPDF-Ausgabe hat selbst bei 512-Pixel-Bildblöcken alle JPEGs im
JavaScript-Heap gesammelt. Neu wird die PDF-1.4-Datei während der Erzeugung
inkrementell geschrieben. Ein JPG-Bildblock wird decodiert und unmittelbar als
DCT-kodiertes RGB-XObject eingefügt. Die endgültige Cross-Reference-Tabelle
wird beim Abschluss geschrieben. Keine komplette A0-Rasterfläche wird angelegt.

- **Chrome und Edge:** Das Systemdialogfenster zum Speichern erscheint **vor**
  dem ersten Download. Anschliessend wird die Datei über die File System Access
  API direkt auf die gewählte Festplatte geschrieben. Ein Abbruch bricht die
  unvollständige Datei ab.
- **Andere moderne Browser:** Wenn `navigator.storage.getDirectory()`
  verfügbar ist, schreibt der Generator zunächst in den Origin Private File
  System Storage (OPFS) und bietet danach den Download der fertigen Datei an.
  OPFS benötigt freien temporären Speicherplatz.
- **Ohne beide APIs:** Die App erklärt, warum dieser browserseitige A0-Export
  nicht unterstützt wird; keine unvollständige Datei wird als Druckdatei angeboten.
- **Automatische SWISSIMAGE-Quellauflösung:** Bei 508 dpi und 1:50'000 reicht
  die 2-m-Quelle aus (635 effektive Quellen-dpi). Bei 1:25'000 (1.25 m/Pixel)
  verwendet die App dagegen 10-/25-cm-Quellen. Keine pauschale Hochrechnung.
- Der GeoTIFF.js-CDN-Pfad wurde auf **2.1.4-beta.1** gesetzt. Diese Version
  enthält die Korrektur für den dokumentierten Fehler `reading 'offset'`.
- Maximal 14 geöffnete SWISSIMAGE-Kacheln (LRU) und begrenzter Blockcache.
- Die Farbhervorhebung für Gemeinden / Kantone samt Seen bleibt im A0-PDF erhalten.
- Das PDF enthält JPEG-kodierte RGB-Luftbildblöcke; es ist **kein PDF/X-4**.
  Gegebenenfalls konvertiert die Druckerei es mit ihrem ICC-Profil.

**Nicht als vollständig live-verifiziert ausgeben:** Echte swisstopo-STAC- und
COG-Downloads sowie ein A0-Drucker-Workflow können in der Entwicklungsumgebung
nicht end-to-end ausgeführt werden. Die internen Tests prüfen PDF-Struktur,
Seitengeometrie, Quellwahl und Simulation von Blöcken.


## Version 3.2 – Optionales Höhenlinien-Büchlein

Im Modus **Höhenlinien** kann die Checkbox **«PDF als Höhenlinien-Büchlein»** aktiviert werden. Der normale PDF-Export erstellt dann ein **mehrseitiges Vektor-PDF**, dessen Seiten aufsteigend nach Höhe sortiert sind. Alle einzelnen Kurven einer Höhenstufe (auch getrennte Hügel/Insellinien) liegen **zusammen auf derselben Seite**; die nächste Höhenstufe erhält die nächste Seite.

Alle Seiten behalten dasselbe DIN-Format, dieselbe Orientierung, dieselbe LV95-Kartenausdehnung und denselben Druckmassstab. Die Linienstärke wird aus den vorhandenen Einstellungen übernommen; Höhenangabe und Seitenzahl stehen bei mindestens 5 mm Rand ausserhalb der Kartenfläche. Die Ausgabe wird direkt als PDF-1.4-Dateistrom geschrieben, auch für A0 und viele Höhenstufen; das gesamte Büchlein liegt nicht auf einmal im Arbeitsspeicher. Chrome/Edge bietet einen direkten Speicherdialog, andere kompatible Browser nutzen den temporären OPFS-Speicher.

**Ohne Häkchen** wird weiterhin wie bisher das Gesamt-PDF erzeugt. Der vorhandene SVG-Gesamtexport und die ZIP-Datei mit einzelnen SVG-Stufen bleiben bestehen. Das Büchlein enthält exakte *Höhenlinien* als Vektoren, aber noch keine automatisch geschlossenen Karton-Ausschnittflächen. Alle Seiten bei **100 % / tatsächliche Grösse** drucken.


## Version 3.2: Benutzerdefinierte Papierformate

Neben DIN A5 bis A0 steht in der Papierauswahl neu **Benutzerdefiniert** zur Verfügung. Nach Auswahl Breite und Höhe in Millimetern eingeben (je 20–5000 mm, Zehntelmillimeter möglich). Diese Masse werden direkt für Vorschau, PDF, SVG und Reliefschablonen übernommen. Bei benutzerdefinierten Formaten legt Breite × Höhe die Ausrichtung fest; bei DIN bleibt Hoch-/Querformat wählbar. Der Kartenmassstab und die Auswahl der swisstopo-Kartenserie werden **nicht** geändert. Grossformatige Exporte sind weiterhin durch Browserressourcen, Datenverfügbarkeit und die technischen Drucklimits der Ausgabegeräte beschränkt. Bei der Druckerei auf 100 % / tatsächliche Grösse drucken.


## Version 3.3 – unabhängiger Druckmassstab und swisstopo-Kartenlayout

- **Tatsächlicher Druckmassstab**: Kartenausdehnung und nachmessbarer Papiermassstab (z. B. 1:5’000).
- **swisstopo-Kartenlayout**: eigenständige Auswahl der LK10, LK25, LK50, LK100, LK200, LK500 und LK1000.
- Standard `Automatisch` übernimmt die bisherige massstabsabhängige Kartenserienwahl.
- Für Beispiel LK25 / Druck 1:5’000 bleiben Karte, Signaturen und Beschriftungen der LK25 erhalten; sie werden gegenüber dem Original fünfmal so gross. Originalquellen gewinnen dabei keine zusätzlichen Details.
- Beide Druckwege (WMS und Original-COG) sowie die Vorschau verwenden die gleiche gewählte Kartenserie; Massstab und LV95-Umrechnung bleiben davon unabhängig.
- Luftbilder, Reliefhöhenlinien, Kartonbüchlein und Gebietsmasken bleiben unverändert.


## Version 3.8 – Kartenvorschau und gesperrter Bearbeitungsmodus

- Die Kartenvorschau nutzt die verfügbare Bildschirmhöhe. Die Seitenleiste ist separat scrollbar.
- Alle Menüs sind einzeln einklappbar (Accordion); geschlossene Menüs verändern keine gespeicherten Einstellungen.
- Im Toolbar kann der Kartenausschnitt gesperrt/entsperrt werden. Der Spielfelder-Editor aktiviert die Sperre automatisch.
- Mausrad, +/− und 100 % steuern ausschliesslich den visuellen Ansichtszoom. LV95-Zentrum, Massstab, Papierformat und PDF bleiben unverändert.
- Im gesperrten Modus verschiebt „Karte bewegen“ nur die Bildschirmansicht. Die geografische Position bleibt fix.
- Zeichenwerkzeuge lesen dank browserseitiger Transformation weiterhin korrekte LV95-Koordinaten.
- Zum Ändern des geografischen Kartenausschnitts zuerst „Karte gesperrt“ anklicken, dann Menü „Kartenausschnitt“ öffnen.

## Version 3.9 – Grosse Gemeinden (z. B. Scuol)

- Die amtliche Gemeindegrenze wird **sofort nach deren Abruf** auf der Karte aktiviert.
- Angrenzende Seeflächen werden **asynchron im Hintergrund** geprüft. Die Suche blockiert die Gemeindewahl nicht mehr; der Status zeigt den Fortschritt.
- Höchstens **drei** gleichzeitige See-Anfragen. Pro Teilabfrage gilt ein Timeout von 12 Sekunden, die gesamte Seenprüfung ist auf ca. 45 Sekunden plus laufende Anfragen begrenzt. Bei Fehlern bleibt die Gemeindegrenze nutzbar, fehlende Seen werden nicht erfunden.
- Die Rasterung der Suche wird bei flächenmässig grossen Gemeinden angepasst, statt wegen mehr als 60 Teilgebieten grundsätzlich abzubrechen. Offensichtlich leere Teilflächen werden übersprungen.
- Beim Wechsel zu einer anderen Gemeinde oder beim Löschen einer Auswahl werden alte Abfragen abgebrochen; veraltete Antworten überschreiben keine neue Auswahl.
- Für die Vorschau wird eine vereinfachte Geometrie erstellt. Die Originalgrenze bleibt unverändert und wird für PDF-Exporte weiterhin mit ihrer vollen Genauigkeit verwendet.
- Alle bisherigen Karten-, Spielfeld-, Höhenlinien- und Druckfunktionen bleiben erhalten.

**Hinweis:** Während «Seen werden im Hintergrund geprüft» angezeigt wird, stellt die Karte die Gemeindegrenze bereits korrekt dar; für einen Export mit vollständig farbig markierten angrenzenden Seen sollte der Abschluss der Seenprüfung abgewartet werden.


## 3.10 – SWISSIMAGE-Originaldaten bei grenzüberschreitenden A0-Ausschnitten

SWISSIMAGE-COGs decken primär die Schweiz/Liechtenstein ab, Vorschau-WMTS und Originaldaten sind nicht identisch. Bei einer Originaldatenlücke im Druck wird standardmässig weiterhin abgebrochen. Im Modus «Luftbild» unter «Export» → «Original-...SWISSIMAGE (COG)» gibt es neu die **ausdrücklich zu aktivierende** Option «Bei fehlenden SWISSIMAGE-Originaldaten weisse Flächen zulassen». Vorhandene Originaldaten werden mit unveränderten LV95-Positionen und Druckmassstab ausgegeben. Fehlende Bereiche bleiben weiss, NICHT mit Ersatzluftbildern erfunden oder aus fremden Quellen gestreckt. Ein solcher Druck trägt einen sichtbaren Hinweis und wird beim Exportstatus als unvollständig ausgewiesen. Ohne Option bleibt die strenge Lückenprüfung erhalten und meldet nun die genaue LV95-Position.

Beispiel Scuol: A0 hoch, 1:35'000, Zentrum 2816344 / 1186066 → 29.085 × 41.265 km. Grenzen ca. E 2801801.5–2830886.5, N 1165433.5–1206698.5. Der Kartenausschnitt reicht ins Ausland; für diesen Auslandsanteil darf keine vollständige SWISSIMAGE-Originalabdeckung behauptet werden.
