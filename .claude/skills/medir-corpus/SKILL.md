---
name: medir-corpus
description: Medir con el corpus de apps reales si una regla de supasafe detecta bien o da falsos positivos, y revisar a mano una muestra. Úsala tras cambiar una regla o antes de una release.
---

# Medir con el corpus

El corpus es código de **terceros**. Estas reglas no se negocian:

- Vive fuera del repo, en el Mac de Juan: `~/supasafe-corpus` (500 apps "vibe-coded") y
  `~/supasafe-corpus-lovable` (297 repos públicos de Lovable + Supabase).
- Solo se lee con el CLI de supasafe. **Nunca** se instala, compila ni ejecuta nada del corpus.
- Nunca se copia al repo, a la nube ni a un hilo. No se citan apps, repos ni rutas por nombre.
- Nunca se prueba si una clave encontrada funciona.
- Los ficheros `*.private.*` (p. ej. `repos.private.json`) no salen de su carpeta.

Por eso la medición se ejecuta **siempre en el Mac de Juan** (Remote Control), nunca en la nube.
Desde la nube solo se reciben cifras agregadas.

## 1. Preparar

```bash
cd ~/Developer/supasafe
git fetch origin && git checkout <rama-del-cambio>
npm ci
```

Elige una **semilla nueva** (no reutilices la de una revisión anterior, para no ajustar la regla a
una muestra ya vista). Las usadas están en `scripts/corpus-reviews.json` y en las carpetas
`results-*` existentes.

## 2. Escanear

Una carpeta de resultados por medición: `results-<versión>[-fixN]`. Con `--baseline` se compara con
la medición anterior.

```bash
# Corpus "vibe-coded"
npm run corpus -- ~/supasafe-corpus/corpus/apps ~/supasafe-corpus/results-<versión> \
  --seed <N> --per-rule --baseline ~/supasafe-corpus/results-<anterior>/summary.json

# Corpus Lovable (sus carpetas no se llaman model-N)
npm run corpus -- ~/supasafe-corpus-lovable/apps ~/supasafe-corpus-lovable/results-<versión> \
  --seed <N> --per-rule --no-models --baseline ~/supasafe-corpus-lovable/results-<anterior>/summary.json
```

Comprueba las rutas reales con `ls` antes; si no hay medición anterior, quita `--baseline`.
Si solo cambió una regla, `--rule <ID>` saca la muestra de esa regla.

## 3. Revisar a mano

- Por cada regla tocada, crea `review-<regla>-seed<N>.md` dentro de la carpeta de resultados (no en
  el repo), con una tabla: hallazgo, fichero:línea (del corpus, se queda en el Mac), veredicto
  `TP`/`FP`, ¿severidad correcta?, nota.
- Mira cada hallazgo en su contexto (unas líneas alrededor). Ante la duda, es FP.
- Revisa también lo que **desapareció** respecto a la baseline: si eran TP, es una regresión.

## 4. Registrar y reportar

- Si la revisión es nueva, añade una entrada a `scripts/corpus-reviews.json` (solo números: regla,
  revisados, TP, fecha, descripción de la muestra sin nombres).
- En el PR y en el hilo, solo cifras agregadas, siempre con la muestra: "SUPA-002: 33 apps de 297
  (11,1 %); precisión 18/20, semilla 51". Nunca nombres de apps, repos ni fragmentos de código.
- Las cifras públicas del README cuentan solo critical+high.
- Si encuentras un FP que se puede arreglar, conviértelo en un test negativo con datos inventados
  (nunca copiados del corpus) y usa la skill `nueva-regla`.
