TURNIERSTUDIO · DIREKTVERBINDUNGSTEST 0.1
Stand: 29.12.2026

ZWECK
Ein separater Test für WebRTC zwischen genau zwei Browsern/Geräten.
Keine echten Turnierdaten, kein Eingriff in Turnierstudio V8.7 oder
Badminton V4.0. Testresultate bleiben nur im geöffneten Fenster.
Der Test nutzt keine STUN-/TURN-Server und keinen Ergebnisserver.
Die erstmalige Auslieferung der HTML-Dateien benötigt einen HTTPS-
Webserver, z. B. GitHub Pages. Danach ist die Seite offline cachebar.

INSTALLATION AUF GITHUB PAGES
1. ZIP entpacken.
2. Den Ordner webrtc-test mit SEINEN ACHT DATEIEN in das bestehende
   GitHub-Pages-Repository hochladen (oder in ein eigenes Test-Repo).
   NICHT index.html oder sw.js des Turnierstudioprojektes ersetzen.
3. Pages-Veröffentlichung abwarten.
4. Bei Upload in Turnierplan-Leitung wäre der Pfad:
   https://regenthal.github.io/Turnierplan-Leitung/webrtc-test/
   Diese URL ist erst nach deinem Upload verfügbar. Alternativ die
   entsprechende Adresse deines Test-Repositories verwenden.
5. Die Seite auf beiden Geräten in Safari (iPad) bzw. im normalen
   Browser (Lenovo/Smartphone) öffnen und auf „Offline bereit“ warten.
   Gegebenenfalls nach Online-Laden einmal neu öffnen.
   Nicht als HTML-Dateivorschau in der Dateien-App öffnen.

TEST A – EINE KOPPLUNG, MEHRERE ERGEBNISSE
1. Beide Geräte im selben WLAN, auf beiden Testseite öffnen.
2. Gerät 1: Leitung wählen. Einladung entsteht in bis zu 12 Sekunden.
3. Gerät 2: Spielfeld wählen. QR scannen oder Kopplungsdatei öffnen.
   Falls mehrere QR-Teile angezeigt werden: auf Ger. 1 „Weiter“,
   auf Ger. 2 alle Teile nacheinander scannen. Kamera bleibt offen.
   Alternativ Einladung per AirDrop teilen und beim Gegenüber öffnen.
4. Auf Ger. 2 entsteht die Antwort. Diese bei Ger. 1 einlesen.
   Bei mehreren Teilen dieselbe Vorgehensweise. Kopplungsdateien
   sind ein Alternativweg; deren Inhalt ist nicht das Turnier-JSON.
5. Auf beiden Geräten sollte „Direkt verbunden“ erscheinen.
6. Gerät 2: „Test-Ergebnis speichern & senden“ drücken. Ergebnis
   (z. B. 15:12) muss sofort auf Ger. 1 erscheinen; bei Ger. 2
   wechselt der Status automatisch auf „Empfang bestätigt“.
7. „5 Test-Ergebnisse senden“: alle erscheinen, Gesamtzahl 6.
8. „Letztes Ergebnis erneut senden“: keine neue Zeile auf Leitung.
9. „Verbindung prüfen (Ping)“ auf einem oder beiden Geräten.

TEST B – OHNE INTERNET
Die Seite muss schon offline bereit sein. Beide Geräte müssen im
selben lokalen Netz bleiben. Nutze möglichst ein WLAN ohne Internet
(z. B. einen geeigneten Offline-Router). Flugmodus plus erneut
aktiviertes WLAN kann weiterhin einen Internetzugang haben und ist
allein kein Beweis, dass kein Internet verfügbar ist.
Wenn beide Seiten ohne Internet erneut geöffnet werden können:
neue Kopplung wie Test A, Test-Ergebnisse senden.
Das lokale WLAN selbst darf nicht ausgeschaltet sein.
Auch wenn Internet vorhanden ist, verwendet dieser Test für die
WebRTC-Verbindung keine externen ICE-Server.

TEST C – KURZE UNTERBRECHUNG
Nach erfolgreicher Kopplung Bildschirm eines Gerätes kurz sperren,
wieder öffnen, weitere Meldungen senden. Optional WLAN kurz
deaktivieren und wieder aktivieren. Wenn der Datenkanal unverändert
besteht bzw. sich erholt, erscheinen ausstehende Resultate automatisch.
Wenn dauerhaft getrennt: Neu koppeln. Testdaten dieses Fensters gehen
dabei bewusst verloren. Die spätere Turnierintegration muss deshalb
eine persistente Warteschlange und sichere Wiederverbindung erhalten.

WAS TUN BEI PROBLEMEN?
- Bei QR-Problemen: Kopplungsdateien oder Textcode nutzen.
  Die Kopplung selbst ist immer bidirektional (Einladung + Antwort).
- Keine Kamera: HTTPS prüfen; Kamerafreigabe vom Browser erlauben.
  Optional schon vor der Rollenwahl auf beiden Geräten die Kamera
  kurz prüfen. Die Kamera wird danach wieder abgeschaltet.
- „Verbindung fehlgeschlagen“ oder keine Verbindung nach 30 s:
  Beide Geräte im gleichen WLAN? Schulnetz kann direkte Verbindungen
  zwischen Endgeräten oder lokale Kandidaten blockieren.
  Neu koppeln, ggf. dasselbe Gerät nach Kamerafreigabe erneut testen.
  Vergleich mit privatem WLAN durchführen.
- Kopplungscodes sind kurzlebige technische Verbindungsdaten; nur
  direkt zwischen eigenen Testgeräten austauschen.
- Unter „Technische Prüfung“ das Testprotokoll kopieren oder speichern.
  Dieses enthält Browser, Verbindungsstatus, Kandidatenart, Zähler und
  Zeitpunkte – keine rohen SDP-Codes oder IP-Adressen.
  Berichte beider Geräte sind beim Fehlervergleich hilfreich.

PRÜFSTAND
Automatisierte Prüfung erfolgreich:
- Komprimierter und unkomprimierter Kopplungscode (Dateialternative).
- Mehrteilige QR-Codes, Reihenfolge, Matrix und synthetische QR-Bilder.
- Kopplungslogik, automatische Empfangsbestätigung, Duplikaterkennung,
  Warteschlange nach Unterbrechung, Validierung (simulierte WebRTC-Peers).
- Service-Worker-Cache und Offline-Navigation simuliert.
- JavaScript-Syntax und Referenzen der HTML-Datei geprüft.
Es konnte kein echter Browser in dieser Umgebung gestartet werden.
Die direkte Funk-/Netzverbindung sowie Kamera, AirDrop und Offline-
Cache unter Safari/Firefox müssen daher auf den Endgeräten getestet
werden. Diese Test-App ist noch keine produktive Turnierfunktion.
