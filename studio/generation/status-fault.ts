/** A status poll that failed itself (the bridge unreachable or restarted, the job unknown to it),
    handed back as a value: an error thrown in a server action reaches the browser only as Next's
    generic message in a production build – "kennt die Brücke nicht" would be lost on the way. */
export type StatusFault = { fehler: string; abfrage: "gescheitert" }

export function statusFault(caught: unknown): StatusFault {
  return {
    fehler: caught instanceof Error ? caught.message : String(caught),
    abfrage: "gescheitert",
  }
}

export function isStatusFault(answer: unknown): answer is StatusFault {
  return (
    typeof answer === "object" &&
    answer !== null &&
    (answer as StatusFault).abfrage === "gescheitert"
  )
}

/** The bridge was restarted and no longer knows the job: it is gone, asking on would not help. */
export const unknownToBridge = (said: string) =>
  said.includes("kennt die Brücke nicht")
