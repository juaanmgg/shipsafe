import { maskLine } from '../../mask.js';
import type { Finding, Lang, Rule, SourceFile } from '../../types.js';
import { gitDetail, withEnvGitNote } from '../shared/env-files.js';
import { at, bullets, detail as d } from '../shared/prompt.js';
import { isTestOrDoc, withExampleNote } from '../shared/test-or-doc.js';

const ID = 'SECRET-004';

/** -----BEGIN PRIVATE KEY-----, RSA/EC/DSA/OPENSSH/ENCRYPTED ... PRIVATE KEY, PGP PRIVATE KEY BLOCK. */
const BEGIN = /-----BEGIN ((?:[A-Z0-9]+ )*)PRIVATE KEY(?: BLOCK)?-----/g;
const END = /-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/;
/** An armor header such as "Proc-Type: 4,ENCRYPTED" or "Version: GnuPG v2". */
const ARMOR_HEADER = /^[A-Za-z][A-Za-z-]*:\s/;
const BASE64_LINE = /^[A-Za-z0-9+/]+={0,2}$/;
/** The smallest real key (Ed25519, PKCS#8) has a 64-character body. */
const MIN_BODY = 64;
const MAX_SEGMENTS = 200;

/**
 * Key of a local development certificate, as created by mkcert: localhost-key.pem,
 * localhost+2-key.pem, myapp.local-key.pem. It only protects connections to your own machine.
 */
const LOCAL_CERT_KEY = /(?:^|\/)(?:localhost(?:\+\d+)?|[^/]+\.local)-key\.pem$/i;

const LOCKFILE =
  /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lock)$/;

/** Removes quotes, string concatenation and trailing commas around one line of the key. */
const clean = (s: string) =>
  s
    .trim()
    .replace(/^[\s"'`+(]+/, '')
    .replace(/[\s"'`+,;)\\]+$/, '');

/**
 * Length of the base64 body that follows a BEGIN marker, in a .pem file, in a template string or
 * in a JSON value with "\n" escapes. It stops at the END marker or at the first line that is not
 * part of a key, so code that only mentions the marker (pem.startsWith('-----BEGIN ...')),
 * templates (${key}) and placeholders (MIIE..., YOUR_KEY_HERE) are not keys.
 */
function bodyLength(lines: string[], lineIndex: number, after: number): number {
  const segments = [
    ...lines[lineIndex]!.slice(after).split('\\n'),
    ...lines.slice(lineIndex + 1, lineIndex + MAX_SEGMENTS).flatMap((l) => l.split('\\n')),
  ];
  let length = 0;
  for (const raw of segments.slice(0, MAX_SEGMENTS)) {
    const s = clean(raw);
    if (END.test(s)) break;
    if (s === '' || ARMOR_HEADER.test(s)) continue;
    if (!BASE64_LINE.test(s)) {
      // "MIIEv...KEY-----" ends the body on the same line as its END marker.
      const beforeEnd = s.split(/-----END/)[0]!;
      if (s.includes('-----END') && BASE64_LINE.test(clean(beforeEnd))) {
        length += clean(beforeEnd).length;
      }
      break;
    }
    length += s.length;
  }
  return length;
}

/** RSA, EC, OPENSSH, ENCRYPTED, PGP... or PKCS#8 for a plain "PRIVATE KEY". */
const typeOf = (prefix: string) => prefix.trim() || 'PKCS#8';

function check(file: SourceFile): Finding[] {
  const findings: Finding[] = [];
  const example = isTestOrDoc(file.path);
  const localCert = LOCAL_CERT_KEY.test(file.path);
  file.lines.forEach((line, i) => {
    for (const m of line.matchAll(BEGIN)) {
      const end = (m.index ?? 0) + m[0].length;
      if (bodyLength(file.lines, i, end) < MIN_BODY) continue;
      const rest = line.slice(end).trim();
      findings.push({
        ruleId: ID,
        file: file.path,
        line: i + 1,
        column: (m.index ?? 0) + 1,
        ...(localCert ? { severity: 'low' as const } : example && { severity: 'medium' as const }),
        // Only the marker: no part of the key body is ever shown.
        evidence: maskLine(line.slice(0, end) + (rest ? '****…' : ''), []),
        details: {
          type: typeOf(m[1] ?? ''),
          ...(localCert && { localCert: 'true' }),
          ...gitDetail(file),
        },
      });
    }
  });
  return findings;
}

// ------------------------------------------------------------------ texts

const T = {
  en: {
    explain:
      'A private key (-----BEGIN … PRIVATE KEY-----) is stored in a file of your repository. A ' +
      'private key proves identity: whoever has a copy can sign login tokens as your app, connect ' +
      'to your servers, decrypt your data or act as your service account (for example a Firebase ' +
      'or Google Cloud service account, whose JSON file contains a private key). Anyone who can ' +
      'see the repository can copy it, and deleting the file does not remove it from the git history.',
    fix: [
      'Treat the key as compromised and replace it where it was created: for a Google Cloud or ' +
        'Firebase service account, delete the key in IAM → Service accounts → Keys and create a new ' +
        'one; for an SSH or deploy key, remove it from the server (authorized_keys) or the GitHub ' +
        'settings and generate a new pair; for a key that signs tokens (JWT), generate a new pair ' +
        'and switch to it.',
      'Delete the file from the repository (git rm --cached) and add it to .gitignore (*.pem, ' +
        '*.key, service account .json files).',
      "Give the new key to the app as a secret: an environment variable or your hosting's " +
        'secret manager, never a file in the code.',
    ],
    prompt: (list: string) =>
      `My repository contains private keys:\n${list}\n` +
      'Before changing any code, remind me to replace each key where it was created (Google ' +
      'Cloud/Firebase: IAM → Service accounts → Keys; SSH or deploy keys: the server or GitHub ' +
      'settings; JWT signing keys: a new key pair), because anyone who saw the repository may ' +
      'have a copy and it stays in the git history.\n' +
      'Then:\n' +
      '1. Remove the key files from git (git rm --cached) and add them to .gitignore.\n' +
      '2. Change the code to load the key from an environment variable or a secret manager, and ' +
      'stop with a clear error if it is missing.\n' +
      '3. Tell me how to set that secret in my hosting without writing its value.\n' +
      'Do not write any real or made-up key in the code.',
  },
  es: {
    explain:
      'Hay una clave privada (-----BEGIN … PRIVATE KEY-----) guardada en un fichero de tu ' +
      'repositorio. Una clave privada demuestra una identidad: quien tenga una copia puede firmar ' +
      'tokens de login como si fuera tu app, conectarse a tus servidores, descifrar tus datos o ' +
      'actuar como tu cuenta de servicio (por ejemplo una cuenta de servicio de Firebase o Google ' +
      'Cloud, cuyo JSON lleva una clave privada). Cualquiera que pueda ver el repositorio puede ' +
      'copiarla, y borrar el fichero no la quita del historial de git.',
    fix: [
      'Da la clave por comprometida y sustitúyela donde se creó: en una cuenta de servicio de ' +
        'Google Cloud o Firebase, borra la clave en IAM → Service accounts → Keys y crea otra; en ' +
        'una clave SSH o de despliegue, quítala del servidor (authorized_keys) o de la configuración ' +
        'de GitHub y genera un par nuevo; en una clave que firma tokens (JWT), genera un par nuevo y ' +
        'cámbiate a él.',
      'Borra el fichero del repositorio (git rm --cached) y añádelo a .gitignore (*.pem, *.key, ' +
        'ficheros .json de cuentas de servicio).',
      'Dale la nueva clave a la app como secreto: una variable de entorno o el gestor de secretos ' +
        'de tu hosting, nunca un fichero dentro del código.',
    ],
    prompt: (list: string) =>
      `Mi repositorio contiene claves privadas:\n${list}\n` +
      'Antes de tocar el código, recuérdame que sustituya cada clave donde se creó (Google ' +
      'Cloud/Firebase: IAM → Service accounts → Keys; claves SSH o de despliegue: el servidor o la ' +
      'configuración de GitHub; claves que firman JWT: un par de claves nuevo), porque cualquiera ' +
      'que haya visto el repositorio puede tener una copia y sigue en el historial de git.\n' +
      'Después:\n' +
      '1. Quita los ficheros de las claves de git (git rm --cached) y añádelos a .gitignore.\n' +
      '2. Cambia el código para que cargue la clave de una variable de entorno o de un gestor de ' +
      'secretos, y que pare con un error claro si falta.\n' +
      '3. Dime cómo configurar ese secreto en mi hosting sin escribir su valor.\n' +
      'No escribas en el código ninguna clave, ni real ni inventada.',
  },
};

const LOCAL_CERT_NOTE: Record<Lang, string> = {
  en:
    'this is the key of a local development certificate (for example made with mkcert): it only ' +
    'protects connections to your own machine, so the risk is low. Keep it out of git anyway, and ' +
    'never use it for a real domain.',
  es:
    'es la clave de un certificado de desarrollo local (por ejemplo creado con mkcert): solo ' +
    'protege conexiones a tu propia máquina, así que el riesgo es bajo. Aun así, sácala de git y ' +
    'no la uses nunca para un dominio real.',
};

function explain(fs: Finding[], lang: Lang): string {
  const local = [...new Set(fs.filter((f) => d(f, 'localCert') === 'true').map((f) => f.file))];
  const base =
    local.length > 0
      ? `${T[lang].explain}\n${local.join(', ')}: ${LOCAL_CERT_NOTE[lang]}`
      : T[lang].explain;
  return withEnvGitNote(withExampleNote(base, fs, lang), fs, lang, 'key');
}

const list = (fs: Finding[], lang: Lang) =>
  bullets(fs.map((f) => `${at(f)} (${lang === 'en' ? 'type' : 'tipo'} ${d(f, 'type')})`));

export const secret004: Rule = {
  id: ID,
  severity: 'critical', // tests, fixtures and docs: medium; local certificate keys: low
  category: 'secrets',
  appliesTo: (file) => !LOCKFILE.test(file.path),
  // Only files in the repository: a key file that git does not track is not exposed by it.
  check: ({ files }) => ({ findings: files.filter((f) => f.tracked !== false).flatMap(check) }),
  text: {
    en: {
      title: 'Private key stored in the repository',
      explain: (fs) => explain(fs, 'en'),
      fix: () => T.en.fix.map((s, i) => `${i + 1}. ${s}`).join(' '),
      fixPrompt: (fs) => T.en.prompt(list(fs, 'en')),
    },
    es: {
      title: 'Clave privada guardada en el repositorio',
      explain: (fs) => explain(fs, 'es'),
      fix: () => T.es.fix.map((s, i) => `${i + 1}. ${s}`).join(' '),
      fixPrompt: (fs) => T.es.prompt(list(fs, 'es')),
    },
  },
};
