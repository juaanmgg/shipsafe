---
name: preparar-release
description: Preparar una nueva versión de supasafe para npm (versión, CHANGELOG, cifras del README, comprobaciones) dejándola lista para que Juan haga npm publish.
---

# Preparar una release

Claude prepara la versión en un PR. **Juan publica**: Claude nunca ejecuta `npm publish`, ni crea
tags o releases de GitHub sin que Juan lo pida.

## 1. Decidir la versión

- Lee `## [Unreleased]` de `CHANGELOG.md`.
- Mientras sea 0.x: regla nueva o cambio de comportamiento → minor (0.2.0 → 0.3.0); solo arreglos
  de falsos positivos o textos → patch (0.2.0 → 0.2.1).
- Si no está claro, propónla a Juan con el motivo y espera.

## 2. Cambios en una rama

1. `package.json`: subir `version` (y regenerar `package-lock.json` con `npm install --package-lock-only`).
2. `CHANGELOG.md`: renombrar `## [Unreleased]` a `## [x.y.z] - AAAA-MM-DD`, dejar un `## [Unreleased]`
   vacío encima y actualizar los enlaces de comparación del final
   (`[Unreleased]: .../compare/vx.y.z...HEAD` y `[x.y.z]: .../compare/v<anterior>...vx.y.z`).
3. `README.md`:
   - Tabla "Measured on real apps": actualizar con la última medición (skill `medir-corpus`). Solo
     critical+high y siempre con la muestra. Si no hay medición nueva, dejar las cifras y decirlo en
     el PR.
   - "What it checks" y "Rule details": que coincidan con las reglas de `src/rules/index.ts`.
   - Buscar TODOs o textos que hablen de cosas que aún no existen en npm.
4. `CLAUDE.md`: que "Reglas actuales" coincida con el código.

## 3. Comprobaciones

```bash
npm ci
npm run lint && npm test && npm run typecheck && npm run build
npm pack --dry-run      # revisar que solo van dist/, README.md, LICENSE, SECURITY.md y package.json
node dist/cli.js --version
node dist/cli.js test/fixtures/vulnerable-vite-supabase   # debe salir con código distinto de 0
node dist/cli.js test/fixtures/clean-vite-supabase        # debe salir con 0
```

Busca en `npm pack --dry-run` cualquier fichero que no deba publicarse (`.env`, resultados del
corpus, `test/`).

## 4. PR y entrega a Juan

PR `chore(release): x.y.z` con la plantilla. Al final del PR y en el hilo, los pasos que hace Juan
tras el merge:

```bash
git checkout main && git pull
npm publish            # prepublishOnly pasa lint, tests y build
git tag vx.y.z && git push origin vx.y.z
```

Después, comprobar `npx supasafe@x.y.z --version`. Anota en `docs/decisions.md` cualquier decisión
de la release (p. ej. qué se dejó fuera).
