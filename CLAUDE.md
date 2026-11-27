# Proyecto: escáner de seguridad para apps hechas con IA

> Nombre provisional: `vibescan` (comprobar disponibilidad en npm y GitHub antes de publicar).

## Qué es
Una herramienta de línea de comandos (`npx vibescan`) que analiza **la carpeta de un proyecto propio** y detecta los fallos de seguridad típicos de las apps generadas con IA (Claude, Lovable, Bolt, Cursor, v0...). Está pensada para personas que crean apps sin ser expertas en seguridad.

## Para quién
Creadores independientes y "vibe coders". Muchos no saben qué es RLS ni un source map. Por eso cada hallazgo debe explicarse en lenguaje sencillo, sin jerga, y venir con una solución que puedan aplicar.

## Principios que NO se negocian
1. **Local primero:** el código del usuario nunca sale de su máquina. Sin telemetría. Sin llamadas de red por defecto (solo con un flag explícito, p. ej. `--online` para consultar vulnerabilidades de dependencias en OSV.dev).
2. **Solo código propio:** la v1 analiza únicamente carpetas locales. NO implementar análisis de URLs o webs ajenas. Si más adelante se añade el análisis remoto, será solo tras verificar la propiedad del dominio.
3. **Nunca mostrar un secreto completo:** enmascarar siempre (`sk-ant-****…a1b2`), también en JSON, logs y tests.
4. **Pocos falsos positivos:** es mejor detectar menos cosas pero acertar. Cada regla tiene que tener tests con casos positivos Y negativos.
5. **Las claves de los fixtures de test deben ser claramente falsas** (p. ej. `sk-ant-FAKE-TEST-0000…`) para que GitHub no las bloquee ni las marque.

## Stack
- TypeScript + Node 22+, distribuido por npm (`npx`).
- CLI: `commander`. Colores: `picocolors`. Recorrido de ficheros: `fast-glob` respetando `.gitignore`.
- Tests: `vitest`. Lint/format: `eslint` + `prettier`.
- Dependencias mínimas: cada dependencia nueva hay que justificarla (una herramienta de seguridad con 300 dependencias da mala imagen).

## Arquitectura
- `src/cli.ts`: punto de entrada y flags.
- `src/scanner.ts`: recorre ficheros y ejecuta las reglas.
- `src/rules/<categoria>/<regla>.ts`: **una regla por fichero**, todas con la misma interfaz:
  - `id` (p. ej. `SUPA-001`), `title`, `severity` (critical/high/medium/low), `category`
  - `check(context) => Finding[]`
  - `explain`: qué pasa y por qué importa, en lenguaje sencillo
  - `fix`: cómo arreglarlo
  - `fixPrompt`: **un prompt listo para pegar en Claude/Lovable** que arregla el problema (función estrella)
- `src/reporters/`: `pretty` (terminal), `json`, `markdown`.
- `src/i18n/`: textos en `en` (por defecto) y `es` (`--lang es`).
- `test/fixtures/`: proyectos de ejemplo vulnerables y limpios.

## Reglas de la v1
- **Secretos:** claves de OpenAI, Anthropic, Stripe live, AWS, GitHub, Google, `service_role` de Supabase; `.env` no ignorado en `.gitignore`.
- **Exposición en el frontend:** secretos en variables `VITE_*`, `NEXT_PUBLIC_*`, `REACT_APP_*` (se envían al navegador); `service_role` usado en código cliente.
- **Supabase:** tablas en migraciones SQL sin `enable row level security`; políticas `using (true)` en tablas sensibles.
- **Firebase:** reglas `allow read, write: if true`.
- **Build:** `sourcemap: true` en producción; ficheros `.map` dentro de `dist/` o `build/`.
- **Código peligroso:** `eval`, `dangerouslySetInnerHTML` con datos sin sanear, CORS `*` junto con credenciales.

## Salida
- Puntuación 0–100 y resumen por severidad.
- Cada hallazgo: severidad, `fichero:línea`, explicación, solución y `fixPrompt`.
- Código de salida distinto de 0 si hay hallazgos `critical`/`high` (para usarlo en CI más adelante).

## Forma de trabajar
- Planifica antes de programar; trabaja en pasos pequeños y haz un commit por paso, con mensajes claros.
- Cada regla nueva lleva tests. `npm test` debe pasar siempre antes de un commit.
- Si algo es ambiguo o es una decisión de producto, pregunta en vez de suponer.
- Código y comentarios en inglés; habla conmigo en español.
