// Der Stand einer Sparrate über die letzten Monate, als kleine Linie in ihrer Zeile.
//
// Eine Sparrate hat (meist) kein Ziel, gegen das ein Balken füllen könnte; die Frage an
// sie ist eine andere als an einen Wertverlust: trägt die Rate, oder rutscht der Stand
// immer wieder unter null? Das beantwortet eine Reihe, keine einzelne Zahl — deshalb eine
// Linie mit der Nulllinie darunter, und der Stand von heute steht als Zahl daneben.
//
// Ein eigener kleiner Chart und nicht `VerlaufChart`: der zeichnet Balken mit Achse und
// Legende und ist das Aufgeklappte unter der Liste. Hier steht KEIN Text in der Zeichnung;
// deshalb darf die `viewBox` verzerren (`preserveAspectRatio="none"`), und die Strichstärke
// bleibt über `vector-effect` trotzdem gleich. Den Wert sagt der Name der Grafik.

const BREITE = 200;
const HOEHE = 34;
const RAND = 4;

export function StandLinie({ werte, name }: {
  /** Der Stand am Ende jedes Monats, ältester zuerst, in Minor Units. */
  werte: readonly number[];
  /** Der zugängliche Name — die Zeichnung selbst trägt keinen Text. */
  name: string;
}) {
  if (werte.length < 2) return null;
  // Die Null ist immer im Bild: ohne sie sähe ein Stand, der nur schwankt, aus wie einer,
  // der abstürzt.
  const tief = Math.min(0, ...werte);
  const hoch = Math.max(0, ...werte);
  const spanne = hoch - tief || 1;
  const x = (i: number) => RAND + (i * (BREITE - 2 * RAND)) / (werte.length - 1);
  const y = (v: number) => HOEHE - RAND - ((v - tief) / spanne) * (HOEHE - 2 * RAND);
  const punkte = werte.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const letzter = werte[werte.length - 1];
  return (
    <svg
      className="standlinie"
      viewBox={`0 0 ${BREITE} ${HOEHE}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={name}
      style={{ display: "block", width: "100%", height: HOEHE }}
    >
      <line x1={0} x2={BREITE} y1={y(0)} y2={y(0)} stroke="var(--ink-3)" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
      <polyline
        points={punkte}
        fill="none"
        stroke={letzter < 0 ? "var(--warn)" : "var(--accent)"}
        strokeWidth={2}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
