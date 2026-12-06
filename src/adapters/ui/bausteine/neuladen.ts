// Die Oberfläche neu laden — nach dem Wechsel zwischen dem Bestand auf diesem Rechner und
// dem auf dem Server.
//
// Eine eigene Datei, damit ein Test sie ersetzen kann: jsdom lädt keine Seite neu. Und
// ein Neuladen statt eines Umschaltens im Speicher, weil jeder Screen seinen Stand
// schon geladen hat — ein Wechsel mitten in der Sitzung zeigte Zahlen des einen Bestands
// neben denen des anderen.

export function oberflaecheNeuLaden(): void {
  window.location.reload();
}
