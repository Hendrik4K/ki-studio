/**
 * Herkunft einer Anfrage prüfen – gemeinsam für die Studio-Routen unter app/api/*
 * (vorher stand dieselbe Funktion in fünf Routen einzeln).
 */

/** Kommt die Anfrage von einer fremden Seite? Nur die Seiten des Studios selbst (gleicher Host wie
    im Origin-Kopf) dürfen die Routen aufrufen; ohne Origin-Kopf (gleiche Seite, GET) gilt sie als eigen. */
export function fremd(request: Request) {
  const origin = request.headers.get("origin")
  return !!origin && new URL(origin).host !== request.headers.get("host")
}
