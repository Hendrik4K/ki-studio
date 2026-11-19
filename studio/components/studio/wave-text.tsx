/**
 * Text whose letters lift one after another, left to right, every few seconds – the wave of the
 * empty prompt field ("Beschreibe, was entstehen soll …"), also usable on buttons like
 * "Ablauf starten". `tint`: the letters also light up from grey to white (only for grey text);
 * without it they only lift and keep their colour (on a green button, say).
 */
export function WaveText({
  text,
  tint = false,
}: {
  text: string
  tint?: boolean
}) {
  let index = 0
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {text.split(/(\s+)/).map((word, w) =>
          /^\s+$/.test(word) ? (
            word
          ) : (
            <span key={w} className="inline-block whitespace-nowrap">
              {[...word].map((letter) => (
                <span
                  key={index}
                  className={tint ? "q-placeholder-wave" : "q-text-wave"}
                  style={{ animationDelay: `${index++ * 32}ms` }}
                >
                  {letter}
                </span>
              ))}
            </span>
          )
        )}
      </span>
    </>
  )
}
