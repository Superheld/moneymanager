// Eine Datei im Browser anbieten: Blob, Link mit `download`, Klick.
//
// Nur für das Fenster (Browser, vom Server ausgeliefert). Die Desktop-App schreibt über ihr
// Tauri-Kommando in den Download-Ordner; ein Blob-Download im WKWebView landet je nach Fassung
// nirgends (`.claude/skills/exporte`). Im Browser gibt es dieses Kommando nicht, und dort ist
// der Download der Weg, den jeder Nutzer kennt.

export function dateiHerunterladen(name: string, inhalt: string, typ: string): void {
  const url = URL.createObjectURL(new Blob([inhalt], { type: typ }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    // Nach dem Klick ist die Adresse nutzlos; die Datei hinter ihr hält sonst den Speicher.
    URL.revokeObjectURL(url);
  }
}
